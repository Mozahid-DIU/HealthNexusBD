import { prisma } from '../../config/prisma.ts'
import { env } from '../../config/env.ts'
import { isDemoNumber } from '../../config/demoNumbers.ts'
import { AppError } from '../../utils/AppError.ts'
import { generateOtpCode, hashOtp } from '../../utils/otp.ts'
import { writeAudit } from '../../utils/audit.ts'
import { logger } from '../../utils/logger.ts'
import { sendSms, smsIsSimulated } from '../../services/sms.ts'
import { notifyEmergencyAccess } from '../../services/notifications.ts'
import type { BreakGlassInput, EmergencyRequestInput } from './consent.schema.ts'

/**
 * Emergency access (v2 Phase 2), for a patient who cannot share the consent code.
 *
 *   a) Nominee: the code goes to the patient's verified nominees; one of them passes it
 *      to the doctor, who enters it at /consent/verify like any code. A normal session.
 *   b) Break-glass: no code. A 30-minute, read-only session opens at once.
 *
 * Nothing here ever blocks a doctor in an emergency. Instead every use is visible: the
 * patient and nominees are told at once (SMS + in-app), the audit log marks it, and each
 * break-glass waits for an admin's review. Beyond a daily allowance the doctor must
 * explain in more detail and the admin dashboard flags it straight away.
 */

/** Break-glass uses per Dhaka day before the extra checks start. */
export const DAILY_ALLOWANCE = { regular: 2, emergencyDept: 10 } as const
/** Beyond the allowance the reason must say this much. */
export const DETAILED_REASON_MIN = 60

const DHAKA_OFFSET_MS = 6 * 60 * 60_000
const REQUEST_COOLDOWN_MS = 60_000
const HOUR_MS = 60 * 60_000
/**
 * Nominee codes are texts to people other than the patient: per doctor at most this
 * many an hour (no mass texting), and per patient at most this many (no guessing a
 * code by asking again and again). Break-glass is never limited.
 */
export const NOMINEE_REQUESTS_PER_HOUR = { perDoctor: 10, perPatient: 3 } as const

/** Midnight in Dhaka today, as an instant. */
export function startOfDhakaDay(now = new Date()): Date {
  const dhaka = new Date(now.getTime() + DHAKA_OFFSET_MS)
  return new Date(Date.UTC(dhaka.getUTCFullYear(), dhaka.getUTCMonth(), dhaka.getUTCDate()) - DHAKA_OFFSET_MS)
}

async function activeDoctor(userId: string) {
  const doctor = await prisma.doctor.findUnique({ where: { userId }, include: { user: { select: { status: true } } } })
  if (!doctor) throw AppError.forbidden('Doctor profile not found')
  if (doctor.user.status !== 'active') {
    throw AppError.forbidden('Your doctor account is pending verification', 'ACCOUNT_PENDING')
  }
  return doctor
}

async function patientByUhid(uhid: string) {
  const patient = await prisma.patient.findUnique({
    where: { uhid },
    select: {
      id: true,
      uhid: true,
      fullName: true,
      user: { select: { phone: true } },
      nominees: { where: { verifiedAt: { not: null } }, select: { phone: true, name: true } },
    },
  })
  if (!patient) throw AppError.notFound('No patient found with this UHID')
  return patient
}

/**
 * Refuse when access is already open. For a nominee code, read-only emergency access does
 * not count: the code is how a doctor in break-glass gets to write.
 */
async function assertNoLiveAccess(doctorId: string, patientId: string, ignoreEmergency: boolean) {
  const live = await prisma.accessSession.findFirst({
    where: {
      doctorId,
      patientId,
      status: 'active',
      expiresAt: { gt: new Date() },
      ...(ignoreEmergency ? { kind: { not: 'emergency' as const } } : {}),
    },
    select: { id: true },
  })
  if (live) throw AppError.conflict('You already have active access to this patient')
}

/** Send every text; one failure never stops the others (or the emergency). */
async function sendAll(messages: Array<{ phone: string; text: string }>, purpose: string): Promise<number> {
  const results = await Promise.allSettled(messages.map((m) => sendSms(m.phone, m.text, purpose)))
  results.forEach((r) => {
    if (r.status === 'rejected') logger.warn({ err: r.reason, purpose }, 'Emergency SMS not sent')
  })
  return results.filter((r) => r.status === 'fulfilled').length
}

