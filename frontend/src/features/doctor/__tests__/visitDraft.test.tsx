import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { i18n } from '@/i18n'
import { renderPage, renderRoutes } from '@/test/render'
import { envelope, mockApi } from '@/test/mockApi'
import { useAuthStore } from '@/stores/auth'
import { useToastStore } from '@/stores/toast'
import { useLogout } from '@/features/auth/useLogout'
import type { AuthUser } from '@/types/api'
import type { ClinicalProfile } from '../types'
import { NewVisitForm } from '../NewVisitForm'
import { readVisitDraft } from '../visitDraft'

const DOCTOR: AuthUser = {
  id: 'u-d',
  email: 'ayesha.karim@hn.bd',
  phone: '01710000001',
  role: 'doctor',
  status: 'active',
  doctor: { id: 'd1', bmdcNumber: 'A-29871', fullName: 'Dr. Ayesha Karim' },
}

const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString()

const PROFILE: ClinicalProfile = {
  id: 'p1',
  uhid: 'BD-2026-01240',
  fullName: 'Nasrin Akter',
  dateOfBirth: '2000-03-14T00:00:00.000Z',
  gender: 'female',
  bloodGroup: 'A-',
  allergies: [],
  chronicDiseases: [],
  consentExpiresAt: inMinutes(25),
}

const draftKeys = () => Object.keys(sessionStorage).filter((k) => k.startsWith('healthnexus-visit-draft:'))

function backend(profile: ClinicalProfile = PROFILE) {
  return mockApi({
    'GET /auth/me': { body: envelope(DOCTOR) },
    'GET /doctor/patients': { body: envelope([]) },
    'GET /doctor/patients/p1': { body: envelope(profile) },
    'GET /doctor/patients/p1/records': { body: envelope([], { total: 0, page: 1, limit: 10 }) },
    'GET /doctor/patients/p1/lab-reports': { body: envelope([], { total: 0, page: 1, limit: 10 }) },
    'GET /doctor/patients/p1/ai-overview': {
      body: envelope({ summary: 'No visits recorded yet.', alerts: [], model: 'demo-rule-based', visitCount: 0, generatedAt: new Date().toISOString() }),
    },
    'POST /doctor/records': { status: 201, body: envelope({ id: 'r-new', diagnosis: 'Pneumonia', createdAt: new Date().toISOString() }) },
    'POST /auth/logout': { body: envelope(null) },
  })
}

beforeEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.getState().setAuth(DOCTOR, 'access', 'refresh')
  useToastStore.setState({ toasts: [] })
})

