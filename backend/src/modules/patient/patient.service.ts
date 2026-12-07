import { Prisma } from '@prisma/client'
import { prisma } from '../../config/prisma.ts'
import { AppError } from '../../utils/AppError.ts'
import { safeDecrypt } from '../../utils/crypto.ts'
import { protectNid, readNid } from '../../utils/nid.ts'
import { writeAudit } from '../../utils/audit.ts'
import { getPagination } from '../../utils/pagination.ts'
import { readReportFile } from '../../services/reportFiles.ts'
import type { ListQuery, UpdateProfileInput } from './patient.schema.ts'

async function getPatientOrThrow(userId: string) {
  const patient = await prisma.patient.findUnique({
    where: { userId },
    include: { user: { select: { email: true, phone: true, phoneVerifiedAt: true } } },
  })
  if (!patient) throw AppError.forbidden('Patient profile not found')
  return patient
}

// ---------------------------------------------------------------- profile

export async function getProfile(userId: string) {
  const p = await getPatientOrThrow(userId)
  return {
    id: p.id,
    uhid: p.uhid,
    nid: readNid(p.nidEncrypted),
    faceEnrolled: Boolean(p.faceEncrypted),
    fullName: p.fullName,
    email: p.user.email,
    phone: p.user.phone,
    phoneVerifiedAt: p.user.phoneVerifiedAt,
    dateOfBirth: p.dateOfBirth,
    gender: p.gender,
    bloodGroup: p.bloodGroup,
    allergies: p.allergies,
    chronicDiseases: p.chronicDiseases,
    createdAt: p.createdAt,
  }
}

/**
 * Add an NID to an account made without one. It is set once: changing a saved NID is
 * not self-service, so a stolen session cannot rewrite who the patient is.
 */
export async function addNid(userId: string, nid: string, ipAddress?: string | null) {
  const p = await getPatientOrThrow(userId)
  if (p.nidEncrypted) throw AppError.conflict('Your NID is already saved')

  let saved
  try {
    saved = await prisma.patient.updateMany({ where: { id: p.id, nidEncrypted: null }, data: protectNid(nid) })
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw AppError.conflict('An account with this NID already exists')
    }
    throw err
  }
  if (saved.count === 0) throw AppError.conflict('Your NID is already saved')

  await writeAudit({ actorUserId: userId, action: 'update', resource: `nid_added:${p.id}`, ipAddress: ipAddress ?? null })
  return { nid }
}

export async function updateProfile(userId: string, input: UpdateProfileInput) {
  const p = await getPatientOrThrow(userId)

  const data: Prisma.PatientUpdateInput = {
    ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
    ...(input.dateOfBirth !== undefined ? { dateOfBirth: input.dateOfBirth } : {}),
    ...(input.gender !== undefined ? { gender: input.gender } : {}),
    ...(input.bloodGroup !== undefined ? { bloodGroup: input.bloodGroup } : {}),
    ...(input.allergies !== undefined
      ? { allergies: input.allergies as Prisma.InputJsonValue }
      : {}),
    ...(input.chronicDiseases !== undefined
      ? { chronicDiseases: input.chronicDiseases as Prisma.InputJsonValue }
      : {}),
  }

  const updated = await prisma.patient.update({ where: { id: p.id }, data })

  return {
    id: updated.id,
    fullName: updated.fullName,
    dateOfBirth: updated.dateOfBirth,
    gender: updated.gender,
    bloodGroup: updated.bloodGroup,
    allergies: updated.allergies,
    chronicDiseases: updated.chronicDiseases,
  }
}

// ---------------------------------------------------------------- records

