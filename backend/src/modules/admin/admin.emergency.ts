import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/prisma.ts'
import { AppError } from '../../utils/AppError.ts'
import { getPagination } from '../../utils/pagination.ts'
import { writeAudit } from '../../utils/audit.ts'
import type { EmergencyQuery, EmergencyReviewInput } from './admin.schema.ts'

/**
 * Admin review of break-glass emergency access (v2 Phase 2). Every break-glass waits
 * here; the signals below point the admin at the ones that look wrong. A "misuse"
 * verdict suspends the doctor (and signs them out at once).
 */

const DAY_MS = 24 * 60 * 60_000
const DHAKA_OFFSET_MS = 6 * 60 * 60_000
/** How far back "the same patient again" and "often at night" look. */
const REPEAT_WINDOW_MS = 30 * DAY_MS
const NIGHT_WINDOW_MS = 7 * DAY_MS
/** Three or more night-time break-glass uses in a week is a pattern. */
const NIGHT_PATTERN_MIN = 3

/** Same rule as the user suspension: the doctor is signed out on their next request. */
const SUSPEND_AND_SIGN_OUT = { status: 'suspended', tokenVersion: { increment: 1 } } as const

function isNight(at: Date): boolean {
  const hour = new Date(at.getTime() + DHAKA_OFFSET_MS).getUTCHours()
  return hour < 6 // midnight to 6 am, Bangladesh time
}

interface Signals {
  overLimit: boolean
  flaggedByPatient: boolean
  /** The same doctor opened this patient's record by break-glass before, within 30 days. */
  repeatPatient: boolean
  /** A day on, the doctor recorded no visit for the patient: looked, but did not treat. */
  noFollowUp: boolean
  /** At night, and the doctor's third or more night-time break-glass in a week. */
  nightPattern: boolean
}

type Row = { id: string; doctorId: string; patientId: string; grantedAt: Date; overLimit: boolean; patientFlaggedAt: Date | null }

/** Work out the signals for a page of sessions with two queries, not one per row. */
async function signalsFor(rows: Row[], now = new Date()): Promise<Map<string, Signals>> {
  if (rows.length === 0) return new Map()
  const doctorIds = [...new Set(rows.map((r) => r.doctorId))]
  const earliest = new Date(Math.min(...rows.map((r) => r.grantedAt.getTime())) - REPEAT_WINDOW_MS)

  const [history, records] = await Promise.all([
    prisma.accessSession.findMany({
      where: { kind: 'emergency', doctorId: { in: doctorIds }, grantedAt: { gte: earliest } },
      select: { id: true, doctorId: true, patientId: true, grantedAt: true },
    }),
    prisma.medicalRecord.findMany({
      where: { doctorId: { in: doctorIds }, patientId: { in: rows.map((r) => r.patientId) }, createdAt: { gte: earliest } },
      select: { doctorId: true, patientId: true, createdAt: true },
    }),
  ])

  return new Map(
    rows.map((row) => {
      const at = row.grantedAt.getTime()
      const mine = history.filter((h) => h.doctorId === row.doctorId && h.id !== row.id)
      const repeatPatient = mine.some(
        (h) => h.patientId === row.patientId && h.grantedAt.getTime() < at && at - h.grantedAt.getTime() <= REPEAT_WINDOW_MS,
      )
      const dayPassed = now.getTime() - at >= DAY_MS
      const treated = records.some(
        (r) =>
          r.doctorId === row.doctorId &&
          r.patientId === row.patientId &&
          r.createdAt.getTime() >= at &&
          r.createdAt.getTime() - at <= DAY_MS,
      )
      const nightsThisWeek = mine.filter(
        (h) => isNight(h.grantedAt) && h.grantedAt.getTime() <= at && at - h.grantedAt.getTime() <= NIGHT_WINDOW_MS,
      ).length
      return [
        row.id,
        {
          overLimit: row.overLimit,
          flaggedByPatient: row.patientFlaggedAt !== null,
          repeatPatient,
          noFollowUp: dayPassed && !treated,
          nightPattern: isNight(row.grantedAt) && nightsThisWeek + 1 >= NIGHT_PATTERN_MIN,
        },
      ]
    }),
  )
}

