import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Mic } from 'lucide-react'
import { CommandSheet } from './CommandSheet'

type CommandRole = 'patient' | 'doctor'

export interface CommandLauncher {
  /** Open the sheet ready to type (the header bar, Ctrl+K). */
  openTyping: () => void
  /** Open the sheet listening straight away (an explicit microphone button). */
  openListening: () => void
  /** The sheet itself; render it once. Null for roles without the command bar. */
  sheet: ReactNode
}

/**
 * The command bar's state, shared by its two entry points: the search-like bar in the
 * header on larger screens and the microphone button beside the bell on phones.
 */
export function useCommandLauncher(role: CommandRole | null): CommandLauncher {
  const [open, setOpen] = useState(false)
  const [listen, setListen] = useState(false)

  const show = useCallback((withVoice: boolean) => {
    setListen(withVoice)
    setOpen(true)
  }, [])

  useEffect(() => {
    if (!role) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        show(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [role, show])

  return {
    openTyping: () => show(false),
    openListening: () => show(true),
    sheet: role ? <CommandSheet open={open} onClose={() => setOpen(false)} role={role} listenOnOpen={listen} /> : null,
  }
}

/**
 * The header bar on larger screens: clicking it opens the sheet to type; only the
 * microphone at its end starts listening, so no permission prompt comes from a plain click.
 */
export function CommandBar({ launcher }: { launcher: CommandLauncher }) {
  const { t } = useTranslation()
  return (
    <div className="hidden h-10 w-full max-w-sm items-center rounded-full border border-line bg-surface-soft pr-1 transition focus-within:border-brand/40 focus-within:bg-white hover:border-brand/40 hover:bg-white sm:flex">
      <button
        type="button"
        onClick={launcher.openTyping}
        className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-full pl-4 pr-2 text-left text-sm text-slate focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <span className="min-w-0 flex-1 truncate">{t('command.launch')}</span>
        <kbd aria-hidden className="hidden rounded-md border border-line bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-faint lg:inline">
          Ctrl K
        </kbd>
      </button>
      <button
        type="button"
        onClick={launcher.openListening}
        aria-label={t('command.listen')}
        title={t('command.listen')}
        // A 44px touch area around the 32px circle, for tablets.
        className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-white transition after:absolute after:-inset-1.5 after:content-[''] hover:bg-brand-dark active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <Mic aria-hidden className="h-4 w-4" />
      </button>
    </div>
  )
}

/** The microphone beside the bell on phones: tapping it starts listening. */
export function CommandMicButton({ launcher, className = '' }: { launcher: CommandLauncher; className?: string }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      onClick={launcher.openListening}
      aria-label={t('command.launch')}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-brand ${className}`}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand/10 text-brand transition active:scale-95">
        <Mic aria-hidden className="h-5 w-5" />
      </span>
    </button>
  )
}
