import { useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { FlaskConical, MessageSquareText } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { OtpInput } from '@/components/ui/OtpInput'
import { ApiError } from '@/lib/api'
import { formatNumber } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage'
import type { PhoneCodeSent } from './api'
import { RESEND_AFTER_SECONDS, useResendTimer } from './useResendTimer'

interface PhoneCodeFormProps {
  phone: string
  /** The code from the last send, shown only in demo mode (no real SMS). */
  devOtp?: string
  /** Check the code; a rejection keeps the form open with the error. */
  onVerify: (code: string) => Promise<unknown>
  /** Send a new code to the same number. */
  onResend: () => Promise<PhoneCodeSent>
  /** Extra action under the buttons, e.g. "change number". */
  footer?: ReactNode
  /** Tighter layout for use inside a page card instead of the auth screen. */
  compact?: boolean
}

/**
 * The "enter the SMS code" step: six digit boxes that submit when full, a resend that
 * waits as long as the server does, and the demo-mode hint when no SMS really went out.
 */
export function PhoneCodeForm({ phone, devOtp, onVerify, onResend, footer, compact = false }: PhoneCodeFormProps) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const timer = useResendTimer()
  const [code, setCode] = useState('')
  const [demoCode, setDemoCode] = useState(devOtp)

  const verify = useMutation({ mutationFn: onVerify, onError: () => setCode('') })
  const resend = useMutation({
    mutationFn: onResend,
    onSuccess: (sent) => {
      setDemoCode(sent.devOtp)
      setCode('')
      verify.reset()
      timer.restart()
    },
  })
  // Too many wrong guesses: this code is spent, only a new one helps. (Other 429s, such
  // as the per-IP limit, pass with time, so they do not lock the boxes.)
  const locked = verify.error instanceof ApiError && verify.error.code === 'OTP_LOCKED'

  const submit = (value: string) => {
    if (value.length === 6 && !locked && !verify.isPending) verify.mutate(value)
  }

  return (
    <div className={`text-center ${compact ? 'space-y-4' : 'space-y-5'}`}>
      {!compact && (
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand/8 text-brand">
          <MessageSquareText aria-hidden className="h-7 w-7" />
        </span>
      )}
      <div>
        <h2 className="text-lg font-black text-ink">{t('auth.phoneCheck.codeTitle')}</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate">{t('auth.phoneCheck.codeBody', { phone })}</p>
      </div>

      {demoCode && (
        <div className="mx-auto flex max-w-md flex-wrap items-center justify-center gap-3 rounded-xl border border-dashed border-teal/40 bg-teal/6 px-4 py-3 text-sm">
          <FlaskConical aria-hidden className="h-4 w-4 text-teal" />
          <span>
            <strong className="text-teal">{t('auth.phoneCheck.demoTitle')}:</strong>{' '}
            {t('auth.phoneCheck.demoBody', { code: demoCode })}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={locked || verify.isPending}
            onClick={() => {
              setCode(demoCode)
              submit(demoCode)
            }}
          >
            {t('auth.phoneCheck.useCode')}
          </Button>
        </div>
      )}

      <OtpInput
        value={code}
        onChange={setCode}
        onComplete={submit}
        label={t('auth.phoneCheck.codeLabel')}
        autoFocus
        invalid={verify.isError}
        disabled={locked}
        // Read-only (not disabled) while checking, so focus stays in the boxes for a retry.
        readOnly={verify.isPending}
      />

      {verify.isError && <FormError error={verify.error} />}
      {resend.isError && <FormError error={resend.error} />}

      <Button
        size="lg"
        className="w-full"
        onClick={() => submit(code)}
        disabled={code.length !== 6 || locked || verify.isPending}
      >
        {verify.isPending ? t('auth.phoneCheck.verifying') : t('auth.phoneCheck.verify')}
      </Button>

      <div className="flex flex-col items-center gap-1.5 text-[13px]">
        <p aria-live="polite" className="min-h-5 text-slate">
          {resend.isSuccess && timer.left > RESEND_AFTER_SECONDS - 5 ? t('auth.phoneCheck.resent') : ''}
        </p>
        {timer.left > 0 ? (
          <span className="text-slate">{t('auth.phoneCheck.resendIn', { seconds: formatNumber(timer.left, lang) })}</span>
        ) : (
          <button
            type="button"
            onClick={() => resend.mutate()}
            disabled={resend.isPending || verify.isPending}
            className="font-semibold text-brand hover:underline disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {resend.isPending ? t('auth.phoneCheck.sending') : t('auth.phoneCheck.resend')}
          </button>
        )}
        {footer}
      </div>
    </div>
  )
}
