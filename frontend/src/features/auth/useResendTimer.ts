import { useEffect, useState } from 'react'

/** The server sends at most one code a minute per account or number; the button waits the same. */
export const RESEND_AFTER_SECONDS = 60

/** Seconds left before the code may be sent again; restart() begins a new wait. */
export function useResendTimer() {
  const [left, setLeft] = useState(RESEND_AFTER_SECONDS)
  useEffect(() => {
    if (left <= 0) return
    const timer = setTimeout(() => setLeft((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [left])
  return { left, restart: () => setLeft(RESEND_AFTER_SECONDS) }
}
