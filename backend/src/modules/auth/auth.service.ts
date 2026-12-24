import { Prisma, type User } from '@prisma/client'
import { prisma } from '../../config/prisma.ts'
import { env } from '../../config/env.ts'
import { hashPassword, needsRehash, verifyPassword } from '../../utils/password.ts'
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../../utils/jwt.ts'
import { generateUhid } from '../../utils/uhid.ts'
import { generateOtpCode, hashOtp, verifyOtp } from '../../utils/otp.ts'
import { writeAudit } from '../../utils/audit.ts'
import { AppError } from '../../utils/AppError.ts'
import { isEmailConfigured, sendPasswordResetOtp } from '../../services/email.ts'
import { sendSms, smsIsSimulated } from '../../services/sms.ts'
import { logger } from '../../utils/logger.ts'
import { parseAccountIdentifier, type AccountLookup } from '../../utils/identifier.ts'
import { protectNid } from '../../utils/nid.ts'
import { consumeRegistrationToken } from './phoneVerification.ts'
import { resetBudget } from './resetBudget.ts'
import type {
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from './auth.schema.ts'

const GENERIC_RESET_MESSAGE = 'If an account exists, a reset code has been sent.'

/** Reset codes cost an SMS each: one a minute and five an hour per account at most. */
const RESET_RESEND_COOLDOWN_MS = 60_000
const RESET_MAX_PER_HOUR = 5
/** Email can take minutes to arrive (and may land in Spam), so its code lasts longer than an SMS one. */
export const EMAIL_RESET_TTL_MINUTES = 10
/**
 * Asking again does not cancel the earlier codes: a slow email that arrives after the
 * second request still works. The newest few unexpired codes are all accepted.
 */
const RESET_CODES_ACCEPTED = 3
const RESET_LIMIT_MESSAGE =
  'You have asked for 5 codes in the last hour. Use the latest code you received, or try again later.'
/** One answer for every way a reset code can be wrong, so it never reveals an account. */
const INVALID_RESET_CODE = 'Invalid or expired code. Check it, or request a new one.'
/**
 * Forgot-password answers take at least this long whether or not the account exists,
 * so response time can't reveal it either (the code itself is sent in the background).
 */
const RESET_MIN_RESPONSE_MS = 700

/** The account an email or mobile number refers to (null when it is neither). */
function findAccount(lookup: AccountLookup | null) {
  if (!lookup) return null
  return prisma.user.findFirst({ where: 'email' in lookup ? { email: lookup.email } : { phone: lookup.phone } })
}

function minutesFromNow(mins: number): Date {
  return new Date(Date.now() + mins * 60_000)
}

/** Build the auth token pair for a user. */
function issueTokens(user: Pick<User, 'id' | 'role' | 'tokenVersion'>) {
  return {
    accessToken: signAccessToken({ sub: user.id, role: user.role, ver: user.tokenVersion }),
    refreshToken: signRefreshToken({ sub: user.id, ver: user.tokenVersion }),
  }
}

/** Shape a user + their role profile into a safe public object (no password hash). */
export async function getProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    // The NID columns hold ciphertext and a hash: never read them into a response.
    include: { patient: { omit: { nidEncrypted: true, nidHash: true } }, doctor: true, lab: true, admin: true },
    omit: { passwordHash: true },
  })
  if (!user) throw AppError.notFound('User not found')
  return user
}

export async function register(input: RegisterInput) {
  const { role, password } = input
  const passwordHash = await hashPassword(password)
  // Picked before the transaction: its lookups use their own connection, so running
  // them inside would only burn the transaction's time budget.
  const uhid = role === 'patient' ? await generateUhid() : null

  const user = await prisma
    .$transaction(async (tx) =>
      input.role === 'patient'
        ? createPatient(tx, input, passwordHash, uhid)
        : createProfessional(tx, input, passwordHash),
    )
    .catch((err: unknown) => {
      // Name the field in words, not the database column ("nid_hash").
      if (isUniqueViolation(err, 'nid_hash')) throw AppError.conflict('An account with this NID already exists')
      throw err
    })

  const tokens = issueTokens(user)
  const profile = await getProfile(user.id)
  return { user: profile, ...tokens }
}

