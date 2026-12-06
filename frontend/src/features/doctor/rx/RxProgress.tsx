import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, LoaderCircle } from 'lucide-react'
import { useLanguage } from '@/i18n/useLanguage'
import { formatNumber } from '@/lib/format'
import { MODEL_FACTS } from './modelFacts'

/** About when the backend moves from the drug-list search to the model (search takes ~20 ms). */
const SEARCH_MS = 700

/**
 * The stages of one parse request while it runs: drug-list search, the model reading, the
 * list check. It is one request, so the first stage is marked done after a short moment and
 * the last stays pending until the answer arrives.
 */
export function RxProgress() {
  const { t } = useTranslation()
  const lang = useLanguage()
  const [stage, setStage] = useState(0)
  useEffect(() => {
    const timer = window.setTimeout(() => setStage(1), SEARCH_MS)
    return () => window.clearTimeout(timer)
  }, [])

  const steps = [
    t('doctor.visit.quickStepFind', { brands: formatNumber(MODEL_FACTS.brands, lang) }),
    t('doctor.visit.quickStepRead', { model: MODEL_FACTS.name }),
    t('doctor.visit.quickStepCheck'),
  ]
  return (
    <ol aria-label={t('doctor.visit.quickReading')} className="space-y-2 rounded-xl border border-line bg-surface-soft/70 px-4 py-3">
      {steps.map((step, i) => {
        const done = i < stage
        const active = i === stage
        return (
          <li key={step} className={`flex items-center gap-2.5 text-sm ${done || active ? 'text-ink' : 'text-faint'}`}>
            <span
              aria-hidden
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                done ? 'bg-emerald-500 text-white' : active ? 'bg-brand/10 text-brand' : 'bg-line text-faint'
              }`}
            >
              {done ? <Check className="h-3 w-3" strokeWidth={3} /> : active ? <LoaderCircle className="h-3.5 w-3.5 motion-safe:animate-spin" /> : null}
            </span>
            <span className={active ? 'font-semibold' : ''}>{step}</span>
            <span className="sr-only">{done ? t('doctor.visit.quickStepDone') : active ? t('doctor.visit.quickStepNow') : ''}</span>
          </li>
        )
      })}
    </ol>
  )
}
