import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { i18n } from '@/i18n'
import { renderRoutes } from '@/test/render'
import { envelope, mockApi } from '@/test/mockApi'
import { useAuthStore } from '@/stores/auth'
import { missingProfileSteps } from '../ProfileSetupCard'
import type { AuthUser } from '@/types/api'
import type {
  AuditEntry,
  ConsentActivity,
  LabReport,
  MedicalRecordDetail,
  PatientNotification,
  PatientProfileDetail,
} from '../types'

const USER: AuthUser = {
  id: 'u-p',
  email: 'nasrin@hn.bd',
  phone: '01810000007',
  role: 'patient',
  status: 'active',
  patient: { id: 'p1', uhid: 'BD-2026-01240', fullName: 'Nasrin Akter', bloodGroup: 'A-' },
}

const META = (total: number) => ({ total, page: 1, limit: 10 })
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString()

const RECORD: MedicalRecordDetail = {
  id: 'r1',
  diagnosis: 'Type 1 Diabetes',
  content: 'Blood sugar stable. Continue insulin.',
  symptoms: ['fatigue', 'thirst'],
  followUpDate: '2026-12-01T00:00:00.000Z',
  createdAt: '2026-11-01T05:00:00Z',
  doctor: { fullName: 'Dr. Nusrat Jahan', specialization: 'Endocrinologist' },
  prescriptions: [
    {
      id: 'rx1',
      medications: [{ name: 'Insulin glargine', dose: '10 units', frequency: 'OD', duration: '90 days' }],
      recommendedTests: ['HbA1c'],
      notes: 'Check sugar twice daily',
      createdAt: '2026-11-01T05:10:00Z',
    },
  ],
  aiSummaries: [
    {
      id: 'ai1',
      summary: 'Working diagnosis: Type 1 Diabetes.',
      interactionAlerts: [],
      allergyAlerts: ['Documented allergy: Penicillin'],
      sideEffects: [
        {
          drug: 'Insulin glargine',
          en: { common: ['Low blood sugar: shaking, sweating, hunger'], serious: ['Confusion or fainting (very low sugar)'], advice: 'Change the injection spot each time.' },
          bn: { common: ['সুগার কমে যাওয়া: কাঁপুনি, ঘাম, খিদে'], serious: ['বিভ্রান্তি বা অজ্ঞান হওয়া (সুগার খুব কমে গেলে)'], advice: 'প্রতিবার ইনজেকশনের জায়গা বদলান।' },
        },
      ],
      model: 'demo-rule-based',
      generatedAt: '2026-11-01T05:20:00Z',
    },
  ],
}

const REPORT: LabReport = {
  id: 'lr1',
  testName: 'HbA1c',
  fileUrl: '/api/patient/lab-reports/lr1/file',
  lab: 'PathCare Diagnostics',
  isVerified: true,
  uploadedAt: '2026-11-02T06:00:00Z',
}

const CONSENT: ConsentActivity = {
  pendingRequests: [
    {
      requestId: 'req1',
      doctor: { fullName: 'Dr. Ayesha Karim', specialization: 'Cardiologist', bmdcNumber: 'A-29871' },
      reason: 'Follow-up consultation',
      requestedAt: new Date().toISOString(),
      expiresAt: inMinutes(5),
    },
  ],
  activeSessions: [
    {
      sessionId: 's1',
      doctor: { fullName: 'Dr. Tanvir Ahmed', specialization: null, bmdcNumber: 'A-31245' },
      grantedAt: new Date().toISOString(),
      expiresAt: inMinutes(25),
    },
  ],
}

const NOTICE: PatientNotification = {
  id: 'n1',
  type: 'lab_report',
  title: 'New lab report available',
  body: 'stored english body',
  params: { testName: 'HbA1c', labName: 'PathCare Diagnostics' },
  readAt: null,
  createdAt: '2026-11-02T06:00:00Z',
}

const PROFILE: PatientProfileDetail = {
  id: 'p1',
  uhid: 'BD-2026-01240',
  nid: '1990123456787',
  fullName: 'Nasrin Akter',
  email: 'nasrin@hn.bd',
  phone: '01810000007',
  phoneVerifiedAt: '2026-01-01T00:00:00Z',
  dateOfBirth: '2000-03-14T00:00:00.000Z',
  gender: 'female',
  bloodGroup: 'A-',
  allergies: ['Penicillin'],
  chronicDiseases: [],
  createdAt: '2026-01-01T00:00:00Z',
}

