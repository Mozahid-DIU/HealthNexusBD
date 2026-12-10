import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** Just long enough to read; the app loads underneath the whole time. */
const SHOW_MS = 600

/** The app's opening screen: logo and name for a moment, then the app fades in. */
export function AppSplash({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [phase, setPhase] = useState<'show' | 'fade' | 'done'>('show')
  useEffect(() => {
    const fade = window.setTimeout(() => setPhase('fade'), SHOW_MS)
    const done = window.setTimeout(() => setPhase('done'), SHOW_MS + 350)
    return () => {
      window.clearTimeout(fade)
      window.clearTimeout(done)
    }
  }, [])

  return (
    <>
      {children}
      {phase !== 'done' && (
        <div
          aria-hidden
          className={`fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_42%,#eaf3ff_0%,#ffffff_62%)] transition-opacity duration-300 ${phase === 'fade' ? 'opacity-0' : 'opacity-100'}`}
        >
          <img src="/brand/shield.png" alt="" className="auth-rise h-28 w-auto drop-shadow-[0_14px_22px_rgba(11,40,90,0.22)]" />
          <p className="auth-rise mt-6 text-2xl font-black tracking-tight text-navy">
            HealthNexus <span className="text-teal-600">BD</span>
          </p>
          <p className="auth-rise mt-1 text-sm text-slate">{t('common.appTagline')}</p>
        </div>
      )}
    </>
  )
}
