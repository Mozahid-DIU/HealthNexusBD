import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { LoaderCircle, MessageCircleQuestion, SendHorizontal, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import type { TranslationKey } from '@/i18n'
import { doctorApi } from '../api'
import type { ChartAnswer } from '../types'
import { AnswerView, type ChartTabTarget } from './AnswerView'

const MAX_CHARS = 500
const EXAMPLES: TranslationKey[] = ['doctor.ask.example1', 'doctor.ask.example2', 'doctor.ask.example3', 'doctor.ask.example4']

interface Entry {
  id: string
  question: string
  result: ChartAnswer | null
  error: unknown
}

/**
 * v2 Phase 4, "Ask the chart": the doctor asks in plain words (Bangla or English) and the
 * answer comes from this patient's record only, each point with its source. Questions live
 * in this page only; nothing is saved but an audit entry that a question was asked.
 */
export function AskChart({ patientId, onOpenTab }: { patientId: string; onOpenTab: (tab: ChartTabTarget) => void }) {
  const { t } = useTranslation()
  const inputId = useId()
  const hintId = useId()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [question, setQuestion] = useState('')
  const [entries, setEntries] = useState<Entry[]>([])
  const counter = useRef(0)

  const ask = useMutation({
    mutationFn: ({ text }: { id: string; text: string }) => doctorApi.askChart(patientId, text),
    onMutate: ({ id, text }) => setEntries((list) => [{ id, question: text, result: null, error: null }, ...list]),
    onSuccess: (res, { id }) => setEntries((list) => list.map((e) => (e.id === id ? { ...e, result: res.data } : e))),
    onError: (error, { id }) => setEntries((list) => list.map((e) => (e.id === id ? { ...e, error } : e))),
    onSettled: () => inputRef.current?.focus(),
  })

  const send = (text = question) => {
    const clean = text.trim()
    if (clean.length < 3 || ask.isPending) return
    counter.current += 1
    ask.mutate({ id: `q${counter.current}`, text: clean })
    setQuestion('')
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    send()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  return (
    <section aria-labelledby={`${inputId}-title`} className="space-y-4">
      <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-card">
        <header className="flex items-start gap-3 border-b border-line bg-surface-soft px-4 py-4 sm:px-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-brand">
            <MessageCircleQuestion aria-hidden className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 id={`${inputId}-title`} className="text-[15px] font-bold text-ink">
              {t('doctor.ask.title')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate">{t('doctor.ask.subtitle')}</p>
          </div>
        </header>

        <form onSubmit={onSubmit} className="space-y-3 p-3.5 sm:p-4">
          <div className="rounded-xl border border-line bg-white transition focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/10">
            <label htmlFor={inputId} className="block px-4 pt-3 text-[13px] font-semibold text-body">
              {t('doctor.ask.label')}
            </label>
            <textarea
              id={inputId}
              ref={inputRef}
              rows={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={t('doctor.ask.placeholder')}
              maxLength={MAX_CHARS}
              readOnly={ask.isPending}
              aria-busy={ask.isPending}
              aria-describedby={hintId}
              className="block w-full resize-y bg-transparent px-4 py-2 text-sm leading-6 text-ink outline-none placeholder:text-faint read-only:opacity-60"
            />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line/80 px-3 py-2">
              <p id={hintId} className="mr-auto hidden text-xs text-faint sm:block">
                {t('doctor.ask.shortcut')}
              </p>
              <Button type="submit" size="sm" className="ml-auto" disabled={ask.isPending || question.trim().length < 3}>
                {ask.isPending ? <LoaderCircle aria-hidden className="h-4 w-4 motion-safe:animate-spin" /> : <SendHorizontal aria-hidden className="h-4 w-4" />}
                {ask.isPending ? t('doctor.ask.asking') : t('doctor.ask.send')}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate">{t('doctor.ask.try')}</span>
            {EXAMPLES.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => send(t(key))}
                disabled={ask.isPending}
                className="max-w-full rounded-full border border-line bg-white px-3 py-1 text-left text-[12px] text-body transition wrap-break-word whitespace-normal hover:border-brand/40 hover:bg-brand/5 hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-50"
              >
                {t(key)}
              </button>
            ))}
          </div>

          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-faint">
            <ShieldCheck aria-hidden className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600" />
            {t('doctor.ask.privacy')}
          </p>
        </form>
      </div>

      <div role="log" className="space-y-4">
        {entries.length === 0 && <p className="px-1 text-sm text-slate">{t('doctor.ask.empty')}</p>}
        {entries.map((entry) => (
          <article key={entry.id} className="rounded-2xl border border-line bg-white p-4 shadow-card sm:p-5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-faint">{t('doctor.ask.you')}</p>
            <p className="mt-0.5 text-[15px] font-semibold text-ink">{entry.question}</p>
            <div className="mt-3 border-t border-line pt-3">
              {entry.result ? (
                <AnswerView entryId={entry.id} result={entry.result} onOpenTab={onOpenTab} />
              ) : entry.error ? (
                <FormError error={entry.error} />
              ) : (
                <p className="flex items-center gap-2 text-sm text-slate">
                  <LoaderCircle aria-hidden className="h-4 w-4 text-brand motion-safe:animate-spin" />
                  {t('doctor.ask.searching')}
                </p>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
