/**
 * Reading a dose schedule: [morning, noon, night] (or four slots for four times a day),
 * as written on Bangladeshi prescriptions ("1+0+1"). Shared by the doctor's prescription
 * form and the patient's view of it.
 */

/** "1+0+1", with halves as ½. */
export function formatSchedule(schedule: readonly number[]): string {
  return schedule.map((n) => (n === 0.5 ? '½' : Number.isInteger(n) ? String(n) : String(n).replace('.5', '½'))).join('+')
}

export type SlotKey = 'morning' | 'noon' | 'evening' | 'night'

/** Which time of day each slot is: three slots are morning/noon/night, four add evening. */
export function slotKeys(length: number): SlotKey[] {
  return length === 4 ? ['morning', 'noon', 'evening', 'night'] : ['morning', 'noon', 'night'].slice(0, Math.max(0, length)) as SlotKey[]
}

/** The doses to take, as (time of day, amount) pairs, skipping zeros. Null for an unusual shape. */
export function doseTimes(schedule: readonly number[] | undefined | null): Array<{ slot: SlotKey; amount: number }> | null {
  if (!schedule || schedule.length < 1 || schedule.length > 4 || schedule.length === 2) return null
  if (schedule.some((n) => !Number.isFinite(n) || n < 0)) return null
  const keys = slotKeys(schedule.length === 1 ? 3 : schedule.length)
  const full = schedule.length === 1 ? [schedule[0], 0, 0] : schedule
  return full.flatMap((amount, i) => (amount > 0 ? [{ slot: keys[i], amount }] : []))
}
