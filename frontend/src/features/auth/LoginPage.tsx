import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AuthLayout } from './AuthLayout'
import { DemoAccounts } from './DemoAccounts'
import { loginSchema, type LoginValues } from './schemas'
import { authApi } from './api'
import { fromState, routeForUser } from './redirect'
import { useSignOutReason } from './useSignOutReason'
import { useAuthStore } from '@/stores/auth'
import { Input } from '@/components/ui/Input'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { SlowServerHint } from '@/components/ui/SlowServerHint'
import { wakeServer } from '@/lib/api'
import { ADMIN_LOGIN_URL } from '@/lib/sites'

export function LoginPage() {
  useEffect(wakeServer, [])
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const setAuth = useAuthStore((s) => s.setAuth)
  const signOutReason = useSignOutReason()
  // Set when an admin signs in here: they are pointed to the console, not sent there silently.
  const [adminElsewhere, setAdminElsewhere] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) })

  const mutation = useMutation({
    mutationFn: (values: LoginValues) => authApi.login(values),
    onMutate: () => setAdminElsewhere(false),
    onSuccess: ({ data }) => {
      // Admins work in the separate admin console: no admin session on the public site.
      if (data.user.role === 'admin') {
        setAdminElsewhere(true)
        return
      }
      setAuth(data.user, data.accessToken, data.refreshToken)
      navigate(routeForUser(data.user, fromState(location.state)), { replace: true })
    },
  })

  return (
    <AuthLayout
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      footer={
        <>
          {t('auth.login.newHere')}{' '}
          <Link to="/register" className="font-semibold text-brand hover:underline">
            {t('auth.login.createAccount')}
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="space-y-4" noValidate>
        {signOutReason && !mutation.isError && !adminElsewhere && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 text-sm font-medium ${
              signOutReason === 'suspended'
                ? 'border-red-200 bg-red-50 text-red-600'
                : 'border-amber-200 bg-amber-50 text-amber-700'
            }`}
          >
            {signOutReason === 'suspended' ? t('errors.accountSuspended') : t('errors.sessionExpired')}
          </div>
        )}
        {mutation.isError && <FormError error={mutation.error} />}
        {adminElsewhere && (
          <div role="status" className="rounded-xl border border-brand/20 bg-brand/5 px-4 py-3 text-sm text-ink">
            <p className="font-medium">{t('auth.login.adminElsewhere')}</p>
            <a
              href={ADMIN_LOGIN_URL}
              className="mt-2.5 inline-flex items-center justify-center rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              {t('auth.login.openAdmin')}
            </a>
          </div>
        )}

        <Input
          label={t('auth.login.identifierLabel')}
          placeholder={t('auth.login.identifierPlaceholder')}
          autoComplete="username"
          error={errors.identifier?.message}
          {...register('identifier')}
        />

        <div>
          <PasswordInput
            label={t('auth.login.passwordLabel')}
            placeholder={t('auth.login.passwordPlaceholder')}
            autoComplete="current-password"
            error={errors.password?.message}
            {...register('password')}
          />
          <div className="mt-2 text-right">
            <Link to="/forgot-password" className="text-xs font-semibold text-brand hover:underline">
              {t('auth.login.forgot')}
            </Link>
          </div>
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={mutation.isPending}>
          {mutation.isPending ? t('auth.login.submitting') : t('auth.login.submit')}
        </Button>
        <SlowServerHint active={mutation.isPending} />
      </form>

      <DemoAccounts
        onPick={(values) => mutation.mutate(values)}
        pending={mutation.isPending ? mutation.variables.identifier : undefined}
        disabled={mutation.isPending}
      />
    </AuthLayout>
  )
}
