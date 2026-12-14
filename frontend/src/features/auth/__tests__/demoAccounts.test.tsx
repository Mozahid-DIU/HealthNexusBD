import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { i18n } from '@/i18n'
import { ADMIN_LOGIN_URL } from '@/lib/sites'
import { useAuthStore } from '@/stores/auth'
import { envelope, mockApi } from '@/test/mockApi'
import { renderPage } from '@/test/render'
import type { Role } from '@/types/api'
import { LoginPage } from '../LoginPage'

beforeEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.getState().clear()
})
afterEach(async () => {
  await i18n.changeLanguage('en')
})

const signedIn = (role: Role, email: string) => ({
  body: envelope({ user: { id: `${role}-1`, email, phone: '01800000000', role, status: 'active' }, accessToken: 'a', refreshToken: 'r' }),
})

describe('demo accounts on the sign-in page', () => {
  it.each([
    ['patient', 'Patient', 'karim@hn.bd'],
    ['doctor', 'Doctor', 'tanvir.ahmed@hn.bd'],
    ['lab', 'Lab', 'pathcare@hn.bd'],
  ] as const)('signs in as the demo %s with one click', async (role, label, email) => {
    const { calls } = mockApi({ 'POST /auth/login': signedIn(role, email) })
    const { router } = renderPage(<LoginPage />, { path: '/login', routes: [{ path: `/${role}`, element: <p>dashboard</p> }] })

    await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }))

    await waitFor(() => expect(router.state.location.pathname).toBe(`/${role}`))
    expect(calls.find((c) => c.path === '/auth/login')?.body).toMatchObject({ identifier: email })
    expect(useAuthStore.getState().user?.role).toBe(role)
  })

  it('opens the admin console instead of carrying an admin password', () => {
    mockApi({})
    renderPage(<LoginPage />, { path: '/login' })

    expect(screen.getByRole('link', { name: /^Admin/ })).toHaveAttribute('href', ADMIN_LOGIN_URL)
  })

  it('cannot be clicked twice while a sign-in is running', async () => {
    const { calls } = mockApi({ 'POST /auth/login': () => new Promise<never>(() => undefined) })
    renderPage(<LoginPage />, { path: '/login' })

    await userEvent.click(screen.getByRole('button', { name: /^Doctor/ }))

    expect(screen.getByRole('button', { name: /^Patient/ })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: /^Doctor/ }))
    expect(calls.filter((c) => c.path === '/auth/login')).toHaveLength(1)
  })

  it('shows why a demo sign-in failed', async () => {
    mockApi({ 'POST /auth/login': { status: 401, body: { success: false, data: null, error: 'Invalid credentials', code: 'UNAUTHORIZED' } } })
    renderPage(<LoginPage />, { path: '/login' })

    await userEvent.click(screen.getByRole('button', { name: /^Lab/ }))

    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('is labelled in Bangla too', async () => {
    await i18n.changeLanguage('bn')
    renderPage(<LoginPage />, { path: '/login' })

    for (const label of [/^রোগী/, /^ডাক্তার/, /^ল্যাব/]) expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    expect(screen.getByText('এক ক্লিকে ডেমো')).toBeInTheDocument()
  })
})
