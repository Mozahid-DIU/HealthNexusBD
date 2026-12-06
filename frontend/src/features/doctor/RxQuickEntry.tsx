import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { CornerDownLeft, ShieldCheck, WandSparkles } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { useLanguage } from '@/i18n/useLanguage'
import { formatNumber } from '@/lib/format'
import { toast } from '@/stores/toast'
import { doctorApi } from './api'
import { EXAMPLE_LINES } from './rx/modelFacts'
import { RxModelHeader } from './rx/RxModelHeader'
import { RxProgress } from './rx/RxProgress'
import { RxReadBack } from './rx/RxReadBack'
import type { ParsedLine } from './types'
import { rowFromParsed, type MedicationRow } from './visitForm'

const MAX_LINES = 15
const MAX_CHARS = 3000

/** Adds an example line to what is already written, on its own line. */
const withLine = (text: string, line: string): string => (text.trim() ? `${text.replace(/\s+$/, '')}\n${line}` : line)

/**
 * Quick prescription entry: the doctor writes lines the usual way ("Napa 500 1+1+1 খাবার
 * পরে ৫ দিন") and HealthNexus-Med (with Gemini and the rules as fallbacks) fills the
 * medicine rows below. Nothing is saved here; the rows go through the normal form and the
 * doctor's review.
 */
export function RxQuickEntry({ onFill, disabled }: { onFill: (rows: MedicationRow[]) => void; disabled?: boolean }) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const titleId = useId()
  const hintId = useId()
  const errorId = useId()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [result, setResult] = useState<ParsedLine[] | null>(null)
  const lineCount = text.split(/\r?\n/).filter((l) => l.trim()).length
  const tooMany = lineCount > MAX_LINES

  const parse = useMutation({
    mutationFn: async () => (await doctorApi.parsePrescription(text)).data.lines,
    // A new read replaces the last summary, even if this one finds nothing.
    onMutate: () => setResult(null),
    // The box stays read-only while reading; give the doctor the cursor back after.
    onSettled: () => inputRef.current?.focus(),
    onSuccess: (lines) => {
      const rows = lines.flatMap((l) => l.meds.map(rowFromParsed))
      if (rows.length === 0) {
        toast.error(t('doctor.visit.quickNothing'))
        return
      }
      onFill(rows)
      setResult(lines)
      setText('')
    },
  })

  const busy = disabled || parse.isPending
  const canSend = !busy && Boolean(text.trim()) && !tooMany
  const send = () => {
    if (canSend) parse.mutate()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.repeat) {
      e.preventDefault()
      send()
    }
  }
  const addExample = (line: string) => {
    setText((current) => withLine(current, line))
    inputRef.current?.focus()
  }

  return (
    <section aria-labelledby={titleId} className="overflow-hidden rounded-2xl border border-line bg-white shadow-card">
      <RxModelHeader titleId={titleId} />

      <div className="space-y-3 p-3.5 sm:p-4">
        <div
          className={`rounded-xl border bg-surface-soft/60 transition focus-within:bg-white focus-within:ring-4 ${
            tooMany ? 'border-red-400 focus-within:ring-red-100' : 'border-line focus-within:border-brand focus-within:ring-brand/10'
          }`}
        >
          <label htmlFor="rx-quick-lines" className="block px-4 pt-3 text-[13px] font-semibold text-body">
            {t('doctor.visit.quickLabel')}
          </label>
          <textarea
            id="rx-quick-lines"
            ref={inputRef}
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t('doctor.visit.quickPlaceholder')}
            maxLength={MAX_CHARS}
            disabled={disabled}
            readOnly={parse.isPending}
            aria-busy={parse.isPending}
            aria-invalid={tooMany}
            aria-describedby={tooMany ? `${hintId} ${errorId}` : hintId}
            className="block min-h-22 w-full resize-y bg-transparent px-4 py-2 font-mono text-[13.5px] leading-6 text-ink outline-none placeholder:font-sans placeholder:text-faint read-only:opacity-60 disabled:opacity-60"
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line/80 px-3 py-2">
            <p id={hintId} className="mr-auto flex items-center gap-2 text-xs text-faint">
              <span className={`tabular-nums ${tooMany ? 'font-semibold text-red-600' : ''}`}>
                {t('doctor.visit.quickLineCount', { count: formatNumber(lineCount, lang), max: formatNumber(MAX_LINES, lang) })}
              </span>
              <span aria-hidden className="hidden h-3 w-px bg-line sm:block" />
              <span className="hidden items-center gap-1 sm:inline-flex">
                <kbd className="rounded border border-line bg-white px-1.5 py-px font-sans text-[10px] font-semibold text-slate">Ctrl</kbd>
                <kbd className="inline-flex items-center rounded border border-line bg-white px-1.5 py-px text-slate">
                  <CornerDownLeft aria-hidden className="h-2.5 w-2.5" />
                  <span className="sr-only">Enter</span>
                </kbd>
                {t('doctor.visit.quickShortcut')}
              </span>
            </p>
            <Button size="sm" onClick={send} disabled={!canSend}>
              <WandSparkles aria-hidden className="h-4 w-4" />
              {parse.isPending ? t('doctor.visit.quickReading') : t('doctor.visit.quickFill')}
            </Button>
          </div>
        </div>
        {tooMany && (
          <p id={errorId} role="alert" className="text-xs font-medium text-red-600">
            {t('doctor.visit.quickTooMany', { max: formatNumber(MAX_LINES, lang) })}
          </p>
        )}

        {!parse.isPending && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate">{t('doctor.visit.quickTry')}</span>
            {EXAMPLE_LINES.map((line) => (
              <button
                key={line}
                type="button"
                onClick={() => addExample(line)}
                disabled={busy}
                aria-label={t('doctor.visit.quickAddExample', { line })}
                className="max-w-full rounded-full border border-line bg-white px-3 py-1 text-left font-mono wrap-break-word whitespace-normal text-[11.5px] text-body transition hover:border-brand/40 hover:bg-brand/5 hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-50"
              >
                {line}
              </button>
            ))}
          </div>
        )}

        {parse.isError && <FormError error={parse.error} />}
        {/* One live region that stays mounted, so progress and results are announced. */}
        <div role="status" aria-live="polite" className="empty:hidden">
          {parse.isPending && <RxProgress />}
          {result && !parse.isPending && <RxReadBack lines={result} onClose={() => setResult(null)} />}
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-faint">
          <ShieldCheck aria-hidden className="h-3.5 w-3.5 text-emerald-600" />
          {t('doctor.visit.quickPrivacy')}
        </p>
      </div>
    </section>
  )
}