const AUDIT: AuditEntry[] = [
  { id: 'a1', action: 'view', by: 'Dr. Tanvir Ahmed', role: 'doctor', resource: 'patient_records:3', at: '2026-11-03T06:00:00Z' },
  { id: 'a2', action: 'create', by: 'PathCare Diagnostics', role: 'lab', resource: 'lab_report:x', at: '2026-11-02T06:00:00Z' },
]

/** Every patient endpoint, with sensible defaults; tests override what they need. */
function backend(over: Record<string, Parameters<typeof mockApi>[0][string]> = {}) {
  return mockApi({
    'GET /auth/me': { body: envelope(USER) },
    'GET /consent/requests': { body: envelope(CONSENT) },
    'GET /patient/notifications': { body: envelope({ notifications: [NOTICE], unreadCount: 1 }, META(1)) },
    'GET /patient/lab-reports': { body: envelope([REPORT], META(1)) },
    'GET /patient/records': { body: envelope([RECORD], META(1)) },
    'GET /patient/records/r1': { body: envelope(RECORD) },
    'GET /patient/lab-reports/lr1/file': { blob: '%PDF-1.4 test' },
    'GET /patient/audit': { body: envelope(AUDIT, META(2)) },
    'GET /patient/profile': { body: envelope(PROFILE) },
    'GET /patient/nominees': { body: envelope([]) },
    'POST /consent/requests/req1/deny': { body: envelope({ requestId: 'req1', status: 'denied' }) },
    'POST /consent/sessions/s1/revoke': { body: envelope({ sessionId: 's1', status: 'revoked' }) },
    'POST /patient/notifications/read-all': { body: envelope({ updated: 1 }) },
    'PATCH /patient/profile': { body: envelope({}) },
    ...over,
  })
}

beforeEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.getState().setAuth(USER, 'access', 'refresh')
})

describe('patient overview', () => {
  it('shows the ID card, live counts, a pending-consent alert and recent records', async () => {
    backend()
    renderRoutes(routes, '/patient')

    expect(await screen.findByText('BD-2026-01240')).toBeInTheDocument()
    expect(await screen.findByText('Pending access requests: 1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Review' })).toHaveAttribute('href', '/patient/consent')
    expect(await screen.findByRole('link', { name: /Type 1 Diabetes/ })).toHaveAttribute('href', '/patient/records/r1')
    const unread = screen.getByRole('link', { name: /Unread notifications/ })
    expect(within(unread).getByText('1')).toBeInTheDocument()
    expect(screen.getByText('Show this number to your doctor or lab')).toBeInTheDocument()
  })

  it('asks a new patient for what is missing from their profile, until dismissed', async () => {
    backend({ 'GET /patient/profile': { body: envelope({ ...PROFILE, bloodGroup: null, allergies: [] }) } })
    const { unmount } = renderRoutes(routes, '/patient')

    const card = await screen.findByRole('region', { name: 'Finish your health profile' })
    expect(within(card).getByText('Add your blood group')).toBeInTheDocument()
    expect(within(card).getByText('Add any allergies (skip if you have none)')).toBeInTheDocument()
    expect(within(card).getByText('Add an emergency nominee')).toBeInTheDocument()
    expect(within(card).queryByText('Add your date of birth')).not.toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Complete profile' })).toHaveAttribute('href', '/patient/profile')

    await userEvent.click(within(card).getByRole('button', { name: 'Hide this' }))
    expect(screen.queryByRole('region', { name: 'Finish your health profile' })).not.toBeInTheDocument()

    // Stays hidden on the next visit.
    unmount()
    renderRoutes(routes, '/patient')
    expect(await screen.findByText('BD-2026-01240')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Finish your health profile' })).not.toBeInTheDocument()
  })

  it('has no steps left once the profile is complete', () => {
    const nominee = { id: 'nm1', name: 'Salma', relation: 'spouse', phone: '01799000001', verifiedAt: null, createdAt: '2026-12-05T00:00:00Z' }
    expect(missingProfileSteps(PROFILE, [nominee])).toEqual([])
    expect(missingProfileSteps({ ...PROFILE, dateOfBirth: null }, [])).toEqual(['patient.home.setupDob', 'patient.home.setupNominee'])
  })

  it('shows the unread count on the bell', async () => {
    backend()
    renderRoutes(routes, '/patient')
    expect(await screen.findByRole('link', { name: 'Notifications, 1 unread' })).toBeInTheDocument()
  })

  it('caps the bell badge with Bangla digits', async () => {
    await i18n.changeLanguage('bn')
    backend({ 'GET /patient/notifications': { body: envelope({ notifications: [NOTICE], unreadCount: 150 }, META(150)) } })
    renderRoutes(routes, '/patient')
    const bell = await screen.findByRole('link', { name: /নোটিফিকেশন, ১৫০টি না-পড়া/ })
    expect(bell).toHaveTextContent('৯৯+')
  })
})

