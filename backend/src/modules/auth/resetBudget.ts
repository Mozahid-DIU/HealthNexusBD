import { parseAccountIdentifier } from '../../utils/identifier.ts'

/** Reset codes one email or number may be sent in an hour, and the wait between two. */
export const RESET_CODES_PER_HOUR = 5
const HOUR_MS = 60 * 60_000
const GAP_MS = 60_000
/** Past this many addresses, forget the ones with nothing left in the last hour. */
const SWEEP_AT = 10_000

/** One key per email or number, however it was typed (+880, Bangla digits, capitals). */
export function resetLimitKey(identifier: string): string {
  const lookup = parseAccountIdentifier(identifier)
  if (!lookup) return `other:${identifier.trim().toLowerCase()}`
  return 'email' in lookup ? `email:${lookup.email}` : `phone:${lookup.phone}`
}

export type ResetTurn = { kind: 'limit' } | { kind: 'wait' } | { kind: 'go'; release: () => void }

/**
 * Codes asked for each typed email or number, kept in memory (one server). It follows the
 * same rules as the per-account limit in the database, but counts whether or not an account
 * exists, so telling someone "five codes this hour" gives nothing away. Only requests that
 * could send a code count: one refused for the one-minute wait does not, and one whose code
 * could not be delivered is given back with release().
 */
export function createResetBudget(now: () => number = Date.now) {
  const sent = new Map<string, number[]>()

  function recent(key: string): number[] {
    const cutoff = now() - HOUR_MS
    const times = (sent.get(key) ?? []).filter((t) => t > cutoff)
    if (times.length) sent.set(key, times)
    else sent.delete(key)
    return times
  }

  function sweep(): void {
    if (sent.size < SWEEP_AT) return
    for (const key of [...sent.keys()]) recent(key)
  }

  return {
    take(identifier: string): ResetTurn {
      sweep()
      const key = resetLimitKey(identifier)
      const times = recent(key)
      if (times.length >= RESET_CODES_PER_HOUR) return { kind: 'limit' }
      const last = times[times.length - 1]
      if (last !== undefined && now() - last < GAP_MS) return { kind: 'wait' }
      const at = now()
      sent.set(key, [...times, at])
      return {
        kind: 'go',
        release: () => {
          const left = (sent.get(key) ?? []).filter((t) => t !== at)
          if (left.length) sent.set(key, left)
          else sent.delete(key)
        },
      }
    },
  }
}

export const resetBudget = createResetBudget()
