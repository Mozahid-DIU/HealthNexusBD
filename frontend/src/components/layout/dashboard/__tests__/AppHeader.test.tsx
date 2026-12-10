import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderRoutes } from '@/test/render'
import { envelope, mockApi } from '@/test/mockApi'
import { useAuthStore } from '@/stores/auth'
import type { AuthUser } from '@/types/api'

// The Android app: a compact header instead of the website's.
vi.mock('@/lib/platform', () => ({ IS_APP: true }))

const { routes } = await import('@/app/routes')

const lab: AuthUser = {
  id: 'l-1',
  email: 'pathcare@hn.bd',
  phone: '01720000001',
  role: 'lab',
  status: 'active',
  lab: { id: 'l1', licenseNumber: 'DGHS-LAB-0099', centerName: 'PathCare Diagnostics' },
}

const patient: AuthUser = {
  id: 'p-1',
  email: 'karim@hn.bd',
  phone: '01710000001',
  role: 'patient',
  status: 'active',
  patient: { id: 'p1', uhid: 'BD-2026-01235', fullName: 'Karim Ahmed', bloodGroup: 'O+' },
} as AuthUser

beforeEach(() => {
  vi.unstubAllGlobals()
})

describe('App header', () => {
  it('shows a back arrow and the page name on a sub-page, and goes home when there is nothing to go back to', async () => {
    useAuthStore.getState().setAuth(lab, 'access', 'refresh')
    mockApi({
      'GET /auth/me': { body: envelope(lab) },
      'GET /lab/uploads': { body: envelope([], { total: 0, page: 1, limit: 5 }) },
    })
    const { router } = renderRoutes(routes, '/lab/uploads')

    const banner = await screen.findByRole('banner')
    expect(banner).toHaveTextContent('Upload history')
    expect(screen.queryByText('Lab portal', { selector: 'header *' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/lab'))

    // Home: the menu and the logo, no back arrow.
    expect(await screen.findByRole('button', { name: 'Open menu' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
  })

  it('has no Health Assistant corner button on the app home, which has its own tile', async () => {
    useAuthStore.getState().setAuth(patient, 'access', 'refresh')
    mockApi({
      'GET /auth/me': { body: envelope(patient) },
      'GET /patient/consent': { body: envelope({ pendingRequests: [], active: [], history: [] }) },
      'GET /patient/notifications': { body: envelope({ items: [], unreadCount: 0 }, { total: 0, page: 1, limit: 20 }) },
    })
    const { router } = renderRoutes(routes, '/patient')

    expect(await screen.findByRole('heading', { name: 'Karim Ahmed' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Health Assistant/ }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Open the Health Assistant' })).not.toBeInTheDocument()

    // Elsewhere the corner button is back.
    await router.navigate('/patient/audit')
    expect(await screen.findByRole('button', { name: 'Open the Health Assistant' })).toBeInTheDocument()
  })
})
