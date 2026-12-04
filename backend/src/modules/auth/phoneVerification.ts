import crypto from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/prisma.ts'
import { env } from '../../config/env.ts'
import { generateOtpCode, hashOtp, verifyOtp } from '../../utils/otp.ts'
import { AppError } from '../../utils/AppError.ts'
import { writeAudit } from '../../utils/audit.ts'
import { logger } from '../../utils/logger.ts'
import { maskPhone, sendSms, smsIsSimulated, SmsError } from '../../services/sms.ts'
import { isDemoNumber } from '../../config/demoNumbers.ts'

/**
 * Proving a phone number belongs to the person (v2 Phase 1).
 *
 * A 6-digit code goes to the number by SMS. Registration: once the code is verified the
 * person gets a single-use token, which /auth/register consumes together with that same
 * number. Signed-in accounts made before v2: the code marks their number as verified.
 * Only hashes of the code and the token are stored.
 */

/** Each code is an SMS: one a minute and five an hour per number at most. */
const RESEND_COOLDOWN_MS = 60_000
const MAX_PER_HOUR = 5
/** Time to finish the registration form after verifying the number. */
export const REGISTRATION_TOKEN_TTL_MINUTES = 30

const INVALID_CODE = 'Invalid or expired code. Check it, or request a new one.'
const TOO_SOON = 'A code was just sent to this number. Please wait a minute before asking again.'
const TOO_MANY_TODAY = 'Too many codes were sent to this number. Please try again in an hour.'

