import crypto from 'node:crypto'
import { env } from '../config/env.ts'
import { prisma } from '../config/prisma.ts'
import { decrypt, encrypt } from './crypto.ts'
import { logger } from './logger.ts'

/**
 * National ID (or birth registration number) at rest.
 *
 * The number is stored encrypted (AES-256-GCM, like clinical notes), so a database leak
 * does not expose it. GCM ciphertext differs on every write, so it cannot be compared;
 * duplicates are found with a keyed hash (HMAC-SHA256) instead. The hash key is derived
 * from AES_SECRET_KEY, so without the server's secret the hash cannot be brute-forced
 * from the small space of possible NIDs.
 */

const HASH_KEY = Buffer.from(
  crypto.hkdfSync('sha256', Buffer.from(env.AES_SECRET_KEY, 'hex'), Buffer.alloc(0), 'healthnexus:nid-hash:v1', 32),
)

/** v1 stored the number itself; any value that is only digits is still plain text. */
const PLAIN_NID = /^\d+$/

export function nidHash(nid: string): string {
  return crypto.createHmac('sha256', HASH_KEY).update(nid).digest('hex')
}

/** The two columns to write for a new NID. */
export function protectNid(nid: string): { nidEncrypted: string; nidHash: string } {
  return { nidEncrypted: encrypt(nid), nidHash: nidHash(nid) }
}

/** The NID to show its owner, or null when none is stored (or it cannot be read). */
export function readNid(stored: string | null): string | null {
  if (!stored) return null
  if (PLAIN_NID.test(stored)) return stored
  try {
    return decrypt(stored)
  } catch (err) {
    logger.error({ err }, 'Failed to decrypt a stored NID')
    return null
  }
}

/**
 * Encrypt NIDs that v1 stored as plain text and fill in their hash. Safe to run any
 * number of times: rows already encrypted are skipped, and each row is updated only if
 * it still holds the value that was read. Runs at API startup. Returns rows changed.
 */
export async function encryptLegacyNids(): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ id: string; nid: string }>>`
    SELECT id, nid FROM patients WHERE nid ~ '^[0-9]+$'`
  let changed = 0
  for (const row of rows) {
    const done = await prisma.patient.updateMany({
      where: { id: row.id, nidEncrypted: row.nid },
      data: protectNid(row.nid),
    })
    changed += done.count
  }
  if (changed > 0) logger.info({ changed }, 'Encrypted NIDs stored as plain text by v1')
  return changed
}
