import { useEffect, useRef, useState, type FormEvent } from 'react'
import { matchPath, useLocation, useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ChevronRight, LoaderCircle, Mic, SendHorizontal, Square } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { FormError } from '@/components/ui/FormError'
import type { TranslationKey } from '@/i18n'
import { useLanguage } from '@/i18n/useLanguage'
import { toast } from '@/stores/toast'
import { commandApi, type ChoiceOption, type CommandResult, type CommandTurn, type HandedQuestion } from './api'
import { useSpeech, type SpeechError } from './useSpeech'

const MAX_CHARS = 300
const HISTORY_TURNS = 6

const EXAMPLES: Record<'patient' | 'doctor', TranslationKey[]> = {
  patient: ['command.patientExample1', 'command.patientExample2', 'command.patientExample3'],
  doctor: ['command.doctorExample1', 'command.doctorExample2', 'command.doctorExample3'],
}

const SPEECH_ERROR: Record<SpeechError, TranslationKey> = {
  denied: 'command.denied',
  'no-speech': 'command.noSpeech',
  failed: 'command.failed',
}

interface Entry extends CommandTurn {
  options?: ChoiceOption[]
  question?: string
}

interface CommandSheetProps {
  open: boolean
  onClose: () => void
  role: 'patient' | 'doctor'
  /** Start listening as soon as it opens (a microphone button), or wait for typing (the bar, Ctrl+K). */
  listenOnOpen: boolean
}

/** The ring of light around the microphone while it listens. */
function MicButton({ listening, disabled, onClick, label }: { listening: boolean; disabled: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={listening}
      className={`relative flex h-20 w-20 items-center justify-center rounded-full text-white transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand disabled:opacity-50 ${
        listening ? 'bg-red-600 shadow-[0_8px_28px_rgba(220,38,38,0.45)]' : 'bg-brand shadow-brand hover:bg-brand-dark active:scale-95'
      }`}
    >
      {listening && (
        <>
          <span aria-hidden className="absolute inset-0 rounded-full bg-red-500/40 motion-safe:animate-ping" />
          <span aria-hidden className="absolute -inset-2 rounded-full border-2 border-red-300/70" />
        </>
      )}
      {listening ? <Square aria-hidden className="relative h-6 w-6 fill-current" /> : <Mic aria-hidden className="relative h-8 w-8" />}
    </button>
  )
}

