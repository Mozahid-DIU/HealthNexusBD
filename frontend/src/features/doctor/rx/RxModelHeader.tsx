import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ClipboardPen, ExternalLink } from 'lucide-react'
import { formatNumber } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage'
import { MODEL_FACTS } from './modelFacts'

function Fact({ value, label, note }: { value: string; label: string; note?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white px-3.5 py-3">
      <p className="text-xl font-extrabold tracking-tight text-ink tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-slate">{label}</p>
      {note && <p className="mt-1 text-[11px] font-semibold text-teal">{note}</p>}
    </div>
  )
}

/** What the model is and how well it did on its test, behind a disclosure. */
function AboutModel({ id }: { id: string }) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const pct = (n: number) => `${formatNumber(n, lang)}%`
  const steps = [t('doctor.visit.quickHowFind', { brands: formatNumber(MODEL_FACTS.brands, lang) }), t('doctor.visit.quickHowRead'), t('doctor.visit.quickHowCheck')]

  return (
    <div id={id} className="mt-4 border-t border-line pt-4">
      <p className="mb-3 text-xs leading-relaxed text-body">
        {t('doctor.visit.quickModelLine', { base: MODEL_FACTS.base, brands: formatNumber(MODEL_FACTS.brands, lang) })}
      </p>
      <div className="grid gap-2.5 sm:grid-cols-3">
        <Fact value={pct(MODEL_FACTS.fieldAccuracy)} label={t('doctor.visit.quickFactFields')} />
        <Fact
          value={pct(MODEL_FACTS.wrongGeneric)}
          label={t('doctor.visit.quickFactWrongGeneric')}
          note={t('doctor.visit.quickFactGemini', { value: pct(MODEL_FACTS.geminiWrongGeneric) })}
        />
        <Fact value={formatNumber(MODEL_FACTS.brands, lang)} label={t('doctor.visit.quickFactBrands')} />
      </div>
      <p className="mt-2.5 text-[11px] text-slate">
        {t('doctor.visit.quickFactTest', { lines: formatNumber(MODEL_FACTS.testLines, lang) })}
      </p>
      <ol className="mt-3 grid gap-2 text-xs text-body sm:grid-cols-3">
        {steps.map((step, i) => (
          <li key={step} className="flex gap-2">
            <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11px] font-bold text-brand">
              {formatNumber(i + 1, lang)}
            </span>
            {step}
          </li>
        ))}
      </ol>
      <a
        href={MODEL_FACTS.modelCardUrl}
        target="_blank"
        rel="noreferrer"
        className="mt-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {t('doctor.visit.quickModelCard')}
        <ExternalLink aria-hidden className="h-3.5 w-3.5" />
        <span className="sr-only">{t('doctor.visit.quickOpensNewTab')}</span>
      </a>
    </div>
  )
}

/** The band at the top of the quick entry: which model reads the lines; its record is behind a disclosure. */
export function RxModelHeader({ titleId }: { titleId: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const aboutId = useId()

  return (
    <header className="border-b border-line bg-surface-soft px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-brand">
          <ClipboardPen aria-hidden className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="flex flex-wrap items-center gap-2 text-[15px] font-bold leading-tight text-ink">
            {t('doctor.visit.quickTitle')}
            <span className="inline-flex items-center rounded-full border border-teal/30 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-teal">
              {t('doctor.visit.quickPoweredBy', { model: MODEL_FACTS.name })}
            </span>
          </h3>
          {/* One line on how to use it; how the model was made sits under "About the model". */}
          <p className="mt-1 text-xs leading-relaxed text-slate">{t('doctor.visit.quickModelShort')}</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={open ? aboutId : undefined}
          className="order-last inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 sm:order-none sm:w-auto text-xs font-semibold text-body transition hover:border-brand/40 hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {t('doctor.visit.quickAbout')}
          <ChevronDown aria-hidden className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {open && <AboutModel id={aboutId} />}
    </header>
  )
}
