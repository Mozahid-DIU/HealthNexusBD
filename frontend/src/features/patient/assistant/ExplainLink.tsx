import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Sparkles } from 'lucide-react'
import type { ChatAttachment } from '../types'

/** Navigation state that opens the Health Assistant with one visit or report attached. */
interface HandedExplain {
  explain?: ChatAttachment
}

const isAttachment = (value: unknown): value is ChatAttachment => {
  const a = value as Partial<ChatAttachment> | null
  return !!a && (a.kind === 'record' || a.kind === 'labReport') && typeof a.id === 'string' && typeof a.title === 'string'
}

/** "Explain in simple words": opens the assistant with this visit or lab report attached. */
export function ExplainLink({ attachment, className = '' }: { attachment: ChatAttachment; className?: string }) {
  const { t } = useTranslation()
  const state: HandedExplain = { explain: attachment }
  return (
    <Link
      to="/patient/assistant"
      state={state}
      aria-label={`${t('patient.record.explain')}: ${attachment.title}`}
      className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-violet-50 px-3.5 py-2 text-sm font-semibold text-violet-700 ring-1 ring-violet-200 transition hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${className}`}
    >
      <Sparkles aria-hidden className="h-4 w-4" />
      {t('patient.record.explain')}
    </Link>
  )
}

/**
 * The visit or report an "Explain" link handed to the assistant, used once: the state is
 * cleared so going back or reloading does not ask again.
 */
export function useHandedAttachment(use: (attachment: ChatAttachment) => void) {
  const location = useLocation()
  const navigate = useNavigate()
  const done = useRef<string | null>(null)
  const handed = (location.state as HandedExplain | null)?.explain

  useEffect(() => {
    if (!isAttachment(handed) || done.current === location.key) return
    done.current = location.key
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
    use(handed)
  }, [handed, location.key, location.pathname, location.search, navigate, use])
}
