import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { i18n } from '@/i18n'
import { renderRoutes } from '@/test/render'
import { envelope, mockApi, type Call } from '@/test/mockApi'
import { useAuthStore } from '@/stores/auth'
import type { AuthUser } from '@/types/api'

const PHONE = '01755555555'
const TOKEN = 'phone-token-0123456789abcdefghijklmnop'

const NEW_USER: AuthUser = {
  id: 'u-new',
  email: null,
  phone: PHONE,
  phoneVerifiedAt: '2026-12-05T00:00:00Z',
  role: 'patient',
  status: 'active',
  patient: { id: 'p-new', uhid: 'BD-2026-00042', fullName: 'Nasima Khatun' },
}

type Routes = Parameters<typeof mockApi>[0]

function backend(over: Routes = {}) {
  return mockApi({
    'POST /auth/register/phone': { body: envelope({ expiresInMinutes: 5, devOtp: '482913' }) },
    'POST /auth/register/phone/verify': (call: Call) =>
      (call.body as { code: string }).code === '482913'
        ? { body: envelope({ phoneToken: TOKEN, expiresInMinutes: 30 }) }
        : { status: 400, body: { success: false, data: null, error: 'Invalid or expired code. Check it, or request a new one.' } },
    'POST /auth/register': { status: 201, body: envelope({ user: NEW_USER, accessToken: 'a', refreshToken: 'r' }) },
    'GET /auth/me': { body: envelope(NEW_USER) },
    ...over,
  })
}

beforeEach(async () => {
  vi.unstubAllGlobals()
  useAuthStore.getState().clear()
  await i18n.changeLanguage('en')
})

async function reachCodeStep() {
  await userEvent.type(await screen.findByLabelText('Phone'), PHONE)
  await userEvent.click(screen.getByRole('button', { name: 'Send code' }))
  expect(await screen.findByRole('heading', { name: 'Enter the code' })).toBeInTheDocument()
}

async function reachDetailsStep() {
  await reachCodeStep()
  await userEvent.click(screen.getByRole('button', { name: 'Use code' }))
  expect(await screen.findByText(`${PHONE} is verified`)).toBeInTheDocument()
}

