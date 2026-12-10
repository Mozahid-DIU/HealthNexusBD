import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ChevronRight, Circle, ClipboardList, X } from 'lucide-react'
import type { TranslationKey } from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import { patientApi, patientKeys } from './api'
import type { Nominee, PatientProfileDetail } from './types'

const DISMISS_KEY = 'healthnexus-profile-setup-hidden'

/** What a new patient has not filled in yet, in the order they are asked for. */
export function missingProfileSteps(profile: PatientProfileDetail, nominees: Nominee[]): TranslationKey[] {
  return [
    ...(!profile.bloodGroup ? ['patient.home.setupBloodGroup' as const] : []),
    ...(!profile.dateOfBirth ? ['patient.home.setupDob' as const] : []),
    ...(!Array.isArray(profile.allergies) || profile.allergies.length === 0 ? ['patient.home.setupAllergies' as const] : []),
    ...(nominees.length === 0 ? ['patient.home.setupNominee' as const] : []),
  ]
}

/** Storage can be unavailable (private mode): then the card simply shows again next time. */
function readHidden(userId: string): boolean {
  try {
    return localStorage.getItem(`${DISMISS_KEY}:${userId}`) === 'yes'
  } catch {
    return false
  }
}

function saveHidden(userId: string): void {
  try {
    localStorage.setItem(`${DISMISS_KEY}:${userId}`, 'yes')
  } catch {
    // Not fatal: hidden for this visit only.
  }
}

/**
 * A new patient's next step: the details doctors need in an emergency that are still
 * missing, with one link to the profile. Hidden once complete, or when dismissed.
 */
export function ProfileSetupCard({ className = '' }: { className?: string }) {
  const { t } = useTranslation()
  const userId = useAuthStore((s) => s.user?.id ?? '')
  const [hidden, setHidden] = useState(() => readHidden(userId))
  const profile = useQuery({ queryKey: patientKeys.profile(), queryFn: () => patientApi.profile(), enabled: !hidden })
  const nominees = useQuery({ queryKey: patientKeys.nominees(), queryFn: () => patientApi.nominees(), enabled: !hidden })

  if (hidden || !profile.data || !nominees.data) return null
  const steps = missingProfileSteps(profile.data.data, Array.isArray(nominees.data.data) ? nominees.data.data : [])
  if (steps.length === 0) return null

  const dismiss = () => {
    saveHidden(userId)
    setHidden(true)
  }

  return (
    <section
      aria-labelledby="profile-setup-heading"
      className={`relative rounded-2xl border border-brand/20 bg-linear-to-br from-brand/[0.06] to-teal/[0.05] p-5 ${className}`}
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('patient.home.setupDismiss')}
        title={t('patient.home.setupDismiss')}
        className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-xl text-slate transition hover:bg-white hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
      >
        <X aria-hidden className="h-4 w-4" />
      </button>
      <div className="flex items-start gap-3 pr-10">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand shadow-card">
          <ClipboardList aria-hidden className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 id="profile-setup-heading" className="text-[15px] font-bold text-ink">
            {t('patient.home.setupTitle')}
          </h2>
          <p className="mt-0.5 text-sm text-slate">{t('patient.home.setupBody')}</p>
        </div>
      </div>
      <ul className="mt-4 space-y-2 sm:pl-13">
        {steps.map((key) => (
          <li key={key} className="flex items-center gap-2.5 text-sm text-body">
            <Circle aria-hidden className="h-4 w-4 shrink-0 text-brand/50" />
            {t(key)}
          </li>
        ))}
      </ul>
      <Link
        to="/patient/profile"
        className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:ml-13"
      >
        {t('patient.home.setupAction')}
        <ChevronRight aria-hidden className="h-4 w-4" />
      </Link>
    </section>
  )
}