export async function listEmergencyAccess(query: EmergencyQuery) {
  const { skip, take, page, limit } = getPagination(query)
  const where: Prisma.AccessSessionWhereInput = {
    kind: 'emergency',
    ...(query.status === 'pending' ? { reviewedAt: null } : query.status === 'reviewed' ? { reviewedAt: { not: null } } : {}),
  }

  const [total, rows] = await Promise.all([
    prisma.accessSession.count({ where }),
    prisma.accessSession.findMany({
      where,
      skip,
      take,
      orderBy: { grantedAt: 'desc' },
      include: {
        doctor: {
          select: { id: true, fullName: true, bmdcNumber: true, isEmergencyDept: true, user: { select: { id: true, status: true } } },
        },
        patient: { select: { uhid: true, fullName: true } },
      },
    }),
  ])

  const signals = await signalsFor(rows)
  const data = rows.map((s) => ({
    id: s.id,
    grantedAt: s.grantedAt,
    expiresAt: s.expiresAt,
    reason: s.reason,
    doctor: {
      id: s.doctor.id,
      userId: s.doctor.user.id,
      fullName: s.doctor.fullName,
      bmdcNumber: s.doctor.bmdcNumber,
      isEmergencyDept: s.doctor.isEmergencyDept,
      status: s.doctor.user.status,
    },
    patient: s.patient,
    patientFlaggedAt: s.patientFlaggedAt,
    review: s.reviewedAt ? { at: s.reviewedAt, outcome: s.reviewOutcome, note: s.reviewNote } : null,
    signals: signals.get(s.id)!,
  }))

  return { data, meta: { total, page, limit } }
}

/** Unreviewed break-glass, and how many of those need a look now (over the limit or reported). */
export async function emergencyCounts() {
  const pending = { kind: 'emergency', reviewedAt: null } as const
  const [awaiting, alerts] = await Promise.all([
    prisma.accessSession.count({ where: pending }),
    prisma.accessSession.count({ where: { ...pending, OR: [{ overLimit: true }, { patientFlaggedAt: { not: null } }] } }),
  ])
  return { awaitingReview: awaiting, alerts }
}

export async function reviewEmergencyAccess(adminUserId: string, sessionId: string, input: EmergencyReviewInput, ip?: string | null) {
  const session = await prisma.accessSession.findFirst({
    where: { id: sessionId, kind: 'emergency' },
    include: { doctor: { select: { user: { select: { id: true, status: true } } } } },
  })
  if (!session) throw AppError.notFound('Emergency access not found')

  const now = new Date()
  const doctorUser = session.doctor.user
  const suspend = input.outcome === 'misuse' && doctorUser.status !== 'suspended'
  await prisma.$transaction(async (tx) => {
    // Reviewed once: two admins at the same moment cannot both record a verdict.
    const done = await tx.accessSession.updateMany({
      where: { id: session.id, reviewedAt: null },
      data: { reviewedAt: now, reviewedBy: adminUserId, reviewOutcome: input.outcome, reviewNote: input.note ?? null },
    })
    if (done.count === 0) throw AppError.conflict('This access has already been reviewed')
    if (suspend) {
      await tx.user.update({ where: { id: doctorUser.id }, data: SUSPEND_AND_SIGN_OUT })
      // Every access the doctor still holds ends now (their sign-in is already void).
      await tx.accessSession.updateMany({ where: { doctorId: session.doctorId, status: 'active' }, data: { status: 'revoked' } })
    }
  })

  await writeAudit({
    actorUserId: adminUserId,
    action: 'update',
    patientId: session.patientId,
    resource: `emergency_reviewed:${session.id} (${input.outcome})`,
    ipAddress: ip ?? null,
  })
  if (suspend) {
    await writeAudit({ actorUserId: adminUserId, action: 'update', resource: `user_suspended:${doctorUser.id}`, ipAddress: ip ?? null })
  }
  return { id: session.id, outcome: input.outcome, doctorSuspended: suspend }
}

/** Mark a doctor as emergency department (a higher daily break-glass allowance), or not. */
export async function setEmergencyDept(adminUserId: string, doctorId: string, enabled: boolean, ip?: string | null) {
  const doctor = await prisma.doctor.findUnique({ where: { id: doctorId }, select: { id: true, isEmergencyDept: true } })
  if (!doctor) throw AppError.notFound('Doctor not found')
  if (doctor.isEmergencyDept !== enabled) {
    await prisma.doctor.update({ where: { id: doctorId }, data: { isEmergencyDept: enabled } })
    await writeAudit({
      actorUserId: adminUserId,
      action: 'update',
      resource: `doctor_emergency_dept:${doctorId} (${enabled ? 'on' : 'off'})`,
      ipAddress: ip ?? null,
    })
  }
  return { id: doctorId, isEmergencyDept: enabled }
}
