import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.ts'
import { prisma } from '../../src/config/prisma.ts'
import { resetDb } from '../helpers/db.ts'
import { createDoctor } from '../helpers/factories.ts'

/**
 * POST /api/doctor/prescriptions/parse: typed lines in, prescription fields out.
 * No model server or Gemini key in tests, so the built-in rules answer.
 */
const app = createApp()

beforeEach(async () => {
  await resetDb()
})

const parse = (auth: string, text: unknown) =>
  request(app).post('/api/doctor/prescriptions/parse').set('Authorization', auth).send({ text })

describe('prescription parser API', () => {
  it('reads each line into checked fields for an active doctor', async () => {
    const doctor = await createDoctor()

    const res = await parse(doctor.auth, 'Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন\nCap. Seclo 20 1+0+1 খাবারের আগে ১ মাস')

    expect(res.status).toBe(200)
    expect(res.body.data.lines).toHaveLength(2)
    expect(res.body.data.lines[0]).toMatchObject({
      line: 'Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন',
      source: 'rules',
      meds: [{ brand: 'Napa', generic: 'Paracetamol', strength: '500 mg', schedule: [1, 1, 1], timing: 'after_food', days: 5, verified: true }],
    })
    expect(res.body.data.lines[1].meds[0]).toMatchObject({ brand: 'Seclo', generic: 'Omeprazole', timing: 'before_food', days: 30 })
  })

  it('saves nothing', async () => {
    const doctor = await createDoctor()
    await parse(doctor.auth, 'Tab. Napa 500 1+1+1')
    expect(await prisma.prescription.count()).toBe(0)
    expect(await prisma.auditLog.count({ where: { actorUserId: doctor.user.id } })).toBe(0)
  })

  it('is closed to a doctor still waiting for verification', async () => {
    const pending = await createDoctor({ status: 'pending' })
    const res = await parse(pending.auth, 'Tab. Napa 500 1+1+1')
    expect(res.status).toBe(403)
  })

  it('rejects empty, too long and too many lines', async () => {
    const doctor = await createDoctor()
    expect((await parse(doctor.auth, ' ')).status).toBe(400)
    expect((await parse(doctor.auth, 'x'.repeat(301))).status).toBe(400)
    expect((await parse(doctor.auth, Array.from({ length: 16 }, () => 'Tab. Napa 500 1+1+1').join('\n'))).status).toBe(400)
    expect((await parse(doctor.auth, 42)).status).toBe(400)
  })

  it('accepts the parser structure when the prescription is saved', async () => {
    const { prescriptionSchema } = await import('../../src/modules/doctor/doctor.schema.ts')
    const ok = prescriptionSchema.safeParse({
      medications: [{ name: 'Napa 500 mg', dose: '1 tablet', frequency: '1+1+1', duration: '5 days',
        generic: 'Paracetamol', schedule: [1, 1, 1], timing: 'after_food', asNeeded: false }],
    })
    expect(ok.success).toBe(true)
    const bad = prescriptionSchema.safeParse({ medications: [{ name: 'Napa', dose: '1', frequency: '1+1+1', timing: 'noon' }] })
    expect(bad.success).toBe(false)
  })
})