function isUniqueViolation(err: unknown, column: string): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') return false
  const target = err.meta?.target
  return Array.isArray(target) ? target.includes(column) : String(target ?? '').includes(column)
}

type PatientInput = Extract<RegisterInput, { role: 'patient' }>
type ProfessionalInput = Exclude<RegisterInput, { role: 'patient' }>

async function createPatient(
  tx: Prisma.TransactionClient,
  input: PatientInput,
  passwordHash: string,
  uhid: string | null,
) {
  if (!uhid) throw new Error('UHID was not generated')
  // The number was proved by SMS (/auth/register/phone). Used up only if the account
  // is created: a failure below rolls this back too.
  await consumeRegistrationToken(tx, input.phone, input.phoneToken)
  return tx.user.create({
    data: {
      email: input.email ?? null,
      phone: input.phone,
      phoneVerifiedAt: new Date(),
      passwordHash,
      role: 'patient',
      status: 'active', // patients are active immediately
      patient: {
        create: {
          uhid,
          ...(input.nid ? protectNid(input.nid) : {}),
          fullName: input.fullName,
          dateOfBirth: input.dateOfBirth ?? null,
          gender: input.gender ?? null,
          bloodGroup: input.bloodGroup ?? null,
        },
      },
    },
  })
}

/** Doctors and labs: the licence number must be in the (mock) official registry and unclaimed. */
async function createProfessional(tx: Prisma.TransactionClient, input: ProfessionalInput, passwordHash: string) {
  const { email, phone } = input

  if (input.role === 'doctor') {
    // Verify the BMDC number against the mock council registry.
    const entry = await tx.doctorRegistry.findUnique({
      where: { bmdcNumber: input.bmdcNumber },
    })
    if (!entry) {
      throw AppError.badRequest('This BMDC number is not in the medical council registry')
    }
    if (entry.isClaimed) {
      throw AppError.conflict('This BMDC number is already registered')
    }

    const created = await tx.user.create({
      data: {
        email,
        phone,
        passwordHash,
        role: 'doctor',
        status: 'pending', // awaits admin/BMDC verification
        doctor: {
          create: {
            bmdcNumber: entry.bmdcNumber,
            fullName: entry.fullName, // trusted from the BMDC registry, not user input
            specialization: entry.specialization ?? input.specialization ?? null,
          },
        },
      },
    })

    // Lock the registry entry so the same number can't be claimed twice.
    await tx.doctorRegistry.update({
      where: { id: entry.id },
      data: { isClaimed: true, claimedByUserId: created.id },
    })
    return created
  }

  // lab — verify the licence number against the mock DGHS registry.
  const entry = await tx.labRegistry.findUnique({
    where: { licenseNumber: input.licenseNumber },
  })
  if (!entry) {
    throw AppError.badRequest('This licence number is not in the DGHS registry')
  }
  if (entry.isClaimed) {
    throw AppError.conflict('This licence number is already registered')
  }

  const created = await tx.user.create({
    data: {
      email,
      phone,
      passwordHash,
      role: 'lab',
      status: 'pending', // awaits admin approval
      lab: {
        create: {
          licenseNumber: entry.licenseNumber,
          centerName: entry.centerName, // trusted from the DGHS registry
          address: entry.address ?? input.address ?? null,
        },
      },
    },
  })

  await tx.labRegistry.update({
    where: { id: entry.id },
    data: { isClaimed: true, claimedByUserId: created.id },
  })
  return created
}

