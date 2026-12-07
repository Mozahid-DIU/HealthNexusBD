import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Check, ShieldCheck } from 'lucide-react'
import type { TranslationKey } from '@/i18n'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { Input } from '@/components/ui/Input'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { ApiError } from '@/lib/api'
import { formatNumber } from '@/lib/format'
import { useLanguage } from '@/i18n/useLanguage'
import { useAuthStore } from '@/stores/auth'
import { authApi } from './api'
import { PhoneCodeForm } from './PhoneCodeForm'
import { routeForUser } from './redirect'
import { patientSchema, phoneSchema, type PatientValues, type PhoneValues } from './schemas'
import { SlowServerHint } from '@/components/ui/SlowServerHint'

type Step =
  | { name: 'phone'; phone?: string; error?: unknown }
  | { name: 'code'; phone: string; devOtp?: string }
  | { name: 'details'; phone: string; phoneToken: string }

interface SentCode {
  phone: string
  devOtp?: string
  expiresAt: number
}

const STEPS: Array<{ name: Step['name']; label: TranslationKey }> = [
  { name: 'phone', label: 'auth.register.stepPhone' },
  { name: 'code', label: 'auth.register.stepCode' },
  { name: 'details', label: 'auth.register.stepDetails' },
]

/**
 * Patient sign-up in three steps: the mobile number, the SMS code that proves it, then
 * the rest of the details. Proving the number first matters: doctors later ask for the
 * patient's consent by SMS to exactly this number.
 */
export function PatientRegistration() {
  const [step, setStep] = useState<Step>({ name: 'phone' })
  // The last code sent and still unused: going back and keeping the same number returns
  // to it instead of asking for another SMS (which the one-a-minute rule would refuse).
  const [lastSent, setLastSent] = useState<SentCode | null>(null)

  const sendTo = (phone: string, devOtp: string | undefined, expiresInMinutes: number) => {
    setLastSent({ phone, devOtp, expiresAt: Date.now() + expiresInMinutes * 60_000 })
    setStep({ name: 'code', phone, devOtp })
  }
  const reusable = (phone: string) =>
    lastSent && lastSent.phone === phone && lastSent.expiresAt > Date.now() ? lastSent : null

  return (
    <>
      <Stepper current={step.name} />
      {step.name === 'phone' && (
        <PhoneStep
          defaultPhone={step.phone}
          error={step.error}
          reusable={reusable}
          onSent={sendTo}
          onReuse={(sent) => setStep({ name: 'code', phone: sent.phone, devOtp: sent.devOtp })}
        />
      )}
      {step.name === 'code' && (
        <CodeStep
          phone={step.phone}
          devOtp={step.devOtp}
          onVerified={(phoneToken) => {
            setLastSent(null) // that code is used up now
            setStep({ name: 'details', phone: step.phone, phoneToken })
          }}
          onChangePhone={() => setStep({ name: 'phone', phone: step.phone })}
        />
      )}
      {step.name === 'details' && (
        <DetailsStep
          phone={step.phone}
          phoneToken={step.phoneToken}
          onChangePhone={(error) => setStep({ name: 'phone', phone: step.phone, error })}
        />
      )}
    </>
  )
}