function Bubble({ entry, onChoose }: { entry: Entry; onChoose: (option: ChoiceOption, question?: string) => void }) {
  const { t } = useTranslation()
  if (entry.role === 'user') {
    return (
      <li className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-sm text-white">
          <span className="sr-only">{t('command.you')}: </span>
          {entry.text}
        </p>
      </li>
    )
  }
  return (
    <li className="space-y-2">
      <p className="max-w-[90%] rounded-2xl rounded-bl-md bg-surface-soft px-3.5 py-2 text-sm text-ink">{entry.text}</p>
      {entry.options && (
        <ul className="space-y-1.5">
          {entry.options.map((option) => (
            <li key={option.to}>
              <button
                type="button"
                onClick={() => onChoose(option, entry.question)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-white px-3.5 py-2.5 text-left transition hover:border-brand/40 hover:bg-brand/5 focus-visible:outline-2 focus-visible:outline-brand"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink">{option.label}</span>
                  <span className="block font-mono text-xs text-slate">{option.detail}</span>
                </span>
                <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-brand" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

/**
 * The command bar: say or type what you want, in your own words. The server picks one
 * action from a fixed list; going somewhere happens here, and nothing is changed without
 * the person's own tap on the page it opens.
 */
export function CommandSheet({ open, onClose, role, listenOnOpen }: CommandSheetProps) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [text, setText] = useState('')
  const [entries, setEntries] = useState<Entry[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const endRef = useRef<HTMLLIElement>(null)

  const run = useMutation({
    mutationFn: ({ said, history }: { said: string; history: CommandTurn[] }) => {
      const patientId = role === 'doctor' ? matchPath('/doctor/patients/:patientId/*', pathname)?.params.patientId : undefined
      return commandApi.run({ text: said, lang, history, ...(patientId ? { patientId } : {}) })
    },
    onSuccess: (res) => act(res.data),
  })

  const go = (to: string, question?: string) => {
    const state: HandedQuestion = question ? { handedQuestion: question } : {}
    close()
    navigate(to, { state })
  }

  const act = (result: CommandResult) => {
    if (result.kind === 'go') {
      // The new page is the answer; a message on top of it would only cover its buttons.
      // Only when it is the page already on screen does nothing visibly change.
      if (result.reply && result.to === pathname) toast.info(result.reply)
      go(result.to, result.question)
      return
    }
    setEntries((prev) => [
      ...prev,
      { role: 'model', text: result.reply, ...(result.kind === 'choose' ? { options: result.options, question: result.question } : {}) },
    ])
  }

  const send = (said: string) => {
    const clean = said.trim().slice(0, MAX_CHARS)
    if (clean.length < 2 || run.isPending) return
    // The turns before this one, for a follow-up to a clarifying question.
    const history = entries.slice(-HISTORY_TURNS).map(({ role: r, text: tx }) => ({ role: r, text: tx.slice(0, MAX_CHARS) }))
    setEntries((prev) => [...prev, { role: 'user', text: clean }])
    setText('')
    run.mutate({ said: clean, history })
  }

  const speech = useSpeech(lang, send)

  const close = () => {
    speech.stop()
    setEntries([])
    setText('')
    run.reset()
    onClose()
  }

  // A microphone button opens it listening; the header bar and Ctrl+K open it ready to type.
  useEffect(() => {
    if (!open) return
    if (listenOnOpen && speech.supported) speech.start()
    else window.setTimeout(() => inputRef.current?.focus(), 50)
    // Only when it opens, not on every render.
  }, [open])

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' })
  }, [entries.length, run.isPending])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    send(text)
  }

  const status = speech.listening
    ? speech.heard || t('command.listening')
    : run.isPending
      ? t('command.thinking')
      : speech.supported
        ? t('command.tapToSpeak')
        : t('command.typeOnly')

  return (
    <Modal open={open} onClose={close} title={t('command.title')} description={t('command.subtitle')}>
      <div className="space-y-5">
        {entries.length > 0 && (
          <ul aria-live="polite" className="max-h-64 space-y-3 overflow-y-auto">
            {entries.map((entry, i) => (
              <Bubble key={i} entry={entry} onChoose={(option, question) => go(option.to, question)} />
            ))}
            <li ref={endRef} aria-hidden />
          </ul>
        )}

        <div className="flex flex-col items-center gap-3 pt-1">
          {speech.supported && (
            <MicButton
              listening={speech.listening}
              disabled={run.isPending}
              onClick={speech.listening ? speech.stop : speech.start}
              label={speech.listening ? t('command.stop') : t('command.listen')}
            />
          )}
          <p
            aria-live="polite"
            className={`flex min-h-6 items-center gap-2 text-center ${speech.listening && speech.heard ? 'text-lg font-semibold text-ink' : 'text-sm text-slate'}`}
          >
            {run.isPending && <LoaderCircle aria-hidden className="h-4 w-4 text-brand motion-safe:animate-spin" />}
            {status}
          </p>
          {speech.listening && <p className="text-xs text-slate">{t('command.listeningHint')}</p>}
          {speech.error && !speech.listening && !run.isPending && text === '' && (
            <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
              {t(SPEECH_ERROR[speech.error])}
            </p>
          )}
        </div>

        {entries.length === 0 && !speech.listening && !run.isPending && (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-faint">{t('command.examples')}</p>
            <ul className="flex flex-wrap gap-2">
              {EXAMPLES[role].map((key) => (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => send(t(key))}
                    className="rounded-full border border-line bg-white px-3 py-1.5 text-left text-sm text-ink transition hover:border-brand/40 hover:bg-brand/5 focus-visible:outline-2 focus-visible:outline-brand"
                  >
                    {t(key)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {run.isError && <FormError error={run.error} />}

        <form onSubmit={onSubmit} className="flex items-center gap-2 rounded-2xl border border-line bg-surface-soft p-1.5 focus-within:border-brand/50 focus-within:bg-white">
          <label htmlFor="command-text" className="sr-only">
            {t('command.placeholder')}
          </label>
          <input
            id="command-text"
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={MAX_CHARS}
            autoComplete="off"
            placeholder={t('command.placeholder')}
            className="min-w-0 flex-1 bg-transparent px-2.5 py-2 text-[15px] text-ink outline-none placeholder:text-faint"
          />
          <button
            type="submit"
            disabled={text.trim().length < 2 || run.isPending}
            aria-label={t('command.send')}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:bg-line disabled:text-faint"
          >
            <SendHorizontal aria-hidden className="h-4 w-4" />
          </button>
        </form>
      </div>
    </Modal>
  )
}
