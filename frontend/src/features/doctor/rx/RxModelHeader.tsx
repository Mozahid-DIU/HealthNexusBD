import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Cpu, ExternalLink } from 'lucide-react'
import { formatNumber } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage'
import { MODEL_FACTS } from './modelFacts'

function Fact({ value, label, note }: { value: string; label: string; note?: string }) {
  return (
    <div className="rounded-xl bg-white/6 px-3.5 py-3 ring-1 ring-white/10">
      <p className="text-xl font-black tracking-tight text-white tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs font-medium text-white/75">{label}</p>
      {note && <p className="mt-1 text-[11px] text-teal-200/90">{note}</p>}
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
    <div id={id} className="relative mt-4 border-t border-white/10 pt-4">
      <div className="grid gap-2.5 sm:grid-cols-3">
        <Fact value={pct(MODEL_FACTS.fieldAccuracy)} label={t('doctor.visit.quickFactFields')} />
        <Fact
          value={pct(MODEL_FACTS.wrongGeneric)}
          label={t('doctor.visit.quickFactWrongGeneric')}
          note={t('doctor.visit.quickFactGemini', { value: pct(MODEL_FACTS.geminiWrongGeneric) })}
        />
        <Fact value={formatNumber(MODEL_FACTS.brands, lang)} label={t('doctor.visit.quickFactBrands')} />
      </div>
      <p className="mt-2.5 text-[11px] text-white/60">
        {t('doctor.visit.quickFactTest', { lines: formatNumber(MODEL_FACTS.testLines, lang) })}
      </p>
      <ol className="mt-3 grid gap-2 text-xs text-white/85 sm:grid-cols-3">
        {steps.map((step, i) => (
          <li key={step} className="flex gap-2">
            <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal/25 text-[11px] font-bold text-teal-100">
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
        className="mt-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold text-teal-200 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        {t('doctor.visit.quickModelCard')}
        <ExternalLink aria-hidden className="h-3.5 w-3.5" />
        <span className="sr-only">{t('doctor.visit.quickOpensNewTab')}</span>
      </a>
    </div>
  )
}

/** The dark band at the top of the quick entry: which model reads the lines, and its record. */
export function RxModelHeader({ titleId }: { titleId: string }) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const [open, setOpen] = useState(false)
  const aboutId = useId()

  return (
    <header className="relative overflow-hidden bg-linear-to-br from-navy via-[#0d2a4f] to-brand-dark px-4 py-4 text-white sm:px-5">
      {/* Atmosphere: a faint dot grid and a teal glow, both decorative. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.18] bg-[radial-gradient(rgba(255,255,255,0.55)_1px,transparent_1px)] bg-size-[14px_14px]"
      />
      <span aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-teal/30 blur-3xl" />

      <div className="relative flex flex-wrap items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-teal to-brand shadow-[0_8px_24px_-6px_rgba(15,163,163,0.7)] ring-1 ring-white/25">
          <Cpu aria-hidden className="h-5.5 w-5.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="flex flex-wrap items-center gap-2 text-[15px] font-extrabold leading-tight tracking-tight">
            {t('doctor.visit.quickTitle')}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-0.5 text-[11px] font-bold ring-1 ring-white/20">
              <span aria-hidden className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-300 opacity-75 motion-safe:animate-ping" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-300" />
              </span>
              {t('doctor.visit.quickPoweredBy', { model: MODEL_FACTS.name })}
            </span>
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-white/75">
            {t('doctor.visit.quickModelLine', { base: MODEL_FACTS.base, brands: formatNumber(MODEL_FACTS.brands, lang) })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={open ? aboutId : undefined}
          className="order-last inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 sm:order-none sm:w-auto text-xs font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/18 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {t('doctor.visit.quickAbout')}
          <ChevronDown aria-hidden className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {open && <AboutModel id={aboutId} />}
    </header>
  )
}
