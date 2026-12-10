import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/prisma.ts'

/**
 * Admin actions are audited as "<event>:<uuid>[ (detail)]". These helpers turn the
 * uuid back into the person or centre it names, so the log reads "Approved a doctor
 * → Dr. Ritu Barua" instead of an id nobody can recognise.
 */
type TargetKind = 'doctor' | 'lab' | 'user'

/** Event prefixes whose id is the account the admin acted on. */
const TARGET_KIND: Record<string, TargetKind> = {
  doctor_approved: 'doctor',
  doctor_rejected: 'doctor',
  doctor_emergency_dept: 'doctor',
  lab_approved: 'lab',
  lab_rejected: 'lab',
  user_suspended: 'user',
  user_reactivated: 'user',
}

const RESOURCE = /^([a-z_]+):([0-9a-f-]{36})\b/i
/** Rejections store the admin's reason in brackets at the end. */
const REASON = /\((.+)\)$/

function parseTarget(resource: string | null): { kind: TargetKind; id: string } | null {
  const match = resource?.match(RESOURCE)
  const kind = match ? TARGET_KIND[match[1]!] : undefined
  return match && kind ? { kind, id: match[2]! } : null
}

interface UserNames {
  email: string | null
  phone: string
  patient: { fullName: string } | null
  doctor: { fullName: string } | null
  lab: { centerName: string } | null
  admin: { fullName: string } | null
}

function userName(u: UserNames): string {
  return u.patient?.fullName ?? u.doctor?.fullName ?? u.lab?.centerName ?? u.admin?.fullName ?? u.email ?? u.phone
}

/** Adds `targetName` (who the admin acted on) to each audit row; null when it names no one. */
export async function withTargetNames<T extends { resource: string | null }>(
  rows: T[],
): Promise<(T & { targetName: string | null })[]> {
  const targets = rows.map((r) => parseTarget(r.resource))
  const ids = (kind: TargetKind) => [...new Set(targets.filter((t) => t?.kind === kind).map((t) => t!.id))]
  const doctorIds = ids('doctor')
  const labIds = ids('lab')
  const userIds = ids('user')

  const [doctors, labs, users] = await Promise.all([
    doctorIds.length ? prisma.doctor.findMany({ where: { id: { in: doctorIds } }, select: { id: true, fullName: true } }) : [],
    labIds.length ? prisma.diagnosticLab.findMany({ where: { id: { in: labIds } }, select: { id: true, centerName: true } }) : [],
    userIds.length
      ? prisma.user.findMany({
          where: { id: { in: userIds } },
          select: {
            id: true,
            email: true,
            phone: true,
            patient: { select: { fullName: true } },
            doctor: { select: { fullName: true } },
            lab: { select: { centerName: true } },
            admin: { select: { fullName: true } },
          },
        })
      : [],
  ])

  const names: Record<TargetKind, Map<string, string>> = {
    doctor: new Map(doctors.map((d) => [d.id, d.fullName])),
    lab: new Map(labs.map((l) => [l.id, l.centerName])),
    user: new Map(users.map((u) => [u.id, userName(u)])),
  }
  return rows.map((row, i) => {
    const target = targets[i]
    return { ...row, targetName: target ? (names[target.kind].get(target.id) ?? null) : null }
  })
}

/** How many matching accounts a name search looks for among audit targets. */
const TARGET_SEARCH_LIMIT = 25

/**
 * Audit-log conditions matching entries whose target is one of the accounts found by
 * `userSearch` (by name, email, phone, …). An account is named by its user id, or by
 * its doctor or lab id.
 */
export async function targetSearch(userSearch: Prisma.UserWhereInput[]): Promise<Prisma.AuditLogWhereInput[]> {
  const users = await prisma.user.findMany({
    where: { OR: userSearch },
    // Newest accounts first, so a short query is at least deterministic.
    orderBy: { createdAt: 'desc' },
    take: TARGET_SEARCH_LIMIT,
    select: { id: true, doctor: { select: { id: true } }, lab: { select: { id: true } } },
  })
  const ids = users.flatMap((u) => [u.id, u.doctor?.id, u.lab?.id].filter((id): id is string => Boolean(id)))
  return ids.map((id) => ({ resource: { contains: id } }))
}

export interface Rejection {
  at: Date
  reason: string | null
}

/**
 * The reason a doctor or lab in the "Rejected or suspended" queue was turned down:
 * their latest rejection, unless the account was suspended again after it (then the
 * rejection is no longer why it is off).
 */
export async function latestRejections(
  kind: 'doctor' | 'lab',
  rows: { id: string; account: { id: string; status: string } }[],
): Promise<Map<string, Rejection>> {
  const off = rows.filter((r) => r.account.status === 'suspended')
  if (off.length === 0) return new Map()

  const rejected = (id: string) => `${kind}_rejected:${id}`
  const suspended = (userId: string) => `user_suspended:${userId}`
  const entries = await prisma.auditLog.findMany({
    where: {
      action: 'update',
      OR: off.flatMap((r) => [{ resource: { startsWith: rejected(r.id) } }, { resource: suspended(r.account.id) }]),
    },
    orderBy: { createdAt: 'desc' },
    select: { resource: true, createdAt: true },
  })

  const result = new Map<string, Rejection>()
  for (const r of off) {
    const latest = entries.find((e) => e.resource?.startsWith(rejected(r.id)) || e.resource === suspended(r.account.id))
    if (latest?.resource?.startsWith(rejected(r.id))) {
      result.set(r.id, { at: latest.createdAt, reason: latest.resource.match(REASON)?.[1] ?? null })
    }
  }
  return result
}
