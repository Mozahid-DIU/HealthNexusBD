import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router-dom'
import { renderRoutes } from '@/test/render'
import { envelope, mockApi } from '@/test/mockApi'
import { i18n } from '@/i18n'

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

const DAY = 24 * 60 * 60 * 1000

describe('Push notifications in the app', () => {
  it('explains first, asks only after Allow, registers with its language, and opens the page a notification points to', async () => {
    const { calls } = mockApi({ 'PUT /patient/push-token': { body: envelope({ registered: true }) } })
    renderRoutes(
      [{ path: '*', element: (<><PushRegistration /><Where /></>) }],
      '/patient',
    )

    // No system prompt straight after sign-in: a card says what it is for.
    expect(await screen.findByRole('heading', { name: 'Get a notification when a report arrives' })).toBeInTheDocument()
    expect(plugin.requestPermissions).not.toHaveBeenCalled()
    expect(plugin.createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 'emergency', importance: 5 }))

    await userEvent.click(screen.getByRole('button', { name: 'Allow' }))
    await vi.waitFor(() => expect(plugin.register).toHaveBeenCalled())
    expect(plugin.requestPermissions).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('heading', { name: 'Get a notification when a report arrives' })).not.toBeInTheDocument()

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

  it('does not register when the patient refuses the phone prompt', async () => {
    plugin.requestPermissions.mockResolvedValueOnce({ receive: 'denied' })
    mockApi({})
    renderRoutes([{ path: '*', element: <PushRegistration /> }], '/patient')
    await userEvent.click(await screen.findByRole('button', { name: 'Allow' }))
    await vi.waitFor(() => expect(plugin.requestPermissions).toHaveBeenCalled())
    expect(plugin.register).not.toHaveBeenCalled()
  })

  it('remembers "Not now" for a week, without asking the phone', async () => {
    mockApi({})
    const first = renderRoutes([{ path: '*', element: <PushRegistration /> }], '/patient')
    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument()
    expect(plugin.requestPermissions).not.toHaveBeenCalled()
    first.unmount()

    // Six days later: still quiet.
    localStorage.setItem('healthnexus-push-not-now', String(Date.now() - 6 * DAY))
    const second = renderRoutes([{ path: '*', element: <PushRegistration /> }], '/patient')
    await vi.waitFor(() => expect(plugin.checkPermissions).toHaveBeenCalledTimes(2))
    await act(async () => undefined)
    expect(screen.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument()
    second.unmount()

    // Eight days later: asks again.
    localStorage.setItem('healthnexus-push-not-now', String(Date.now() - 8 * DAY))
    renderRoutes([{ path: '*', element: <PushRegistration /> }], '/patient')
    expect(await screen.findByRole('button', { name: 'Allow' })).toBeInTheDocument()
  })

  it('registers straight away when already allowed, and sends the new language without setting up again', async () => {
    plugin.checkPermissions.mockResolvedValueOnce({ receive: 'granted' })
    const { calls } = mockApi({ 'PUT /patient/push-token': { body: envelope({ registered: true }) } })
    renderRoutes([{ path: '*', element: <PushRegistration /> }], '/patient')

    await vi.waitFor(() => expect(plugin.register).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument()
    listeners.registration!({ value: 'fcm-token-1234567890abcdef' })
    await vi.waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1))

    await act(async () => {
      await i18n.changeLanguage('bn')
    })
    await vi.waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2))
    expect(calls.filter((c) => c.method === 'PUT')[1]!.body).toEqual({ token: 'fcm-token-1234567890abcdef', lang: 'bn' })
    // The listeners were set up once; only the channel names follow the language.
    expect(plugin.addListener).toHaveBeenCalledTimes(3)
    expect(plugin.register).toHaveBeenCalledTimes(1)
    expect(plugin.createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 'emergency', name: 'জরুরি সতর্কতা' }))
    await act(async () => {
      await i18n.changeLanguage('en')
    })
  })

  it('removes the saved token on sign-out', async () => {
    localStorage.setItem('healthnexus-push-token', 'fcm-token-1234567890abcdef')
    const { calls } = mockApi({ 'DELETE /patient/push-token': { body: envelope({ registered: false }) } })
    await unregisterPush()
    expect(calls.find((c) => c.method === 'DELETE')!.body).toEqual({ token: 'fcm-token-1234567890abcdef' })
  })
})
