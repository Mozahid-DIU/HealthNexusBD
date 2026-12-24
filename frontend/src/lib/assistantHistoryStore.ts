/**
 * Where a patient's saved Health Assistant chats live (localStorage: this device only,
 * never our server). Kept apart from the patient feature so signing out can wipe them.
 */
export const ASSISTANT_HISTORY_PREFIX = 'healthnexus-assistant-history:v1:'

/** Forget every account's saved chats on this device (they hold health details). */
export function clearAllAssistantHistory(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(ASSISTANT_HISTORY_PREFIX)) localStorage.removeItem(key)
  } catch {
    // Storage unavailable (private mode): nothing was saved either.
  }
}
