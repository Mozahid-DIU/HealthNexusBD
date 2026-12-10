/**
 * Whole years since a date of birth (a DB DATE, i.e. midnight UTC), or null. Before
 * consent, doctors and labs see only this age, never the date itself.
 */
export function ageInYears(dateOfBirth: Date | null | undefined, now: Date = new Date()): number | null {
  if (!dateOfBirth || Number.isNaN(dateOfBirth.getTime())) return null
  let age = now.getUTCFullYear() - dateOfBirth.getUTCFullYear()
  const beforeBirthday =
    now.getUTCMonth() < dateOfBirth.getUTCMonth() ||
    (now.getUTCMonth() === dateOfBirth.getUTCMonth() && now.getUTCDate() < dateOfBirth.getUTCDate())
  if (beforeBirthday) age -= 1
  return age >= 0 ? age : null
}