describe('medical records', () => {
  it('lists records and opens one with its prescription, keeping doctor-only AI alerts out', async () => {
    backend()
    const { router } = renderRoutes(routes, '/patient/records')

    await userEvent.click(await screen.findByRole('link', { name: /Type 1 Diabetes/ }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/patient/records/r1'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Type 1 Diabetes' })).toBeInTheDocument()
    expect(screen.getByText('Blood sugar stable. Continue insulin.')).toBeInTheDocument()
    const table = screen.getByRole('table')
    expect(within(table).getByText('Insulin glargine')).toBeInTheDocument()
    expect(screen.getByText('HbA1c')).toBeInTheDocument()
    // The clinical summary and its alerts are written for the doctor, not shown here.
    expect(screen.queryByText('Documented allergy: Penicillin')).not.toBeInTheDocument()
    expect(screen.queryByText('Working diagnosis: Type 1 Diabetes.')).not.toBeInTheDocument()
    expect(screen.getByText('1 Dec 2026')).toBeInTheDocument() // follow-up, a calendar date
  })

  it('explains the medicines’ side effects to the patient in their language', async () => {
    backend()
    renderRoutes(routes, '/patient/records/r1')
    const effects = await screen.findByRole('region', { name: 'Possible side effects of the medicines' })
    expect(within(effects).getByText('Low blood sugar: shaking, sweating, hunger')).toBeInTheDocument()
    expect(within(effects).getByText(/Do not stop or change a medicine/)).toBeInTheDocument()

    await userEvent.click(screen.getAllByRole('button', { name: 'বাংলা' })[0])

    const bn = await screen.findByRole('region', { name: 'ওষুধগুলোর সম্ভাব্য পার্শ্বপ্রতিক্রিয়া' })
    expect(within(bn).getByText('সুগার কমে যাওয়া: কাঁপুনি, ঘাম, খিদে')).toBeInTheDocument()
    expect(within(bn).getByText('বিভ্রান্তি বা অজ্ঞান হওয়া (সুগার খুব কমে গেলে)')).toBeInTheDocument()
    await i18n.changeLanguage('en')
  })

  it('shows a clear message for a record that does not exist', async () => {
    backend({ 'GET /patient/records/missing': { status: 404, body: { success: false, data: null, error: 'Record not found' } } })
    renderRoutes(routes, '/patient/records/missing')
    expect(await screen.findByText('This record could not be found.')).toBeInTheDocument()
    // Retrying cannot bring a missing record back; the way out is the back link.
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to records' })).toBeInTheDocument()
  })

  it('shows an empty state when there are no records', async () => {
    backend({ 'GET /patient/records': { body: envelope([], META(0)) } })
    renderRoutes(routes, '/patient/records')
    expect(await screen.findByText('No medical records yet')).toBeInTheDocument()
  })

  it('keeps the page number in the URL', async () => {
    const { calls } = backend({ 'GET /patient/records': { body: envelope([RECORD], { total: 25, page: 2, limit: 10 }) } })
    const { router } = renderRoutes(routes, '/patient/records?page=2')
    await screen.findByText('Page 2 of 3')
    expect(calls.some((c) => c.path === '/patient/records')).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(router.state.location.search).toBe('?page=3'))
  })
})