describe('visit draft', () => {
  it('brings a typed diagnosis back after the form is closed and opened again', async () => {
    backend()
    const first = renderPage(<NewVisitForm profile={PROFILE} />)
    await userEvent.type(screen.getByLabelText('Diagnosis'), 'Pneumonia')
    // Closed straight after the last keystroke: the waiting save must not be lost.
    first.unmount()

    expect(readVisitDraft('p1')?.diagnosis).toBe('Pneumonia')
    renderPage(<NewVisitForm profile={PROFILE} />)
    await waitFor(() => expect(screen.getByLabelText('Diagnosis')).toHaveValue('Pneumonia'))
  })

  it('keeps drafts per patient: another patient starts empty', async () => {
    backend()
    const first = renderPage(<NewVisitForm profile={PROFILE} />)
    await userEvent.type(screen.getByLabelText('Diagnosis'), 'Pneumonia')
    first.unmount()

    renderPage(<NewVisitForm profile={{ ...PROFILE, id: 'p2' }} />)
    expect(screen.getByLabelText('Diagnosis')).toHaveValue('')
  })

  it('forgets the draft once the visit is saved', async () => {
    const { calls } = backend()
    renderPage(<NewVisitForm profile={PROFILE} />)
    await userEvent.type(screen.getByLabelText('Diagnosis'), 'Pneumonia')
    await userEvent.type(screen.getByLabelText('Clinical note'), 'Crackles.')
    await userEvent.click(screen.getByRole('button', { name: 'Save visit' }))

    expect(await screen.findByText('Visit saved')).toBeInTheDocument()
    expect(calls.filter((c) => c.path === '/doctor/records')).toHaveLength(1)
    // Also after the debounce: a save still waiting must not write the visit back.
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(draftKeys()).toEqual([])
  })

  it('offers a printable prescription of exactly what was saved', async () => {
    backend()
    renderPage(<NewVisitForm profile={PROFILE} />)
    await userEvent.type(screen.getByLabelText('Diagnosis'), 'Pneumonia')
    await userEvent.type(screen.getByLabelText('Clinical note'), 'Crackles.')
    await userEvent.type(screen.getByLabelText('Medicine'), 'Amoxicillin')
    await userEvent.type(screen.getByLabelText('Dose'), '500 mg')
    await userEvent.type(screen.getByLabelText('Frequency'), 'TDS')
    // Saving a prescription is a second call.
    mockApi({
      'POST /doctor/records': { status: 201, body: envelope({ id: 'r-new', diagnosis: 'Pneumonia', createdAt: '2026-12-10T05:00:00Z' }) },
      'POST /doctor/records/r-new/prescription': { status: 201, body: envelope({ id: 'rx', recordId: 'r-new', createdAt: '' }) },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Save visit' }))

    const print = vi.fn()
    vi.stubGlobal('print', print)
    await userEvent.click(await screen.findByRole('button', { name: 'Print prescription' }))
    expect(print).toHaveBeenCalledOnce()

    const sheet = document.querySelector('.rx-print')!
    expect(sheet.textContent).toContain('Nasrin Akter')
    expect(sheet.textContent).toContain('BD-2026-01240')
    expect(sheet.textContent).toContain('Dr. Ayesha Karim')
    expect(sheet.textContent).toContain('BMDC reg. no. A-29871')
    expect(sheet.textContent).toContain('Pneumonia')
    expect(sheet.textContent).toContain('Amoxicillin')
    expect(sheet.textContent).toContain('TDS')
  })

  it('wipes every draft on sign-out', async () => {
    backend()
    sessionStorage.setItem('healthnexus-visit-draft:u-d:p1', JSON.stringify({ diagnosis: 'Pneumonia' }))
    sessionStorage.setItem('healthnexus-visit-draft:u-d:p2', JSON.stringify({ diagnosis: 'Asthma' }))
    sessionStorage.setItem('unrelated', 'kept')
    function SignOut() {
      const logout = useLogout()
      return (
        <button type="button" onClick={() => logout.mutate()}>
          Sign out
        </button>
      )
    }
    renderPage(<SignOut />, { routes: [{ path: '*', element: <p>Signed out</p> }] })

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText('Signed out')).toBeInTheDocument()
    expect(draftKeys()).toEqual([])
    expect(sessionStorage.getItem('unrelated')).toBe('kept')
  })
})

describe('access ending soon', () => {
  const endingToasts = () => useToastStore.getState().toasts.filter((t) => /ends in/.test(t.message) || /শেষ হবে/.test(t.message))

  it('warns once when 5 minutes or less are left, not on every refresh', async () => {
    backend({ ...PROFILE, consentExpiresAt: inMinutes(4.5) })
    const { client } = renderRoutes(routes, '/doctor/patients/p1')
    await screen.findByRole('heading', { level: 1, name: 'Nasrin Akter' })

    await waitFor(() => expect(endingToasts()).toHaveLength(1))
    expect(endingToasts()[0].message).toBe('Access to this chart ends in 5 minutes. Save the visit now; an unsaved draft is kept.')

    await client.refetchQueries({ queryKey: ['doctor', 'patient', 'p1', 'profile'] })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(endingToasts()).toHaveLength(1)
  })

  it('stays quiet with plenty of time left', async () => {
    backend()
    renderRoutes(routes, '/doctor/patients/p1')
    await screen.findByRole('heading', { level: 1, name: 'Nasrin Akter' })
    expect(endingToasts()).toHaveLength(0)
  })

  it('uses Bangla digits, and does not mention saving under read-only emergency access', async () => {
    await i18n.changeLanguage('bn')
    backend({ ...PROFILE, consentExpiresAt: inMinutes(3.5), accessKind: 'emergency' })
    renderRoutes(routes, '/doctor/patients/p1')
    await screen.findByRole('heading', { level: 1, name: 'Nasrin Akter' })

    await waitFor(() => expect(endingToasts()).toHaveLength(1))
    expect(endingToasts()[0].message).toBe('এই চার্টের জরুরি অ্যাক্সেস ৪ মিনিটে শেষ হবে।')
  })
})
