import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AuthLayout } from './AuthLayout'
import { forgotSchema, resetSchema, type ForgotValues, type ResetValues } from './schemas'
import { authApi } from './api'
import { Input } from '@/components/ui/Input'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { parseAccount, type AccountTarget } from '@/lib/identifier'
import { ApiError } from '@/lib/api'
import { formatNumber } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage'
import { RESEND_AFTER_SECONDS, useResendTimer, type ResendTimer } from './useResendTimer'

type Step = 'request' | 'reset' | 'done'

export function ForgotPasswordPage() {
  const { t } = useTranslation()
  const [step, setStep] = useState<Step>('request')
  const [target, setTarget] = useState<AccountTarget | null>(null)
  // One wait for the whole page: the server allows one code a minute per account, so
  // switching from email to phone straight away would be refused without a word.
  const timer = useResendTimer(0)

  const subtitle =
    step === 'request'
      ? t('auth.forgot.subtitleRequest')
      : step === 'done'
        ? t('auth.forgot.subtitleDone')
        : target?.kind === 'phone'
          ? t('auth.forgot.subtitleResetPhone', { target: target.value })
          : t('auth.forgot.subtitleResetEmail', { target: target?.value ?? '' })

  return (
    <AuthLayout
      title={step === 'done' ? t('auth.forgot.titleDone') : t('auth.forgot.titleRequest')}
      subtitle={subtitle}
      footer={
        <Link to="/login" className="font-semibold text-brand hover:underline">
          {t('auth.forgot.backToLogin')}
        </Link>
      }
    >
      {step === 'request' && (
        <RequestForm
          defaultValue={target?.value}
          wait={timer.left}
          onSent={(sent) => {
            setTarget(sent)
            timer.restart()
            setStep('reset')
          }}
        />
      )}
      {step === 'reset' && target && (
        <ResetForm
          target={target}
          timer={timer}
          onDone={() => setStep('done')}
          onChangeTarget={() => setStep('request')}
        />
      )}
      {step === 'done' && (
        <Link
          to="/login"
          className="inline-flex w-full items-center justify-center rounded-xl bg-brand px-7 py-3 text-[15px] font-semibold text-white shadow-brand transition-all duration-150 hover:-translate-y-0.5 hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {t('auth.forgot.goToLogin')}
        </Link>
      )}
    </AuthLayout>
  )
}

interface RequestFormProps {
  defaultValue?: string
  /** Seconds before another code may be asked for (0 = now). */
  wait: number
  onSent: (target: AccountTarget) => void
}

function RequestForm({ defaultValue, wait, onSent }: RequestFormProps) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotValues>({ resolver: zodResolver(forgotSchema), defaultValues: { identifier: defaultValue ?? '' } })

  const mutation = useMutation({
    mutationFn: (target: AccountTarget) => authApi.forgotPassword(target.value),
    onSuccess: (_res, target) => onSent(target),
  })

  // Out of codes for this hour: whoever already has one still needs somewhere to type it.
  const limited = mutation.error instanceof ApiError && mutation.error.code === 'RESET_LIMIT' ? mutation.variables : undefined

  const submit = (values: ForgotValues) => {
    const target = parseAccount(values.identifier)
    if (target) mutation.mutate(target)
  }

  return (
    <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
      {mutation.isError && <FormError error={mutation.error} />}
      <Input
        label={t('auth.forgot.identifierLabel')}
        placeholder={t('auth.forgot.identifierPlaceholder')}
        autoComplete="username"
        hint={t('auth.forgot.identifierHint')}
        error={errors.identifier?.message}
        {...register('identifier')}
      />
      <Button type="submit" size="lg" className="w-full" disabled={mutation.isPending || wait > 0}>
        {mutation.isPending ? t('auth.forgot.sending') : t('auth.forgot.send')}
      </Button>
      {limited && (
        <button
          type="button"
          onClick={() => onSent(limited)}
          className="w-full text-center text-[13px] font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {t('auth.forgot.haveCode')}
        </button>
      )}
      {wait > 0 && (
        <p aria-live="polite" className="text-center text-[13px] text-slate">
          {t('auth.forgot.resendIn', { seconds: formatNumber(wait, lang) })}
        </p>
      )}
    </form>
  )
}

function ResetForm({
  target,
  timer,
  onDone,
  onChangeTarget,
}: {
  target: AccountTarget
  timer: ResendTimer
  onDone: () => void
  onChangeTarget: () => void
}) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetValues>({ resolver: zodResolver(resetSchema) })

  const mutation = useMutation({
    mutationFn: (values: ResetValues) =>
      authApi.resetPassword({ identifier: target.value, code: values.code, newPassword: values.newPassword }),
    onSuccess: onDone,
  })

  const resend = useMutation({
    mutationFn: () => authApi.forgotPassword(target.value),
    onSuccess: timer.restart,
  })

  return (
    <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="space-y-4" noValidate>
      {mutation.isError && <FormError error={mutation.error} />}
      {resend.isError && <FormError error={resend.error} />}
      <Input
        label={t('auth.forgot.codeLabel')}
        autoComplete="one-time-code"
        inputMode="numeric"
        maxLength={6}
        placeholder="••••••"
        error={errors.code?.message}
        {...register('code')}
      />
      {target.kind === 'email' && <p className="-mt-2 text-[13px] text-slate">{t('auth.forgot.emailHint')}</p>}
      <PasswordInput
        label={t('auth.forgot.newPassword')}
        placeholder={t('auth.forgot.newPasswordPlaceholder')}
        autoComplete="new-password"
        error={errors.newPassword?.message}
        {...register('newPassword')}
      />
      <Button type="submit" size="lg" className="w-full" disabled={mutation.isPending}>
        {mutation.isPending ? t('auth.forgot.updating') : t('auth.forgot.update')}
      </Button>

      <div className="flex flex-col items-center gap-1.5 pt-1 text-[13px]">
        <p aria-live="polite" className="min-h-5 text-slate">
          {resend.isSuccess && timer.left > RESEND_AFTER_SECONDS - 5 ? t('auth.forgot.resent') : ''}
        </p>
        {timer.left > 0 ? (
          <span className="text-slate">{t('auth.forgot.resendIn', { seconds: formatNumber(timer.left, lang) })}</span>
        ) : (
          <button
            type="button"
            onClick={() => resend.mutate()}
            disabled={resend.isPending}
            className="font-semibold text-brand hover:underline disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {resend.isPending ? t('auth.forgot.sending') : t('auth.forgot.resend')}
          </button>
        )}
        <button
          type="button"
          onClick={onChangeTarget}
          className="font-semibold text-slate hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {t('auth.forgot.changeTarget')}
        </button>
      </div>
    </form>
  )
}
