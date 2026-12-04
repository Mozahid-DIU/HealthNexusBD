import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.ts'
import { env } from '../../src/config/env.ts'
import { prisma } from '../../src/config/prisma.ts'
import { resetSmsBudget } from '../../src/services/sms.ts'
import { resetDb } from '../helpers/db.ts'
import { createDoctor, createPatient, createPrescription, grantSession } from '../helpers/factories.ts'

const app = createApp()
const REASON = 'Unconscious after a road accident, needs allergy history'
const LONG_REASON =
  'Third emergency today: multiple casualties from a bus crash on the highway, patient unconscious and bleeding'

type Patient = Awaited<ReturnType<typeof createPatient>>
type Doctor = Awaited<ReturnType<typeof createDoctor>>
let patient: Patient
let doctor: Doctor

beforeEach(async () => {
  await resetDb()
  patient = await createPatient()
  doctor = await createDoctor()
})

const asPatient = (p: Patient = patient) => ({
  get: (path: string) => request(app).get(`/api${path}`).set('Authorization', p.auth),
  post: (path: string, body?: object) => request(app).post(`/api${path}`).set('Authorization', p.auth).send(body),
  delete: (path: string) => request(app).delete(`/api${path}`).set('Authorization', p.auth),
})
const asDoctor = (d: Doctor = doctor) => ({
  get: (path: string) => request(app).get(`/api${path}`).set('Authorization', d.auth),
  post: (path: string, body?: object) => request(app).post(`/api${path}`).set('Authorization', d.auth).send(body),
})

const breakGlass = (reason = REASON, d: Doctor = doctor, p: Patient = patient) =>
  asDoctor(d).post('/consent/emergency/break-glass', { uhid: p.patient.uhid, reason })

/** A nominee confirmed straight in the database (the SMS step is tested separately). */
async function confirmedNominee(p: Patient = patient, phone = '01799000001') {
  return prisma.nominee.create({
    data: { patientId: p.patient.id, name: 'Salma Ahmed', relation: 'Wife', phone, verifiedAt: new Date() },
  })
}

// ---------------------------------------------------------------- nominees (patient)

