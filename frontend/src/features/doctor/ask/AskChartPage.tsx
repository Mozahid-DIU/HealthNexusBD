import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, LoaderCircle, MessageCircleQuestion, RotateCcw, SendHorizontal, ShieldCheck } from 'lucide-react'
import { FormError } from '@/components/ui/FormError'
import type { TranslationKey } from '@/i18n'
import { doctorApi, doctorKeys } from '../api'
import { AnswerView, type ChartTabTarget } from './AnswerView'
import { useAskStore, type AskEntry } from './askStore'
import { useHandedQuestion } from '@/features/command/useHandedQuestion'

const MAX_CHARS = 500
const EXAMPLES: TranslationKey[] = ['doctor.ask.example1', 'doctor.ask.example2', 'doctor.ask.example3', 'doctor.ask.example4']
const NO_ENTRIES: AskEntry[] = []

function Bubble({ entry, onOpenTab }: { entry: AskEntry; onOpenTab: (tab: ChartTabTarget) => void }) {
  const { t } = useTranslation()
  return (
    <li className="space-y-2">
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-line text-white shadow-[0_6px_18px_-8px_rgba(11,92,173,0.6)] sm:max-w-[75%]">
          <span className="sr-only">{t('doctor.ask.you')}: </span>
          {entry.question}
        </p>
      </div>
      <div className="flex justify-start">
        <div className="w-full max-w-[92%] rounded-2xl rounded-bl-md border border-line bg-white px-4 py-3 shadow-card sm:max-w-[85%]">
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
      </div>
    </li>
  )
}

/**
 * v2 Phase 4, "Ask the chart" as a chat: the doctor asks in plain words (Bangla or English)
 * and each answer comes from this patient's record only, with its sources. The conversation
 * lives in memory while the doctor moves between this page and the chart.
 */
export function AskChartPage() {
  const { t } = useTranslation()
  const { patientId = '' } = useParams()
  const navigate = useNavigate()
  const inputId = useId()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const [question, setQuestion] = useState('')
  const entries = useAskStore((s) => s.byPatient[patientId] ?? NO_ENTRIES)
  const { add, update, clear } = useAskStore.getState()
  const counter = useRef(entries.length)

  const profile = useQuery({
    queryKey: doctorKeys.profile(patientId),
    queryFn: () => doctorApi.profile(patientId),
    select: (res) => res.data,
  })

  const ask = useMutation({
    mutationFn: ({ text }: { id: string; text: string }) => doctorApi.askChart(patientId, text),
    onMutate: ({ id, text }) => add(patientId, { id, question: text, result: null, error: null }),
    onSuccess: (res, { id }) => update(patientId, id, { result: res.data }),
    onError: (error, { id }) => update(patientId, id, { error }),
    onSettled: () => inputRef.current?.focus(),
  })

  // Keep the newest message in view.
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' })
  }, [entries.length, ask.isPending])

  const send = (text = question) => {
    const clean = text.trim()
    if (clean.length < 3 || ask.isPending) return
    counter.current += 1
    ask.mutate({ id: `${patientId}-q${counter.current}`, text: clean })
    setQuestion('')
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    send()
  }
  // A question from the command bar ("does he have diabetes?") is asked straight away.
  useHandedQuestion((handed) => send(handed))
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }
  const openTab = (tab: ChartTabTarget) => navigate(`/doctor/patients/${patientId}?tab=${tab}`)
  const chartLink = `/doctor/patients/${patientId}`

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-9rem)] max-w-3xl flex-col">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <Link
          to={chartLink}
          className="inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <ArrowLeft aria-hidden className="h-4 w-4" />
          {t('doctor.ask.backToChart')}
        </Link>
        {entries.length > 0 && (
          <button
            type="button"
            onClick={() => clear(patientId)}
            disabled={ask.isPending}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate hover:bg-surface-soft focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50"
          >
            <RotateCcw aria-hidden className="h-3.5 w-3.5" />
            {t('doctor.ask.newChat')}
          </button>
        )}
      </header>

      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-brand">
          <MessageCircleQuestion aria-hidden className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-black text-ink">{t('doctor.ask.title')}</h1>
          <p className="text-sm text-slate">
            {profile.data ? t('doctor.ask.about', { name: profile.data.fullName, uhid: profile.data.uhid }) : t('doctor.ask.subtitle')}
          </p>
        </div>
      </div>

      {profile.isError ? (
        <div className="space-y-3">
          <FormError error={profile.error} />
          <Link to={chartLink} className="text-sm font-semibold text-brand hover:underline">
            {t('doctor.ask.backToChart')}
          </Link>
        </div>
      ) : (
        <>
          <section aria-labelledby={`${inputId}-log`} className="flex-1">
            <h2 id={`${inputId}-log`} className="sr-only">
              {t('doctor.ask.title')}
            </h2>
            {entries.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line bg-white px-5 py-8 text-center">
                <p className="text-sm text-slate">{t('doctor.ask.empty')}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {EXAMPLES.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => send(t(key))}
                      className="rounded-full border border-line bg-white px-3 py-1.5 text-[13px] text-body transition hover:border-brand/40 hover:bg-brand/5 hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
                    >
                      {t(key)}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ol role="log" className="space-y-5">
                {entries.map((entry) => (
                  <Bubble key={entry.id} entry={entry} onOpenTab={openTab} />
                ))}
              </ol>
            )}
            <div ref={endRef} />
          </section>

          <form onSubmit={onSubmit} className="sticky bottom-0 mt-4 bg-linear-to-t from-surface-soft via-surface-soft to-transparent pt-3 pb-2">
            <div className="rounded-2xl border border-line bg-white shadow-card transition focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/10">
              <label htmlFor={inputId} className="sr-only">
                {t('doctor.ask.label')}
              </label>
              <div className="flex items-end gap-2 p-2">
                <textarea
                  id={inputId}
                  ref={inputRef}
                  rows={1}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={onKeyDown}
                  placeholder={t('doctor.ask.placeholder')}
                  maxLength={MAX_CHARS}
                  readOnly={ask.isPending}
                  aria-busy={ask.isPending}
                  className="max-h-40 min-h-11 flex-1 resize-none bg-transparent px-2 py-2.5 text-[15px] leading-6 text-ink outline-none field-sizing-content placeholder:text-faint read-only:opacity-60"
                />
                <button
                  type="submit"
                  disabled={ask.isPending || question.trim().length < 3}
                  aria-label={t('doctor.ask.send')}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand text-white shadow-brand transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-40"
                >
                  {ask.isPending ? <LoaderCircle aria-hidden className="h-5 w-5 motion-safe:animate-spin" /> : <SendHorizontal aria-hidden className="h-5 w-5" />}
                </button>
              </div>
            </div>
            <p className="mt-2 flex items-start gap-1.5 px-1 text-[11px] leading-relaxed text-faint">
              <ShieldCheck aria-hidden className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600" />
              {t('doctor.ask.privacy')}
            </p>
          </form>
        </>
      )}
    </div>
  )
}
