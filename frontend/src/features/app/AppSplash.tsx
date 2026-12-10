import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { router } from '@/app/router'

/** At least long enough to read; at most this long even on a very slow network. */
const MIN_MS = 600
const MAX_MS = 8_000
const FADE_MS = 350

/** The first page has loaded: the router is set up and not loading anything. */
const routerReady = () => router.state.initialized && router.state.navigation.state === 'idle'

/** True once the first page is on screen (stays idle for a moment, past any redirect). */
function useFirstPageReady(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let settle: number | undefined
    const check = () => {
      window.clearTimeout(settle)
      if (routerReady()) settle = window.setTimeout(() => setReady(routerReady()), 150)
    }
    check()
    const unsubscribe = router.subscribe(check)
    return () => {
      window.clearTimeout(settle)
      unsubscribe()
    }
  }, [])
  return ready
}

/**
 * The app's opening screen. index.html shows the same screen before any JavaScript runs;
 * this keeps it until the first page has loaded (no blank screen on a slow network), then
 * fades in the app.
 */
export function AppSplash({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [phase, setPhase] = useState<'show' | 'fade' | 'done'>('show')
  const [minPassed, setMinPassed] = useState(false)
  const ready = useFirstPageReady()

  useEffect(() => {
    const min = window.setTimeout(() => setMinPassed(true), MIN_MS)
    const max = window.setTimeout(() => setPhase((p) => (p === 'show' ? 'fade' : p)), MAX_MS)
    return () => {
      window.clearTimeout(min)
      window.clearTimeout(max)
    }
  }, [])
  useEffect(() => {
    if (ready && minPassed) setPhase((p) => (p === 'show' ? 'fade' : p))
  }, [ready, minPassed])
  useEffect(() => {
    if (phase !== 'fade') return
    const done = window.setTimeout(() => setPhase('done'), FADE_MS)
    return () => window.clearTimeout(done)
  }, [phase])

  return (
    <>
      {children}
      {phase !== 'done' && (
        <div
          aria-hidden
          className={`fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_42%,#eaf3ff_0%,#ffffff_62%)] transition-opacity duration-300 ${phase === 'fade' ? 'opacity-0' : 'opacity-100'}`}
        >
          <img src="/brand/shield.png" alt="" width={103} height={112} className="h-28 w-auto drop-shadow-[0_14px_22px_rgba(11,40,90,0.22)]" />
          <p className="auth-rise mt-6 text-2xl font-black tracking-tight text-navy">
            HealthNexus <span className="text-teal-600">BD</span>
          </p>
          <p className="auth-rise mt-1 text-sm text-slate">{t('common.appTagline')}</p>
        </div>
      )}
    </>
  )
}
