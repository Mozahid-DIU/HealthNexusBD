import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '../routes'
import { adminRoutes } from '../adminRoutes'
import { ADMIN_LOGIN_URL, ADMIN_URL, leaveTo } from '@/lib/sites'
import { renderRoutes } from '@/test/render'
import { useAuthStore } from '@/stores/auth'
import type { AuthUser, Role } from '@/types/api'

vi.mock('@/lib/sites', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/sites')>()),
  leaveTo: vi.fn(),
}))

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function makeUser(role: Role, status: AuthUser['status'] = 'active'): AuthUser {
  const base = { id: `${role}-1`, email: `${role}@hn.bd`, phone: '01711111111', role, status }
  if (role === 'patient') return { ...base, patient: { id: 'p1', uhid: 'BD-2026-01240', fullName: 'Nasrin Akter' } }
  if (role === 'doctor') return { ...base, doctor: { id: 'd1', bmdcNumber: 'A-1', fullName: 'Dr. Ayesha Karim' } }
  if (role === 'lab') return { ...base, lab: { id: 'l1', licenseNumber: 'L-1', centerName: 'PathCare Diagnostics' } }
  return { ...base, admin: { id: 'a1', fullName: 'System Admin' } }
}

function signIn(user: AuthUser) {
  useAuthStore.getState().setAuth(user, 'access', 'refresh')
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) =>
      Promise.resolve(String(input).endsWith('/auth/me') ? json({ success: true, data: user, error: null }) : json({}, 404)),
    ),
  )
}

beforeEach(() => {
  vi.unstubAllGlobals()
})

describe('routing & guards', () => {
  it('sends a signed-out visitor from a dashboard to login', async () => {
    const { router } = renderRoutes(routes, '/patient')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(router.state.location.state).toEqual({ from: '/patient' })
  })

  it.each(['patient', 'doctor', 'lab', 'admin'] as const)('lets a %s into their own dashboard', async (role) => {
    const user = makeUser(role)
    signIn(user)
    renderRoutes(role === 'admin' ? adminRoutes : routes, `/${role}`)

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(/Welcome,|Good to see you,|Platform overview/)
    expect(screen.getAllByRole('link', { name: 'Overview' })[0]).toHaveAttribute('aria-current', 'page')
  })

  it('redirects a user away from another role’s dashboard', async () => {
    signIn(makeUser('patient'))
    const { router } = renderRoutes(routes, '/doctor')
    await waitFor(() => expect(router.state.location.pathname).toBe('/patient'))
  })

  it('sends an old /admin link on the main site to the same page on the admin console', async () => {
    renderRoutes(routes, '/admin/users?q=rahim')
    await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(`${ADMIN_URL}/admin/users?q=rahim`, { replace: true }))
  })

  it('sends a signed-out visitor on an unknown console page to the admin sign-in', async () => {
    const { router } = renderRoutes(adminRoutes, '/admin/no-such-page')
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/login'))
  })

  it('points an admin to the admin console instead of starting a session on the main site', async () => {
    const admin = makeUser('admin')
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ success: true, data: { user: admin, accessToken: 'a', refreshToken: 'r' }, error: null }))),
    )
    renderRoutes(routes, '/login')

    await userEvent.type(await screen.findByLabelText('Email or phone'), 'admin@hn.bd')
    await userEvent.type(screen.getByLabelText('Password'), 'Demo@1234')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByText('Admins sign in on the admin console.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the admin console' })).toHaveAttribute('href', ADMIN_LOGIN_URL)
    expect(leaveTo).not.toHaveBeenCalled()
    expect(useAuthStore.getState().accessToken).toBeNull()
  })

  it('keeps signed-in users out of login/register', async () => {
    signIn(makeUser('doctor'))
    const { router } = renderRoutes(routes, '/login')
    await waitFor(() => expect(router.state.location.pathname).toBe('/doctor'))
  })

  it('maps the legacy /app link to the role home', async () => {
    signIn(makeUser('lab'))
    const { router } = renderRoutes(routes, '/app')
    await waitFor(() => expect(router.state.location.pathname).toBe('/lab'))
  })

  it('shows a real 404 page for unknown paths', async () => {
    renderRoutes(routes, '/no/such/page')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })

  it('returns the user to the page they wanted after logging in', async () => {
    const user = makeUser('patient')
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/auth/login'))
          return Promise.resolve(json({ success: true, data: { user, accessToken: 'a', refreshToken: 'r' }, error: null }))
        return Promise.resolve(json({ success: true, data: user, error: null }))
      }),
    )
    const { router } = renderRoutes(routes, '/patient')
    await screen.findByRole('heading', { name: 'Welcome back' })

    await userEvent.type(screen.getByLabelText('Email or phone'), user.email!)
    await userEvent.type(screen.getByLabelText('Password'), 'Secret@123')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/patient'))
  })

  it('shows why the user was signed out, once', async () => {
    useAuthStore.getState().endSession('suspended')
    renderRoutes(routes, '/login')

    expect(await screen.findByText(/has been suspended/)).toBeInTheDocument()
    await waitFor(() => expect(useAuthStore.getState().signOutReason).toBeNull())
  })
})
