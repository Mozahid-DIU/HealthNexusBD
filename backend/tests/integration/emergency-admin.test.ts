import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.ts'
import { prisma } from '../../src/config/prisma.ts'
import { resetDb } from '../helpers/db.ts'
import { createAdmin, createDoctor, createPatient } from '../helpers/factories.ts'

const app = createApp()
const REASON = 'Unconscious after a road accident, needs allergy history'
const HOUR = 60 * 60_000

type Doctor = Awaited<ReturnType<typeof createDoctor>>
type Patient = Awaited<ReturnType<typeof createPatient>>
let admin: Awaited<ReturnType<typeof createAdmin>>
let doctor: Doctor

beforeEach(async () => {
  await resetDb()
  admin = await createAdmin()
  doctor = await createDoctor()
})

const asAdmin = {
  get: (path: string) => request(app).get(`/api${path}`).set('Authorization', admin.auth),
  post: (path: string, body?: object) => request(app).post(`/api${path}`).set('Authorization', admin.auth).send(body),
}

/** A break-glass session as the API would have opened it, at a chosen time. */
async function brokeGlass(p: Patient, at = new Date(), extra: { overLimit?: boolean; d?: Doctor } = {}) {
  return prisma.accessSession.create({
    data: {
      patientId: p.patient.id,
      doctorId: (extra.d ?? doctor).doctor.id,
      kind: 'emergency',
      reason: REASON,
      overLimit: extra.overLimit ?? false,
      grantedAt: at,
      expiresAt: new Date(at.getTime() + 30 * 60_000),
    },
  })
}

type Item = { id: string; signals: Record<string, boolean>; review: unknown; doctor: { isEmergencyDept: boolean } }
const list = async (status = 'pending') =>
  (await asAdmin.get(`/admin/emergency?status=${status}`)).body.data as Item[]
const find = async (id: string, status = 'pending') => (await list(status)).find((i) => i.id === id)!

describe('GET /api/admin/emergency', () => {
  it('lists break-glass waiting for review with doctor, patient and reason (not ordinary consent)', async () => {
    const p = await createPatient()
    const session = await brokeGlass(p)
    await prisma.accessSession.create({
      data: { patientId: p.patient.id, doctorId: doctor.doctor.id, expiresAt: new Date(Date.now() + HOUR) },
    })

    const res = await asAdmin.get('/admin/emergency')

    expect(res.status).toBe(200)
    expect(res.body.data).toHaveLength(1)
    expect(res.body.data[0]).toMatchObject({
      id: session.id,
      reason: REASON,
      doctor: { fullName: doctor.doctor.fullName, bmdcNumber: doctor.doctor.bmdcNumber, isEmergencyDept: false },
      patient: { uhid: p.patient.uhid },
      review: null,
    })
  })

  it('flags over-limit use and accesses the patient reported', async () => {
    const p = await createPatient()
    const over = await brokeGlass(p, new Date(), { overLimit: true })
    const reported = await brokeGlass(await createPatient())
    await prisma.accessSession.update({ where: { id: reported.id }, data: { patientFlaggedAt: new Date() } })

    expect((await find(over.id)).signals.overLimit).toBe(true)
    expect((await find(reported.id)).signals.flaggedByPatient).toBe(true)
  })

  it('flags the same patient opened again within 30 days', async () => {
    const p = await createPatient()
    const first = await brokeGlass(p, new Date(Date.now() - 3 * 24 * HOUR))
    const again = await brokeGlass(p)

    expect((await find(first.id)).signals.repeatPatient).toBe(false)
    expect((await find(again.id)).signals.repeatPatient).toBe(true)
  })

  it('flags access with no visit recorded within a day (looked, did not treat)', async () => {
    const untreated = await createPatient()
    const treated = await createPatient()
    const recent = await createPatient()
    const at = new Date(Date.now() - 26 * HOUR)
    const a = await brokeGlass(untreated, at)
    const b = await brokeGlass(treated, at)
    const c = await brokeGlass(recent)
    await prisma.medicalRecord.create({
      data: { patientId: treated.patient.id, doctorId: doctor.doctor.id, contentEncrypted: 'n/a', createdAt: new Date(at.getTime() + 2 * HOUR) },
    })

    expect((await find(a.id)).signals.noFollowUp).toBe(true)
    expect((await find(b.id)).signals.noFollowUp).toBe(false)
    expect((await find(c.id)).signals.noFollowUp).toBe(false) // a day has not passed yet
  })

  it('flags a pattern of night-time use (Bangladesh time)', async () => {
    // 2 am in Dhaka is 20:00 UTC the evening before.
    const night = (daysAgo: number) => {
      const d = new Date(Date.now() - daysAgo * 24 * HOUR)
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 20, 0))
    }
    const one = await brokeGlass(await createPatient(), night(3))
    await brokeGlass(await createPatient(), night(2))
    const third = await brokeGlass(await createPatient(), night(1))

    expect((await find(one.id)).signals.nightPattern).toBe(false)
    expect((await find(third.id)).signals.nightPattern).toBe(true)
  })

  it('is for admins only', async () => {
    const res = await request(app).get('/api/admin/emergency').set('Authorization', doctor.auth)
    expect(res.status).toBe(403)
  })
})

