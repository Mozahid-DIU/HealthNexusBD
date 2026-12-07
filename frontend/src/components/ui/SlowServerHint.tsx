import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Hourglass } from 'lucide-react'

/** After this long, a request is probably waiting for the sleeping free server to start. */
const SLOW_AFTER_MS = 5000

/**
 * Shown under a submit button when the request is taking a while: the free backend sleeps
 * when idle and takes up to a minute to wake, which otherwise looks like a frozen button.
 */
export function SlowServerHint({ active }: { active: boolean }) {
  const { t } = useTranslation()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!active) {
      setSlow(false)
      return
    }
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [active])

  if (!slow) return null
  return (
    <p role="status" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
      <Hourglass aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {t('common.slowServer')}
    </p>
  )
}
