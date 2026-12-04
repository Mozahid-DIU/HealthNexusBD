import { prisma } from '../../config/prisma.ts'
import { env } from '../../config/env.ts'
import { AppError } from '../../utils/AppError.ts'
import { writeAudit } from '../../utils/audit.ts'
import { checkPhoneCode, sendPhoneCode, type CodeSent } from '../auth/phoneVerification.ts'
import type { AddNomineeInput } from './patient.schema.ts'

/**
 * Emergency nominees (v2 Phase 2): up to two people the patient trusts to consent for
 * them when they cannot (unconscious, in surgery). A nominee has no account and sees
 * nothing: in an emergency they get the access code by SMS and may pass it on to the
 * doctor. A nominee counts only after proving the phone is theirs with an SMS code,
 * so nobody can be named with someone else's number.
 */

export const MAX_NOMINEES = 2

async function patientOf(userId: string) {
  const patient = await prisma.patient.findUnique({
    where: { userId },
    select: { id: true, fullName: true, user: { select: { phone: true } } },
  })
  if (!patient) throw AppError.forbidden('Patient profile not found')
  return patient
}

async function nomineeOf(patientId: string, nomineeId: string) {
  const nominee = await prisma.nominee.findFirst({ where: { id: nomineeId, patientId } })
  if (!nominee) throw AppError.notFound('Nominee not found')
  return nominee
}

function publicNominee(n: { id: string; name: string; relation: string; phone: string; verifiedAt: Date | null; createdAt: Date }) {
  return { id: n.id, name: n.name, relation: n.relation, phone: n.phone, verifiedAt: n.verifiedAt, createdAt: n.createdAt }
}

/** The SMS a new nominee gets: who named them, and what agreeing means. */
function nomineeSms(patientName: string) {
  return (code: string) =>
    `HealthNexus BD: ${patientName} wants to add you as their emergency contact. ` +
    `If you agree, give them this code: ${code}. It expires in ${env.OTP_TTL_MINUTES} minutes.`
}

export async function listNominees(userId: string) {
  const patient = await patientOf(userId)
  const rows = await prisma.nominee.findMany({ where: { patientId: patient.id }, orderBy: { createdAt: 'asc' } })
  return rows.map(publicNominee)
}

/** Name a nominee and text them a code; they count once the patient enters it. */
export async function addNominee(userId: string, input: AddNomineeInput, ip?: string | null) {
  const patient = await patientOf(userId)
  if (input.phone === patient.user.phone) {
    throw AppError.badRequest('A nominee must have a different phone number from yours')
  }
  // Locked per patient, so two requests at once cannot both pass the limit.
  const nominee = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`nominees:${patient.id}`}))`
    const existing = await tx.nominee.findMany({ where: { patientId: patient.id }, select: { phone: true } })
    if (existing.some((n) => n.phone === input.phone)) throw AppError.conflict('This person is already one of your nominees')
    if (existing.length >= MAX_NOMINEES) {
      throw AppError.conflict(`You can have at most ${MAX_NOMINEES} nominees. Remove one first.`)
    }
    return tx.nominee.create({
      data: { patientId: patient.id, name: input.name, relation: input.relation, phone: input.phone },
    })
  })

  let sent: CodeSent
  try {
    sent = await sendPhoneCode(input.phone, { forOwnAccount: false, sms: nomineeSms(patient.fullName) })
  } catch (err) {
    // No code went out (too soon, or the SMS failed): nobody is left half-added.
    await prisma.nominee.delete({ where: { id: nominee.id } })
    throw err
  }
  await writeAudit({ actorUserId: userId, action: 'update', resource: `nominee_added:${nominee.id}`, ipAddress: ip ?? null })
  return { nominee: publicNominee(nominee), ...sentInfo(sent) }
}

/** A new code for a nominee who has not confirmed yet. */
export async function resendNomineeCode(userId: string, nomineeId: string) {
  const patient = await patientOf(userId)
  const nominee = await nomineeOf(patient.id, nomineeId)
  if (nominee.verifiedAt) throw AppError.conflict('This nominee is already confirmed')
  return sentInfo(await sendPhoneCode(nominee.phone, { forOwnAccount: false, sms: nomineeSms(patient.fullName) }))
}

export async function verifyNominee(userId: string, nomineeId: string, code: string, ip?: string | null) {
  const patient = await patientOf(userId)
  const nominee = await nomineeOf(patient.id, nomineeId)
  if (nominee.verifiedAt) throw AppError.conflict('This nominee is already confirmed')

  await checkPhoneCode(nominee.phone, code)
  const updated = await prisma.nominee.update({ where: { id: nominee.id }, data: { verifiedAt: new Date() } })
  await writeAudit({ actorUserId: userId, action: 'update', resource: `nominee_verified:${nominee.id}`, ipAddress: ip ?? null })
  return publicNominee(updated)
}

export async function removeNominee(userId: string, nomineeId: string, ip?: string | null) {
  const patient = await patientOf(userId)
  const nominee = await nomineeOf(patient.id, nomineeId)
  await prisma.nominee.delete({ where: { id: nominee.id } })
  await writeAudit({ actorUserId: userId, action: 'update', resource: `nominee_removed:${nominee.id}`, ipAddress: ip ?? null })
  return { id: nominee.id, removed: true as const }
}

function sentInfo(sent: CodeSent) {
  return { expiresInMinutes: sent.expiresInMinutes, ...(sent.devOtp ? { devOtp: sent.devOtp } : {}) }
}