describe('patient nominees: /api/patient/nominees', () => {
  const add = (body: object, p: Patient = patient) => asPatient(p).post('/patient/nominees', body)
  const NOMINEE = { name: 'Salma Ahmed', relation: 'Wife', phone: '01799000001' }

  it('adds a nominee with an SMS code, and counts them only after the code is entered', async () => {
    const res = await add(NOMINEE)
    expect(res.status).toBe(201)
    expect(res.body.data.nominee).toMatchObject({ ...NOMINEE, verifiedAt: null })
    const { devOtp } = res.body.data
    expect(devOtp).toMatch(/^\d{6}$/)

    const id = res.body.data.nominee.id
    const wrong = devOtp === '000000' ? '111111' : '000000'
    expect((await asPatient().post(`/patient/nominees/${id}/verify`, { code: wrong })).status).toBe(400)
    const ok = await asPatient().post(`/patient/nominees/${id}/verify`, { code: devOtp })

    expect(ok.status).toBe(200)
    expect(ok.body.data.verifiedAt).toEqual(expect.any(String))
    const list = await asPatient().get('/patient/nominees')
    expect(list.body.data).toHaveLength(1)
    const audit = await prisma.auditLog.findMany({ where: { actorUserId: patient.user.id }, select: { resource: true } })
    expect(audit.map((a) => a.resource?.split(':')[0]).sort()).toEqual(['nominee_added', 'nominee_verified'])
  })

  it('allows at most two, never the patient\'s own number, and no duplicates', async () => {
    expect((await add(NOMINEE)).status).toBe(201)
    expect((await add(NOMINEE)).status).toBe(409)
    expect((await add({ ...NOMINEE, phone: patient.user.phone })).status).toBe(400)
    expect((await add({ ...NOMINEE, phone: '01799000002' })).status).toBe(201)

    const third = await add({ ...NOMINEE, phone: '01799000003' })

    expect(third.status).toBe(409)
    expect(third.body.error).toMatch(/at most 2/)
  })

  it("keeps two people at once from going past the limit", async () => {
    await add(NOMINEE)
    const results = await Promise.all(['01799000002', '01799000003', '01799000004'].map((phone) => add({ ...NOMINEE, phone })))

    expect(results.filter((r) => r.status === 201)).toHaveLength(1)
    expect(await prisma.nominee.count()).toBe(2)
  })

  it('removes a nominee, and nobody can touch another patient\'s nominees', async () => {
    const nominee = await confirmedNominee()
    const other = await createPatient()

    expect((await asPatient(other).delete(`/patient/nominees/${nominee.id}`)).status).toBe(404)
    expect((await asPatient(other).post(`/patient/nominees/${nominee.id}/verify`, { code: '123456' })).status).toBe(404)
    expect((await asPatient().delete(`/patient/nominees/${nominee.id}`)).status).toBe(200)
    expect(await prisma.nominee.count()).toBe(0)
  })

  it('validates name, relation and phone', async () => {
    expect((await add({ name: 'S', relation: 'Wife', phone: '01799000001' })).status).toBe(400)
    expect((await add({ name: 'Salma', relation: '', phone: '01799000001' })).status).toBe(400)
    expect((await add({ name: 'Salma', relation: 'Wife', phone: '12345' })).status).toBe(400)
  })

  describe('by real SMS', () => {
    const saved = { OTP_MODE: env.OTP_MODE, SMS_API_KEY: env.SMS_API_KEY, SMS_SENDER_ID: env.SMS_SENDER_ID }
    beforeEach(() => {
      Object.assign(env, { OTP_MODE: 'real', SMS_API_KEY: 'test-key', SMS_SENDER_ID: '8809617000000' })
      resetSmsBudget()
    })
    afterEach(() => {
      Object.assign(env, saved)
      vi.unstubAllGlobals()
    })

    it('texts the nominee who named them, and leaves nobody half-added when the SMS fails', async () => {
      const gateway = vi.fn(async () => new Response(JSON.stringify({ response_code: 202 })))
      vi.stubGlobal('fetch', gateway)
      const ok = await add(NOMINEE)
      expect(ok.status).toBe(201)
      expect(ok.body.data).not.toHaveProperty('devOtp')
      const sent = new URLSearchParams(String((gateway.mock.calls[0] as unknown as [string, RequestInit])[1].body))
      expect(sent.get('number')).toBe(NOMINEE.phone)
      expect(sent.get('message')).toContain(patient.patient.fullName)

      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ response_code: 1007 }))))
      const failed = await add({ ...NOMINEE, phone: '01799000002' })
      expect(failed.status).toBe(503)
      expect(await prisma.nominee.count()).toBe(1)
    })
  })
})

// ---------------------------------------------------------------- a) via a nominee

describe('emergency code via nominees: POST /api/consent/emergency/nominee', () => {
  const ask = (reason = REASON, d: Doctor = doctor) =>
    asDoctor(d).post('/consent/emergency/nominee', { uhid: patient.patient.uhid, reason })

  it('texts the code to confirmed nominees; with it the doctor gets a normal, writable session', async () => {
    await confirmedNominee()
    await prisma.nominee.create({ data: { patientId: patient.patient.id, name: 'X', relation: 'Friend', phone: '01799000009' } })

    const res = await ask()
    expect(res.status).toBe(201)
    expect(res.body.data.nominees).toEqual(['Salma Ahmed']) // the unconfirmed one gets nothing
    const token = await prisma.otpToken.findUniqueOrThrow({ where: { id: res.body.data.requestId } })
    expect(token).toMatchObject({ sentTo: 'nominee', reason: REASON })

    const verified = await asDoctor().post('/consent/verify', { requestId: res.body.data.requestId, code: res.body.data.devOtp })
    expect(verified.status).toBe(201)
    expect(verified.body.data.kind).toBe('nominee')
    const session = await prisma.accessSession.findFirstOrThrow({ where: { patientId: patient.patient.id } })
    expect(session).toMatchObject({ kind: 'nominee', reason: REASON })

    const record = await asDoctor().post('/doctor/records', { patientId: patient.patient.id, diagnosis: 'Head injury', content: 'Stable' })
    expect(record.status).toBe(201)

    const audit = await prisma.auditLog.findFirst({ where: { action: 'emergency', patientId: patient.patient.id } })
    expect(audit?.resource).toBe(`nominee_request:${token.id}`)
    const notice = await prisma.notification.findFirst({ where: { patientId: patient.patient.id, type: 'emergency_access' } })
    expect(notice?.params).toMatchObject({ kind: 'nominee_request', reason: REASON })
  })

  it('says to use break-glass when there is no confirmed nominee', async () => {
    await prisma.nominee.create({ data: { patientId: patient.patient.id, name: 'X', relation: 'Friend', phone: '01799000009' } })

    const res = await ask()

    expect(res.status).toBe(409)
    expect(res.body.code).toBe('NO_NOMINEE')
  })

  it('needs a real reason, and is not needed when access is already open', async () => {
    await confirmedNominee()
    expect((await ask('emergency')).status).toBe(400)
    expect((await ask('urgentcaseurgentcaseurgentcase')).status).toBe(400) // one long word

    await grantSession(doctor.doctor.id, patient.patient.id)
    expect((await ask()).status).toBe(409)
  })
})

