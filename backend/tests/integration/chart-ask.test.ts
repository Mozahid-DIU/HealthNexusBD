import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.ts'
import { env } from '../../src/config/env.ts'
import { prisma } from '../../src/config/prisma.ts'
import { encrypt } from '../../src/utils/crypto.ts'
import { EMBEDDING_DIMENSIONS } from '../../src/services/gemini.ts'
import { resetEmbeddingPause } from '../../src/modules/doctor/chart/ask.ts'
import { resetDb } from '../helpers/db.ts'
import { createDoctor, createPatient, grantSession } from '../helpers/factories.ts'

/**
 * POST /api/doctor/patients/:id/ask — "Ask the chart". Without a Gemini key (tests) it
 * returns the matching sources only; with Gemini stubbed it answers with checked citations.
 */
const app = createApp()

type Doctor = Awaited<ReturnType<typeof createDoctor>>
type Patient = Awaited<ReturnType<typeof createPatient>>
let doctor: Doctor
let patient: Patient

async function visit(p: Patient, d: Doctor, diagnosis: string, note: string, medications: unknown[] = []) {
  const record = await prisma.medicalRecord.create({
    data: { patientId: p.patient.id, doctorId: d.doctor.id, diagnosis, contentEncrypted: encrypt(note), symptoms: [] },
  })
  if (medications.length) await prisma.prescription.create({ data: { recordId: record.id, medications: medications as object[] } })
  return record
}

const ask = (question: unknown, patientId = patient.patient.id, auth = doctor.auth) =>
  request(app).post(`/api/doctor/patients/${patientId}/ask`).set('Authorization', auth).send({ question })

/** A fake Gemini: embeddings point "kidney" texts one way and the rest another; answers are scripted. */
function stubGemini(answer: Record<string, unknown>) {
  const vector = (text: string) => {
    const v = new Array(EMBEDDING_DIMENSIONS).fill(0)
    v[/kidney|ckd|creatinine/i.test(text) ? 0 : 1] = 1
    return v
  }
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    if (url.includes(':batchEmbedContents')) {
      return Response.json({ embeddings: body.requests.map((r: { content: { parts: Array<{ text: string }> } }) => ({ values: vector(r.content.parts[0].text) })) })
    }
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] })
  })
  vi.stubGlobal('fetch', fetchMock)
  env.GEMINI_API_KEY = 'test-key'
  return fetchMock
}

beforeEach(async () => {
  await resetDb()
  doctor = await createDoctor()
  patient = await createPatient()
  await prisma.patient.update({ where: { id: patient.patient.id }, data: { allergies: ['Penicillin'], chronicDiseases: ['CKD Stage 2'] } })
})

afterEach(() => {
  resetEmbeddingPause()
  env.GEMINI_API_KEY = ''
  vi.unstubAllGlobals()
})

