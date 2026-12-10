import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { FlaskConical, Info, Pill, SearchX, Stethoscope, UserRound } from 'lucide-react'
import type { TranslationKey } from '@/i18n'
import { useLanguage } from '@/i18n/useLanguage'
import { formatDate, formatNumber } from '@/lib/format'
import type { ChartAnswer, ChartCitation, ChartSourceKind } from '../types'

export type ChartTabTarget = 'records' | 'labs'

const KIND: Record<ChartSourceKind, { label: TranslationKey; icon: typeof Pill }> = {
  profile: { label: 'doctor.ask.kindProfile', icon: UserRound },
  visit: { label: 'doctor.ask.kindVisit', icon: Stethoscope },
  prescription: { label: 'doctor.ask.kindPrescription', icon: Pill },
  lab: { label: 'doctor.ask.kindLab', icon: FlaskConical },
}

const sourceId = (entryId: string, n: number) => `${entryId}-source-${n}`

/** The answer text, with each "[n]" shown as a small button that brings its source into view. */
function AnswerText({ text, entryId, onCite }: { text: string; entryId: string; onCite: (n: number) => void }) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const render = (line: string): ReactNode[] =>
    line.split(/(\[\d{1,2}\])/).map((part, i) => {
      const marker = /^\[(\d{1,2})\]$/.exec(part)
      if (!marker) return part
      const n = Number(marker[1])
      return (
        <button
          key={i}
          type="button"
          onClick={() => onCite(n)}
          aria-label={t('doctor.ask.sourceLabel', { n: formatNumber(n, lang) })}
          aria-controls={sourceId(entryId, n)}
          className="mx-0.5 inline-flex h-4.5 min-w-4.5 -translate-y-0.5 items-center justify-center rounded bg-brand/10 px-1 align-middle text-[10.5px] font-bold text-brand transition hover:bg-brand hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
        >
          {formatNumber(n, lang)}
        </button>
      )
    })
  const bullets = lines.every((l) => /^[-•*]\s/.test(l))
  if (bullets) {
    return (
      <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-body">
        {lines.map((l, i) => (
          <li key={i}>{render(l.replace(/^[-•*]\s+/, ''))}</li>
        ))}
      </ul>
    )
  }
  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-body">
      {lines.map((l, i) => (
        <p key={i}>{render(l.replace(/^[-•*]\s+/, '• '))}</p>
      ))}
    </div>
  )
}

function SourceCard({
  citation,
  entryId,
  highlighted,
  onOpenTab,
}: {
  citation: ChartCitation
  entryId: string
  highlighted: boolean
  onOpenTab: (tab: ChartTabTarget) => void
}) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const [open, setOpen] = useState(false)
  const { label, icon: Icon } = KIND[citation.kind]
  const long = citation.excerpt.length > 220
  const target: ChartTabTarget | null = citation.kind === 'lab' ? 'labs' : citation.kind === 'profile' ? null : 'records'

  return (
    <li
      id={sourceId(entryId, citation.n)}
      tabIndex={-1}
      className={`rounded-xl border bg-white px-3.5 py-3 outline-none transition ${highlighted ? 'border-brand ring-4 ring-brand/10' : 'border-line'}`}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex h-5 min-w-5 items-center justify-center rounded bg-brand/10 px-1 text-[11px] font-bold text-brand">{formatNumber(citation.n, lang)}</span>
        <Icon aria-hidden className="h-4 w-4 text-slate" />
        <span className="text-sm font-semibold text-ink">{citation.kind === 'profile' ? t(label) : citation.title}</span>
        <span className="text-xs text-slate">
          {citation.kind !== 'profile' && `${t(label)} · ${formatDate(citation.date, lang)}`}
        </span>
      </div>
      <p className={`mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate ${long && !open ? 'line-clamp-3' : ''}`}>{citation.excerpt}</p>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
        {long && (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="text-xs font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand">
            {open ? t('doctor.ask.showLess') : t('doctor.ask.showMore')}
          </button>
        )}
        {target && (
          <button type="button" onClick={() => onOpenTab(target)} className="text-xs font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand">
            {target === 'labs' ? t('doctor.ask.openLabs') : t('doctor.ask.openRecords')}
          </button>
        )}
      </div>
    </li>
  )
}

/** One answer: the text with numbered sources, "nothing in the record", or matching sources only. */
export function AnswerView({ entryId, result, onOpenTab }: { entryId: string; result: ChartAnswer; onOpenTab: (tab: ChartTabTarget) => void }) {
  const { t } = useTranslation()
  const [highlight, setHighlight] = useState<number | null>(null)
  const cite = (n: number) => {
    setHighlight(n)
    const el = document.getElementById(sourceId(entryId, n))
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
    el?.focus({ preventScroll: true })
  }

  if (result.mode === 'ai' && !result.found) {
    return (
      <div className="flex gap-3 rounded-xl border border-dashed border-line bg-surface-soft px-4 py-3">
        <SearchX aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-slate" />
        <div>
          <p className="text-sm font-semibold text-ink">{result.answer || t('doctor.ask.notFound')}</p>
          <p className="mt-0.5 text-xs text-slate">{t('doctor.ask.notFoundHint')}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {result.mode === 'ai' ? (
        <AnswerText text={result.answer} entryId={entryId} onCite={cite} />
      ) : (
        <p className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
          <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t('doctor.ask.searchOnly')}
        </p>
      )}
      {result.citations.length > 0 && (
        <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-faint">{t('doctor.ask.sources')}</p>
          <ol className="space-y-2">
            {result.citations.map((c) => (
              <SourceCard key={c.n} citation={c} entryId={entryId} highlighted={highlight === c.n} onOpenTab={onOpenTab} />
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}