// ---------------------------------------------------------------- b) break-glass

describe('break-glass: POST /api/consent/emergency/break-glass', () => {
  it('opens 30 minutes of read-only access at once, audited and told to the patient', async () => {
    const res = await breakGlass()

    expect(res.status).toBe(201)
    expect(res.body.data).toMatchObject({ readOnly: true, overLimit: false, usedToday: 1, allowance: 2 })
    const minutes = (new Date(res.body.data.expiresAt).getTime() - Date.now()) / 60_000
    expect(minutes).toBeGreaterThan(29)
    expect(minutes).toBeLessThanOrEqual(30)

    expect((await asDoctor().get(`/doctor/patients/${patient.patient.id}/records`)).status).toBe(200)
    const profile = await asDoctor().get(`/doctor/patients/${patient.patient.id}`)
    expect(profile.body.data.accessKind).toBe('emergency')

    const audit = await prisma.auditLog.findFirst({ where: { action: 'emergency' } })
    expect(audit?.resource).toBe(`break_glass:${res.body.data.sessionId}`)
    const notice = await prisma.notification.findFirst({ where: { type: 'emergency_access' } })
    expect(notice?.params).toMatchObject({ kind: 'break_glass', reason: REASON })
  })

  it('cannot write: no visit, prescription or AI summary', async () => {
    const own = await createPrescription(patient.patient.id, doctor.doctor.id, ['CBC'])
    await breakGlass()

    const record = await asDoctor().post('/doctor/records', { patientId: patient.patient.id, diagnosis: 'Fracture', content: 'x-ray' })
    const prescription = await asDoctor().post(`/doctor/records/${own.id}/prescription`, { recommendedTests: ['CBC'] })
    const summary = await asDoctor().post(`/doctor/records/${own.id}/ai-summary`)

    for (const res of [record, prescription, summary]) {
      expect(res.status).toBe(403)
      expect(res.body.code).toBe('EMERGENCY_READ_ONLY')
    }
  })

  it('ends after 30 minutes', async () => {
    const res = await breakGlass()
    await prisma.accessSession.update({ where: { id: res.body.data.sessionId }, data: { expiresAt: new Date(Date.now() - 1000) } })

    const read = await asDoctor().get(`/doctor/patients/${patient.patient.id}/records`)

    expect(read.status).toBe(403)
    expect(read.body.code).toBe('CONSENT_REQUIRED')
  })

  it('needs a reason of at least 20 characters and a few words', async () => {
    expect((await breakGlass('')).status).toBe(400)
    expect((await breakGlass('emergency')).status).toBe(400)
    expect((await breakGlass('emergencyemergencyemergency')).status).toBe(400)
    expect(await prisma.accessSession.count()).toBe(0)
  })

  it('never refuses beyond the daily allowance: asks for detail, then opens and flags it', async () => {
    const others = [await createPatient(), await createPatient(), await createPatient()]
    expect((await breakGlass(REASON, doctor, others[0])).status).toBe(201)
    expect((await breakGlass(REASON, doctor, others[1])).status).toBe(201)

    const short = await breakGlass(REASON, doctor, others[2])
    expect(short.status).toBe(400)
    expect(short.body.code).toBe('DETAILED_REASON_REQUIRED')

    const detailed = await breakGlass(LONG_REASON, doctor, others[2])
    expect(detailed.status).toBe(201)
    expect(detailed.body.data).toMatchObject({ overLimit: true, usedToday: 3, allowance: 2 })
    const session = await prisma.accessSession.findUniqueOrThrow({ where: { id: detailed.body.data.sessionId } })
    expect(session.overLimit).toBe(true)
  })

  it('gives an emergency-department doctor ten a day', async () => {
    await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { isEmergencyDept: true } })
    for (let i = 0; i < 3; i++) {
      const p = await createPatient()
      const res = await breakGlass(REASON, doctor, p)
      expect(res.body.data).toMatchObject({ overLimit: false, allowance: 10 })
    }
  })

  it('is only for active doctors, and not needed when access is already open', async () => {
    const pending = await createDoctor({ status: 'pending' })
    expect((await breakGlass(REASON, pending)).body.code).toBe('ACCOUNT_PENDING')
    const asPatientCall = await request(app)
      .post('/api/consent/emergency/break-glass')
      .set('Authorization', patient.auth)
      .send({ uhid: patient.patient.uhid, reason: REASON })
    expect(asPatientCall.status).toBe(403)

    await grantSession(doctor.doctor.id, patient.patient.id)
    expect((await breakGlass()).status).toBe(409)
  })

  it('keeps writing open when a consent session runs alongside', async () => {
    await breakGlass()
    await grantSession(doctor.doctor.id, patient.patient.id)

    const record = await asDoctor().post('/doctor/records', { patientId: patient.patient.id, diagnosis: 'Fracture', content: 'x-ray' })

    expect(record.status).toBe(201)
  })

  it('leaves an audit entry that cannot be deleted', async () => {
    await breakGlass()

    await expect(prisma.auditLog.deleteMany({ where: { action: 'emergency' } })).rejects.toThrow(/append-only/)
  })

  describe('by real SMS', () => {
    const saved = { OTP_MODE: env.OTP_MODE, SMS_API_KEY: env.SMS_API_KEY, SMS_SENDER_ID: env.SMS_SENDER_ID }
    beforeEach(() => {
      Object.assign(env, { OTP_MODE: 'real', SMS_API_KEY: 'test-key', SMS_SENDER_ID: '8809617000000' })
      resetSmsBudget()
    })
    afterEach(() => {
      Object.assign(env, saved)
      vi.unstubAllGlobals()
    })

    it('texts the patient (with the reason) and every confirmed nominee', async () => {
      await confirmedNominee()
      const gateway = vi.fn(async () => new Response(JSON.stringify({ response_code: 202 })))
      vi.stubGlobal('fetch', gateway)

      expect((await breakGlass()).status).toBe(201)

      const sent = gateway.mock.calls.map((c) => new URLSearchParams(String((c as unknown as [string, RequestInit])[1].body)))
      const byNumber = new Map(sent.map((s) => [s.get('number'), s.get('message') ?? '']))
      expect(byNumber.get(patient.user.phone)).toContain(REASON.slice(0, 40))
      expect(byNumber.get('01799000001')).toContain(patient.patient.fullName)
      expect(byNumber.get('01799000001')).not.toContain(REASON) // nominees are not told the clinical reason
    })

    it('still opens access when no SMS can be sent', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ response_code: 1007 }))))

      expect((await breakGlass()).status).toBe(201)
    })
  })
})

