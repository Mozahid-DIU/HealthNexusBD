import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.ts'
import { prisma } from '../../src/config/prisma.ts'
import { resetDb } from '../helpers/db.ts'
import { createDoctor, createPatient } from '../helpers/factories.ts'

/** v2 emergency face ID: patients turn it on with a descriptor; verified doctors search by face. */
const app = createApp()

const face = (f: (i: number) => number) => Array.from({ length: 128 }, (_, i) => Math.round(f(i) * 1e5) / 1e5)
const A = face((i) => 0.1 * Math.sin(i))
const B = face((i) => 0.1 * Math.cos(i))
const near = (v: number[], by = 0.01) => v.map((x, i) => x + (i % 2 ? by : -by))

const enroll = (auth: string, descriptor: unknown) => request(app).put('/api/patient/face').set('Authorization', auth).send({ descriptor })
const search = (auth: string, descriptor: unknown) =>
  request(app).post('/api/consent/emergency/face-search').set('Authorization', auth).send({ descriptor })

beforeEach(async () => {
  await resetDb()
})

describe('Emergency face ID', () => {
  it('lets a patient turn it on and off, storing only an encrypted descriptor', async () => {
    const p = await createPatient()

    expect((await enroll(p.auth, A)).status).toBe(200)
    const row = await prisma.patient.findUniqueOrThrow({ where: { id: p.patient.id } })
    expect(row.faceEncrypted).toBeTruthy()
    expect(row.faceEncrypted).not.toContain(String(A[1]))
    expect((await request(app).get('/api/patient/profile').set('Authorization', p.auth)).body.data.faceEnrolled).toBe(true)

    expect((await request(app).delete('/api/patient/face').set('Authorization', p.auth)).status).toBe(200)
    expect((await prisma.patient.findUniqueOrThrow({ where: { id: p.patient.id } })).faceEncrypted).toBeNull()
    const audit = await prisma.auditLog.findMany({ where: { patientId: p.patient.id }, orderBy: { createdAt: 'asc' } })
    expect(audit.map((a) => a.resource)).toEqual(['face_enrolled', 'face_removed'])
  })

  it('rejects anything but 128 numbers, and is for patients only', async () => {
    const p = await createPatient()
    const doctor = await createDoctor()
    expect((await enroll(p.auth, A.slice(1))).status).toBe(400)
    expect((await enroll(p.auth, [...A.slice(1), 'x'])).status).toBe(400)
    expect((await enroll(doctor.auth, A)).status).toBe(403)
  })

  it('finds the right patient for a verified doctor, and audits the search', async () => {
    const [a, b] = [await createPatient(), await createPatient()]
    await enroll(a.auth, A)
    await enroll(b.auth, B)
    const doctor = await createDoctor()

    const res = await search(doctor.auth, near(A))

    expect(res.status).toBe(200)
    expect(res.body.data).toEqual({ uhid: a.patient.uhid })
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { actorUserId: doctor.user.id, action: 'emergency' } })
    expect(audit).toMatchObject({ patientId: a.patient.id, resource: 'face_search:found' })
  })

  it('shows no one for an unknown face, or when two patients are too alike to tell apart', async () => {
    const [a, b] = [await createPatient(), await createPatient()]
    const doctor = await createDoctor()
    await enroll(a.auth, A)

    expect((await search(doctor.auth, B)).status).toBe(404)

    await enroll(b.auth, near(A, 0.004))
    expect((await search(doctor.auth, near(A, 0.002))).status).toBe(404)
    expect(await prisma.auditLog.count({ where: { actorUserId: doctor.user.id, resource: 'face_search:none' } })).toBe(2)
  })

  it('never searches for a patient, a doctor awaiting verification, or after the patient turned it off', async () => {
    const p = await createPatient()
    await enroll(p.auth, A)
    const pending = await createDoctor({ status: 'pending' })
    expect((await search(p.auth, A)).status).toBe(403)
    expect((await search(pending.auth, A)).status).toBe(403)

    await request(app).delete('/api/patient/face').set('Authorization', p.auth)
    expect((await search((await createDoctor()).auth, A)).status).toBe(404)
  })
})