export interface CodeSent {
  expiresInMinutes: number
  /** Only when no real SMS went out (demo mode or a seeded demo number). */
  devOtp?: string
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function verificationSms(code: string): string {
  return (
    `HealthNexus BD: Your phone verification code is ${code}. ` +
    `It expires in ${env.OTP_TTL_MINUTES} minutes. Never share it with anyone.`
  )
}

/**
 * Store a fresh code for this number, unless one went out under a minute ago or five
 * in the last hour. Locked per number, so parallel requests cannot all pass the check.
 */
async function storeCode(phone: string, codeHash: string): Promise<string> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`phone-verification:${phone}`}))`
    const recent = await tx.phoneVerification.findMany({
      where: { phone, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } },
      select: { createdAt: true },
      orderBy: { createdAt: 'desc' },
    })
    const last = recent[0]?.createdAt.getTime()
    if (last !== undefined && Date.now() - last < RESEND_COOLDOWN_MS) throw AppError.tooMany(TOO_SOON)
    if (recent.length >= MAX_PER_HOUR) throw AppError.tooMany(TOO_MANY_TODAY)

    // Only the newest code works: retire any earlier one that was not used.
    await tx.phoneVerification.updateMany({ where: { phone, usedAt: null, verifiedAt: null }, data: { usedAt: new Date() } })
    const row = await tx.phoneVerification.create({
      data: { phone, codeHash, expiresAt: new Date(Date.now() + env.OTP_TTL_MINUTES * 60_000), createdAt: new Date() },
    })
    return row.id
  })
}

/**
 * Whether the code may be put in the response because no SMS really went out. Fails
 * closed like the consent code: in production only a seeded demo number qualifies, and
 * only for its own signed-in account. Registration never shows it in production, or
 * anyone could claim a number they do not hold.
 */
function mayShowCode(phone: string, forOwnAccount: boolean): boolean {
  if (!smsIsSimulated(phone)) return false
  if (env.NODE_ENV !== 'production') return true
  return forOwnAccount && isDemoNumber(phone)
}

export interface SendCodeOptions {
  /** The signed-in owner of the number is asking (see mayShowCode). */
  forOwnAccount: boolean
  /** The SMS text for a code; defaults to the plain verification message. */
  sms?: (code: string) => string
}

/**
 * Text a new code to `phone`. Throws 429 when asked too often, 503 when the SMS fails.
 * Also used to verify a patient's emergency nominee (patient/nominee.service.ts).
 */
export async function sendPhoneCode(phone: string, options: SendCodeOptions): Promise<CodeSent> {
  const code = generateOtpCode()
  const id = await storeCode(phone, await hashOtp(code))

  try {
    await sendSms(phone, (options.sms ?? verificationSms)(code), 'phone verification')
  } catch (err) {
    if (!(err instanceof SmsError)) throw err
    // Removed, not retired: a code that never arrived must not count toward the limits.
    await prisma.phoneVerification.delete({ where: { id } })
    logger.warn({ phone: maskPhone(phone) }, 'Phone verification code could not be sent')
    throw AppError.unavailable('The code could not be sent by SMS. Please try again in a minute.', 'SMS_UNAVAILABLE')
  }

  return {
    expiresInMinutes: env.OTP_TTL_MINUTES,
    ...(mayShowCode(phone, options.forOwnAccount) ? { devOtp: code } : {}),
  }
}

/**
 * Check a code for `phone` and mark it verified. Every guess uses up an attempt first,
 * atomically, so parallel guesses cannot exceed OTP_MAX_ATTEMPTS. Returns the row id.
 */
export async function checkPhoneCode(phone: string, code: string): Promise<string> {
  const row = await prisma.phoneVerification.findFirst({
    where: { phone, usedAt: null, verifiedAt: null },
    orderBy: { createdAt: 'desc' },
  })
  if (!row || row.expiresAt.getTime() < Date.now()) throw AppError.badRequest(INVALID_CODE)

  const claimed = await prisma.phoneVerification.updateMany({
    where: { id: row.id, usedAt: null, verifiedAt: null, attempts: { lt: env.OTP_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  })
  if (claimed.count === 0) {
    throw AppError.tooMany('Too many incorrect attempts. Please request a new code.', 'OTP_LOCKED')
  }
  if (!(await verifyOtp(code, row.codeHash))) throw AppError.badRequest(INVALID_CODE)

  // A code works once, even if two requests use it at the same moment.
  const verified = await prisma.phoneVerification.updateMany({
    where: { id: row.id, usedAt: null, verifiedAt: null },
    data: { verifiedAt: new Date() },
  })
  if (verified.count === 0) throw AppError.badRequest(INVALID_CODE)
  return row.id
}

// ---------------------------------------------------------------- registration

/** Step 1 of registration: a code for a number that no account uses yet. */
export async function startRegistration(phone: string): Promise<CodeSent> {
  const taken = await prisma.user.findUnique({ where: { phone }, select: { id: true } })
  if (taken) throw AppError.conflict('An account with this phone number already exists')
  return sendPhoneCode(phone, { forOwnAccount: false })
}

/** Step 2: the right code returns the token that step 3 (/auth/register) needs. */
export async function confirmRegistration(phone: string, code: string) {
  const id = await checkPhoneCode(phone, code)
  const token = crypto.randomBytes(32).toString('base64url')
  await prisma.phoneVerification.update({ where: { id }, data: { tokenHash: sha256(token) } })
  return { phoneToken: token, expiresInMinutes: REGISTRATION_TOKEN_TTL_MINUTES }
}

/**
 * Use up a registration token for `phone`, inside the registration transaction: if the
 * account cannot be created, the token stays usable.
 */
export async function consumeRegistrationToken(tx: Prisma.TransactionClient, phone: string, token: string) {
  const used = await tx.phoneVerification.updateMany({
    where: {
      tokenHash: sha256(token),
      phone,
      usedAt: null,
      verifiedAt: { gte: new Date(Date.now() - REGISTRATION_TOKEN_TTL_MINUTES * 60_000) },
    },
    data: { usedAt: new Date() },
  })
  if (used.count !== 1) {
    throw AppError.badRequest(
      'Your phone number is not verified, or the verification has expired. Please verify it again.',
      'PHONE_NOT_VERIFIED',
    )
  }
}

// ---------------------------------------------------------------- signed-in accounts

async function accountPhone(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { phone: true, phoneVerifiedAt: true } })
  if (!user) throw AppError.notFound('User not found')
  if (user.phoneVerifiedAt) throw AppError.conflict('Your phone number is already verified')
  return user.phone
}

/** An account made before v2 asks for a code to confirm its number. */
export async function sendAccountCode(userId: string): Promise<CodeSent> {
  return sendPhoneCode(await accountPhone(userId), { forOwnAccount: true })
}

export async function verifyAccountPhone(userId: string, code: string, ipAddress?: string | null) {
  const phone = await accountPhone(userId)
  const id = await checkPhoneCode(phone, code)
  const now = new Date()
  await prisma.$transaction([
    prisma.phoneVerification.update({ where: { id }, data: { usedAt: now } }),
    prisma.user.update({ where: { id: userId }, data: { phoneVerifiedAt: now } }),
  ])
  await writeAudit({ actorUserId: userId, action: 'update', resource: `phone_verified:${userId}`, ipAddress: ipAddress ?? null })
  return { phoneVerifiedAt: now }
}