// ---------------------------------------------------------------- what the patient sees

describe('the patient side of emergency access', () => {
  it('marks the entry in "who accessed my data" and lets the patient report it once', async () => {
    const opened = await breakGlass()
    const sessionId = opened.body.data.sessionId

    const audit = await asPatient().get('/patient/audit')
    const entry = audit.body.data.find((e: { action: string }) => e.action === 'emergency')
    expect(entry.emergency).toEqual({ sessionId, kind: 'emergency', reason: REASON, flaggedAt: null })

    const other = await createPatient()
    expect((await asPatient(other).post(`/patient/emergency/${sessionId}/flag`)).status).toBe(404)
    expect((await asPatient().post(`/patient/emergency/${sessionId}/flag`)).status).toBe(200)
    expect((await asPatient().post(`/patient/emergency/${sessionId}/flag`)).status).toBe(409)
    const session = await prisma.accessSession.findUniqueOrThrow({ where: { id: sessionId } })
    expect(session.patientFlaggedAt).not.toBeNull()
  })

  it('shows the emergency session with its reason in the consent centre, and can end it', async () => {
    const opened = await breakGlass()

    const activity = await asPatient().get('/consent/requests')
    expect(activity.body.data.activeSessions[0]).toMatchObject({ kind: 'emergency', reason: REASON })
    expect((await asPatient().post(`/consent/sessions/${opened.body.data.sessionId}/revoke`)).status).toBe(200)
    expect((await asDoctor().get(`/doctor/patients/${patient.patient.id}/records`)).status).toBe(403)
  })

  it('cannot report an ordinary consent session', async () => {
    const session = await grantSession(doctor.doctor.id, patient.patient.id)

    expect((await asPatient().post(`/patient/emergency/${session.id}/flag`)).status).toBe(404)
  })
})