describe('lab reports', () => {
  it('opens the decrypted PDF in a viewer', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/patient/lab-reports')

    await userEvent.click(await screen.findByRole('button', { name: 'View: HbA1c' }))

    const dialog = await screen.findByRole('dialog', { name: 'HbA1c' })
    expect(within(dialog).getByTitle('HbA1c')).toHaveAttribute('src', 'blob:test')
    expect(calls.some((c) => c.path === '/patient/lab-reports/lr1/file')).toBe(true)
  })

  it('reports a failed download with a translated toast', async () => {
    backend({ 'GET /patient/lab-reports/lr1/file': { status: 404, body: { success: false, data: null, error: 'Lab report not found' } } })
    renderRoutes(routes, '/patient/lab-reports')

    await userEvent.click(await screen.findByRole('button', { name: 'Download: HbA1c' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Lab report not found')
  })
})

describe('consent center', () => {
  it('lists pending requests and active sessions with time left', async () => {
    backend()
    renderRoutes(routes, '/patient/consent')

    expect(await screen.findByText('Dr. Ayesha Karim')).toBeInTheDocument()
    expect(screen.getByText('Follow-up consultation')).toBeInTheDocument()
    expect(screen.getByText('Dr. Tanvir Ahmed')).toBeInTheDocument()
    expect(screen.getByText(/2[45] min left/)).toBeInTheDocument()
  })

  it('tells the patient how to allow a request: give the code, sent to their masked phone', async () => {
    backend()
    renderRoutes(routes, '/patient/consent')

    expect(
      await screen.findByText('To allow, tell Dr. Ayesha Karim the 6-digit code we sent to 018…07.'),
    ).toBeInTheDocument()
  })

  it('denies a request after confirmation', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/patient/consent')

    await userEvent.click(await screen.findByRole('button', { name: 'Deny: Dr. Ayesha Karim' }))
    const dialog = screen.getByRole('dialog', { name: 'Deny this request?' })
    expect(dialog).toHaveTextContent('Dr. Ayesha Karim')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deny' }))

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/consent/requests/req1/deny')).toBe(true))
    expect(await screen.findByText('Request denied')).toBeInTheDocument()
  })

  it('revokes a session, but not if the user cancels', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/patient/consent')

    await userEvent.click(await screen.findByRole('button', { name: 'Revoke access: Dr. Tanvir Ahmed' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(calls.some((c) => c.path.endsWith('/revoke'))).toBe(false)

    await userEvent.click(screen.getByRole('button', { name: 'Revoke access: Dr. Tanvir Ahmed' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Revoke access' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/consent/sessions/s1/revoke')).toBe(true))
  })

  it('shows a session in its last minute as ending, and keeps it revocable', async () => {
    backend({
      'GET /consent/requests': {
        body: envelope({ pendingRequests: [], activeSessions: [{ ...CONSENT.activeSessions[0], expiresAt: inMinutes(0.5) }] }),
      },
    })
    renderRoutes(routes, '/patient/consent')
    expect(await screen.findByText('Ending now')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Revoke access: Dr. Tanvir Ahmed' })).toBeEnabled()
  })

  it('keeps the dialog open until the list has refreshed, so a row cannot be handled twice', async () => {
    let consentCalls = 0
    let releaseRefetch!: () => void
    backend({
      'GET /consent/requests': () => {
        consentCalls += 1
        return { body: envelope(consentCalls === 1 ? CONSENT : { pendingRequests: [], activeSessions: CONSENT.activeSessions }) }
      },
    })
    const original = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/consent/requests') && consentCalls >= 1) {
        await new Promise<void>((r) => (releaseRefetch = r))
      }
      return original(input, init)
    })
    renderRoutes(routes, '/patient/consent')

    await userEvent.click(await screen.findByRole('button', { name: 'Deny: Dr. Ayesha Karim' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Deny' }))
    await screen.findByText('Request denied')
    expect(screen.getByRole('dialog')).toBeInTheDocument() // still refreshing

    releaseRefetch()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Deny: Dr. Ayesha Karim' })).not.toBeInTheDocument()
  })
})

describe('pagination edge', () => {
  it('jumps back to the last page when the URL points past the end', async () => {
    backend({ 'GET /patient/records': { body: envelope([], { total: 12, page: 9, limit: 10 }) } })
    const { router } = renderRoutes(routes, '/patient/records?page=9')
    await waitFor(() => expect(router.state.location.search).toBe('?page=2'))
  })
})

describe('notifications', () => {
  /** A stateful inbox: read-all really marks everything read, like the server. */
  function inbox(list: PatientNotification[]) {
    let items = list
    return {
      'GET /patient/notifications': () => ({
        body: envelope({ notifications: items, unreadCount: items.filter((n) => !n.readAt).length }, META(items.length)),
      }),
      'POST /patient/notifications/read-all': () => {
        items = items.map((n) => ({ ...n, readAt: n.readAt ?? '2026-11-16T06:00:00Z' }))
        return { body: envelope({ updated: 1 }) }
      },
    }
  }

  it('renders the message from params in the active language', async () => {
    backend(inbox([NOTICE]))
    renderRoutes(routes, '/patient/notifications')

    expect(await screen.findByText('Your HbA1c report from PathCare Diagnostics is ready to view.')).toBeInTheDocument()
    expect(screen.queryByText('stored english body')).not.toBeInTheDocument()
  })

  it('marks everything read on opening (the bell clears) but keeps new ones highlighted', async () => {
    const { calls } = backend(inbox([NOTICE]))
    renderRoutes(routes, '/patient/notifications')

    await screen.findByText('Your HbA1c report from PathCare Diagnostics is ready to view.')
    await waitFor(() => expect(screen.getByRole('link', { name: 'Notifications, 0 unread' })).toBeInTheDocument())
    expect(calls.filter((c) => c.path === '/patient/notifications/read-all')).toHaveLength(1)
    expect(screen.getByText('New')).toBeInTheDocument()
  })

  it('does not call read-all when nothing is unread', async () => {
    const { calls } = backend(inbox([{ ...NOTICE, readAt: '2026-11-03T06:00:00Z' }]))
    renderRoutes(routes, '/patient/notifications')

    await screen.findByText('Your HbA1c report from PathCare Diagnostics is ready to view.')
    expect(calls.some((c) => c.path === '/patient/notifications/read-all')).toBe(false)
    expect(screen.queryByText('New')).not.toBeInTheDocument()
  })

  it('explains doctor activity and links each notice to where the patient can act', async () => {
    const base = { title: 'x', body: 'x', readAt: '2026-11-03T06:00:00Z', createdAt: '2026-11-03T06:00:00Z' }
    backend(
      inbox([
        { ...base, id: 'c1', type: 'consent_request', params: { doctorName: 'Dr. Ayesha Karim' } },
        { ...base, id: 'g1', type: 'access_granted', params: { doctorName: 'Dr. Ayesha Karim', expiresAt: '2026-11-03T06:30:00Z' } },
        { ...base, id: 'v1', type: 'new_record', params: { doctorName: 'Dr. Ayesha Karim', diagnosis: 'Migraine', recordId: 'r1' } },
      ]),
    )
    renderRoutes(routes, '/patient/notifications')

    const request = await screen.findByRole('link', { name: /A doctor asked to see your records/ })
    expect(request).toHaveAttribute('href', '/patient/consent')
    expect(request).toHaveTextContent('Dr. Ayesha Karim asked to see your records.')
    expect(screen.getByRole('link', { name: /A doctor can now see your records/ })).toHaveAttribute('href', '/patient/consent')
    const visit = screen.getByRole('link', { name: /New visit recorded/ })
    expect(visit).toHaveAttribute('href', '/patient/records/r1')
    expect(visit).toHaveTextContent('Dr. Ayesha Karim recorded a new visit: Migraine.')
  })
})

describe('audit', () => {
  it('describes each access in plain language', async () => {
    backend()
    renderRoutes(routes, '/patient/audit')
    expect(await screen.findByText('Viewed your medical records')).toBeInTheDocument()
    expect(screen.getByText('Uploaded a lab report')).toBeInTheDocument()
    expect(screen.getByText('PathCare Diagnostics')).toBeInTheDocument()
  })

  it('groups the entries under day headings: today, yesterday, then the date', async () => {
    const now = Date.now()
    const entries: AuditEntry[] = [
      { ...AUDIT[0], id: 't1', at: new Date(now).toISOString() },
      { ...AUDIT[0], id: 'y1', at: new Date(now - 86_400_000).toISOString() },
      { ...AUDIT[1], id: 'o1', at: '2026-11-02T06:00:00Z' },
    ]
    backend({ 'GET /patient/audit': { body: envelope(entries, META(3)) } })
    renderRoutes(routes, '/patient/audit')

    const today = await screen.findByRole('region', { name: 'Today' })
    expect(within(today).getByText('Dr. Tanvir Ahmed')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Yesterday' })).getByText('Dr. Tanvir Ahmed')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: /2 November 2026/ })).getByText('PathCare Diagnostics')).toBeInTheDocument()
  })
})

describe('profile', () => {
  it('saves only what changed and refreshes the stored user', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/patient/profile')

    const save = await screen.findByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled() // nothing changed yet
    await userEvent.selectOptions(screen.getByLabelText('Blood group'), 'O+')
    await userEvent.clear(screen.getByLabelText('Allergies'))
    await userEvent.type(screen.getByLabelText('Allergies'), 'Penicillin, Dust')
    await userEvent.click(save)

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ bloodGroup: 'O+', allergies: ['Penicillin', 'Dust'] })
    expect(await screen.findByText('Profile updated')).toBeInTheDocument()
    await waitFor(() => expect(calls.filter((c) => c.path === '/auth/me').length).toBeGreaterThan(0))
  })

  it('blocks a future date of birth', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/patient/profile')

    const dob = await screen.findByLabelText('Date of birth')
    await userEvent.clear(dob)
    await userEvent.type(dob, '2999-01-01')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Date of birth cannot be in the future')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false)
  })
})

describe('patient pages in Bangla', () => {
  const ENGLISH = /Medical records|Lab reports|Consent center|Pending requests|Mark all as read|Who accessed my data|Save changes|Viewed your|Your HbA1c report/

  it.each([
    '/patient',
    '/patient/records',
    '/patient/records/r1',
    '/patient/lab-reports',
    '/patient/consent',
    '/patient/notifications',
    '/patient/audit',
    '/patient/profile',
  ])('%s has no untranslated UI text', async (path) => {
    await i18n.changeLanguage('bn')
    backend()
    renderRoutes(routes, path)
    await screen.findByRole('heading', { level: 1 })
    await waitFor(() => expect(screen.queryAllByRole('status', { name: 'কনটেন্ট লোড হচ্ছে' })).toHaveLength(0))
    expect(document.body.textContent).not.toMatch(ENGLISH)
  })
})

describe('profile without NID or email (v2)', () => {
  const BARE: PatientProfileDetail = { ...PROFILE, nid: null, email: null, phoneVerifiedAt: null }

  it('shows "Not set", an unverified phone, and adds the NID once', async () => {
    let profile = BARE
    const { calls } = backend({
      'GET /patient/profile': () => ({ body: envelope(profile) }),
      'POST /patient/profile/nid': (call) => {
        profile = { ...BARE, nid: (call.body as { nid: string }).nid }
        return { status: 201, body: envelope({ nid: profile.nid }) }
      },
    })
    renderRoutes(routes, '/patient/profile')

    expect(await screen.findByRole('heading', { name: 'Add your Unique ID' })).toBeInTheDocument()
    expect(screen.getByText('Not set')).toBeInTheDocument()
    expect(screen.getByText('Not verified')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Unique ID or birth registration no.'), '12345')
    await userEvent.click(screen.getByRole('button', { name: 'Save Unique ID' }))
    expect(await screen.findByText('Unique ID must be 10–17 digits')).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/patient/profile/nid')).toBe(false)

    await userEvent.clear(screen.getByLabelText('Unique ID or birth registration no.'))
    await userEvent.type(screen.getByLabelText('Unique ID or birth registration no.'), '1985123456789')
    await userEvent.click(screen.getByRole('button', { name: 'Save Unique ID' }))

    expect(await screen.findByText('Unique ID saved')).toBeInTheDocument()
    expect(await screen.findByText('1985123456789')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Add your Unique ID' })).not.toBeInTheDocument()
  })

  it('explains an NID that another account already uses', async () => {
    backend({
      'GET /patient/profile': { body: envelope(BARE) },
      'POST /patient/profile/nid': {
        status: 409,
        body: { success: false, data: null, error: 'An account with this NID already exists' },
      },
    })
    renderRoutes(routes, '/patient/profile')

    await userEvent.type(await screen.findByLabelText('Unique ID or birth registration no.'), '1985123456789')
    await userEvent.click(screen.getByRole('button', { name: 'Save Unique ID' }))

    expect(await screen.findByText('An account with this Unique ID already exists.')).toBeInTheDocument()
  })

  it('shows a verified badge and no NID form when both are set', async () => {
    backend()
    renderRoutes(routes, '/patient/profile')

    expect(await screen.findByText('Verified')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Add your Unique ID' })).not.toBeInTheDocument()
  })
})

describe('phone confirmation banner (accounts made before v2)', () => {
  const UNVERIFIED: AuthUser = { ...USER, phoneVerifiedAt: null }
  const VERIFIED: AuthUser = { ...USER, phoneVerifiedAt: '2026-12-05T00:00:00Z' }

  it('confirms the number with the SMS code and then disappears', async () => {
    useAuthStore.getState().setAuth(UNVERIFIED, 'access', 'refresh')
    let me = UNVERIFIED
    const { calls } = backend({
      'GET /auth/me': () => ({ body: envelope(me) }),
      'POST /auth/phone/code': { body: envelope({ expiresInMinutes: 5, devOtp: '246810' }) },
      'POST /auth/phone/verify': () => {
        me = VERIFIED
        return { body: envelope({ phoneVerifiedAt: VERIFIED.phoneVerifiedAt }) }
      },
    })
    renderRoutes(routes, '/patient')

    expect(await screen.findByText('Confirm your phone number')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Confirm now' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Use code' }))

    expect(await screen.findByText('Phone number confirmed')).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/auth/phone/verify')!.body).toEqual({ code: '246810' })
    await waitFor(() => expect(screen.queryByText('Confirm your phone number')).not.toBeInTheDocument())
  })

  it('can be put off for now', async () => {
    useAuthStore.getState().setAuth(UNVERIFIED, 'access', 'refresh')
    backend({ 'GET /auth/me': { body: envelope(UNVERIFIED) } })
    renderRoutes(routes, '/patient')

    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }))

    expect(screen.queryByText('Confirm your phone number')).not.toBeInTheDocument()
  })

  it('checks the server for a session saved before phone verification existed', async () => {
    useAuthStore.getState().setAuth(USER, 'access', 'refresh') // no phoneVerifiedAt at all
    backend({ 'GET /auth/me': { body: envelope(UNVERIFIED) } })
    renderRoutes(routes, '/patient')

    expect(await screen.findByText('Confirm your phone number')).toBeInTheDocument()
  })

  it('is not shown once the number is verified', async () => {
    useAuthStore.getState().setAuth(VERIFIED, 'access', 'refresh')
    backend({ 'GET /auth/me': { body: envelope(VERIFIED) } })
    renderRoutes(routes, '/patient')

    expect(await screen.findByText('BD-2026-01240')).toBeInTheDocument()
    expect(screen.queryByText('Confirm your phone number')).not.toBeInTheDocument()
  })
})

