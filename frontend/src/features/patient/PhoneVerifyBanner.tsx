import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { authApi, meQueryKey, type PhoneCodeSent } from '@/features/auth/api'
import { PhoneCodeForm } from '@/features/auth/PhoneCodeForm'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/stores/toast'
import { patientKeys } from './api'

/**
 * Accounts made before phone verification existed are asked, without blocking anything,
 * to confirm their number: doctors' consent codes go to it. Hidden once confirmed, and
 * for this visit after "Not now".
 */
export function PhoneVerifyBanner() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const [dismissed, setDismissed] = useState(false)
  const [sent, setSent] = useState<PhoneCodeSent | null>(null)

  // A session saved before this field existed has no value for it: fetch the account once
  // (nothing else refreshes a patient's stored user) so the banner can decide.
  const unknown = user?.role === 'patient' && user.phoneVerifiedAt === undefined
  const me = useQuery({ queryKey: meQueryKey, queryFn: () => authApi.me(), enabled: unknown, staleTime: Infinity })
  useEffect(() => {
    if (unknown && me.data) setUser(me.data.data)
  }, [unknown, me.data, setUser])

  const send = useMutation({
    mutationFn: async () => (await authApi.sendAccountCode()).data,
    onSuccess: setSent,
  })

  // Only an explicit null means "not verified".
  if (!user || user.role !== 'patient' || user.phoneVerifiedAt !== null || dismissed) return null

  const confirmed = async () => {
    toast.success(t('patient.phoneBanner.done'))
    try {
      setUser((await authApi.me()).data)
    } catch {
      // The server has confirmed it; show that even if the profile could not be re-read.
      setUser({ ...user, phoneVerifiedAt: new Date().toISOString() })
    }
    await queryClient.invalidateQueries({ queryKey: patientKeys.profile() })
  }

  return (
    <section
      aria-label={t('patient.phoneBanner.title')}
      className="mb-6 rounded-2xl border border-brand/20 bg-gradient-to-br from-brand/[0.05] via-white to-teal/[0.05] px-5 py-4 shadow-card"
    >
      {sent ? (
        <div className="mx-auto max-w-md py-2">
          <PhoneCodeForm
            compact
            phone={user.phone}
            devOtp={sent.devOtp}
            onVerify={async (code) => {
              await authApi.verifyAccountPhone(code)
              await confirmed()
            }}
            onResend={async () => (await authApi.sendAccountCode()).data}
            footer={
              <button
                type="button"
                onClick={() => setDismissed(true)}
                className="font-semibold text-slate hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                {t('patient.phoneBanner.later')}
              </button>
            }
          />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <Smartphone aria-hidden className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <h2 className="font-bold text-ink">
              {t('patient.phoneBanner.title')}
            </h2>
            <p className="mt-0.5 text-slate">{t('patient.phoneBanner.body', { phone: user.phone })}</p>
            {send.isError && (
              <div className="mt-2">
                <FormError error={send.error} />
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setDismissed(true)}>
              {t('patient.phoneBanner.later')}
            </Button>
            <Button size="sm" onClick={() => send.mutate()} disabled={send.isPending}>
              {send.isPending ? t('patient.phoneBanner.sending') : t('patient.phoneBanner.action')}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
