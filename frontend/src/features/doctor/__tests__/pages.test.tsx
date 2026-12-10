import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { i18n } from '@/i18n'
import { renderRoutes } from '@/test/render'
import { envelope, mockApi } from '@/test/mockApi'
import { useAuthStore } from '@/stores/auth'
import type { AuthUser } from '@/types/api'
import type { AccessRequest, ChartRecord, ClinicalProfile, ConsentedPatient, SearchResult } from '../types'

const DOCTOR: AuthUser = {
  id: 'u-d',
  email: 'ayesha.karim@hn.bd',
  phone: '01710000001',
  role: 'doctor',
  status: 'active',
  doctor: { id: 'd1', bmdcNumber: 'A-29871', fullName: 'Dr. Ayesha Karim' },
}

const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString()
const META = (total: number) => ({ total, page: 1, limit: 10 })

const SEARCH: SearchResult = {
  patientId: 'p1',
  uhid: 'BD-2026-01240',
  fullName: 'Nasrin Akter',
  gender: 'female',
  phone: '********007',
  hasActiveConsent: false,
  consentExpiresAt: null,
  accessKind: null,
  hasNominee: false,
}

const REQUEST: AccessRequest = {
  requestId: '11111111-1111-1111-1111-111111111111',
  patient: { uhid: 'BD-2026-01240', fullName: 'Nasrin Akter' },
  reason: 'Chest pain',
  expiresAt: inMinutes(5),
  otpMode: 'demo',
  smsSent: false,
  devOtp: '482913',
}

const PROFILE: ClinicalProfile = {
  id: 'p1',
  uhid: 'BD-2026-01240',
  fullName: 'Nasrin Akter',
  dateOfBirth: '2000-03-14T00:00:00.000Z',
  gender: 'female',
  bloodGroup: 'A-',
  allergies: ['Penicillin'],
  chronicDiseases: ['Type 1 Diabetes'],
  consentExpiresAt: inMinutes(25),
}

const RECORD: ChartRecord = {
  id: 'r1',
  diagnosis: 'Type 1 Diabetes Mellitus',
  content: 'Stable on insulin.',
  symptoms: ['polydipsia'],
  isVerified: true,
  followUpDate: null,
  createdAt: '2026-10-19T05:00:00Z',
  author: { fullName: 'Dr. Nusrat Jahan', specialization: 'Endocrinologist' },
  prescriptions: [
    { id: 'rx1', medications: [{ name: 'Insulin Glargine', dose: '18 units', frequency: 'Nocte' }], recommendedTests: ['HbA1c'], notes: null, createdAt: '2026-10-19T05:05:00Z' },
  ],
  aiSummaries: [],
}

const ACTIVE: ConsentedPatient[] = [
  { id: 'p1', uhid: 'BD-2026-01240', fullName: 'Nasrin Akter', gender: 'female', bloodGroup: 'A-', consentExpiresAt: inMinutes(25) },
]

const OVERVIEW = {
  summary: '24-year-old female. Known allergies: Penicillin. 1 visit on record; most recent (2026-10): Type 1 Diabetes Mellitus.',
  alerts: ['Insulin: watch for hypoglycaemia.'],
  model: 'gemini-flash-latest',
  visitCount: 1,
  generatedAt: '2026-11-14T05:00:00Z',
}

const AMOXICILLIN_EFFECTS = {
  drug: 'Amoxicillin',
  en: { common: ['Diarrhoea'], serious: ['Swelling of face or lips'], advice: 'Finish the full course.' },
  bn: { common: ['পাতলা পায়খানা'], serious: ['মুখ বা ঠোঁট ফুলে যাওয়া'], advice: 'পুরো কোর্স শেষ করুন।' },
}

function backend(over: Record<string, Parameters<typeof mockApi>[0][string]> = {}) {
  return mockApi({
    'GET /auth/me': { body: envelope(DOCTOR) },
    'GET /doctor/patients': { body: envelope(ACTIVE) },
    'GET /doctor/search': { body: envelope(SEARCH) },
    'POST /consent/request': { status: 201, body: envelope(REQUEST) },
    'POST /consent/verify': ({ body }) =>
      (body as { code: string }).code === '482913'
        ? { status: 201, body: envelope({ sessionId: 's1', patient: REQUEST.patient, expiresAt: inMinutes(30) }) }
        : { status: 400, body: { success: false, data: null, error: 'Invalid code. 4 attempt(s) remaining.' } },
    'GET /doctor/patients/p1': { body: envelope(PROFILE) },
    'GET /doctor/patients/p1/records': { body: envelope([RECORD], META(1)) },
    'GET /doctor/patients/p1/lab-reports': { body: envelope([], META(0)) },
    'GET /doctor/patients/p1/ai-overview': { body: envelope(OVERVIEW) },
    'POST /doctor/records': { status: 201, body: envelope({ id: 'r-new', diagnosis: 'Pneumonia', createdAt: new Date().toISOString() }) },
    'POST /doctor/records/r-new/prescription': { status: 201, body: envelope({ id: 'rx-new', recordId: 'r-new', createdAt: '' }) },
    'POST /doctor/records/r-new/ai-summary': {
      status: 201,
      body: envelope({
        id: 'ai1',
        summary: 'Working diagnosis: Pneumonia.',
        interactionAlerts: [],
        allergyAlerts: ['⚠ Amoxicillin may cross-react with a documented Penicillin allergy.'],
        sideEffects: [
          { ...AMOXICILLIN_EFFECTS, source: 'reviewed' },
          { ...AMOXICILLIN_EFFECTS, drug: 'Dapagliflozin', source: 'ai' },
        ],
        model: 'demo-rule-based',
        generatedAt: new Date().toISOString(),
      }),
    },
    ...over,
  })
}

beforeEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.getState().setAuth(DOCTOR, 'access', 'refresh')
})

describe('verification gate', () => {
  it('shows the pending screen, then unlocks once the admin approves', async () => {
    useAuthStore.getState().setAuth({ ...DOCTOR, status: 'pending' }, 'access', 'refresh')
    let approved = false
    backend({ 'GET /auth/me': () => ({ body: envelope({ ...DOCTOR, status: approved ? 'active' : 'pending' }) }) })
    renderRoutes(routes, '/doctor')

    expect(await screen.findByRole('heading', { name: 'Your account is being verified' })).toBeInTheDocument()
    expect(screen.getByText('A-29871')).toBeInTheDocument()

    approved = true
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await screen.findByRole('heading', { name: 'Good to see you, Dr. Ayesha Karim' })).toBeInTheDocument()
  })
})

describe('home and search', () => {
  it('lists patients with live access and hands a search to the find page', async () => {
    backend()
    const { router } = renderRoutes(routes, '/doctor')

    expect(await screen.findByRole('link', { name: 'Open chart: Nasrin Akter' })).toHaveAttribute('href', '/doctor/patients/p1')
    await userEvent.type(screen.getByLabelText('UHID or mobile number'), 'bd-2026-01240')
    await userEvent.click(screen.getByRole('button', { name: 'Find patient' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/doctor/find'))
    // The find page's own result section (the home list also names her while it loads).
    expect(await screen.findByRole('region', { name: 'Nasrin Akter' })).toBeInTheDocument()
  })

  it('validates the search term before sending anything', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/doctor/find')

    await userEvent.type(await screen.findByLabelText('UHID or mobile number'), '12345')
    await userEvent.click(screen.getByRole('button', { name: 'Find patient' }))

    expect(screen.getByText(/Enter a UHID/)).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/doctor/search')).toBe(false)
  })

  it('searches by mobile number in any common format', async () => {
    const { calls } = backend()
    const { router } = renderRoutes(routes, '/doctor/find?q=%2B880%201810-000007')
    await screen.findByText('Nasrin Akter')
    expect(calls.find((c) => c.path === '/doctor/search')).toBeTruthy()
    // The phone number does not stay in the address bar or history: the UHID replaces it.
    await waitFor(() => expect(router.state.location.search).toBe('?q=BD-2026-01240'))
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('says so when nobody matches', async () => {
    backend({ 'GET /doctor/search': { status: 404, body: { success: false, data: null, error: 'No patient found' } } })
    renderRoutes(routes, '/doctor/find?q=BD-2026-99999')
    expect(await screen.findByText('No patient found with this UHID or number.')).toBeInTheDocument()
  })

  it('offers the chart directly when access is already active', async () => {
    backend({ 'GET /doctor/search': { body: envelope({ ...SEARCH, hasActiveConsent: true, consentExpiresAt: inMinutes(20) }) } })
    renderRoutes(routes, '/doctor/find?q=BD-2026-01240')
    expect(await screen.findByRole('link', { name: 'Open chart' })).toHaveAttribute('href', '/doctor/patients/p1')
  })
})

describe('consent flow', () => {
  it('sends a code with the reason, rejects a wrong code, then opens the chart', async () => {
    const { calls } = backend()
    const { router } = renderRoutes(routes, '/doctor/find?q=BD-2026-01240')

    await userEvent.type(await screen.findByLabelText('Reason for access (shown to the patient)'), 'Chest pain')
    await userEvent.click(screen.getByRole('button', { name: 'Send consent code' }))
    expect(calls.find((c) => c.path === '/consent/request')!.body).toEqual({ uhid: 'BD-2026-01240', reason: 'Chest pain' })

    expect(await screen.findByText(/The code is 482913/)).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('6-digit consent code 1'))
    await userEvent.keyboard('000000')
    expect(await screen.findByText('That code is not correct. 4 attempts left.')).toBeInTheDocument()
    expect(screen.getByLabelText('6-digit consent code 1')).toHaveValue('')
    // Ready to type again without reaching for the mouse.
    await waitFor(() => expect(screen.getByLabelText('6-digit consent code 1')).toHaveFocus())
    // Every step is named for screen readers, and finished steps say so.
    const steps = screen.getByRole('list', { name: 'Find a patient' })
    expect(within(steps).getByText('Find')).toBeInTheDocument()
    expect(within(steps).getByText('Consent code')).toBeInTheDocument()
    expect(within(steps).getByText('(completed)')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Use code' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/doctor/patients/p1'))
    expect(await screen.findByText('Access granted for 30 minutes')).toBeInTheDocument()
  })
})

describe('consent flow edge cases', () => {
  it('shows why a new code could not be sent', async () => {
    let sent = 0
    backend({
      'POST /consent/request': () => {
        sent += 1
        return sent === 1
          ? { status: 201, body: envelope(REQUEST) }
          : { status: 429, body: { success: false, data: null, error: 'Too many attempts' } }
      },
    })
    renderRoutes(routes, '/doctor/find?q=BD-2026-01240')
    await userEvent.click(await screen.findByRole('button', { name: 'Send consent code' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Send a new code' }))

    expect(await screen.findByText('Too many attempts. Please wait a few minutes and try again.')).toBeInTheDocument()
    expect(sent).toBe(2)
  })

  it('opens the chart straight away after access is granted again', async () => {
    let granted = false
    let release = () => {}
    const fresh = new Promise<void>((resolve) => (release = resolve))
    backend({
      // The chart was open when the session ran out, so its last profile is still cached.
      // After the new grant the server is slow, which is when a stale screen would show.
      'GET /doctor/patients/p1': async () => {
        if (!granted) return { body: envelope({ ...PROFILE, consentExpiresAt: inMinutes(-1) }) }
        await fresh
        return { body: envelope({ ...PROFILE, consentExpiresAt: inMinutes(30) }) }
      },
      'POST /consent/verify': () => {
        granted = true
        return { status: 201, body: envelope({ sessionId: 's2', patient: REQUEST.patient, expiresAt: inMinutes(30) }) }
      },
    })
    const { router } = renderRoutes(routes, '/doctor/patients/p1')
    await screen.findByRole('heading', { name: 'Your access has ended' })

    await router.navigate('/doctor/find?q=BD-2026-01240')
    await userEvent.click(await screen.findByRole('button', { name: 'Send consent code' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Use code' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/doctor/patients/p1'))
    await within(document.querySelector('main')!).findByRole('link', { name: 'My patients' })

    // No stale "access ended" screen from before the new grant while the chart loads.
    expect(screen.queryByRole('heading', { name: 'Your access has ended' })).not.toBeInTheDocument()
    release()
    expect(await screen.findByRole('heading', { level: 1, name: 'Nasrin Akter' })).toBeInTheDocument()
  })
})

describe('patient chart', () => {
  it('puts allergies, age and blood group up front', async () => {
    backend()
    renderRoutes(routes, '/doctor/patients/p1')

    expect(await screen.findByRole('heading', { level: 1, name: 'Nasrin Akter' })).toBeInTheDocument()
    expect(screen.getByText('Penicillin')).toBeInTheDocument()
    expect(screen.getByText('Type 1 Diabetes')).toBeInTheDocument()
    expect(screen.getByText('A-')).toBeInTheDocument()
    expect(screen.getByText(/2[45] min left/)).toBeInTheDocument()
  })

  it('expands a record to show its prescription', async () => {
    backend()
    renderRoutes(routes, '/doctor/patients/p1')

    await userEvent.click(await screen.findByRole('button', { name: /Type 1 Diabetes Mellitus/ }))
    // Each medicine shows twice: a card on phones, a table row on larger screens.
    expect(screen.getAllByText('Insulin Glargine').length).toBeGreaterThan(0)
    expect(screen.getByText('HbA1c')).toBeInTheDocument()
  })

  it('opens with an AI overview of the whole history', async () => {
    backend()
    renderRoutes(routes, '/doctor/patients/p1')

    const card = (await screen.findByRole('heading', { name: 'AI overview of the history' })).closest('section')!
    expect(await within(card).findByText(/Known allergies: Penicillin/)).toBeInTheDocument()
    expect(within(card).getByText('Insulin: watch for hypoglycaemia.')).toBeInTheDocument()
    expect(within(card).getByText(/Based on 1 visit/)).toBeInTheDocument()
    expect(within(card).queryByText(/rule-based summary/)).not.toBeInTheDocument()
  })

  it('says when the overview is rule-based, and lets the doctor retry a failed one', async () => {
    let fail = true
    backend({
      'GET /doctor/patients/p1/ai-overview': () =>
        fail
          ? { status: 500, body: { success: false, data: null, error: 'boom' } }
          : { body: envelope({ ...OVERVIEW, model: 'demo-fallback' }) },
    })
    renderRoutes(routes, '/doctor/patients/p1')

    // The chart itself stays usable while the overview fails.
    expect(await screen.findByText('The AI overview could not be loaded.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Type 1 Diabetes Mellitus/ })).toBeInTheDocument()

    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/rule-based summary/)).toBeInTheDocument()
  })

  it('locks itself and offers a new request when consent has ended', async () => {
    backend({
      'GET /doctor/patients/p1': {
        status: 403,
        body: { success: false, data: null, error: 'no consent', code: 'CONSENT_REQUIRED' },
      },
    })
    renderRoutes(routes, '/doctor/patients/p1')
    expect(await screen.findByRole('heading', { name: 'Your access has ended' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Request access again' })).toHaveAttribute('href', '/doctor/find')
  })
})

describe('new visit', () => {
  async function fillVisit() {
    await userEvent.type(await screen.findByLabelText('Diagnosis'), 'Pneumonia')
    await userEvent.type(screen.getByLabelText('Symptoms'), 'fever{Enter}')
    await userEvent.type(screen.getByLabelText('Clinical note'), 'Crackles on the right.')
    await userEvent.type(screen.getByLabelText('Medicine'), 'Amoxicillin')
    await userEvent.type(screen.getByLabelText('Dose'), '500 mg')
    await userEvent.type(screen.getByLabelText('Frequency'), 'TDS')
    await userEvent.type(screen.getByLabelText('Recommended tests'), 'CBC{Enter}')
  }

  it('reminds of allergies, saves record + prescription, then runs the AI check', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/doctor/patients/p1?tab=visit')

    expect(await screen.findByText('Allergies: Penicillin')).toBeInTheDocument()
    await fillVisit()
    await userEvent.click(screen.getByRole('button', { name: 'Save visit' }))

    expect(await screen.findByText('Visit saved')).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/doctor/records')!.body).toEqual({
      patientId: 'p1',
      diagnosis: 'Pneumonia',
      content: 'Crackles on the right.',
      symptoms: ['fever'],
    })
    expect(calls.find((c) => c.path === '/doctor/records/r-new/prescription')!.body).toEqual({
      medications: [{ name: 'Amoxicillin', dose: '500 mg', frequency: 'TDS' }],
      recommendedTests: ['CBC'],
    })

    await userEvent.click(screen.getByRole('button', { name: 'Generate AI summary' }))
    expect(await screen.findByText(/Amoxicillin may cross-react/)).toBeInTheDocument()

    const effects = screen.getByRole('region', { name: 'Possible side effects of the medicines' })
    expect(within(effects).getAllByText('Diarrhoea')).toHaveLength(2)
    expect(within(effects).getAllByText('Swelling of face or lips')).toHaveLength(2)
    // Only the AI-written entry carries the AI label.
    expect(within(effects).getAllByText('Written by AI')).toHaveLength(1)
    expect(within(effects).getByText('Dapagliflozin')).toContainElement(within(effects).getByText('Written by AI'))
    // Saving the visit refreshed the history overview.
    expect(calls.filter((c) => c.path === '/doctor/patients/p1/ai-overview').length).toBeGreaterThan(1)
  })

  it('fills medicine rows from quick prescription lines and saves their structure', async () => {
    const parsed = {
      lines: [
        {
          line: 'Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন',
          source: 'healthnexus-med',
          meds: [{ brand: 'Napa', generic: 'Paracetamol', strength: '500 mg', form: 'Tablet', schedule: [1, 1, 1],
            timing: 'after_food', days: 5, ongoing: false, prn: false, note: null, verified: true }],
        },
        {
          line: 'Tab. Unknownol 10 0+0+1 চলবে',
          source: 'rules',
          meds: [{ brand: 'Unknownol', generic: null, strength: '10 mg', form: 'Tablet', schedule: [0, 0, 1],
            timing: null, days: null, ongoing: true, prn: false, note: null, verified: false }],
        },
      ],
    }
    const { calls } = backend({ 'POST /doctor/prescriptions/parse': { body: envelope(parsed) } })
    renderRoutes(routes, '/doctor/patients/p1?tab=visit')

    await userEvent.type(await screen.findByLabelText('Diagnosis'), 'Fever')
    await userEvent.type(screen.getByLabelText('Clinical note'), 'Viral fever.')
    await userEvent.type(screen.getByLabelText('Prescription lines'), 'Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন{Enter}Tab. Unknownol 10 0+0+1 চলবে')
    await userEvent.click(screen.getByRole('button', { name: 'Fill in the medicines' }))

    expect(await screen.findByText('Medicines filled in: 2')).toBeInTheDocument()
    expect(screen.getByText('Generic: Paracetamol')).toBeInTheDocument()
    expect(screen.getByText('Not in the drug list — check the name')).toBeInTheDocument()
    expect(screen.getByText('HealthNexus-Med')).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/doctor/prescriptions/parse')!.body).toEqual({
      text: 'Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন\nTab. Unknownol 10 0+0+1 চলবে',
    })

    const names = screen.getAllByLabelText('Medicine') as HTMLInputElement[]
    expect(names.map((n) => n.value)).toEqual(['Napa', 'Unknownol'])
    const frequencies = screen.getAllByLabelText('Frequency') as HTMLInputElement[]
    expect(frequencies.map((f) => f.value)).toEqual(['1+1+1 pc', '0+0+1'])
    // The doctor changes the second frequency: its parsed schedule must not be saved.
    await userEvent.clear(frequencies[1])
    await userEvent.type(frequencies[1], 'HS')

    await userEvent.click(screen.getByRole('button', { name: 'Save visit' }))
    expect(await screen.findByText('Visit saved')).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/doctor/records/r-new/prescription')!.body).toEqual({
      medications: [
        { name: 'Napa', dose: '500 mg', frequency: '1+1+1 pc', duration: '5 days', generic: 'Paracetamol', schedule: [1, 1, 1], timing: 'after_food' },
        { name: 'Unknownol', dose: '10 mg', frequency: 'HS', duration: 'Continue' },
      ],
    })
  })

  it('shows which model reads the lines, its test results, and adds example lines', async () => {
    backend({})
    renderRoutes(routes, '/doctor/patients/p1?tab=visit')

    const about = await screen.findByRole('button', { name: 'About the model' })
    expect(about).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(about)
    expect(about).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('92.1%')).toBeInTheDocument()
    expect(screen.getByText('Gemini on the same lines: 4.7%')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Model card on Hugging Face/ })).toHaveAttribute(
      'href',
      'https://huggingface.co/Mozahid501/healthnexus-med',
    )
    await userEvent.click(about)

    const lines = screen.getByLabelText('Prescription lines') as HTMLTextAreaElement
    await userEvent.click(screen.getByRole('button', { name: 'Add example line: Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add example line: Tab Montair 10 0+0+1 চলবে' }))
    expect(lines.value).toBe('Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন\nTab Montair 10 0+0+1 চলবে')
    expect(screen.getByText('2/15 lines')).toBeInTheDocument()
  })

  it('answers a question about the chart with numbered sources', async () => {
    const answer = {
      mode: 'ai',
      found: true,
      answer: 'On Metformin 500 mg twice daily [1]. HbA1c was 8.4% [2].',
      citations: [
        { n: 1, kind: 'prescription', sourceId: 'rx1', recordId: 'r1', date: '2026-12-01T10:00:00Z', title: 'Type 2 Diabetes', excerpt: 'Medicines: Metformin, 500mg, BD.' },
        { n: 2, kind: 'visit', sourceId: 'r1', recordId: 'r1', date: '2026-12-01T10:00:00Z', title: 'Type 2 Diabetes', excerpt: 'Doctor’s note: HbA1c 8.4%.' },
      ],
    }
    const { calls } = backend({ 'POST /doctor/patients/p1/ask': { body: envelope(answer) } })
    renderRoutes(routes, '/doctor/patients/p1/ask')

    await userEvent.type(await screen.findByLabelText('Your question'), 'Diabetes medicines?{Enter}')

    expect(await screen.findByText(/On Metformin 500 mg twice daily/)).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/doctor/patients/p1/ask')!.body).toEqual({ question: 'Diabetes medicines?' })
    expect(screen.getByText('Medicines: Metformin, 500mg, BD.')).toBeInTheDocument()
    const marker = screen.getByRole('button', { name: 'Source 2' })
    await userEvent.click(marker)
    expect(document.getElementById(marker.getAttribute('aria-controls')!)).toHaveFocus()
  })

  it('offers Ask the chart from the chart, as its own page', async () => {
    backend({})
    renderRoutes(routes, '/doctor/patients/p1')
    const link = await screen.findByRole('link', { name: /Ask the chart/ })
    expect(link).toHaveAttribute('href', '/doctor/patients/p1/ask')
  })

  it('says plainly when the record has nothing, and shows matching sources when the AI is down', async () => {
    let call = 0
    backend({
      'POST /doctor/patients/p1/ask': () => {
        call += 1
        return call === 1
          ? { body: envelope({ mode: 'ai', found: false, answer: 'No smoking history is recorded for this patient.', citations: [] }) }
          : {
              body: envelope({
                mode: 'search',
                found: null,
                answer: '',
                citations: [{ n: 1, kind: 'profile', sourceId: 'p1', recordId: null, date: '2026-01-01T00:00:00Z', title: 'Profile', excerpt: 'Allergies: Penicillin.' }],
              }),
            }
      },
    })
    renderRoutes(routes, '/doctor/patients/p1/ask')

    await userEvent.click(await screen.findByRole('button', { name: 'Any allergies?' }))
    // The AI's own words for this question, not a generic message.
    expect(await screen.findByText('No smoking history is recorded for this patient.')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Your question'), 'Allergies?{Enter}')
    expect(await screen.findByText(/The AI is not available right now/)).toBeInTheDocument()
    expect(screen.getByText('Allergies: Penicillin.')).toBeInTheDocument()
  })

  it('says so when no medicine could be read, and keeps the rows', async () => {
    backend({ 'POST /doctor/prescriptions/parse': { body: envelope({ lines: [] }) } })
    renderRoutes(routes, '/doctor/patients/p1?tab=visit')

    await userEvent.type(await screen.findByLabelText('Prescription lines'), '???')
    await userEvent.click(screen.getByRole('button', { name: 'Fill in the medicines' }))

    expect(await screen.findByText(/No medicine could be read/)).toBeInTheDocument()
    expect(screen.getAllByLabelText('Medicine')).toHaveLength(1)
  })

  it('retries only the prescription if it failed, never duplicating the visit', async () => {
    let rxAttempts = 0
    const { calls } = backend({
      'POST /doctor/records/r-new/prescription': () => {
        rxAttempts += 1
        return rxAttempts === 1
          ? { status: 500, body: { success: false, data: null, error: 'Internal server error' } }
          : { status: 201, body: envelope({ id: 'rx-new', recordId: 'r-new', createdAt: '' }) }
      },
    })
    renderRoutes(routes, '/doctor/patients/p1?tab=visit')
    await fillVisit()
    await userEvent.click(screen.getByRole('button', { name: 'Save visit' }))

    await userEvent.click(await screen.findByRole('button', { name: 'Save prescription again' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save prescription again' })).not.toBeInTheDocument())
    expect(calls.filter((c) => c.method === 'POST' && c.path === '/doctor/records')).toHaveLength(1)
    expect(rxAttempts).toBe(2)
  })

  it('keeps the draft when the doctor glances at another tab', async () => {
    backend()
    renderRoutes(routes, '/doctor/patients/p1?tab=visit')
    await userEvent.type(await screen.findByLabelText('Diagnosis'), 'Pneumonia')

    await userEvent.click(screen.getByRole('tab', { name: 'Records' }))
    await screen.findByRole('button', { name: /Type 1 Diabetes Mellitus/ })
    await userEvent.click(screen.getByRole('tab', { name: 'New visit' }))

    expect(screen.getByLabelText('Diagnosis')).toHaveValue('Pneumonia')
  })

  it('keeps the chart and the draft through a failed background refresh', async () => {
    let offline = false
    backend({
      'GET /doctor/patients/p1': () =>
        offline ? { status: 503, body: { success: false, data: null, error: 'down' } } : { body: envelope(PROFILE) },
    })
    const { client } = renderRoutes(routes, '/doctor/patients/p1?tab=visit')
    await userEvent.type(await screen.findByLabelText('Diagnosis'), 'Pneumonia')

    offline = true
    await client.refetchQueries({ queryKey: ['doctor', 'patient', 'p1', 'profile'] })

    expect(await screen.findByText(/Connection problem/)).toBeInTheDocument()
    expect(screen.getByLabelText('Diagnosis')).toHaveValue('Pneumonia')
  })

  it('locks the chart if consent ends between saving the visit and the prescription', async () => {
    let consent = true
    backend({
      'GET /doctor/patients/p1': () =>
        consent
          ? { body: envelope(PROFILE) }
          : { status: 403, body: { success: false, data: null, error: 'no consent', code: 'CONSENT_REQUIRED' } },
      'POST /doctor/records/r-new/prescription': () => {
        consent = false
        return { status: 403, body: { success: false, data: null, error: 'no consent', code: 'CONSENT_REQUIRED' } }
      },
    })
    renderRoutes(routes, '/doctor/patients/p1?tab=visit')
    await fillVisit()
    await userEvent.click(screen.getByRole('button', { name: 'Save visit' }))

    expect(await screen.findByRole('heading', { name: 'Your access has ended' })).toBeInTheDocument()
  })

  it('says why the prescription failed', async () => {
    backend({
      'POST /doctor/records/r-new/prescription': { status: 503, body: { success: false, data: null, error: 'down' } },
    })
    renderRoutes(routes, '/doctor/patients/p1?tab=visit')
    await fillVisit()
    await userEvent.click(screen.getByRole('button', { name: 'Save visit' }))

    await screen.findByRole('button', { name: 'Save prescription again' })
    const alert = screen.getAllByRole('alert').find((el) => el.textContent?.includes('the prescription was not'))
    expect(alert).toHaveTextContent('Something went wrong. Please try again.')
  })

  it('blocks a half-filled medicine row', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/doctor/patients/p1?tab=visit')
    await userEvent.type(await screen.findByLabelText('Diagnosis'), 'Pneumonia')
    await userEvent.type(screen.getByLabelText('Clinical note'), 'Note.')
    await userEvent.type(screen.getByLabelText('Medicine'), 'Amoxicillin')
    await userEvent.click(screen.getByRole('button', { name: 'Save visit' }))

    expect(await screen.findByText('Fill in name, dose and frequency, or remove this row')).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/doctor/records')).toBe(false)
  })
})

describe('doctor pages in Bangla', () => {
  const ENGLISH = /Find patient|My patients|Good to see you|Allergies|Records|New visit|Send consent code|Save visit|Blood group/

  it.each(['/doctor', '/doctor/find?q=BD-2026-01240', '/doctor/patients', '/doctor/patients/p1', '/doctor/patients/p1?tab=visit'])(
    '%s has no untranslated UI text',
    async (path) => {
      await i18n.changeLanguage('bn')
      backend()
      renderRoutes(routes, path)
      await screen.findByRole('heading', { level: 1 })
      await waitFor(() => expect(screen.queryAllByRole('status', { name: 'কনটেন্ট লোড হচ্ছে' })).toHaveLength(0))
      const main = document.querySelector('main') ?? document.body
      expect(within(main as HTMLElement).queryByText(ENGLISH)).toBeNull()
      expect(document.body.textContent).not.toMatch(ENGLISH)
    },
  )
})

describe('emergency access', () => {
  it('after a face match, offers only the emergency options, already open', async () => {
    backend()
    renderRoutes(routes, `/doctor/find?q=${SEARCH.uhid}&via=face`)

    expect(await screen.findByText('Found by face: emergency')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send consent code' })).not.toBeInTheDocument()
    expect(screen.getByText('Break-glass: open now')).toBeInTheDocument()
  })

  const REASON = 'Unconscious after a road accident, need allergy history'
  const LONG = 'Third emergency today: bus crash casualties arriving, patient unconscious and bleeding heavily now'
  // Built when each test runs: times fixed at file load would drift as the suite runs.
  const broke = () => ({
    sessionId: 's-e',
    patient: REQUEST.patient,
    grantedAt: new Date().toISOString(),
    expiresAt: inMinutes(30),
    readOnly: true,
    overLimit: false,
    usedToday: 1,
    allowance: 2,
  })

  async function openPanel() {
    await userEvent.click(await screen.findByRole('button', { name: 'Patient cannot give the code? Emergency access' }))
    await userEvent.type(screen.getByLabelText('Why is this an emergency?'), REASON)
  }

  it('opens read-only access with break-glass and lands on the chart with a red banner', async () => {
    const { calls } = backend({
      'POST /consent/emergency/break-glass': () => ({ status: 201, body: envelope(broke()) }),
      'GET /doctor/patients/p1': { body: envelope({ ...PROFILE, accessKind: 'emergency' }) },
    })
    const { router } = renderRoutes(routes, '/doctor/find?q=BD-2026-01240')

    await openPanel()
    // No confirmed nominee: that way in is closed.
    expect(screen.getByRole('button', { name: 'Send code to nominee' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Open records now' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/doctor/patients/p1'))
    expect(calls.find((c) => c.path === '/consent/emergency/break-glass')!.body).toEqual({ uhid: 'BD-2026-01240', reason: REASON })
    expect(await screen.findByText('Emergency access: read-only')).toBeInTheDocument()
    expect(screen.getByText('Emergency access open: read-only for 30 minutes.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'New visit' }))
    expect(screen.getByText('Recording a visit needs the patient’s consent. Emergency access is read-only.')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Diagnosis/)).not.toBeInTheDocument()
  })

  it('needs a real reason before anything is sent', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/doctor/find?q=BD-2026-01240')

    await userEvent.click(await screen.findByRole('button', { name: 'Patient cannot give the code? Emergency access' }))
    await userEvent.type(screen.getByLabelText('Why is this an emergency?'), 'emergency')
    await userEvent.click(screen.getByRole('button', { name: 'Open records now' }))

    expect(await screen.findByText('Describe the emergency in at least 20 characters and a few words.')).toBeInTheDocument()
    expect(calls.some((c) => c.path.startsWith('/consent/emergency'))).toBe(false)
  })

  it('asks for more detail past the daily allowance, then warns that the admin was told', async () => {
    let attempt = 0
    backend({
      'POST /consent/emergency/break-glass': () =>
        ++attempt === 1
          ? {
              status: 400,
              body: { success: false, data: null, error: 'used often', code: 'DETAILED_REASON_REQUIRED' },
            }
          : { status: 201, body: envelope({ ...broke(), overLimit: true, usedToday: 3 }) },
    })
    const { router } = renderRoutes(routes, '/doctor/find?q=BD-2026-01240')

    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Open records now' }))
    expect(
      await screen.findAllByText('You have used emergency access often today. Describe the emergency in at least 60 characters.'),
    ).not.toHaveLength(0)

    await userEvent.clear(screen.getByLabelText('Why is this an emergency?'))
    await userEvent.type(screen.getByLabelText('Why is this an emergency?'), LONG)
    await userEvent.click(screen.getByRole('button', { name: 'Open records now' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/doctor/patients/p1'))
    expect(await screen.findByText('Opened. You are past today’s emergency allowance, so an admin has been alerted.')).toBeInTheDocument()
  })

  it('sends the code to the nominee and takes it like a consent code', async () => {
    const { calls } = backend({
      'GET /doctor/search': { body: envelope({ ...SEARCH, hasNominee: true }) },
      'POST /consent/emergency/nominee': {
        status: 201,
        body: envelope({ requestId: REQUEST.requestId, patient: REQUEST.patient, expiresAt: inMinutes(5), nominees: ['Salma Ahmed'], devOtp: '482913' }),
      },
    })
    const { router } = renderRoutes(routes, '/doctor/find?q=BD-2026-01240')

    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Send code to nominee' }))

    expect(await screen.findByText(/nominee \(Salma Ahmed\)/)).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/consent/emergency/nominee')!.body).toEqual({ uhid: 'BD-2026-01240', reason: REASON })
    await userEvent.click(screen.getByRole('button', { name: 'Use code' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/doctor/patients/p1'))
  })

  it('during break-glass, still offers to ask for consent (to write), with the chart one click away', async () => {
    backend({ 'GET /doctor/search': { body: envelope({ ...SEARCH, accessKind: 'emergency', consentExpiresAt: inMinutes(20) }) } })
    renderRoutes(routes, '/doctor/find?q=BD-2026-01240')

    expect(await screen.findByText('Emergency access is open (read-only). Ask for consent below to record a visit.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open chart' })).toHaveAttribute('href', '/doctor/patients/p1')
    expect(screen.getByRole('button', { name: 'Send consent code' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Patient cannot give the code? Emergency access' })).not.toBeInTheDocument()
  })

  it('asks for the longer reason only for break-glass, not for a nominee code', async () => {
    const { calls } = backend({
      'GET /doctor/search': { body: envelope({ ...SEARCH, hasNominee: true }) },
      'POST /consent/emergency/break-glass': {
        status: 400,
        body: { success: false, data: null, error: 'used often', code: 'DETAILED_REASON_REQUIRED' },
      },
      'POST /consent/emergency/nominee': {
        status: 201,
        body: envelope({ requestId: REQUEST.requestId, patient: REQUEST.patient, expiresAt: inMinutes(5), nominees: ['Salma Ahmed'] }),
      },
    })
    renderRoutes(routes, '/doctor/find?q=BD-2026-01240')

    await openPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Open records now' }))
    await screen.findAllByText('You have used emergency access often today. Describe the emergency in at least 60 characters.')
    await userEvent.click(screen.getByRole('button', { name: 'Send code to nominee' }))

    await waitFor(() => expect(calls.some((c) => c.path === '/consent/emergency/nominee')).toBe(true))
  })

  it('marks emergency patients in the list', async () => {
    backend({ 'GET /doctor/patients': { body: envelope([{ ...ACTIVE[0], accessKind: 'emergency' }]) } })
    renderRoutes(routes, '/doctor/patients')

    expect(await screen.findByText('Emergency')).toBeInTheDocument()
  })
})

describe('fewer clicks for busy doctors', () => {
  it('shows the age (never the date of birth) with the search result', async () => {
    backend({ 'GET /doctor/search': { body: envelope({ ...SEARCH, age: 26 }) } })
    renderRoutes(routes, '/doctor/find?q=BD-2026-01240')
    const result = await screen.findByRole('region', { name: 'Nasrin Akter' })
    expect(within(result).getByText('26 yrs')).toBeInTheDocument()
  })

  it('hides the last result as soon as the search box no longer names that patient', async () => {
    backend()
    renderRoutes(routes, '/doctor/find?q=BD-2026-01240')
    await screen.findByRole('region', { name: 'Nasrin Akter' })

    const box = screen.getByLabelText('UHID or mobile number')
    await userEvent.clear(box)
    await userEvent.type(box, 'BD-2026-0')
    expect(screen.queryByRole('region', { name: 'Nasrin Akter' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send consent code' })).not.toBeInTheDocument()
  })

  it('lets the doctor go back from the code step to another patient', async () => {
    backend()
    const { router } = renderRoutes(routes, '/doctor/find?q=BD-2026-01240')
    await userEvent.click(await screen.findByRole('button', { name: 'Send consent code' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Change patient' }))

    await waitFor(() => expect(router.state.location.search).toBe(''))
    expect(screen.getByLabelText('UHID or mobile number')).toHaveValue('')
    expect(screen.queryByLabelText('6-digit consent code 1')).not.toBeInTheDocument()
  })

  it('opens the visit form from the chart header', async () => {
    backend()
    const { router } = renderRoutes(routes, '/doctor/patients/p1')
    await userEvent.click(await screen.findByRole('button', { name: 'New visit' }))

    await waitFor(() => expect(router.state.location.search).toBe('?tab=visit'))
    expect(await screen.findByLabelText('Diagnosis')).toBeInTheDocument()
  })

  it('offers no "New visit" button under read-only emergency access', async () => {
    backend({ 'GET /doctor/patients/p1': { body: envelope({ ...PROFILE, accessKind: 'emergency' }) } })
    renderRoutes(routes, '/doctor/patients/p1')
    await screen.findByText('Emergency access: read-only')
    expect(screen.queryByRole('button', { name: 'New visit' })).not.toBeInTheDocument()
  })

  it('says in Bangla that the AI overview is written in English', async () => {
    await i18n.changeLanguage('bn')
    backend()
    renderRoutes(routes, '/doctor/patients/p1')
    expect(await screen.findByText('ইংরেজি সারাংশ')).toBeInTheDocument()
  })

  it('numbers answer sources in Bangla digits in Bangla', async () => {
    await i18n.changeLanguage('bn')
    const answer = {
      mode: 'ai',
      found: true,
      answer: 'মেটফরমিন চলছে [1]।',
      citations: [{ n: 1, kind: 'prescription', sourceId: 'rx1', recordId: 'r1', date: '2026-12-01T10:00:00Z', title: 'Type 2 Diabetes', excerpt: 'Medicines: Metformin, 500mg, BD.' }],
    }
    backend({ 'POST /doctor/patients/p1/ask': { body: envelope(answer) } })
    renderRoutes(routes, '/doctor/patients/p1/ask')
    await userEvent.type(await screen.findByLabelText('আপনার প্রশ্ন'), 'ডায়াবেটিসের ওষুধ?{Enter}')

    const marker = await screen.findByRole('button', { name: 'উৎস ১' })
    expect(marker).toHaveTextContent('১')
  })
})