describe('emergency nominees (profile)', () => {
  const PENDING_NOMINEE = { id: 'nm1', name: 'Salma Ahmed', relation: 'spouse', phone: '01799000001', verifiedAt: null, createdAt: '2026-12-05T00:00:00Z' }

  it('adds a nominee, confirms them with the code sent to their phone, and removes them', async () => {
    let list: Array<typeof PENDING_NOMINEE | (Omit<typeof PENDING_NOMINEE, 'verifiedAt'> & { verifiedAt: string })> = []
    const { calls } = backend({
      'GET /patient/nominees': () => ({ body: envelope(list) }),
      'POST /patient/nominees': () => {
        list = [PENDING_NOMINEE]
        return { status: 201, body: envelope({ nominee: PENDING_NOMINEE, expiresInMinutes: 5, devOtp: '135790' }) }
      },
      'POST /patient/nominees/nm1/verify': () => {
        list = [{ ...PENDING_NOMINEE, verifiedAt: '2026-12-05T00:01:00Z' }]
        return { body: envelope(list[0]) }
      },
      'DELETE /patient/nominees/nm1': () => {
        list = []
        return { body: envelope({ id: 'nm1', removed: true }) }
      },
    })
    renderRoutes(routes, '/patient/profile')

    await userEvent.click(await screen.findByRole('button', { name: 'Add a nominee' }))
    await userEvent.type(screen.getByLabelText('Name'), 'Salma Ahmed')
    await userEvent.selectOptions(screen.getByLabelText('Relation'), 'Husband or wife')
    await userEvent.type(screen.getByLabelText('Mobile number'), '01799000001')
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }))

    expect(calls.find((c) => c.method === 'POST' && c.path === '/patient/nominees')!.body).toEqual({
      name: 'Salma Ahmed',
      relation: 'spouse',
      phone: '01799000001',
    })
    expect(await screen.findByText('Waiting for code')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Use code' }))

    expect(await screen.findByText('Salma Ahmed is now your emergency nominee')).toBeInTheDocument()
    expect(await screen.findByText('Confirmed')).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/patient/nominees/nm1/verify')!.body).toEqual({ code: '135790' })

    expect(screen.getByText('· Husband or wife')).toBeInTheDocument()

    // Removing asks first; cancelling keeps them.
    await userEvent.click(screen.getByRole('button', { name: 'Remove Salma Ahmed' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove Salma Ahmed?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)

    await userEvent.click(screen.getByRole('button', { name: 'Remove Salma Ahmed' }))
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Remove Salma Ahmed?' })).getByRole('button', { name: 'Remove' }))
    expect(await screen.findByText('Nominee removed')).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'DELETE' && c.path === '/patient/nominees/nm1')).toHaveLength(1)
  })

  it('shows a known relation in the reader’s language, and older typed text unchanged', async () => {
    const two = [
      { ...PENDING_NOMINEE, verifiedAt: '2026-12-05T00:00:00Z' },
      { ...PENDING_NOMINEE, id: 'nm2', name: 'Rafiq', relation: 'Cousin', phone: '01799000002', verifiedAt: '2026-12-05T00:00:00Z' },
    ]
    backend({ 'GET /patient/nominees': { body: envelope(two) } })
    await i18n.changeLanguage('bn')
    renderRoutes(routes, '/patient/profile')

    expect(await screen.findByText('· স্বামী বা স্ত্রী')).toBeInTheDocument()
    expect(screen.getByText('· Cousin')).toBeInTheDocument()
    await i18n.changeLanguage('en')
  })

  it('checks the nominee form before sending anything', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/patient/profile')
    await userEvent.click(await screen.findByRole('button', { name: 'Add a nominee' }))
    await userEvent.type(screen.getByLabelText('Mobile number'), '12345')
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }))
    expect(await screen.findByText('Enter a valid BD number (e.g. 017XXXXXXXX)')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST' && c.path === '/patient/nominees')).toBe(false)
  })

  it('says when two nominees is the most allowed', async () => {
    const two = [
      { ...PENDING_NOMINEE, verifiedAt: '2026-12-05T00:00:00Z' },
      { ...PENDING_NOMINEE, id: 'nm2', name: 'Rafiq', phone: '01799000002', verifiedAt: '2026-12-05T00:00:00Z' },
    ]
    backend({ 'GET /patient/nominees': { body: envelope(two) } })
    renderRoutes(routes, '/patient/profile')

    expect(await screen.findByText('You have 2 nominees, the most allowed.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add a nominee' })).not.toBeInTheDocument()
  })
})

