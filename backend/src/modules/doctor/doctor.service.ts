import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/prisma.ts'
import { AppError } from '../../utils/AppError.ts'
import { encrypt, safeDecrypt } from '../../utils/crypto.ts'
import { getPagination } from '../../utils/pagination.ts'
import { auditPatientSearch, writeAudit } from '../../utils/audit.ts'
import { notifyNewRecord } from '../../services/notifications.ts'
import { getActiveAccessSession } from '../consent/consent.service.ts'
import { deidentifyNote, generateSummary } from '../../services/ai.ts'
import { readReportFile } from '../../services/reportFiles.ts'
import { ageInYears } from '../../utils/age.ts'
import type { CreateRecordInput, ListQuery, PrescriptionInput, SearchQuery } from './doctor.schema.ts'

export function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

/** Resolve the calling doctor and ensure the account is verified/active. */
export async function getActiveDoctor(userId: string) {
  const doctor = await prisma.doctor.findUnique({ where: { userId }, include: { user: true } })
  if (!doctor) throw AppError.forbidden('Doctor profile not found')
  if (doctor.user.status !== 'active') {
    throw AppError.forbidden('Your doctor account is pending verification', 'ACCOUNT_PENDING')
  }
  return doctor
}

/**
 * Gate any patient-data access on a live access session. Writing (a visit, a
 * prescription, an AI summary) needs consent from the patient or their nominee:
 * break-glass emergency access is read-only.
 */
export async function assertConsent(doctorId: string, patientId: string, mode: 'read' | 'write' = 'read') {
  const session = await getActiveAccessSession(doctorId, patientId)
  if (!session) {
    throw AppError.forbidden(
      'You do not have active consent for this patient. Request access via the consent flow first.',
      'CONSENT_REQUIRED',
    )
  }
  if (mode === 'read' || session.kind !== 'emergency') return session

  // A consent session may run alongside an emergency one: writing needs that one.
  const writable = await prisma.accessSession.findFirst({
    where: { doctorId, patientId, status: 'active', expiresAt: { gt: new Date() }, kind: { in: ['consent', 'nominee'] } },
  })
  if (!writable) {
    throw AppError.forbidden(
      "Emergency access is read-only. Ask for the patient's consent to record a visit or prescribe.",
      'EMERGENCY_READ_ONLY',
    )
  }
  return writable
}

/** Show only the last 3 digits of a phone number for identification. */
function maskPhone(phone: string): string {
  return phone.length <= 3 ? phone : `${'*'.repeat(phone.length - 3)}${phone.slice(-3)}`
}

// ---------------------------------------------------------------- search

export async function searchPatient(userId: string, query: SearchQuery, ip?: string | null) {
  const doctor = await getActiveDoctor(userId)

  const where: Prisma.PatientWhereInput = query.uhid
    ? { uhid: query.uhid }
    : { user: { phone: query.phone } }

  const patient = await prisma.patient.findFirst({
    where,
    include: { user: { select: { phone: true } } },
  })
  if (!patient) throw AppError.notFound('No patient found')

  const session = await getActiveAccessSession(doctor.id, patient.id)
  await auditPatientSearch(userId, patient.id, ip)

  return {
    patientId: patient.id,
    uhid: patient.uhid,
    fullName: patient.fullName,
    gender: patient.gender,
    // With name and gender, the age confirms it is the right person before asking for
    // consent. Only the age: the date of birth itself is shown after consent.
    age: ageInYears(patient.dateOfBirth),
    phone: maskPhone(patient.user.phone),
    // Read-only emergency access is not consent: the doctor may still ask for it.
    hasActiveConsent: Boolean(session) && session?.kind !== 'emergency',
    consentExpiresAt: session?.expiresAt ?? null,
    accessKind: session?.kind ?? null,
    // For the emergency choice: can the code go to a nominee, or only break-glass?
    hasNominee: (await prisma.nominee.count({ where: { patientId: patient.id, verifiedAt: { not: null } } })) > 0,
  }
}

// ---------------------------------------------------------------- my patients

export async function listMyPatients(userId: string) {
  const doctor = await getActiveDoctor(userId)

  const sessions = await prisma.accessSession.findMany({
    where: { doctorId: doctor.id, status: 'active', expiresAt: { gt: new Date() } },
    include: {
      patient: { select: { id: true, uhid: true, fullName: true, gender: true, bloodGroup: true } },
    },
    orderBy: { grantedAt: 'desc' },
  })

  return sessions.map((s) => ({ ...s.patient, consentExpiresAt: s.expiresAt, accessKind: s.kind }))
}

// ---------------------------------------------------------------- patient clinical profile

/**
 * What a doctor needs on screen before treating or prescribing (allergies above all),
 * only while consent is live. Identity and contact details (NID, phone) are excluded.
 */