export async function getRecords(userId: string, query: ListQuery) {
  const p = await getPatientOrThrow(userId)
  const { skip, take, page, limit } = getPagination(query)

  const [total, records] = await Promise.all([
    prisma.medicalRecord.count({ where: { patientId: p.id } }),
    prisma.medicalRecord.findMany({
      where: { patientId: p.id },
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        prescriptions: true,
        doctor: { select: { fullName: true, specialization: true } },
      },
    }),
  ])

  const data = records.map((r) => ({
    id: r.id,
    diagnosis: r.diagnosis,
    content: safeDecrypt(r.contentEncrypted),
    symptoms: r.symptoms,
    followUpDate: r.followUpDate,
    createdAt: r.createdAt,
    doctor: r.doctor,
    prescriptions: r.prescriptions.map((x) => ({
      id: x.id,
      medications: x.medications,
      recommendedTests: x.recommendedTests,
      notes: x.notes,
      createdAt: x.createdAt,
    })),
  }))

  return { data, meta: { total, page, limit } }
}

export async function getRecordById(userId: string, recordId: string) {
  const p = await getPatientOrThrow(userId)

  const record = await prisma.medicalRecord.findFirst({
    where: { id: recordId, patientId: p.id },
    include: {
      prescriptions: true,
      aiSummaries: true,
      doctor: { select: { fullName: true, specialization: true } },
    },
  })
  if (!record) throw AppError.notFound('Record not found')

  return {
    id: record.id,
    diagnosis: record.diagnosis,
    content: safeDecrypt(record.contentEncrypted),
    symptoms: record.symptoms,
    followUpDate: record.followUpDate,
    createdAt: record.createdAt,
    doctor: record.doctor,
    prescriptions: record.prescriptions,
    aiSummaries: record.aiSummaries,
  }
}

// ---------------------------------------------------------------- lab reports

export async function getLabReports(userId: string, query: ListQuery) {
  const p = await getPatientOrThrow(userId)
  const { skip, take, page, limit } = getPagination(query)

  const [total, reports] = await Promise.all([
    prisma.labReport.count({ where: { patientId: p.id } }),
    prisma.labReport.findMany({
      where: { patientId: p.id },
      skip,
      take,
      orderBy: { uploadedAt: 'desc' },
      include: { lab: { select: { centerName: true } } },
    }),
  ])

  const data = reports.map((r) => ({
    id: r.id,
    testName: r.testName,
    fileUrl: `/api/patient/lab-reports/${r.id}/file`,
    lab: r.lab.centerName,
    isVerified: r.isVerified,
    uploadedAt: r.uploadedAt,
  }))

  return { data, meta: { total, page, limit } }
}

/** Decrypted PDF of one of the patient's own lab reports. */
export async function getLabReportFile(userId: string, reportId: string) {
  const p = await getPatientOrThrow(userId)

  const report = await prisma.labReport.findFirst({ where: { id: reportId, patientId: p.id } })
  if (!report) throw AppError.notFound('Lab report not found')

  return { pdf: await readReportFile(report.fileRefEncrypted), filename: report.testName }
}

// ---------------------------------------------------------------- audit ("who saw my data")

function actorDisplayName(actor: {
  email: string | null
  doctor: { fullName: string } | null
  lab: { centerName: string } | null
  admin: { fullName: string } | null
}): string {
  return actor.doctor?.fullName ?? actor.lab?.centerName ?? actor.admin?.fullName ?? actor.email ?? 'HealthNexus BD'
}

export async function getAudit(userId: string, query: ListQuery) {
  const p = await getPatientOrThrow(userId)
  const { skip, take, page, limit } = getPagination(query)

  const [total, logs] = await Promise.all([
    prisma.auditLog.count({ where: { patientId: p.id } }),
    prisma.auditLog.findMany({
      where: { patientId: p.id },
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        actor: {
          select: {
            email: true,
            role: true,
            doctor: { select: { fullName: true } },
            lab: { select: { centerName: true } },
            admin: { select: { fullName: true } },
          },
        },
      },
    }),
  ])

  const emergencies = await emergencySessionsFor(p.id, logs.map((l) => l.resource))
  const data = logs.map((log) => ({
    id: log.id,
    action: log.action,
    by: actorDisplayName(log.actor),
    role: log.actor.role,
    resource: log.resource,
    at: log.createdAt,
    // Set on the entry that opened emergency access, so the page can mark it and offer
    // "this was not right".
    emergency: emergencies.get(sessionIdOf(log.resource) ?? '') ?? null,
  }))

  return { data, meta: { total, page, limit } }
}