export async function login(input: LoginInput, ipAddress?: string) {
  const { identifier, password, portal } = input

  const user = await findAccount(parseAccountIdentifier(identifier))
  // Generic message to avoid user enumeration
  if (!user) throw AppError.unauthorized('Invalid credentials')

  const ok = await verifyPassword(password, user.passwordHash)
  if (!ok) throw AppError.unauthorized('Invalid credentials')
  // The admin console answers a non-admin exactly like a wrong password, so it never
  // confirms that someone else's credentials are valid.
  if (portal === 'admin' && user.role !== 'admin') throw AppError.unauthorized('Invalid credentials')

  if (user.status === 'suspended') {
    throw AppError.forbidden('This account has been suspended. Contact the administrator.', 'ACCOUNT_SUSPENDED')
  }

  const tokens = issueTokens(user)
  const [profile] = await Promise.all([
    getProfile(user.id),
    writeAudit({ actorUserId: user.id, action: 'login', ipAddress: ipAddress ?? null }),
  ])
  if (needsRehash(user.passwordHash)) void upgradePasswordHash(user.id, user.passwordHash, password)
  return { user: profile, ...tokens }
}

/** Re-hash an old password hash at today's cost, after answering (never slows sign-in). */
async function upgradePasswordHash(userId: string, oldHash: string, password: string): Promise<void> {
  try {
    const passwordHash = await hashPassword(password)
    // Only if the password was not changed meanwhile (e.g. a reset from another device).
    await prisma.user.updateMany({ where: { id: userId, passwordHash: oldHash }, data: { passwordHash } })
  } catch (err) {
    logger.error({ err, userId }, 'Password hash upgrade failed')
  }
}

export async function refresh(refreshToken: string) {
  let payload
  try {
    payload = verifyRefreshToken(refreshToken)
  } catch {
    throw AppError.unauthorized('Invalid or expired refresh token', 'SESSION_INVALID')
  }
  const user = await prisma.user.findUnique({ where: { id: payload.sub } })
  if (!user) throw AppError.unauthorized('User no longer exists', 'SESSION_INVALID')
  if (user.status === 'suspended') throw AppError.forbidden('Account suspended', 'ACCOUNT_SUSPENDED')
  // A logout or password reset bumps tokenVersion, invalidating older refresh tokens.
  if (payload.ver !== user.tokenVersion) {
    throw AppError.unauthorized('Session is no longer valid. Please log in again.', 'SESSION_INVALID')
  }

  return { accessToken: signAccessToken({ sub: user.id, role: user.role, ver: user.tokenVersion }) }
}

/** Log out: invalidate every outstanding refresh token for the user. */
export async function logout(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
  })
  return { message: 'Logged out successfully' }
}

/**
 * Start a password reset: send a one-time code to the email or phone the person typed
 * (so a phone number gets an SMS). Always the same answer, in about the same time,
 * whether or not the account exists.
 */
export async function forgotPassword(identifier: string) {
  const startedAt = Date.now()
  const turn = resetBudget.take(identifier)
  if (turn.kind === 'limit') throw new AppError(RESET_LIMIT_MESSAGE, 429, 'RESET_LIMIT')
  const lookup = parseAccountIdentifier(identifier)
  const user = await findAccount(lookup)
  const code = generateOtpCode()
  const codeHash = await hashOtp(code) // hashed for every request: same work either way

  let devOtp: string | undefined
  // The account was found by what was typed, so an email lookup means it has that email.
  const email = lookup && 'email' in lookup ? lookup.email : null
  const ttlMinutes = email ? EMAIL_RESET_TTL_MINUTES : env.OTP_TTL_MINUTES
  const tokenId = lookup && user ? await issueResetCode(user.id, codeHash, ttlMinutes) : null
  if (lookup && user && tokenId) {
    const simulated = email ? !isEmailConfigured() : smsIsSimulated(user.phone)
    // Sent after answering: a slow gateway must not reveal that the account exists.
    const delivery = email
      ? sendPasswordResetOtp(email, code, ttlMinutes)
      : sendSms(user.phone, resetSmsText(code), 'password reset')
    delivery.catch((err: unknown) => {
      if (turn.kind === 'go') turn.release()
      return releaseUndelivered(user.id, tokenId, err)
    })
    // Local testing only: show the code when nothing is really sent. Never in
    // production, where it would let anyone reset any account.
    if (simulated && env.NODE_ENV !== 'production') devOtp = code
  }

  const wait = (env.NODE_ENV === 'test' ? 0 : RESET_MIN_RESPONSE_MS) - (Date.now() - startedAt)
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  return { message: GENERIC_RESET_MESSAGE, ...(devOtp ? { devOtp } : {}) }
}