export async function getPatientProfile(userId: string, patientId: string, ip?: string | null) {
  const doctor = await getActiveDoctor(userId)
  const session = await assertConsent(doctor.id, patientId)

  const patient = await prisma.patient.findUnique({ where: { id: patientId } })
  if (!patient) throw AppError.notFound('Patient not found')

  // The open chart re-checks this every 30 s; record the view once per consent session
  // so the patient's access history shows one entry, not one per poll.
  const resource = `patient_profile:${patientId}`
  const alreadyAudited = await prisma.auditLog.findFirst({
    where: { patientId, actorUserId: userId, action: 'view', resource, createdAt: { gte: session.grantedAt } },
    select: { id: true },
  })
  if (!alreadyAudited) {
    await writeAudit({ actorUserId: userId, action: 'view', patientId, resource, ipAddress: ip ?? null })
  }

  return {
    id: patient.id,
    uhid: patient.uhid,
    fullName: patient.fullName,
    dateOfBirth: patient.dateOfBirth,
    gender: patient.gender,
    bloodGroup: patient.bloodGroup,
    allergies: asStringArray(patient.allergies),
    chronicDiseases: asStringArray(patient.chronicDiseases),
    consentExpiresAt: session.expiresAt,
    accessKind: session.kind,
  }
}

// ---------------------------------------------------------------- read records

export async function getPatientRecords(
  userId: string,
  patientId: string,
  query: ListQuery,
  ip?: string | null,
) {
  const doctor = await getActiveDoctor(userId)
  await assertConsent(doctor.id, patientId)

  const { skip, take, page, limit } = getPagination(query)
  const [total, records] = await Promise.all([
    prisma.medicalRecord.count({ where: { patientId } }),
    prisma.medicalRecord.findMany({
      where: { patientId },
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        prescriptions: true,
        aiSummaries: true,
        doctor: { select: { fullName: true, specialization: true } },
      },
    }),
  ])

  await writeAudit({
    actorUserId: userId,
    action: 'view',
    patientId,
    resource: `patient_records:${records.length}`,
    ipAddress: ip ?? null,
  })

  const data = records.map((r) => ({
    id: r.id,
    diagnosis: r.diagnosis,
    content: safeDecrypt(r.contentEncrypted),
    symptoms: r.symptoms,
    isVerified: r.isVerified,
    followUpDate: r.followUpDate,
    createdAt: r.createdAt,
    author: r.doctor,
    prescriptions: r.prescriptions.map((p) => ({
      id: p.id,
      medications: p.medications,
      recommendedTests: p.recommendedTests,
      notes: p.notes,
      createdAt: p.createdAt,
    })),
    aiSummaries: r.aiSummaries,
  }))

  return { data, meta: { total, page, limit } }
}

// ---------------------------------------------------------------- create record

export async function createRecord(userId: string, input: CreateRecordInput, ip?: string | null) {
  const doctor = await getActiveDoctor(userId)

  const patient = await prisma.patient.findUnique({ where: { id: input.patientId } })
  if (!patient) throw AppError.notFound('Patient not found')
  await assertConsent(doctor.id, patient.id, 'write')

  const record = await prisma.medicalRecord.create({
    data: {
      patientId: patient.id,
      doctorId: doctor.id,
      contentEncrypted: encrypt(input.content), // AES-256-GCM at rest
      diagnosis: input.diagnosis,
      symptoms: (input.symptoms ?? []) as Prisma.InputJsonValue,
      followUpDate: input.followUpDate ?? null,
    },
  })

  await writeAudit({
    actorUserId: userId,
    action: 'create',
    patientId: patient.id,
    resource: `medical_record:${record.id}`,
    ipAddress: ip ?? null,
  })
  await notifyNewRecord({
    patientId: patient.id,
    doctorName: doctor.fullName,
    diagnosis: record.diagnosis ?? input.diagnosis,
    recordId: record.id,
  })

  return {
    id: record.id,
    diagnosis: record.diagnosis,
    createdAt: record.createdAt,
  }
}

// ---------------------------------------------------------------- prescription

export async function addPrescription(
  userId: string,
  recordId: string,
  input: PrescriptionInput,
  ip?: string | null,
) {
  const doctor = await getActiveDoctor(userId)

  const record = await prisma.medicalRecord.findUnique({ where: { id: recordId } })
  if (!record) throw AppError.notFound('Medical record not found')
  if (record.doctorId !== doctor.id) {
    throw AppError.forbidden('You can only add a prescription to a record you created')
  }
  await assertConsent(doctor.id, record.patientId, 'write')

  const prescription = await prisma.prescription.create({
    data: {
      recordId: record.id,
      medications: input.medications as Prisma.InputJsonValue,
      recommendedTests: (input.recommendedTests ?? []) as Prisma.InputJsonValue,
      notes: input.notes ?? null,
    },
  })

  await writeAudit({
    actorUserId: userId,
    action: 'create',
    patientId: record.patientId,
    resource: `prescription:${prescription.id}`,
    ipAddress: ip ?? null,
  })

  return { id: prescription.id, recordId: record.id, createdAt: prescription.createdAt }
}

