import { afterEach, describe, expect, it, vi } from 'vitest'
import { env } from '../../src/config/env.ts'
import { isEmailConfigured, parseSender, sendPasswordResetOtp } from '../../src/services/email.ts'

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

  it('reads the sender name and address from EMAIL_FROM', () => {
    expect(parseSender('HealthNexus BD <a@b.com>')).toEqual({ name: 'HealthNexus BD', email: 'a@b.com' })
    expect(parseSender('"Clinic" <c@d.com>')).toEqual({ name: 'Clinic', email: 'c@d.com' })
    expect(parseSender('e@f.com')).toEqual({ name: 'HealthNexus BD', email: 'e@f.com' })
  })
})