// ---------------------------------------------------------------- a) nominee code

export async function requestViaNominee(userId: string, input: EmergencyRequestInput, ip?: string | null) {
  const doctor = await activeDoctor(userId)
  const patient = await patientByUhid(input.uhid)
  await assertNoLiveAccess(doctor.id, patient.id, true)
  if (patient.nominees.length === 0) {
    throw AppError.conflict('This patient has no confirmed nominee. Use break-glass instead.', 'NO_NOMINEE')
  }

  const recent = await prisma.otpToken.findFirst({
    where: { doctorId: doctor.id, patientId: patient.id, createdAt: { gte: new Date(Date.now() - REQUEST_COOLDOWN_MS) } },
    select: { id: true },
  })
  if (recent) throw AppError.tooMany('A code was just sent. Please wait a minute before asking again.')
  const hourAgo = new Date(Date.now() - HOUR_MS)
  const [byDoctor, forPatient] = await Promise.all([
    prisma.otpToken.count({ where: { doctorId: doctor.id, sentTo: 'nominee', createdAt: { gte: hourAgo } } }),
    prisma.otpToken.count({ where: { doctorId: doctor.id, patientId: patient.id, sentTo: 'nominee', createdAt: { gte: hourAgo } } }),
  ])
  if (byDoctor >= NOMINEE_REQUESTS_PER_HOUR.perDoctor || forPatient >= NOMINEE_REQUESTS_PER_HOUR.perPatient) {
    throw AppError.tooMany('Too many emergency codes were requested. Use break-glass if the patient needs care now.')
  }

  const code = generateOtpCode()
  const codeHash = await hashOtp(code)
  const token = await prisma.$transaction(async (tx) => {
    await tx.otpToken.updateMany({
      where: { patientId: patient.id, doctorId: doctor.id, isUsed: false },
      data: { isUsed: true },
    })
    return tx.otpToken.create({
      data: {
        patientId: patient.id,
        doctorId: doctor.id,
        codeHash,
        reason: input.reason,
        sentTo: 'nominee',
        expiresAt: new Date(Date.now() + env.OTP_TTL_MINUTES * 60_000),
      },
    })
  })

  const text =
    `HealthNexus BD EMERGENCY: ${doctor.fullName} needs to see ${patient.fullName}'s health record. ` +
    `Reason: ${input.reason.slice(0, 90)}. If you agree, give the doctor this code: ${code}. ` +
    `It expires in ${env.OTP_TTL_MINUTES} minutes.`
  const delivered = await sendAll(
    patient.nominees.map((n) => ({ phone: n.phone, text })),
    'emergency nominee code',
  )
  if (delivered === 0) {
    await prisma.otpToken.update({ where: { id: token.id }, data: { isUsed: true } })
    throw AppError.unavailable("The code could not be sent to the patient's nominees. Use break-glass instead.", 'SMS_UNAVAILABLE')
  }

  await notifyEmergencyAccess({ patientId: patient.id, doctorName: doctor.fullName, reason: input.reason, kind: 'nominee_request' })
  await writeAudit({
    actorUserId: userId,
    action: 'emergency',
    patientId: patient.id,
    resource: `nominee_request:${token.id}`,
    ipAddress: ip ?? null,
  })

  // As with consent codes: shown only when no SMS really went out, and in production
  // only if every nominee is a seeded demo number (never a real person's phone).
  const simulated = patient.nominees.every((n) => smsIsSimulated(n.phone))
  const showCode = simulated && (env.NODE_ENV !== 'production' || patient.nominees.every((n) => isDemoNumber(n.phone)))
  return {
    requestId: token.id,
    patient: { uhid: patient.uhid, fullName: patient.fullName },
    expiresAt: token.expiresAt,
    nominees: patient.nominees.map((n) => n.name),
    ...(showCode ? { devOtp: code } : {}),
  }
}

// ---------------------------------------------------------------- b) break-glass

