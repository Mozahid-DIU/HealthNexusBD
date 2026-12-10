/**
 * Where a doctor's unsaved visit drafts live (sessionStorage: this tab only). Kept apart
 * from the doctor feature so the auth store can wipe them on every kind of sign-out.
 */
export const VISIT_DRAFT_PREFIX = 'healthnexus-visit-draft:'

/** Forget every draft in this tab (they hold patient details). */
export function clearAllVisitDrafts(): void {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(VISIT_DRAFT_PREFIX)) sessionStorage.removeItem(key)
  } catch {
    // Storage unavailable (private mode): nothing was saved either.
  }
}
