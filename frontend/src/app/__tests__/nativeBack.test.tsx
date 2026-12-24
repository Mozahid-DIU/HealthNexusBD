import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderRoutes } from '@/test/render'
import { envelope, mockApi } from '@/test/mockApi'
import { useAuthStore } from '@/stores/auth'
import type { AuthUser } from '@/types/api'

// The Android app, with Capacitor's App plugin.
vi.mock('@/lib/platform', () => ({ IS_APP: true }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, isPluginAvailable: (name: string) => name === 'App' },
}))
const native = vi.hoisted(() => ({
  back: null as null | ((e: { canGoBack: boolean }) => void),
  minimizeApp: vi.fn(async () => undefined),
}))
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(async (_event: string, fn: (e: { canGoBack: boolean }) => void) => {
      native.back = fn
      return { remove: vi.fn(async () => undefined) }
    }),
    minimizeApp: native.minimizeApp,
  },
}))

const { routes } = await import('@/app/routes')
const { backAction } = await import('../useNativeBack')
const { pushBackHandler } = await import('@/lib/backStack')

const patient: AuthUser = {
  id: 'p-1',
  email: 'karim@hn.bd',
  phone: '01710000002',
  role: 'patient',
  status: 'active',
  patient: { id: 'p1', uhid: 'BD-2026-01235', fullName: 'Karim Ahmed', bloodGroup: 'O+' },
} as AuthUser
const META = { total: 0, page: 1, limit: 10 }

function backend() {
  mockApi({
    'GET /auth/me': { body: envelope(patient) },
    'GET /patient/profile': { body: envelope({ fullName: 'Karim Ahmed', chronicDiseases: [] }) },
    'GET /consent/requests': { body: envelope({ pendingRequests: [], active: [], history: [] }) },
    'GET /patient/notifications': { body: envelope({ items: [], unreadCount: 0 }, META) },
    'GET /patient/records': { body: envelope([], META) },
    'GET /patient/lab-reports': { body: envelope([], META) },
  })
}

const pressBack = async () => {
  await waitFor(() => expect(native.back).not.toBeNull())
  act(() => native.back?.({ canGoBack: true }))
}

beforeEach(() => {
  vi.unstubAllGlobals()
  native.back = null
  useAuthStore.getState().setAuth(patient, 'access', 'refresh')
})
afterEach(() => native.minimizeApp.mockClear())

describe('phone Back in the app', () => {
  it('goes to the previous page, and steps out of the app on the home page', async () => {
    backend()
    const { router } = renderRoutes(routes, '/patient')
    await act(() => router.navigate('/patient/records'))

    await pressBack()
    await waitFor(() => expect(router.state.location.pathname).toBe('/patient'))
    expect(native.minimizeApp).not.toHaveBeenCalled()

    await pressBack()
    expect(native.minimizeApp).toHaveBeenCalledTimes(1)
    expect(router.state.location.pathname).toBe('/patient')
  })

  it('goes home from a page opened straight from a notification', async () => {
    backend()
    const { router } = renderRoutes(routes, '/patient/records')
    await screen.findByRole('banner')

    await pressBack()
    await waitFor(() => expect(router.state.location.pathname).toBe('/patient'))
  })

  it('closes the open menu first and stays on the page', async () => {
    backend()
    const { router } = renderRoutes(routes, '/patient')
    await act(() => router.navigate('/patient/records'))
    await act(() => router.navigate('/patient'))
    await userEvent.click(await screen.findByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog')
    expect(within(menu).getByRole('link', { name: /Medical records/ })).toBeInTheDocument()

    await pressBack()

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(router.state.location.pathname).toBe('/patient')
    expect(native.minimizeApp).not.toHaveBeenCalled()
  })
})

describe('phone Back with the Health Assistant open', () => {
  it('closes the corner panel before leaving the page', async () => {
    backend()
    const { router } = renderRoutes(routes, '/patient')
    await act(() => router.navigate('/patient/records'))
    await userEvent.click(await screen.findByRole('button', { name: 'Open the Health Assistant' }))
    expect(await screen.findByRole('dialog', { name: /Health Assistant/ })).toBeInTheDocument()

    await pressBack()

    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Health Assistant/ })).not.toBeInTheDocument())
    expect(router.state.location.pathname).toBe('/patient/records')
  })
})

describe('backAction', () => {
  it('closes the newest open surface first, one per Back', () => {
    const closed: string[] = []
    const removeMenu = pushBackHandler(() => closed.push('menu'))
    const removeDialog = pushBackHandler(() => closed.push('dialog'))

    expect(backAction('/patient/records', true, '/patient')).toEqual({ kind: 'closed' })
    removeDialog()
    expect(backAction('/patient/records', true, '/patient')).toEqual({ kind: 'closed' })
    removeMenu()
    expect(closed).toEqual(['dialog', 'menu'])
    expect(backAction('/patient/records', true, '/patient')).toEqual({ kind: 'back' })
  })

  it('leaves from a home or the sign-in page, and goes home when there is no earlier page', () => {
    expect(backAction('/patient/', true, '/patient')).toEqual({ kind: 'leave' })
    expect(backAction('/login', true, null)).toEqual({ kind: 'leave' })
    expect(backAction('/patient/records', false, '/patient')).toEqual({ kind: 'go', to: '/patient' })
    expect(backAction('/forgot-password', false, null)).toEqual({ kind: 'leave' })
  })
})
