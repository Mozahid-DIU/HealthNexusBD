import type { ComponentType } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Bell, ChevronRight, FileText, FlaskConical, KeyRound, ShieldCheck, Sparkles, UserRound } from 'lucide-react'
import type { TranslationKey } from '@/i18n'
import { UhidCard } from '@/features/account/UhidCard'
import { displayName } from '@/features/account/displayName'
import { useLanguage } from '@/i18n/useLanguage'
import { formatNumber } from '@/lib/format'
import { useAuthStore } from '@/stores/auth'
import { patientApi, patientKeys } from './api'
import { PhoneVerifyBanner } from './PhoneVerifyBanner'
import { ProfileSetupCard } from './ProfileSetupCard'

interface Tile {
  to: string
  label: TranslationKey
  hint: TranslationKey
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  tone: string
  badge?: number
}

/**
 * The app's home for patients: the health ID and every main feature as a large tile, with
 * counts where something is waiting (a doctor's request, unread alerts).
 */
export function PatientAppHome() {
  const { t } = useTranslation()
  const lang = useLanguage()
  const user = useAuthStore((s) => s.user)
  const consent = useQuery({ queryKey: patientKeys.consent(), queryFn: () => patientApi.consent(), select: (res) => res.data })
  const inbox = useQuery({ queryKey: patientKeys.notifications(1), queryFn: () => patientApi.notifications(1) })
  const pending = consent.data?.pendingRequests.length ?? 0
  const unread = inbox.data?.data.unreadCount ?? 0

  const tiles: Tile[] = [
    { to: '/patient/records', label: 'dashboard.nav.records', hint: 'patient.app.recordsHint', icon: FileText, tone: 'bg-brand/10 text-brand' },
    { to: '/patient/lab-reports', label: 'dashboard.nav.labReports', hint: 'patient.app.labsHint', icon: FlaskConical, tone: 'bg-teal/10 text-teal' },
    { to: '/patient/assistant', label: 'dashboard.nav.assistant', hint: 'patient.app.assistantHint', icon: Sparkles, tone: 'bg-violet-100 text-violet-700' },
    { to: '/patient/consent', label: 'dashboard.nav.consent', hint: 'patient.app.consentHint', icon: KeyRound, tone: 'bg-amber-100 text-amber-700', badge: pending },
    { to: '/patient/notifications', label: 'dashboard.nav.notifications', hint: 'patient.app.notificationsHint', icon: Bell, tone: 'bg-rose-100 text-rose-700', badge: unread },
    { to: '/patient/audit', label: 'dashboard.nav.audit', hint: 'patient.app.auditHint', icon: ShieldCheck, tone: 'bg-emerald-100 text-emerald-700' },
    { to: '/patient/profile', label: 'dashboard.nav.profile', hint: 'patient.app.profileHint', icon: UserRound, tone: 'bg-slate-100 text-slate-700' },
  ]

  return (
    <div className="mx-auto max-w-xl space-y-5 pb-6">
      <div>
        <p className="text-sm text-slate">{t('patient.app.hello')}</p>
        <h1 className="text-2xl font-black tracking-tight text-ink">{user ? displayName(user) : ''}</h1>
      </div>
      <PhoneVerifyBanner />
      {user?.patient?.uhid && (
        <div>
          <UhidCard uhid={user.patient.uhid} holder={user.patient.fullName} bloodGroup={user.patient.bloodGroup} />
          <p className="mt-2 px-1 text-xs text-slate">{t('patient.home.uhidHint')}</p>
        </div>
      )}

      {pending > 0 && (
        <Link
          to="/patient/consent"
          className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 focus-visible:outline-2 focus-visible:outline-amber-600"
        >
          <KeyRound aria-hidden className="h-5 w-5 shrink-0" />
          <span className="flex-1">{t('patient.home.pendingAlert', { count: formatNumber(pending, lang) })}</span>
          <ChevronRight aria-hidden className="h-4 w-4" />
        </Link>
      )}

      <ProfileSetupCard />

      <nav aria-label={t('patient.app.features')} className="grid grid-cols-2 gap-3">
        {tiles.map(({ to, label, hint, icon: Icon, tone, badge }) => (
          <Link
            key={to}
            to={to}
            className="group relative flex min-h-32 odd:last:col-span-2 flex-col justify-between rounded-2xl border border-line bg-white p-4 shadow-card transition active:scale-[0.98] hover:border-brand/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${tone}`}>
              <Icon aria-hidden className="h-5.5 w-5.5" />
            </span>
            {badge ? (
              <span className="absolute right-3 top-3 min-w-6 rounded-full bg-red-600 px-1.5 py-0.5 text-center text-xs font-bold text-white">
                {formatNumber(badge, lang)}
              </span>
            ) : null}
            <span>
              <span className="block text-[15px] font-bold leading-tight text-ink">{t(label)}</span>
              <span className="mt-0.5 block text-xs text-slate">{t(hint)}</span>
            </span>
          </Link>
        ))}
      </nav>
    </div>
  )
}