describe('Ask the chart', () => {
  it('needs a live session with the patient', async () => {
    await visit(patient, doctor, 'Hypertension', 'BP 150/95.')
    const res = await ask('What is the blood pressure plan?')
    expect(res.status).toBe(403)
    expect(res.body.error).toMatch(/consent/i)
  })

  it('returns the matching sources when the AI is unavailable, and audits the question without its text', async () => {
    await grantSession(doctor.doctor.id, patient.patient.id)
    const record = await visit(patient, doctor, 'Hypertension', 'BP 150/95, start Amlodipine.', [{ name: 'Amlodipine', dose: '5 mg' }])

    const res = await ask('Amlodipine dose?')

    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({ mode: 'search', found: null, answer: '' })
    const kinds = res.body.data.citations.map((c: { kind: string }) => c.kind)
    expect(kinds).toContain('prescription')
    expect(res.body.data.citations.find((c: { kind: string }) => c.kind === 'prescription')).toMatchObject({ recordId: record.id })
    const audit = await prisma.auditLog.findMany({ where: { actorUserId: doctor.user.id, patientId: patient.patient.id } })
    expect(audit.map((a) => a.resource)).toEqual(['chart_question'])
    expect(JSON.stringify(audit)).not.toContain('Amlodipine')
  })

  it('never brings in another patient’s record', async () => {
    const other = await createPatient()
    await grantSession(doctor.doctor.id, patient.patient.id)
    await grantSession(doctor.doctor.id, other.patient.id)
    await visit(patient, doctor, 'Hypertension', 'BP 150/95.')
    const secret = await visit(other, doctor, 'Tuberculosis', 'Sputum positive, started TB treatment.')

    const res = await ask('Tuberculosis sputum treatment?')

    expect(res.status).toBe(200)
    const ids = res.body.data.citations.flatMap((c: { sourceId: string; recordId: string | null }) => [c.sourceId, c.recordId])
    expect(ids).not.toContain(secret.id)
    expect(ids).not.toContain(other.patient.id)
    expect(JSON.stringify(res.body.data)).not.toMatch(/Tuberculosis|Sputum/)
  })

  it('answers with checked citations, drops invented ones, and never sends the name or phone', async () => {
    await grantSession(doctor.doctor.id, patient.patient.id)
    await visit(patient, doctor, 'CKD follow-up', `${patient.patient.fullName} (call ${patient.user.phone}): creatinine 1.6, stable.`)
    const fetchMock = stubGemini({ found: true, answer: 'Creatinine was 1.6 and stable [2]. Had dialysis [9].' })

    const res = await ask('Any kidney problem?')

    expect(res.status).toBe(200)
    const { mode, found, answer, citations } = res.body.data
    expect({ mode, found }).toEqual({ mode: 'ai', found: true })
    // [9] pointed at no source: removed. The one real source is renumbered [1].
    expect(answer).toBe('Creatinine was 1.6 and stable [1]. Had dialysis.')
    expect(citations).toHaveLength(1)
    expect(citations[0]).toMatchObject({ n: 1 })
    const sent = fetchMock.mock.calls.map(([, init]) => String(init.body)).join('\n')
    expect(sent).toContain('creatinine 1.6')
    expect(sent).not.toContain(patient.patient.fullName.split(' ')[2])
    expect(sent).not.toContain(patient.user.phone)
  })

  it('removes the patient’s name and UHID from the question before Gemini sees it', async () => {
    await grantSession(doctor.doctor.id, patient.patient.id)
    await visit(patient, doctor, 'Hypertension', 'BP 150/95.')
    const fetchMock = stubGemini({ found: false, answer: '' })

    await ask(`Blood pressure of ${patient.patient.fullName}, ${patient.patient.uhid}?`)

    const sent = fetchMock.mock.calls.map(([, init]) => String(init.body)).join('\n')
    expect(sent).toContain('Blood pressure of')
    expect(sent).not.toContain(patient.patient.uhid)
    expect(sent).not.toContain(patient.patient.fullName.split(' ')[2])
  })

  it('searches by words alone for a while after embeddings fail, without waiting on Gemini each time', async () => {
    await grantSession(doctor.doctor.id, patient.patient.id)
    await visit(patient, doctor, 'Hypertension', 'BP 150/95, on Amlodipine.')
    const fetchMock = vi.fn(async (url: string) =>
      url.includes(':batchEmbedContents')
        ? new Response('quota', { status: 429 })
        : Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ found: true, answer: 'On Amlodipine [1].' }) }] } }] }),
    )
    vi.stubGlobal('fetch', fetchMock)
    env.GEMINI_API_KEY = 'test-key'

    expect((await ask('Amlodipine?')).body.data).toMatchObject({ mode: 'ai', found: true })
    const embedCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes(':batchEmbedContents')).length
    const afterFirst = embedCalls()
    expect((await ask('Amlodipine again?')).body.data).toMatchObject({ mode: 'ai', found: true })
    expect(embedCalls()).toBe(afterFirst)
  })

  it('says the record has nothing when the AI cites no source', async () => {
    await grantSession(doctor.doctor.id, patient.patient.id)
    await visit(patient, doctor, 'Hypertension', 'BP 150/95.')
    stubGemini({ found: true, answer: 'The patient smokes 10 a day.' })

    const res = await ask('Is the patient a smoker?')

    expect(res.body.data).toEqual({ mode: 'ai', found: false, answer: '', citations: [] })
  })

  it('keeps embeddings of unchanged record pieces, and only re-embeds what changed', async () => {
    await grantSession(doctor.doctor.id, patient.patient.id)
    const record = await visit(patient, doctor, 'Hypertension', 'BP 150/95.')
    const fetchMock = stubGemini({ found: false, answer: '' })
    // Record pieces and questions are embedded in parallel: count each kind separately.
    const embedded = (task: string) =>
      fetchMock.mock.calls
        .filter(([url]) => String(url).includes(':batchEmbedContents'))
        .map(([, init]) => JSON.parse(String(init.body)).requests)
        .filter((requests: Array<{ taskType: string }>) => requests[0].taskType === task)
        .map((requests: unknown[]) => requests.length)

    await ask('Blood pressure?')
    const stored = await prisma.recordChunk.findMany({ where: { patientId: patient.patient.id } })
    expect(stored.map((c) => c.sourceKind).sort()).toEqual(['profile', 'visit'])
    expect(JSON.stringify(stored)).not.toContain('150/95') // no text, only vectors and a keyed hash

    await ask('Blood pressure again?')
    await prisma.medicalRecord.update({ where: { id: record.id }, data: { diagnosis: 'Hypertension, controlled' } })
    await ask('And now?')
    // First ask: both pieces. Second: nothing new. Third: only the changed visit.
    expect(embedded('RETRIEVAL_DOCUMENT')).toEqual([2, 1])
    expect(embedded('RETRIEVAL_QUERY')).toEqual([1, 1, 1])
  })

  it('works under emergency access, which is read-only', async () => {
    await prisma.accessSession.create({
      data: { doctorId: doctor.doctor.id, patientId: patient.patient.id, kind: 'emergency', reason: 'Unconscious in ER', expiresAt: new Date(Date.now() + 3600_000) },
    })
    const res = await ask('Allergies?')
    expect(res.status).toBe(200)
    expect(res.body.data.citations[0]).toMatchObject({ kind: 'profile' })
  })

  it('rejects a missing or too long question, and a doctor still waiting for verification', async () => {
    await grantSession(doctor.doctor.id, patient.patient.id)
    expect((await ask('')).status).toBe(400)
    expect((await ask('x'.repeat(501))).status).toBe(400)
    expect((await ask(42)).status).toBe(400)
    const pending = await createDoctor({ status: 'pending' })
    expect((await ask('Allergies?', patient.patient.id, pending.auth)).status).toBe(403)
  })
})
