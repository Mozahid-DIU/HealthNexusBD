import crypto from 'node:crypto'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.ts'
import { env } from '../../src/config/env.ts'
import { prisma } from '../../src/config/prisma.ts'
import { notifyEmergencyAccess, notifyLabReportReady } from '../../src/services/notifications.ts'
import { resetPushConfig } from '../../src/services/push.ts'
import { resetDb } from '../helpers/db.ts'
import { createDoctor, createPatient } from '../helpers/factories.ts'

/** v2 push notifications: the app registers a token; patient notifications reach the phone. */
const app = createApp()

const TOKEN_A = 'fcm-token-aaaaaaaaaaaaaaaaaaaaaaaa'
const TOKEN_B = 'fcm-token-bbbbbbbbbbbbbbbbbbbbbbbb'

const register = (auth: string, token: string, lang = 'bn') =>
  request(app).put('/api/patient/push-token').set('Authorization', auth).send({ token, lang })

/** A throwaway service account and a fake Google: tokens are issued; `dead` tokens are gone. */
function stubFirebase(dead: string[] = []) {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({
    project_id: 'healthnexus-test',
    client_email: 'push@healthnexus-test.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  })
  resetPushConfig()
  const sent: Array<{ token: string; notification: { title: string; body: string }; data: Record<string, string>; android: unknown }> = []
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      expect(String(init.body)).toContain('assertion=')
      return Response.json({ access_token: 'google-access', expires_in: 3600 })
    }
    const { message } = JSON.parse(String(init.body))
    if (dead.includes(message.token)) return new Response('{"error":{"status":"NOT_FOUND"}}', { status: 404 })
    sent.push(message)
    return Response.json({ name: 'projects/healthnexus-test/messages/1' })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { sent, fetchMock }
}

beforeEach(async () => {
  await resetDb()
})

afterEach(() => {
  env.FIREBASE_SERVICE_ACCOUNT = ''
  resetPushConfig()
  vi.unstubAllGlobals()
})

describe('Push notifications', () => {
  it('registers an app install for patients only, and a shared phone moves to the new account', async () => {
    const [a, b] = [await createPatient(), await createPatient()]
    const doctor = await createDoctor()

    expect((await register(a.auth, TOKEN_A)).status).toBe(200)
    expect((await register(doctor.auth, TOKEN_B)).status).toBe(403)
    expect((await register(a.auth, 'short')).status).toBe(400)

    await register(b.auth, TOKEN_A, 'en')
    const rows = await prisma.pushDevice.findMany()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ patientId: b.patient.id, lang: 'en' })
  })

  it("removes only the patient's own install", async () => {
    const [a, b] = [await createPatient(), await createPatient()]
    await register(a.auth, TOKEN_A)
    await request(app).delete('/api/patient/push-token').set('Authorization', b.auth).send({ token: TOKEN_A })
    expect(await prisma.pushDevice.count()).toBe(1)
    await request(app).delete('/api/patient/push-token').set('Authorization', a.auth).send({ token: TOKEN_A })
    expect(await prisma.pushDevice.count()).toBe(0)
  })

  it('pushes a new lab report in the phone language, with no test name on the lock screen', async () => {
    const p = await createPatient()
    await register(p.auth, TOKEN_A, 'bn')
    const { sent } = stubFirebase()

    await notifyLabReportReady({ patientId: p.patient.id, testName: 'HIV Screening', labName: 'City Lab' })

    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({
      token: TOKEN_A,
      notification: { title: 'নতুন ল্যাব রিপোর্ট এসেছে' },
      data: { path: '/patient/lab-reports', type: 'lab_report' },
    })
    expect(JSON.stringify(sent[0])).not.toMatch(/HIV|City Lab/)
    // The in-app inbox still has the full notice.
    expect(await prisma.notification.count({ where: { patientId: p.patient.id } })).toBe(1)
  })

  it('rings the emergency channel without the reason, and forgets uninstalled apps', async () => {
    const p = await createPatient()
    await register(p.auth, TOKEN_A, 'en')
    await register(p.auth, TOKEN_B, 'en')
    const { sent } = stubFirebase([TOKEN_B])

    await notifyEmergencyAccess({ patientId: p.patient.id, doctorName: 'Dr. Rahman', reason: 'Unconscious after a road accident', kind: 'break_glass' })

    await vi.waitFor(async () => expect(await prisma.pushDevice.count()).toBe(1))
    expect(sent).toHaveLength(1)
    expect(sent[0]!.android).toEqual({ priority: 'HIGH', notification: { channel_id: 'emergency' } })
    expect(sent[0]!.notification.body).toContain('Dr. Rahman')
    expect(JSON.stringify(sent[0])).not.toContain('road accident')
  })

  it('does nothing without a Firebase account, and never fails the notification', async () => {
    const p = await createPatient()
    await register(p.auth, TOKEN_A)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await notifyLabReportReady({ patientId: p.patient.id, testName: 'CBC', labName: 'City Lab' })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(await prisma.notification.count({ where: { patientId: p.patient.id } })).toBe(1)
  })
})
