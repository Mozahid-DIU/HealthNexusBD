import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.ts'
import { env } from '../../src/config/env.ts'
import { prisma } from '../../src/config/prisma.ts'
import { resetDb } from '../helpers/db.ts'
import { createDoctor, createLab, createPatient, grantSession } from '../helpers/factories.ts'

/** v2 command bar: natural language in, one whitelisted action out. */
const app = createApp()

const command = (auth: string, body: Record<string, unknown>) => request(app).post('/api/command').set('Authorization', auth).send(body)

/** A fake Gemini that answers every call with `answer`, recording what it was sent. */
function stubGemini(answer: Record<string, unknown>) {
  const fetchMock = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }))
  vi.stubGlobal('fetch', fetchMock)
  env.GEMINI_API_KEY = 'test-key'
  return fetchMock
}

beforeEach(async () => {
  await resetDb()
})

afterEach(() => {
  env.GEMINI_API_KEY = ''
  vi.unstubAllGlobals()
})

describe('Command bar', () => {
  it('is for signed-in patients and doctors only, and validates the text', async () => {
    const lab = await createLab()
    const patient = await createPatient()
    expect((await request(app).post('/api/command').send({ text: 'records' })).status).toBe(401)
    expect((await command(lab.auth, { text: 'records' })).status).toBe(403)
    expect((await command(patient.auth, { text: 'x' })).status).toBe(400)
    expect((await command(patient.auth, { text: 'a'.repeat(301) })).status).toBe(400)
  })

  it('without the AI, still opens a page from familiar words, and says so when it cannot', async () => {
    const patient = await createPatient()
    const guessed = await command(patient.auth, { text: 'আমার ল্যাব রিপোর্ট', lang: 'bn' })
    expect(guessed.body.data).toMatchObject({ kind: 'go', to: '/patient/lab-reports' })

    const res = await command(patient.auth, { text: 'hmm okay' })
    expect(res.status).toBe(503)
    expect(res.body.code).toBe('AI_UNAVAILABLE')
  })

  it('falls back to familiar words when Gemini fails', async () => {
    const doctor = await createDoctor()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 503 })))
    env.GEMINI_API_KEY = 'test-key'
    const res = await command(doctor.auth, { text: 'patient BD 2026 01234' })
    expect(res.body.data).toMatchObject({ kind: 'go', to: '/doctor/find?q=BD-2026-01234' })
  })

  it('opens a patient page, sending only what was said (no record data) to the AI', async () => {
    const patient = await createPatient()
    const fetchMock = stubGemini({ action: 'open', page: 'lab_reports', reply: 'ল্যাব রিপোর্ট খুলছি।' })

    const res = await command(patient.auth, { text: 'আমার রিপোর্টগুলো দেখাও', lang: 'bn' })

    expect(res.status).toBe(200)
    expect(res.body.data).toEqual({ kind: 'go', to: '/patient/lab-reports', reply: 'ল্যাব রিপোর্ট খুলছি।' })
    const sent = String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)
    expect(sent).toContain('আমার রিপোর্টগুলো দেখাও')
    expect(sent).not.toContain(patient.patient.uhid)
    expect(sent).not.toContain(patient.patient.fullName)
  })

  it("finds a doctor's consented patient by a name said in Bangla, and only among them", async () => {
    const doctor = await createDoctor()
    const karim = await createPatient()
    await prisma.patient.update({ where: { id: karim.patient.id }, data: { fullName: 'Abdul Karim' } })
    const stranger = await createPatient()
    await prisma.patient.update({ where: { id: stranger.patient.id }, data: { fullName: 'Karim Uddin' } })
    await grantSession(doctor.doctor.id, karim.patient.id)
    stubGemini({ action: 'open_chart', patient: 'করিম', patient_latin: 'Karim', tab: 'labs', reply: 'করিমের চার্ট খুলছি।' })

    const res = await command(doctor.auth, { text: 'করিমের ল্যাব রিপোর্ট দেখাও', lang: 'bn' })

    expect(res.body.data).toEqual({ kind: 'go', to: `/doctor/patients/${karim.patient.id}?tab=labs`, reply: 'করিমের চার্ট খুলছি।' })
  })

  it('asks which patient when several match, keeping the question', async () => {
    const doctor = await createDoctor()
    for (const name of ['Rahim Ahmed', 'Rahim Khan']) {
      const p = await createPatient()
      await prisma.patient.update({ where: { id: p.patient.id }, data: { fullName: name } })
      await grantSession(doctor.doctor.id, p.patient.id)
    }
    stubGemini({ action: 'ask_chart', patient: 'Rahim', question: 'Any allergies?' })

    const res = await command(doctor.auth, { text: 'does rahim have allergies' })

    expect(res.body.data.kind).toBe('choose')
    expect(res.body.data.question).toBe('Any allergies?')
    expect(res.body.data.options.map((o: { label: string }) => o.label).sort()).toEqual(['Rahim Ahmed', 'Rahim Khan'])
    expect(res.body.data.options[0].to).toMatch(/^\/doctor\/patients\/[0-9a-f-]+\/ask$/)
  })

  it('uses the chart on screen for "this patient", and sends a UHID without consent to Find patient', async () => {
    const doctor = await createDoctor()
    const onScreen = await createPatient()
    await grantSession(doctor.doctor.id, onScreen.patient.id)
    stubGemini({ action: 'ask_chart', patient: '', question: 'Last HbA1c?' })
    const res = await command(doctor.auth, { text: 'last hba1c', patientId: onScreen.patient.id })
    expect(res.body.data).toMatchObject({ kind: 'go', to: `/doctor/patients/${onScreen.patient.id}/ask`, question: 'Last HbA1c?' })

    stubGemini({ action: 'open_chart', patient: 'bd 2026 99999' })
    const other = await command(doctor.auth, { text: 'open chart of BD 2026 99999' })
    expect(other.body.data).toMatchObject({ kind: 'go', to: '/doctor/find?q=BD-2026-99999' })
  })

  it("never opens a chart the doctor has no consent for, even if named exactly", async () => {
    const doctor = await createDoctor()
    const p = await createPatient()
    await prisma.patient.update({ where: { id: p.patient.id }, data: { fullName: 'Nasrin Akter' } })
    stubGemini({ action: 'write_prescription', patient: 'Nasrin Akter' })

    const res = await command(doctor.auth, { text: 'prescribe for Nasrin Akter' })

    expect(res.body.data.kind).toBe('say')
    expect(JSON.stringify(res.body.data)).not.toContain(p.patient.id)
  })
})