/** "break_glass:<id>" and "session:<id>" entries name the access session they opened. */
function sessionIdOf(resource: string | null): string | null {
  const match = resource?.match(/^(?:break_glass|session):([0-9a-f-]{36})$/)
  return match?.[1] ?? null
}

/** The emergency sessions (break-glass or via a nominee) among these audit entries. */
async function emergencySessionsFor(patientId: string, resources: Array<string | null>) {
  const ids = [...new Set(resources.map(sessionIdOf).filter((id): id is string => id !== null))]
  const sessions = ids.length
    ? await prisma.accessSession.findMany({
        where: { id: { in: ids }, patientId, kind: { in: ['emergency', 'nominee'] } },
        select: { id: true, kind: true, reason: true, patientFlaggedAt: true },
      })
    : []
  return new Map(
    sessions.map((s) => [s.id, { sessionId: s.id, kind: s.kind, reason: s.reason, flaggedAt: s.patientFlaggedAt }]),
  )
}

/**
 * The patient says an emergency access to their record was not right. Flagged sessions
 * go to the top of the admin's review list. Once per session.
 */
export async function flagEmergency(userId: string, sessionId: string, ip?: string | null) {
  const p = await getPatientOrThrow(userId)
  const session = await prisma.accessSession.findFirst({
    where: { id: sessionId, patientId: p.id, kind: { in: ['emergency', 'nominee'] } },
    select: { id: true, patientFlaggedAt: true },
  })
  if (!session) throw AppError.notFound('Emergency access not found')

  const flagged = await prisma.accessSession.updateMany({
    where: { id: session.id, patientFlaggedAt: null },
    data: { patientFlaggedAt: new Date() },
  })
  if (flagged.count === 0) throw AppError.conflict('You have already reported this access')

  await writeAudit({ actorUserId: userId, action: 'update', resource: `emergency_flagged:${session.id}`, ipAddress: ip ?? null })
  return { sessionId: session.id, flagged: true as const }
}

// ---------------------------------------------------------------- notifications (FR-21)

export async function getNotifications(userId: string, query: ListQuery) {
  const p = await getPatientOrThrow(userId)
  const { skip, take, page, limit } = getPagination(query)

  const [total, unreadCount, notifications] = await Promise.all([
    prisma.notification.count({ where: { patientId: p.id } }),
    prisma.notification.count({ where: { patientId: p.id, readAt: null } }),
    prisma.notification.findMany({
      where: { patientId: p.id },
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      select: { id: true, type: true, title: true, body: true, params: true, readAt: true, createdAt: true },
    }),
  ])

  return { data: { notifications, unreadCount }, meta: { total, page, limit } }
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const p = await getPatientOrThrow(userId)

  // Scoped to the patient, so another patient's id simply matches nothing.
  const { count } = await prisma.notification.updateMany({
    where: { id: notificationId, patientId: p.id, readAt: null },
    data: { readAt: new Date() },
  })
  if (count === 0) {
    const exists = await prisma.notification.findFirst({ where: { id: notificationId, patientId: p.id } })
    if (!exists) throw AppError.notFound('Notification not found')
  }
  return { id: notificationId, read: true }
}

export async function markAllNotificationsRead(userId: string) {
  const p = await getPatientOrThrow(userId)
  const { count } = await prisma.notification.updateMany({
    where: { patientId: p.id, readAt: null },
    data: { readAt: new Date() },
  })
  return { updated: count }
}