describe('patient registration', () => {
  it('goes phone → code → details and registers with the verified number only', async () => {
    const { calls } = backend()
    const { router } = renderRoutes(routes, '/register')

    await reachDetailsStep()
    expect(calls.find((c) => c.path === '/auth/register/phone')!.body).toEqual({ phone: PHONE })
    await userEvent.type(screen.getByLabelText('Full name'), 'Nasima Khatun')
    await userEvent.type(screen.getByLabelText('Password'), 'Secret@123')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/patient'))
    // Empty optional fields are not sent at all.
    expect(calls.find((c) => c.path === '/auth/register')!.body).toEqual({
      role: 'patient',
      phone: PHONE,
      phoneToken: TOKEN,
      fullName: 'Nasima Khatun',
      password: 'Secret@123',
    })
    expect(useAuthStore.getState().user?.id).toBe('u-new')
  })

  it('sends email and NID when they are given, and checks the NID format first', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/register')
    await reachDetailsStep()

    await userEvent.type(screen.getByLabelText('Full name'), 'Nasima Khatun')
    await userEvent.type(screen.getByLabelText('Unique ID or birth registration no. (optional)'), '12345')
    await userEvent.type(screen.getByLabelText('Password'), 'Secret@123')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Unique ID must be 10–17 digits')).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/auth/register')).toBe(false)

    await userEvent.clear(screen.getByLabelText('Unique ID or birth registration no. (optional)'))
    await userEvent.type(screen.getByLabelText('Unique ID or birth registration no. (optional)'), '1985123456789')
    await userEvent.type(screen.getByLabelText('Email (optional)'), 'nasima@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => expect(calls.some((c) => c.path === '/auth/register')).toBe(true))
    expect(calls.find((c) => c.path === '/auth/register')!.body).toMatchObject({
      nid: '1985123456789',
      email: 'nasima@example.com',
    })
  })

  it('explains a wrong code and lets the person try again', async () => {
    backend()
    renderRoutes(routes, '/register')
    await reachCodeStep()

    for (const digit of '000000') await userEvent.keyboard(digit)

    expect(await screen.findByText('That code is not correct or has expired. Check it, or send a new one.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Use code' }))
    expect(await screen.findByText(`${PHONE} is verified`)).toBeInTheDocument()
  })

  it('says when the number already has an account', async () => {
    backend({
      'POST /auth/register/phone': {
        status: 409,
        body: { success: false, data: null, error: 'An account with this phone number already exists' },
      },
    })
    renderRoutes(routes, '/register')

    await userEvent.type(await screen.findByLabelText('Phone'), PHONE)
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }))

    expect(await screen.findByText('An account with this phone number already exists.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Enter the code' })).not.toBeInTheDocument()
  })

  it('starts again from the number when its verification has run out', async () => {
    backend({
      'POST /auth/register': {
        status: 400,
        body: { success: false, data: null, error: 'expired', code: 'PHONE_NOT_VERIFIED' },
      },
    })
    renderRoutes(routes, '/register')
    await reachDetailsStep()
    await userEvent.type(screen.getByLabelText('Full name'), 'Nasima Khatun')
    await userEvent.type(screen.getByLabelText('Password'), 'Secret@123')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText('Your phone verification has expired. Please verify the number again.')).toBeInTheDocument()
    expect(screen.getByLabelText('Phone')).toHaveValue(PHONE)
  })

  it('can go back and change the number from the code step', async () => {
    backend()
    renderRoutes(routes, '/register')
    await reachCodeStep()

    await userEvent.click(screen.getByRole('button', { name: 'Change number' }))

    expect(screen.getByLabelText('Phone')).toHaveValue(PHONE)
  })

  it('shows the steps in Bangla', async () => {
    await i18n.changeLanguage('bn')
    backend()
    renderRoutes(routes, '/register')

    expect(await screen.findByRole('list', { name: 'নিবন্ধনের ধাপ' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'কোড পাঠান' })).toBeInTheDocument()
  })
})

describe('patient registration: going back and code locks', () => {
  it('returns to the code already sent when the number is unchanged (no second SMS)', async () => {
    const { calls } = backend()
    renderRoutes(routes, '/register')
    await reachCodeStep()

    await userEvent.click(screen.getByRole('button', { name: 'Change number' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }))

    expect(await screen.findByRole('heading', { name: 'Enter the code' })).toBeInTheDocument()
    expect(calls.filter((c) => c.path === '/auth/register/phone')).toHaveLength(1)
  })

  it('locks the boxes only when the code itself is spent', async () => {
    let reply = { status: 429, body: { success: false, data: null, error: 'Too many attempts.' } as Record<string, unknown> }
    backend({ 'POST /auth/register/phone/verify': () => reply })
    renderRoutes(routes, '/register')
    await reachCodeStep()

    // A per-IP limit passes with time: the person may try again.
    await userEvent.click(screen.getByRole('button', { name: 'Use code' }))
    expect(await screen.findByText('Too many attempts. Please wait a few minutes and try again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Use code' })).toBeEnabled()

    reply = { status: 429, body: { success: false, data: null, error: 'spent', code: 'OTP_LOCKED' } }
    await userEvent.click(screen.getByRole('button', { name: 'Use code' }))
    expect(await screen.findByText('Too many wrong tries for this code. Send a new code and try again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Use code' })).toBeDisabled()
  })

  it('announces the current step to screen readers', async () => {
    backend()
    renderRoutes(routes, '/register')
    expect(await screen.findByText('Step 1 of 3: Phone')).toBeInTheDocument()
    await reachCodeStep()
    expect(screen.getByText('Step 2 of 3: Code')).toBeInTheDocument()
  })
})
