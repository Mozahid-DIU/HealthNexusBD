import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, FlaskConical, LoaderCircle, ShieldCheck, Stethoscope, UserRound, type LucideIcon } from 'lucide-react'
import { ADMIN_LOGIN_URL } from '@/lib/sites'
import { IS_APP } from '@/lib/platform'
import type { LoginValues } from './schemas'

/** Set to false to take the one-click demo sign-ins off the website. */
const SHOW_DEMO_ACCOUNTS = true

/** Shared by the seeded demo accounts and already public in docs/SEED.md. Anyone who opens the page can use them. */
const DEMO_PASSWORD = 'Demo@1234'

const ACCOUNTS: { role: 'patient' | 'doctor' | 'lab'; email: string; name: string; icon: LucideIcon }[] = [
  { role: 'patient', email: 'karim@hn.bd', name: 'Karim Ahmed', icon: UserRound },
  { role: 'doctor', email: 'tanvir.ahmed@hn.bd', name: 'Dr. Tanvir Ahmed', icon: Stethoscope },
  { role: 'lab', email: 'pathcare@hn.bd', name: 'PathCare', icon: FlaskConical },
]

const TILE =
  'group flex min-h-14 w-full items-center gap-3 rounded-2xl border border-line bg-white px-3 py-2.5 text-left transition ' +
  'hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-[0_10px_24px_-12px_rgba(11,92,173,0.45)] ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ' +
  'disabled:pointer-events-none disabled:opacity-55 motion-reduce:hover:translate-y-0'

function TileBody({ icon: Icon, label, name, spin = false, after }: { icon: LucideIcon; label: string; name: string; spin?: boolean; after?: ReactNode }) {
  return (
    <>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/8 text-brand transition group-hover:bg-brand group-hover:text-white">
        {spin ? <LoaderCircle aria-hidden className="h-4.5 w-4.5 animate-spin" /> : <Icon aria-hidden className="h-4.5 w-4.5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-ink">{label}</span>{' '}
        <span className="block truncate text-xs text-slate">{name}</span>
      </span>
      {after}
    </>
  )
}

interface DemoAccountsProps {
  /** Signs in with these values, the same way the form does. */
  onPick: (values: LoginValues) => void
  /** The email being signed in, if any. */
  pending?: string
  disabled: boolean
}

/**
 * One-click sign-in for the demo accounts. The admin tile only opens the admin console: no admin
 * password is ever shipped to the browser, and an admin who is already signed in there goes straight in.
 */
export function DemoAccounts({ onPick, pending, disabled }: DemoAccountsProps) {
  const { t } = useTranslation()
  if (!SHOW_DEMO_ACCOUNTS || IS_APP) return null
  return (
    <section aria-labelledby="demo-accounts" className="mt-7">
      <h2 id="demo-accounts" className="flex items-center gap-3 text-xs font-semibold text-slate before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
        {t('auth.demo.title')}
      </h2>
      <div className="mt-4 grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2">
        {ACCOUNTS.map(({ role, email, name, icon }) => (
          <button key={role} type="button" disabled={disabled} onClick={() => onPick({ identifier: email, password: DEMO_PASSWORD })} className={TILE}>
            <TileBody icon={icon} label={t(`roles.${role}`)} name={name} spin={pending === email} />
          </button>
        ))}
        <a href={ADMIN_LOGIN_URL} className={TILE}>
          <TileBody icon={ShieldCheck} label={t('roles.admin')} name={t('auth.demo.admin')} after={<ArrowUpRight aria-hidden className="h-4 w-4 shrink-0 text-slate" />} />
        </a>
      </div>
    </section>
  )
}