describe('POST /api/admin/emergency/:id/review', () => {
  it('records "ok" once, and moves it out of the waiting list', async () => {
    const session = await brokeGlass(await createPatient())

    const ok = await asAdmin.post(`/admin/emergency/${session.id}/review`, { outcome: 'ok' })
    expect(ok.status).toBe(200)
    expect(ok.body.data).toEqual({ id: session.id, outcome: 'ok', doctorSuspended: false })
    expect(await list()).toHaveLength(0)
    expect((await find(session.id, 'reviewed')).review).toMatchObject({ outcome: 'ok' })

    expect((await asAdmin.post(`/admin/emergency/${session.id}/review`, { outcome: 'misuse', note: 'Changed my mind' })).status).toBe(409)
  })

  it('needs a note to call it misuse; misuse suspends the doctor and ends the access', async () => {
    const session = await brokeGlass(await createPatient())
    const other = await createPatient()
    await prisma.accessSession.create({
      data: { patientId: other.patient.id, doctorId: doctor.doctor.id, expiresAt: new Date(Date.now() + HOUR) },
    })
    expect((await asAdmin.post(`/admin/emergency/${session.id}/review`, { outcome: 'misuse' })).status).toBe(400)

    const res = await asAdmin.post(`/admin/emergency/${session.id}/review`, {
      outcome: 'misuse',
      note: 'Patient was never admitted to this hospital',
    })

    expect(res.body.data.doctorSuspended).toBe(true)
    const user = await prisma.user.findUniqueOrThrow({ where: { id: doctor.user.id } })
    expect(user.status).toBe('suspended')
    expect((await prisma.accessSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('revoked')
    // Every other access the doctor held ends too.
    expect(await prisma.accessSession.count({ where: { doctorId: doctor.doctor.id, status: 'active' } })).toBe(0)
    // Signed out at once: the old token no longer works.
    const next = await request(app).get('/api/doctor/patients').set('Authorization', doctor.auth)
    expect(next.status).toBe(403)
    expect(next.body.code).toBe('ACCOUNT_SUSPENDED')
    const audit = await prisma.auditLog.findMany({ where: { actorUserId: admin.user.id }, select: { resource: true } })
    expect(audit.map((a) => a.resource)).toEqual(
      expect.arrayContaining([`emergency_reviewed:${session.id} (misuse)`, `user_suspended:${doctor.user.id}`]),
    )
  })

  it('lets two admins at once record only one verdict', async () => {
    const session = await brokeGlass(await createPatient())

    const results = await Promise.all([
      asAdmin.post(`/admin/emergency/${session.id}/review`, { outcome: 'ok' }),
      asAdmin.post(`/admin/emergency/${session.id}/review`, { outcome: 'ok' }),
    ])

    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  })

  it('does not review an ordinary consent session', async () => {
    const p = await createPatient()
    const consent = await prisma.accessSession.create({
      data: { patientId: p.patient.id, doctorId: doctor.doctor.id, expiresAt: new Date(Date.now() + HOUR) },
    })

    expect((await asAdmin.post(`/admin/emergency/${consent.id}/review`, { outcome: 'ok' })).status).toBe(404)
  })
})

describe('emergency department and the dashboard', () => {
  it('marks a doctor as emergency department, shown in the doctor list and audited once', async () => {
    const on = await asAdmin.post(`/admin/doctors/${doctor.doctor.id}/emergency-dept`, { enabled: true })
    await asAdmin.post(`/admin/doctors/${doctor.doctor.id}/emergency-dept`, { enabled: true })

    expect(on.body.data).toEqual({ id: doctor.doctor.id, isEmergencyDept: true })
    const doctors = await asAdmin.get('/admin/doctors')
    expect(doctors.body.data[0].isEmergencyDept).toBe(true)
    expect(await prisma.auditLog.count({ where: { resource: { startsWith: 'doctor_emergency_dept:' } } })).toBe(1)
    expect((await asAdmin.post('/admin/doctors/00000000-0000-0000-0000-000000000000/emergency-dept', { enabled: true })).status).toBe(404)
  })

  it('counts break-glass waiting for review, and the ones that need a look now', async () => {
    await brokeGlass(await createPatient())
    await brokeGlass(await createPatient(), new Date(), { overLimit: true })
    const reported = await brokeGlass(await createPatient())
    await prisma.accessSession.update({ where: { id: reported.id }, data: { patientFlaggedAt: new Date() } })

    const res = await asAdmin.get('/admin/dashboard')

    expect(res.body.data.emergency).toEqual({ awaitingReview: 3, alerts: 2 })
  })

  it('lets the admin audit log filter by the emergency action', async () => {
    const p = await createPatient()
    await request(app)
      .post('/api/consent/emergency/break-glass')
      .set('Authorization', doctor.auth)
      .send({ uhid: p.patient.uhid, reason: REASON })

    const res = await asAdmin.get('/admin/audit?action=emergency')

    expect(res.status).toBe(200)
    expect(res.body.data).toHaveLength(1)
    expect(res.body.data[0].resource).toMatch(/^break_glass:/)
  })
})
