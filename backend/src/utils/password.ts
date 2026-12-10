import bcrypt from 'bcryptjs'

/**
 * bcrypt cost factor. 10 is OWASP's minimum for bcrypt. The server's small CPU took
 * over 2 s per sign-in at 12, so 10 keeps it under a second; older cost-12 hashes are
 * upgraded quietly on the next sign-in (see needsRehash).
 */
const SALT_ROUNDS = 10

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS)
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash)
}

/** True when a stored hash uses a different cost than today's, so it should be redone. */
export function needsRehash(hash: string): boolean {
  try {
    return bcrypt.getRounds(hash) !== SALT_ROUNDS
  } catch {
    return false
  }
}
