import { useTranslation } from 'react-i18next'
import { BadgeCheck, CircleAlert, X } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import type { TranslationKey } from '@/i18n'
import { useLanguage } from '@/i18n/useLanguage'
import { formatNumber } from '@/lib/format'
import { formatSchedule, slotKeys } from '@/features/clinical/schedule'
import type { ParsedLine, ParsedMed, RxSource } from '../types'

const SOURCE_LABEL: Record<RxSource, TranslationKey> = {
  'healthnexus-med': 'doctor.visit.quickSourceModel',
  gemini: 'doctor.visit.quickSourceGemini',
  rules: 'doctor.visit.quickSourceRules',
}

/** Morning / noon / night as three small cells, the dose in each (the "1+0+1" at a glance). */
function ScheduleCells({ schedule }: { schedule: number[] }) {
  const { t } = useTranslation()
  const keys = slotKeys(schedule.length)
  if (schedule.length !== 3 && schedule.length !== 4) return <span className="font-mono text-sm font-semibold text-ink">{formatSchedule(schedule)}</span>
  return (
    <span role="img" className="inline-flex overflow-hidden rounded-lg ring-1 ring-line" aria-label={`${t('clinical.schedule.label')}: ${formatSchedule(schedule)}`}>
      {schedule.map((amount, i) => (
        <span
          key={keys[i]}
          aria-hidden
          className={`flex w-11 flex-col items-center py-1 ${i > 0 ? 'border-l border-line' : ''} ${amount > 0 ? 'bg-teal/10 text-teal' : 'bg-white text-faint'}`}
        >
          <span className="text-sm font-black leading-none tabular-nums">{formatSchedule([amount])}</span>
          <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide">{t(`clinical.schedule.${keys[i]}`)}</span>
        </span>
      ))}
    </span>
  )
}

function MedCard({ med }: { med: ParsedMed }) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const course = med.prn
    ? t('clinical.schedule.asNeeded')
    : med.ongoing
      ? t('doctor.visit.quickOngoing')
      : med.days === 1
        ? t('doctor.visit.quickOneDay')
        : med.days
          ? t('doctor.visit.quickDays', { days: formatNumber(med.days, lang) })
          : null
  const timing = med.timing === 'after_food' ? t('clinical.schedule.afterFood') : med.timing === 'before_food' ? t('clinical.schedule.beforeFood') : null

  return (
    <li className="flex flex-col gap-2.5 rounded-xl border border-line bg-white px-3.5 py-3 transition hover:border-brand/30 hover:shadow-card sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 items-start gap-2.5 sm:flex-1">
        {med.verified ? (
          <BadgeCheck aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
        ) : (
          <CircleAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        )}
        <div className="min-w-0">
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-[15px] font-bold text-ink">{med.brand}</span>
            {[med.strength, med.form].filter(Boolean).map((part, i) => (
              <span key={`${i}-${part}`} className="text-xs font-semibold text-slate">{part}</span>
            ))}
          </p>
          {med.verified && med.generic ? (
            <p className="text-xs text-slate">{t('doctor.visit.quickGeneric', { generic: med.generic })}</p>
          ) : (
            <p className="text-xs font-semibold text-amber-700">{t('doctor.visit.quickNotInList')}</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-7.5 sm:shrink-0 sm:pl-0">
        {med.schedule && med.schedule.length > 0 && <ScheduleCells schedule={med.schedule} />}
        {(timing || course) && (
          <span className="flex flex-col text-xs leading-snug">
            {timing && <span className="font-semibold text-body">{timing}</span>}
            {course && <span className="text-slate">{course}</span>}
          </span>
        )}
      </div>
    </li>
  )
}

/** What was read, medicine by medicine, with whether the drug list confirmed it. */
export function RxReadBack({ lines, onClose }: { lines: ParsedLine[]; onClose: () => void }) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const meds = lines.flatMap((l) => l.meds)
  const unchecked = meds.filter((m) => !m.verified).length
  const sources = [...new Set(lines.map((l) => l.source))]

  return (
    <div className="rx-rise rounded-2xl border border-teal/25 bg-linear-to-b from-teal/6 to-white p-3.5 sm:p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold text-ink">{t('doctor.visit.quickFilled', { count: formatNumber(meds.length, lang) })}</p>
          <p className={`mt-0.5 text-xs ${unchecked > 0 ? 'font-semibold text-amber-700' : 'text-slate'}`}>
            {unchecked > 0 ? t('doctor.visit.quickCheckSome', { count: formatNumber(unchecked, lang) }) : t('doctor.visit.quickCheckAll')}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('doctor.visit.quickDismiss')}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate transition hover:bg-surface-soft focus-visible:outline-2 focus-visible:outline-brand"
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <ul className="mt-3 space-y-2">
        {meds.map((m, i) => (
          <MedCard key={`${m.brand}-${i}`} med={m} />
        ))}
      </ul>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate">
        {t('doctor.visit.quickReadBy')}
        {sources.map((s) => (
          <Badge key={s} tone={s === 'healthnexus-med' ? 'teal' : 'neutral'}>
            {t(SOURCE_LABEL[s])}
          </Badge>
        ))}
      </p>
    </div>
  )
}