function resetSmsText(code: string): string {
  return (
    `HealthNexus BD: Your password reset code is ${code}. ` +
    `It expires in ${env.OTP_TTL_MINUTES} minutes. Never share it with anyone.`
  )
}

/**
 * A code that never arrived must not hold the person back: drop it, so it neither
 * starts the one-minute wait nor counts toward the hourly limit.
 */
async function releaseUndelivered(userId: string, tokenId: string, err: unknown): Promise<void> {
  logger.error({ err, userId }, 'Password reset code could not be delivered')
  await prisma.passwordResetToken
    .deleteMany({ where: { id: tokenId, isUsed: false } })
    .catch((dbErr: unknown) => logger.error({ err: dbErr, userId }, 'Undelivered reset code could not be released'))
}

/**
 * Store a new code unless this account was sent one under a minute ago, or five in the
 * last hour (each may be an SMS). Locked per account, so parallel requests can't all
 * pass the check at once. Returns the new code's id, or null when none was issued.
 */
async function issueResetCode(userId: string, codeHash: string, ttlMinutes: number): Promise<string | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`
    const recent = await tx.passwordResetToken.findMany({
      where: { userId, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } },
      select: { createdAt: true },
      orderBy: { createdAt: 'desc' },
    })
    const last = recent[0]?.createdAt.getTime()
    if (recent.length >= RESET_MAX_PER_HOUR) return null
    if (last !== undefined && Date.now() - last < RESET_RESEND_COOLDOWN_MS) return null

    const token = await tx.passwordResetToken.create({
      data: { userId, codeHash, expiresAt: minutesFromNow(ttlMinutes), createdAt: new Date() },
      select: { id: true },
    })
    return token.id
  })
}

/** The code that matches what was typed, among the accepted ones (all are checked, in about the same time). */
async function findMatchingCode<T extends { codeHash: string }>(typed: string, codes: T[]): Promise<T | null> {
  const matches = await Promise.all(codes.map((c) => verifyOtp(typed, c.codeHash)))
  return codes.find((_, i) => matches[i]) ?? null
}

/** Complete a password reset with a valid code, then rotate sessions. */
export async function resetPassword(input: ResetPasswordInput) {
  const user = await findAccount(parseAccountIdentifier(input.identifier))
  const codes = user
    ? await prisma.passwordResetToken.findMany({
        where: { userId: user.id, isUsed: false, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
        take: RESET_CODES_ACCEPTED,
      })
    : []
  const newest = codes[0]
  if (!user || !newest) throw AppError.badRequest(INVALID_RESET_CODE)

  // Use up an attempt before checking, atomically, so parallel guesses can't exceed the cap.
  // One budget for all accepted codes: it is kept on the newest.
  const claimed = await prisma.passwordResetToken.updateMany({
    where: { id: newest.id, isUsed: false, attempts: { lt: env.OTP_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  })
  if (claimed.count === 0) throw AppError.tooMany('Too many incorrect attempts. Please request a new code.')
  const token = await findMatchingCode(input.code, codes)
  if (!token) throw AppError.badRequest(INVALID_RESET_CODE)

  const passwordHash = await hashPassword(input.newPassword)
  await prisma.$transaction(async (tx) => {
    // One reset per account at a time: two codes used at once must not deadlock on each other's rows.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`
    // A code works once, even if two requests use it at the same moment.
    const used = await tx.passwordResetToken.updateMany({
      where: { id: token.id, isUsed: false },
      data: { isUsed: true },
    })
    if (used.count === 0) throw AppError.badRequest(INVALID_RESET_CODE)
    // The other codes sent for this reset are spent too.
    await tx.passwordResetToken.updateMany({ where: { userId: user.id, isUsed: false }, data: { isUsed: true } })
    // Rotate tokenVersion so any existing sessions are logged out after a reset.
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    })
  })

  return { message: 'Password has been reset. Please log in with your new password.' }
}
