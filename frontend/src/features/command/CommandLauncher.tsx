import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Mic } from 'lucide-react'
import { CommandSheet } from './CommandSheet'

interface CommandLauncherProps {
  role: 'patient' | 'doctor'
  /** Lift the phone button above the Health Assistant's corner button. */
  stacked: boolean
}

/**
 * Opens the command bar: a search-like bar in the header on larger screens (Ctrl+K), a
 * microphone button in the corner on phones, which starts listening straight away.
 */
export function CommandLauncher({ role, stacked }: CommandLauncherProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [listen, setListen] = useState(false)

  const show = (withVoice: boolean) => {
    setListen(withVoice)
    setOpen(true)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        show(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <button
        type="button"
        onClick={() => show(true)}
        className="group hidden h-10 w-full max-w-sm items-center gap-2.5 rounded-full border border-line bg-surface-soft pl-1.5 pr-3 text-left text-sm text-slate transition hover:border-brand/40 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:flex"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-white transition group-hover:scale-105">
          <Mic aria-hidden className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate">{t('command.launch')}</span>
        <kbd className="hidden rounded-md border border-line bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-faint lg:inline">Ctrl K</kbd>
      </button>

      {/* Outside the header: its backdrop blur would pin a fixed button to the header. */}
      {createPortal(
        <button
          type="button"
          onClick={() => show(true)}
          aria-label={t('command.launch')}
          className={`fixed right-5 z-70 flex h-13 w-13 items-center justify-center rounded-full border border-brand/15 bg-white text-brand shadow-[0_10px_30px_-8px_rgba(11,92,173,0.45)] transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:hidden ${
            stacked ? 'bottom-24' : 'bottom-5'
          }`}
        >
          <Mic aria-hidden className="h-6 w-6" />
        </button>,
        document.body,
      )}

      <CommandSheet open={open} onClose={() => setOpen(false)} role={role} listenOnOpen={listen} />
    </>
  )
}