describe('emergency access, as the patient sees it', () => {
  const EMERGENCY_ENTRY: AuditEntry = {
    id: 'a9',
    action: 'emergency',
    by: 'Dr. Imran Kabir',
    role: 'doctor',
    resource: 'break_glass:s9',
    at: '2026-12-05T02:00:00Z',
    emergency: { sessionId: 's9', kind: 'emergency', reason: 'Unconscious after a road accident', flaggedAt: null },
  }

  it('marks the break-glass entry in red with its reason, and reports it once', async () => {
    let flagged: string | null = null
    const { calls } = backend({
      'GET /patient/audit': () => ({
        body: envelope([{ ...EMERGENCY_ENTRY, emergency: { ...EMERGENCY_ENTRY.emergency!, flaggedAt: flagged } }, ...AUDIT], META(3)),
      }),
      'POST /patient/emergency/s9/flag': () => {
        flagged = '2026-12-05T03:00:00Z'
        return { body: envelope({ sessionId: 's9', flagged: true }) }
      },
    })
    renderRoutes(routes, '/patient/audit')

    expect(await screen.findByText('Opened your records in an emergency (break-glass)')).toBeInTheDocument()
    expect(screen.getByText('Reason: Unconscious after a road accident')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'This was not right' }))

    expect(await screen.findByText('Thank you. An admin will look into it.')).toBeInTheDocument()
    expect(await screen.findByText('Reported to the admin')).toBeInTheDocument()
    expect(calls.filter((c) => c.path === '/patient/emergency/s9/flag')).toHaveLength(1)
  })

  it('shows an emergency session and its reason in the consent centre', async () => {
    backend({
      'GET /consent/requests': {
        body: envelope({
          pendingRequests: [],
          activeSessions: [{ ...CONSENT.activeSessions[0], kind: 'emergency', reason: 'Unconscious after a road accident' }],
        }),
      },
    })
    renderRoutes(routes, '/patient/consent')

    expect(await screen.findByText('Emergency, read-only')).toBeInTheDocument()
    expect(screen.getByText(/Unconscious after a road accident/)).toBeInTheDocument()
  })

  it('tells the patient in the inbox, in their language', async () => {
    const notice: PatientNotification = {
      id: 'n9',
      type: 'emergency_access',
      title: 'stored',
      body: 'stored',
      params: { doctorName: 'Dr. Imran Kabir', reason: 'Unconscious after a road accident', kind: 'break_glass' },
      readAt: null,
      createdAt: '2026-12-05T02:00:00Z',
    }
    backend({ 'GET /patient/notifications': { body: envelope({ notifications: [notice], unreadCount: 1 }, META(1)) } })
    renderRoutes(routes, '/patient/notifications')

    expect(await screen.findByText('Emergency access to your records')).toBeInTheDocument()
    expect(
      screen.getByText('Dr. Imran Kabir opened your records in an emergency (read-only, 30 minutes). Reason: Unconscious after a road accident'),
    ).toBeInTheDocument()
  })
})
