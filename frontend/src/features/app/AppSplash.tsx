import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

const SHOW_MS = 1300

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
          className={`fixed inset-0 z-[200] flex flex-col items-center justify-center bg-linear-to-b from-[#0f1b2d] to-brand transition-opacity duration-300 ${phase === 'fade' ? 'opacity-0' : 'opacity-100'}`}
        >
          <img src="/brand/shield.png" alt="" className="auth-rise h-24 w-24 rounded-3xl bg-white/10 p-3 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.6)]" />
          <p className="auth-rise mt-5 text-2xl font-black tracking-tight text-white">
            HealthNexus <span className="text-teal-300">BD</span>
          </p>
          <p className="auth-rise mt-1 text-sm text-white/70">{t('common.appTagline')}</p>
        </div>
      )}
    </>
  )
}
