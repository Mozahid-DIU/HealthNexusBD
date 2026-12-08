import { describe, expect, it, vi, beforeEach } from 'vitest'
import { screen } from '@testing-library/react'
import { useLocation } from 'react-router-dom'
import { renderRoutes } from '@/test/render'
import { envelope, mockApi } from '@/test/mockApi'

// The Android app with the push plugin: the native side is faked.
vi.mock('@/lib/platform', () => ({ IS_APP: true }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => true } }))

type Listener = (data: unknown) => void
const listeners: Record<string, Listener> = {}
const plugin = {
  createChannel: vi.fn(async () => undefined),
  addListener: vi.fn(async (event: string, fn: Listener) => {
    listeners[event] = fn
    return { remove: vi.fn() }
  }),
  checkPermissions: vi.fn(async () => ({ receive: 'prompt' })),
  requestPermissions: vi.fn(async () => ({ receive: 'granted' })),
  register: vi.fn(async () => undefined),
}
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: plugin }))

const { PushRegistration, unregisterPush } = await import('../PushRegistration')

function Where() {
  return <p>at {useLocation().pathname}</p>
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
})

describe('Push notifications in the app', () => {
  it('asks once, registers this phone with its language, and opens the page a notification points to', async () => {
    const { calls } = mockApi({ 'PUT /patient/push-token': { body: envelope({ registered: true }) } })
    renderRoutes(
      [{ path: '*', element: (<><PushRegistration /><Where /></>) }],
      '/patient',
    )

    await vi.waitFor(() => expect(plugin.register).toHaveBeenCalled())
    expect(plugin.requestPermissions).toHaveBeenCalledTimes(1)
    expect(plugin.createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 'emergency', importance: 5 }))

    listeners.registration!({ value: 'fcm-token-1234567890abcdef' })
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ token: 'fcm-token-1234567890abcdef', lang: 'en' }),
    )

    listeners.pushNotificationActionPerformed!({ notification: { data: { path: '/patient/lab-reports' } } })
    expect(await screen.findByText('at /patient/lab-reports')).toBeInTheDocument()

    // A path outside the patient's pages is ignored.
    listeners.pushNotificationActionPerformed!({ notification: { data: { path: 'https://evil.example' } } })
    expect(screen.getByText('at /patient/lab-reports')).toBeInTheDocument()
  })

  it('does not register when the patient says no', async () => {
    plugin.requestPermissions.mockResolvedValueOnce({ receive: 'denied' })
    mockApi({})
    renderRoutes([{ path: '*', element: <PushRegistration /> }], '/patient')
    await vi.waitFor(() => expect(plugin.requestPermissions).toHaveBeenCalled())
    expect(plugin.register).not.toHaveBeenCalled()
  })

  it('removes the saved token on sign-out', async () => {
    localStorage.setItem('healthnexus-push-token', 'fcm-token-1234567890abcdef')
    const { calls } = mockApi({ 'DELETE /patient/push-token': { body: envelope({ registered: false }) } })
    await unregisterPush()
    expect(calls.find((c) => c.method === 'DELETE')!.body).toEqual({ token: 'fcm-token-1234567890abcdef' })
  })
})
