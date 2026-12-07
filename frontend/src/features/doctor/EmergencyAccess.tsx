import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Siren, Users, Zap } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { Textarea } from '@/components/ui/Textarea'
import { ApiError } from '@/lib/api'
import { formatNumber } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage'
import { doctorApi } from './api'
import type { BreakGlassResult, NomineeCodeRequest, SearchResult } from './types'

const MIN_REASON = 20
const DETAILED_REASON = 60

/** The server's rule too: enough characters and at least three words. */
function reasonOk(reason: string, min: number): boolean {
  const text = reason.trim()
  return text.length >= min && text.split(/\s+/).length >= 3
}

interface EmergencyAccessProps {
  patient: SearchResult
  onNomineeCode: (request: NomineeCodeRequest, reason: string) => void
  onOpened: (result: BreakGlassResult) => void
  /** Opened already, e.g. when the patient was found by face and cannot share a code. */
  startOpen?: boolean
}

/**
 * For a patient who cannot share the consent code. One reason, two ways in: a code to
 * the patient's confirmed nominees (normal access), or break-glass (read-only, at once).
 * Neither is ever refused; both are told to the patient and recorded for review.
 */
export function EmergencyAccess({ patient, onNomineeCode, onOpened, startOpen = false }: EmergencyAccessProps) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const [open, setOpen] = useState(startOpen)
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  // Past today's allowance the server asks for more detail; from then on, so do we.
  const [detailed, setDetailed] = useState(false)
  // The longer reason is a break-glass rule only; a nominee code needs the usual one.
  const validFor = (breakGlassAction: boolean) => reasonOk(reason, breakGlassAction && detailed ? DETAILED_REASON : MIN_REASON)
  const valid = validFor(detailed)

  const nominee = useMutation({
    mutationFn: () => doctorApi.emergencyNominee({ uhid: patient.uhid, reason: reason.trim() }),
    onSuccess: (res) => onNomineeCode(res.data, reason.trim()),
  })
  const breakGlass = useMutation({
    mutationFn: () => doctorApi.breakGlass({ uhid: patient.uhid, reason: reason.trim() }),
    onSuccess: (res) => onOpened(res.data),
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'DETAILED_REASON_REQUIRED') setDetailed(true)
    },
  })
  const busy = nominee.isPending || breakGlass.isPending
  const error = breakGlass.error ?? nominee.error

  const run = (action: typeof nominee | typeof breakGlass) => {
    setTouched(true)
    if (!validFor(action === breakGlass) || busy) return
    nominee.reset()
    breakGlass.reset()
    action.mutate()
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-red-300 px-4 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
      >
        <Siren aria-hidden className="h-4 w-4" />
        {t('doctor.emergency.open')}
      </button>
    )
  }

  return (
    <section aria-labelledby="emergency-title" className="space-y-4 rounded-2xl border border-red-200 bg-red-50/60 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white shadow-sm">
          <Siren aria-hidden className="h-5 w-5" />
        </span>
        <div>
          <h3 id="emergency-title" className="font-black text-red-800">
            {t('doctor.emergency.title')}
          </h3>
          <p className="mt-0.5 text-sm text-red-900/80">{t('doctor.emergency.body')}</p>
        </div>
      </div>

      <Textarea
        label={t('doctor.emergency.reasonLabel')}
        placeholder={t('doctor.emergency.reasonPlaceholder')}
        name="emergencyReason"
        rows={3}
        value={reason}
        onChange={(e) => setReason(e.target.value.slice(0, 500))}
        onBlur={() => setTouched(true)}
        error={touched && !valid ? (detailed ? t('doctor.emergency.reasonDetailed') : t('doctor.emergency.reasonInvalid')) : undefined}
        hint={
          <>
            {detailed ? t('doctor.emergency.reasonDetailed') : t('doctor.emergency.reasonHint')}{' '}
            <span className="tabular-nums">({t('doctor.emergency.reasonCount', { count: formatNumber(reason.trim().length, lang) })})</span>
          </>
        }
      />

      {error != null && <FormError error={error} />}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col rounded-xl border border-line bg-white p-4">
          <p className="flex items-center gap-2 text-sm font-bold text-ink">
            <Users aria-hidden className="h-4 w-4 text-brand" />
            {t('doctor.emergency.nomineeTitle')}
          </p>
          <p className="mt-1 flex-1 text-xs text-slate">
            {patient.hasNominee ? t('doctor.emergency.nomineeBody') : t('doctor.emergency.nomineeNone')}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            disabled={!patient.hasNominee || busy}
            onClick={() => run(nominee)}
          >
            {nominee.isPending ? t('doctor.emergency.sending') : t('doctor.emergency.nomineeSend')}
          </Button>
        </div>
        <div className="flex flex-col rounded-xl border border-red-200 bg-white p-4">
          <p className="flex items-center gap-2 text-sm font-bold text-red-800">
            <Zap aria-hidden className="h-4 w-4 text-red-600" />
            {t('doctor.emergency.breakGlassTitle')}
          </p>
          <p className="mt-1 flex-1 text-xs text-slate">{t('doctor.emergency.breakGlassBody')}</p>
          <Button variant="danger" size="sm" className="mt-3" disabled={busy} onClick={() => run(breakGlass)}>
            {breakGlass.isPending ? t('doctor.emergency.opening') : t('doctor.emergency.breakGlassAction')}
          </Button>
        </div>
      </div>

      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={busy}>
          {t('doctor.emergency.close')}
        </Button>
      </div>
    </section>
  )
}