function Stepper({ current }: { current: Step['name'] }) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const at = STEPS.findIndex((s) => s.name === current)
  return (
    <>
      {/* Each step replaces the last, so screen readers hear which one is now showing. */}
      <p className="sr-only" aria-live="polite">
        {t('auth.register.stepStatus', { step: formatNumber(at + 1, lang), name: t(STEPS[at].label) })}
      </p>
      <ol aria-label={t('auth.register.steps')} className="mb-6 flex items-center gap-2">
        {STEPS.map((s, i) => {
          const done = i < at
          const active = i === at
          return (
            <li key={s.name} aria-current={active ? 'step' : undefined} className="flex flex-1 items-center gap-2">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${
                  done ? 'bg-teal text-white' : active ? 'bg-brand text-white shadow-brand' : 'bg-surface-soft text-slate ring-1 ring-line'
                }`}
              >
                {done ? <Check aria-hidden className="h-4 w-4" /> : formatNumber(i + 1, lang)}
              </span>
              <span className={`text-[13px] font-semibold ${active ? 'text-ink' : 'text-slate'}`}>
                {t(s.label)}
                {done && <span className="sr-only"> ({t('auth.register.stepDone')})</span>}
              </span>
              {i < STEPS.length - 1 && (
                <span aria-hidden className={`h-px flex-1 ${done ? 'bg-teal/60' : 'bg-line'}`} />
              )}
            </li>
          )
        })}
      </ol>
    </>
  )
}

function PhoneStep({
  defaultPhone,
  error,
  reusable,
  onSent,
  onReuse,
}: {
  defaultPhone?: string
  error?: unknown
  reusable: (phone: string) => SentCode | null
  onSent: (phone: string, devOtp: string | undefined, expiresInMinutes: number) => void
  onReuse: (sent: SentCode) => void
}) {
  const { t } = useTranslation()
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PhoneValues>({ resolver: zodResolver(phoneSchema), defaultValues: { phone: defaultPhone ?? '' } })

  const send = useMutation({
    mutationFn: (phone: string) => authApi.registerPhone(phone),
    onSuccess: ({ data }, phone) => onSent(phone, data.devOtp, data.expiresInMinutes),
  })

  const submit = (phone: string) => {
    const sent = reusable(phone)
    if (sent) onReuse(sent)
    else send.mutate(phone)
  }

  return (
    <form onSubmit={handleSubmit((v) => submit(v.phone))} className="space-y-4" noValidate>
      <div>
        <h2 className="text-lg font-black text-ink">{t('auth.register.phoneTitle')}</h2>
        <p className="mt-1 text-sm text-slate">{t('auth.register.phoneBody')}</p>
      </div>
      {send.isError ? <FormError error={send.error} /> : error != null && <FormError error={error} />}
      <Input
        label={t('auth.register.phone')}
        placeholder={t('auth.register.phonePlaceholder')}
        autoComplete="tel"
        inputMode="tel"
        // Back from a later step: focus would otherwise be lost with the button that left.
        autoFocus={defaultPhone !== undefined}
        error={errors.phone?.message}
        {...register('phone')}
      />
      <Button type="submit" size="lg" className="w-full" disabled={send.isPending}>
        {send.isPending ? t('auth.register.sendingCode') : t('auth.register.sendCode')}
      </Button>
      <SlowServerHint active={send.isPending} />
    </form>
  )
}

function CodeStep({
  phone,
  devOtp,
  onVerified,
  onChangePhone,
}: {
  phone: string
  devOtp?: string
  onVerified: (phoneToken: string) => void
  onChangePhone: () => void
}) {
  const { t } = useTranslation()
  return (
    <PhoneCodeForm
      phone={phone}
      devOtp={devOtp}
      onVerify={async (code) => onVerified((await authApi.verifyRegisterPhone(phone, code)).data.phoneToken)}
      onResend={async () => (await authApi.registerPhone(phone)).data}
      footer={<ChangePhoneButton onClick={onChangePhone} label={t('auth.register.changePhone')} />}
    />
  )
}

function ChangePhoneButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="font-semibold text-slate hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      {label}
    </button>
  )
}

function DetailsStep({
  phone,
  phoneToken,
  onChangePhone,
}: {
  phone: string
  phoneToken: string
  onChangePhone: (error?: unknown) => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const setAuth = useAuthStore((s) => s.setAuth)
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PatientValues>({ resolver: zodResolver(patientSchema) })

  const create = useMutation({
    mutationFn: (values: PatientValues) => {
      // Optional fields left empty are not sent at all.
      const clean = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '' && v !== undefined))
      return authApi.register({ role: 'patient', phone, phoneToken, ...clean })
    },
    onSuccess: ({ data }) => {
      setAuth(data.user, data.accessToken, data.refreshToken)
      navigate(routeForUser(data.user), { replace: true })
    },
    onError: (error) => {
      // The proof of the number ran out (or was used): start again from the number.
      if (error instanceof ApiError && error.code === 'PHONE_NOT_VERIFIED') onChangePhone(error)
    },
  })

  return (
    <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4" noValidate>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal/30 bg-teal/6 px-4 py-3 text-sm">
        <span className="flex items-center gap-2 font-semibold text-ink">
          <ShieldCheck aria-hidden className="h-4 w-4 text-teal" />
          {t('auth.register.verifiedPhone', { phone })}
        </span>
        <ChangePhoneButton onClick={() => onChangePhone()} label={t('auth.register.changePhone')} />
      </div>

      {create.isError && <FormError error={create.error} />}

      <Input
        label={t('auth.register.fullName')}
        placeholder={t('auth.register.fullNamePatientPlaceholder')}
        autoComplete="name"
        autoFocus
        error={errors.fullName?.message}
        {...register('fullName')}
      />
      <Input
        label={t('auth.register.emailOptional')}
        placeholder={t('auth.register.emailPlaceholder')}
        type="email"
        autoComplete="email"
        hint={t('auth.register.emailHint')}
        error={errors.email?.message}
        {...register('email')}
      />
      <Input
        label={t('auth.register.nidOptional')}
        placeholder={t('auth.register.nidPlaceholder')}
        inputMode="numeric"
        hint={t('auth.register.nidHint')}
        error={errors.nid?.message}
        {...register('nid')}
      />
      <PasswordInput
        label={t('auth.register.password')}
        placeholder={t('auth.register.passwordPlaceholder')}
        autoComplete="new-password"
        error={errors.password?.message}
        {...register('password')}
      />

      <Button type="submit" size="lg" className="w-full" disabled={create.isPending}>
        {create.isPending ? t('auth.register.submitting') : t('auth.register.submit')}
      </Button>
    </form>
  )
}