export async function breakGlass(userId: string, input: BreakGlassInput, ip?: string | null) {
  const doctor = await activeDoctor(userId)
  const patient = await patientByUhid(input.uhid)
  await assertNoLiveAccess(doctor.id, patient.id, false)

  const allowance = doctor.isEmergencyDept ? DAILY_ALLOWANCE.emergencyDept : DAILY_ALLOWANCE.regular
  // Counted, opened and audited together, locked per doctor: parallel requests cannot
  // slip past the allowance, and no session ever exists without its audit entry.
  const { session, usedToday, overLimit } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`break-glass:${doctor.id}`}))`
    const used = await tx.accessSession.count({
      where: { doctorId: doctor.id, kind: 'emergency', grantedAt: { gte: startOfDhakaDay() } },
    })
    const over = used >= allowance
    // Never refused: past the allowance the doctor only has to explain in more detail.
    if (over && input.reason.length < DETAILED_REASON_MIN) {
      throw AppError.badRequest(
        `You have used emergency access ${used} times today. Describe the emergency in at least ${DETAILED_REASON_MIN} characters to continue.`,
        'DETAILED_REASON_REQUIRED',
      )
    }
    const created = await tx.accessSession.create({
      data: {
        patientId: patient.id,
        doctorId: doctor.id,
        kind: 'emergency',
        reason: input.reason,
        overLimit: over,
        expiresAt: new Date(Date.now() + env.SESSION_TTL_MINUTES * 60_000),
      },
    })
    await tx.auditLog.create({
      data: {
        actorUserId: userId,
        action: 'emergency',
        patientId: patient.id,
        resource: `break_glass:${created.id}`,
        ipAddress: ip ?? null,
      },
    })
    return { session: created, usedToday: used, overLimit: over }
  })

  await notifyEmergencyAccess({ patientId: patient.id, doctorName: doctor.fullName, reason: input.reason, kind: 'break_glass' })
  await tellPatientAndNominees(patient, doctor.fullName, input.reason)
  if (overLimit) logger.warn({ doctorId: doctor.id, usedToday, allowance }, 'Break-glass beyond the daily allowance')

  return {
    sessionId: session.id,
    patient: { uhid: patient.uhid, fullName: patient.fullName },
    grantedAt: session.grantedAt,
    expiresAt: session.expiresAt,
    readOnly: true as const,
    overLimit,
    usedToday: usedToday + 1,
    allowance,
  }
}

/** The patient hears at once, with the reason; nominees hear that it happened. */
async function tellPatientAndNominees(
  patient: { fullName: string; user: { phone: string }; nominees: Array<{ phone: string }> },
  doctorName: string,
  reason: string,
) {
  const toPatient =
    `HealthNexus BD: ${doctorName} opened your health record in an emergency (read-only, 30 minutes). ` +
    `Reason: ${reason.slice(0, 90)}. If this was not right, report it in the app.`
  const toNominee =
    `HealthNexus BD: ${doctorName} opened ${patient.fullName}'s health record in an emergency. ` +
    `If this is unexpected, please tell ${patient.fullName}.`
  await sendAll(
    [{ phone: patient.user.phone, text: toPatient }, ...patient.nominees.map((n) => ({ phone: n.phone, text: toNominee }))],
    'emergency notice',
  )
}

/**
 * Opened through a nominee's code: the patient is told by SMS as well as in the app.
 * Never throws: the access is already open, and a failed notice must not hide that.
 */
export async function tellPatientOfNomineeAccess(patientId: string, doctorName: string, reason: string | null) {
  try {
    await textPatientAboutNomineeAccess(patientId, doctorName, reason)
  } catch (err) {
    logger.error({ err, patientId }, 'Could not tell the patient about nominee access')
  }
}

async function textPatientAboutNomineeAccess(patientId: string, doctorName: string, reason: string | null) {
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { user: { select: { phone: true } } } })
  if (!patient) return
  await sendAll(
    [
      {
        phone: patient.user.phone,
        text:
          `HealthNexus BD: ${doctorName} can see your health record for 30 minutes, with a code your nominee gave in an emergency.` +
          (reason ? ` Reason: ${reason.slice(0, 90)}.` : '') +
          ' You can end this access in the app.',
      },
    ],
    'emergency notice',
  )
}