// ---------------------------------------------------------------- AI summary

export async function addAiSummary(userId: string, recordId: string, ip?: string | null) {
  const doctor = await getActiveDoctor(userId)

  const record = await prisma.medicalRecord.findUnique({
    where: { id: recordId },
    include: {
      prescriptions: true,
      patient: { select: { id: true, fullName: true, allergies: true, chronicDiseases: true } },
    },
  })
  if (!record) throw AppError.notFound('Medical record not found')
  if (record.doctorId !== doctor.id) {
    throw AppError.forbidden('You can only summarise a record you created')
  }
  await assertConsent(doctor.id, record.patientId, 'write')

  // Build a DE-IDENTIFIED context — only clinical fields, never name/UHID/NID/phone.
  const medications = record.prescriptions.flatMap((p) =>
    asStringArray((Array.isArray(p.medications) ? p.medications : []).map((m) => (m as { name?: unknown })?.name)),
  )
  const result = await generateSummary({
    diagnosis: record.diagnosis,
    // Free text can name the patient or quote an ID: scrub it before it leaves the server.
    content: deidentifyNote(safeDecrypt(record.contentEncrypted), [record.patient.fullName]),
    symptoms: asStringArray(record.symptoms),
    medications,
    allergies: asStringArray(record.patient.allergies),
    chronic: asStringArray(record.patient.chronicDiseases),
  })

  const summary = await prisma.aiSummary.create({
    data: {
      recordId: record.id,
      summary: result.summary,
      interactionAlerts: result.interactionAlerts as Prisma.InputJsonValue,
      allergyAlerts: result.allergyAlerts as Prisma.InputJsonValue,
      sideEffects: result.sideEffects as unknown as Prisma.InputJsonValue,
      model: result.model,
    },
  })

  await writeAudit({
    actorUserId: userId,
    action: 'create',
    patientId: record.patientId,
    resource: `ai_summary:${summary.id}`,
    ipAddress: ip ?? null,
  })

  return {
    id: summary.id,
    summary: result.summary,
    interactionAlerts: result.interactionAlerts,
    allergyAlerts: result.allergyAlerts,
    sideEffects: result.sideEffects,
    model: result.model,
    generatedAt: summary.generatedAt,
  }
}

// ---------------------------------------------------------------- lab reports (with consent)

export async function getPatientLabReports(
  userId: string,
  patientId: string,
  query: ListQuery,
  ip?: string | null,
) {
  const doctor = await getActiveDoctor(userId)
  await assertConsent(doctor.id, patientId)

  const { skip, take, page, limit } = getPagination(query)
  const [total, reports] = await Promise.all([
    prisma.labReport.count({ where: { patientId } }),
    prisma.labReport.findMany({
      where: { patientId },
      skip,
      take,
      orderBy: { uploadedAt: 'desc' },
      include: { lab: { select: { centerName: true } } },
    }),
  ])

  await writeAudit({
    actorUserId: userId,
    action: 'view',
    patientId,
    resource: `lab_reports:${reports.length}`,
    ipAddress: ip ?? null,
  })

  const data = reports.map((r) => ({
    id: r.id,
    testName: r.testName,
    lab: r.lab.centerName,
    recordId: r.recordId,
    isVerified: r.isVerified,
    uploadedAt: r.uploadedAt,
    fileUrl: `/api/doctor/patients/${patientId}/lab-reports/${r.id}/file`,
  }))

  return { data, meta: { total, page, limit } }
}

/** Decrypted PDF of one lab report, only while the doctor holds consent for that patient. */
export async function getPatientLabReportFile(
  userId: string,
  patientId: string,
  reportId: string,
  ip?: string | null,
) {
  const doctor = await getActiveDoctor(userId)
  await assertConsent(doctor.id, patientId)

  // Scoped to the consented patient: another patient's report id matches nothing.
  const report = await prisma.labReport.findFirst({ where: { id: reportId, patientId } })
  if (!report) throw AppError.notFound('Lab report not found')

  const pdf = await readReportFile(report.fileRefEncrypted)

  await writeAudit({
    actorUserId: userId,
    action: 'view',
    patientId,
    resource: `lab_report_file:${report.id}`,
    ipAddress: ip ?? null,
  })

  return { pdf, filename: report.testName }
}
