import { afterEach, describe, expect, it, vi } from 'vitest'
import { env } from '../../src/config/env.ts'
import { isEmailConfigured, parseSender, resetSubject, sendPasswordResetOtp } from '../../src/services/email.ts'

const saved = { ...env }

afterEach(() => {
  Object.assign(env, saved)
  vi.unstubAllGlobals()
})

describe('password reset email', () => {
  it('sends through the Brevo HTTPS API when a key is set (SMTP ports are blocked on Render)', async () => {
    Object.assign(env, { BREVO_API_KEY: 'brevo-test-key', EMAIL_FROM: 'HealthNexus BD <owner@gmail.com>' })
    const fetchMock = vi.fn(async () => new Response('{"messageId":"<1@brevo>"}', { status: 201 }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await sendPasswordResetOtp('patient@test.bd', '482913')

    expect(result).toEqual({ delivered: true, mode: 'real' })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.brevo.com/v3/smtp/email')
    expect((init.headers as Record<string, string>)['api-key']).toBe('brevo-test-key')
    const body = JSON.parse(String(init.body))
    expect(body.sender).toEqual({ name: 'HealthNexus BD', email: 'owner@gmail.com' })
    expect(body.to).toEqual([{ email: 'patient@test.bd' }])
    expect(body.textContent).toContain('482913')
  })

  it('throws when Brevo refuses, so the caller can release the code', async () => {
    Object.assign(env, { BREVO_API_KEY: 'brevo-test-key' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"code":"unauthorized"}', { status: 401 })))

    await expect(sendPasswordResetOtp('patient@test.bd', '482913')).rejects.toThrow(/HTTP 401/)
  })

  it('sends nothing in demo mode (no key, no SMTP login)', async () => {
    Object.assign(env, { BREVO_API_KEY: '', EMAIL_USER: '', EMAIL_APP_PASSWORD: '' })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    expect(isEmailConfigured()).toBe(false)
    expect(await sendPasswordResetOtp('patient@test.bd', '482913')).toEqual({ delivered: false, mode: 'demo' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends through the Gmail relay (Apps Script) when its URL and secret are set', async () => {
    Object.assign(env, {
      EMAIL_SCRIPT_URL: 'https://script.google.com/macros/s/test/exec',
      EMAIL_SCRIPT_SECRET: 'relay-secret',
      BREVO_API_KEY: 'brevo-test-key',
    })
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    expect(await sendPasswordResetOtp('patient@test.bd', '482913')).toEqual({ delivered: true, mode: 'real' })

    // The relay wins over Brevo, and only gets the address, the code and the lifetime.
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://script.google.com/macros/s/test/exec')
    expect(JSON.parse(String(init.body))).toEqual({
      secret: 'relay-secret',
      to: 'patient@test.bd',
      code: '482913',
      minutes: env.OTP_TTL_MINUTES,
    })
  })

  it('puts the code in the subject and says how long it lasts', async () => {
    Object.assign(env, { EMAIL_SCRIPT_URL: '', BREVO_API_KEY: 'brevo-test-key' })
    const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }))
    vi.stubGlobal('fetch', fetchMock)

    await sendPasswordResetOtp('patient@test.bd', '482913', 10)

    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body))
    expect(body.subject).toBe(resetSubject('482913'))
    expect(body.subject).toMatch(/^482913 /)
    expect(body.textContent).toContain('expires in 10 minutes')
  })

  it('tells the relay the code\'s lifetime', async () => {
    Object.assign(env, { EMAIL_SCRIPT_URL: 'https://script.google.com/macros/s/test/exec', EMAIL_SCRIPT_SECRET: 'x' })
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await sendPasswordResetOtp('patient@test.bd', '482913', 10)

    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)).minutes).toBe(10)
  })

  it('throws when the relay answers anything but ok (wrong secret, Gmail quota)', async () => {
    Object.assign(env, { EMAIL_SCRIPT_URL: 'https://script.google.com/macros/s/test/exec', EMAIL_SCRIPT_SECRET: 'x' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"ok":false,"error":"forbidden"}', { status: 200 })))

    await expect(sendPasswordResetOtp('patient@test.bd', '482913')).rejects.toThrow(/forbidden/)
  })

  it('reads the sender name and address from EMAIL_FROM', () => {
    expect(parseSender('HealthNexus BD <a@b.com>')).toEqual({ name: 'HealthNexus BD', email: 'a@b.com' })
    expect(parseSender('"Clinic" <c@d.com>')).toEqual({ name: 'Clinic', email: 'c@d.com' })
    expect(parseSender('e@f.com')).toEqual({ name: 'HealthNexus BD', email: 'e@f.com' })
  })
})