// ---------------------------------------------------------------- after break-glass

describe('from break-glass to consent', () => {
  it('lets the doctor ask for consent during break-glass, and then write', async () => {
    const opened = await breakGlass()
    const search = await asDoctor().get(`/doctor/search?uhid=${patient.patient.uhid}`)
    expect(search.body.data).toMatchObject({ hasActiveConsent: false, accessKind: 'emergency' })

    const asked = await asDoctor().post('/consent/request', { uhid: patient.patient.uhid })
    expect(asked.status).toBe(201)
    const granted = await asDoctor().post('/consent/verify', { requestId: asked.body.data.requestId, code: asked.body.data.devOtp })
    expect(granted.status).toBe(201)

    // Consent replaces the read-only access, and the chart now says so.
    const emergency = await prisma.accessSession.findUniqueOrThrow({ where: { id: opened.body.data.sessionId } })
    expect(emergency.status).toBe('expired')
    const profile = await asDoctor().get(`/doctor/patients/${patient.patient.id}`)
    expect(profile.body.data.accessKind).toBe('consent')
    const record = await asDoctor().post('/doctor/records', { patientId: patient.patient.id, diagnosis: 'Fracture', content: 'x-ray' })
    expect(record.status).toBe(201)
  })

  it('also lets the doctor send a nominee code during break-glass', async () => {
    await confirmedNominee()
    await breakGlass()

    const res = await asDoctor().post('/consent/emergency/nominee', { uhid: patient.patient.uhid, reason: REASON })

    expect(res.status).toBe(201)
  })

  it('counts break-glass sent at the same moment against the allowance', async () => {
    const patients = [await createPatient(), await createPatient(), await createPatient(), await createPatient()]

    const results = await Promise.all(patients.map((p) => breakGlass(REASON, doctor, p)))

    expect(results.filter((r) => r.status === 201)).toHaveLength(2)
    expect(results.filter((r) => r.body.code === 'DETAILED_REASON_REQUIRED')).toHaveLength(2)
  })

  it('writes the audit entry together with the session, never one without the other', async () => {
    await breakGlass()

    const sessions = await prisma.accessSession.findMany({ where: { kind: 'emergency' } })
    const audits = await prisma.auditLog.findMany({ where: { action: 'emergency' } })
    expect(audits.map((a) => a.resource)).toEqual(sessions.map((s) => `break_glass:${s.id}`))
  })
})

describe('limits on nominee codes (texts to other people)', () => {
  const ask = (p: Patient = patient) =>
    asDoctor().post('/consent/emergency/nominee', { uhid: p.patient.uhid, reason: REASON })

  /** Past codes, as if sent earlier this hour (beyond the one-a-minute rule). */
  async function sentEarlier(p: Patient, count: number) {
    for (let i = 0; i < count; i++) {
      await prisma.otpToken.create({
        data: {
          patientId: p.patient.id,
          doctorId: doctor.doctor.id,
          codeHash: 'x',
          sentTo: 'nominee',
          isUsed: true,
          expiresAt: new Date(),
          createdAt: new Date(Date.now() - 10 * 60_000),
        },
      })
    }
  }

  it('allows three an hour for one patient', async () => {
    await confirmedNominee()
    await sentEarlier(patient, 3)

    const res = await ask()

    expect(res.status).toBe(429)
    expect(res.body.error).toMatch(/break-glass/)
  })

  it('allows ten an hour per doctor across patients', async () => {
    const others = await Promise.all(Array.from({ length: 4 }, () => createPatient()))
    for (const [i, p] of others.entries()) await sentEarlier(p, i < 3 ? 3 : 1)
    await confirmedNominee()

    expect((await ask()).status).toBe(429)
  })
})
