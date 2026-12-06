import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from '../../src/config/env.ts'
import { GEMINI_MODELS } from '../../src/services/gemini.ts'
import { checkAgainstList, parsePrescription, readAnswer, userMessage } from '../../src/services/rx/rxParser.ts'
import type { ParsedMed } from '../../src/services/rx/types.ts'

const med = (over: Partial<ParsedMed> = {}): ParsedMed => ({
  brand: 'Napa', generic: 'Paracetamol', strength: '500 mg', form: 'Tablet', schedule: [1, 1, 1],
  timing: 'after_food', days: 5, ongoing: false, prn: false, note: null, ...over,
})

const answer = (meds: Array<Partial<ParsedMed>>) => JSON.stringify({ meds: meds.map((m) => med(m)) })
const modelReply = (text: string) => new Response(JSON.stringify({ text }), { status: 200 })
const geminiReply = (text: string) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 })

const isModelCall = (url: unknown) => String(url).startsWith('http://rx-model.test')

beforeEach(() => {
  env.RX_MODEL_URL = undefined
  env.RX_MODEL_API_KEY = ''
  env.GEMINI_API_KEY = ''
})

afterEach(() => {
  env.RX_MODEL_URL = undefined
  env.RX_MODEL_API_KEY = ''
  env.GEMINI_API_KEY = ''
  vi.unstubAllGlobals()
})

function useModel() {
  env.RX_MODEL_URL = 'http://rx-model.test'
  env.RX_MODEL_API_KEY = 'model-key'
}

describe('readAnswer', () => {
  it('reads the agreed JSON, also inside a code fence', () => {
    expect(readAnswer(answer([{}]))).toEqual([med()])
    expect(readAnswer('```json\n' + answer([{}]) + '\n```')).toEqual([med()])
  })

  it('rejects text that is not the agreed shape', () => {
    expect(readAnswer('not json')).toBeNull()
    expect(readAnswer('{"meds":[]}')).toBeNull()
    expect(readAnswer('{"medicines":[{"brand":"Napa"}]}')).toBeNull()
    expect(readAnswer('{"meds":[{"brand":""}]}')).toBeNull()
  })

  it('drops a malformed field instead of the whole answer', () => {
    const [m] = readAnswer(JSON.stringify({ meds: [{ brand: 'Napa', form: 'Pill', days: -3, schedule: 'tds', timing: 'noon' }] }))!
    expect(m).toMatchObject({ brand: 'Napa', form: null, days: null, schedule: null, timing: null, ongoing: false, prn: false })
  })
})

describe('checkAgainstList', () => {
  const napa = { name: 'Napa', generics: ['Paracetamol', 'Caffeine + Paracetamol'], strengths: ['500 mg'], forms: ['Tablet'] }

  it("keeps a generic the list gives for the brand, in the list's spelling, and marks it verified", () => {
    const [m] = checkAgainstList([med({ brand: 'NAPA', generic: 'Paracetamol + Caffeine' })], [napa])
    expect(m).toMatchObject({ brand: 'Napa', generic: 'Caffeine + Paracetamol', verified: true })
  })

  it("replaces a generic the list does not give with the list's own", () => {
    const [m] = checkAgainstList([med({ generic: 'Ibuprofen' })], [napa])
    expect(m).toMatchObject({ generic: 'Paracetamol', verified: true })
  })

  it('never passes on a generic for a brand that is not in the list', () => {
    const [m] = checkAgainstList([med({ brand: 'Unknownol', generic: 'Paracetamol' })], [napa])
    expect(m).toMatchObject({ brand: 'Unknownol', generic: null, verified: false })
  })
})

describe('parsePrescription', () => {
  it('uses HealthNexus-Med first, with the line and the retrieved candidates', async () => {
    useModel()
    const fetchMock = vi.fn().mockResolvedValue(modelReply(answer([{}])))
    vi.stubGlobal('fetch', fetchMock)

    const [line] = await parsePrescription('Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন')

    expect(line.source).toBe('healthnexus-med')
    expect(line.meds[0]).toMatchObject({ brand: 'Napa', generic: 'Paracetamol', verified: true })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://rx-model.test/parse')
    expect(init.headers['x-api-key']).toBe('model-key')
    const body = JSON.parse(init.body)
    expect(body.line).toBe('Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন')
    expect(body.candidates[0]).toMatch(/^Napa \| Paracetamol/)
  })

  it('falls back to Gemini when our model fails, with the full instructions', async () => {
    useModel()
    env.GEMINI_API_KEY = 'test-key'
    const fetchMock = vi.fn(async (url: unknown, _init?: RequestInit) =>
      isModelCall(url) ? new Response('down', { status: 503 }) : geminiReply(answer([{}])),
    )
    vi.stubGlobal('fetch', fetchMock)

    const [line] = await parsePrescription('Tab. Napa 500 1+1+1')

    expect(line.source).toBe('gemini')
    const geminiBody = JSON.parse(String(fetchMock.mock.calls[1][1]!.body))
    expect(geminiBody.systemInstruction.parts[0].text).toContain('Example output')
    expect(geminiBody.generationConfig).toMatchObject({ temperature: 0, responseMimeType: 'application/json' })
    expect(String(fetchMock.mock.calls[1][0])).toContain(GEMINI_MODELS[0])
  })

  it('falls back when our model answers in the wrong shape', async () => {
    useModel()
    env.GEMINI_API_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => (isModelCall(url) ? modelReply('{"oops":1}') : geminiReply(answer([{}])))))

    expect((await parsePrescription('Tab. Napa 500 1+1+1'))[0].source).toBe('gemini')
  })

  it('after a model timeout, sends the remaining lines straight to the next parser', async () => {
    useModel()
    env.GEMINI_API_KEY = 'test-key'
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' })
    const fetchMock = vi.fn(async (url: unknown) => {
      if (isModelCall(url)) throw timeout
      return geminiReply(answer([{}]))
    })
    vi.stubGlobal('fetch', fetchMock)

    const lines = await parsePrescription('Tab. Napa 500 1+1+1\nTab. Napa 500 0+0+1')

    expect(lines.map((l) => l.source)).toEqual(['gemini', 'gemini'])
    expect(fetchMock.mock.calls.filter(([url]) => isModelCall(url))).toHaveLength(1)
  })

  it('uses the built-in rules when nothing else answers, and never throws', async () => {
    useModel()
    env.GEMINI_API_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))

    const [line] = await parsePrescription('Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন')

    expect(line.source).toBe('rules')
    expect(line.meds[0]).toMatchObject({ brand: 'Napa', generic: 'Paracetamol', schedule: [1, 1, 1], days: 5, verified: true })
  })

  it('goes straight to the rules when no model or Gemini key is configured', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const lines = await parsePrescription('  \nTab. Napa 500 1+1+1\n\nCap. Seclo 20 1+0+1 ac\n')

    expect(fetchMock).not.toHaveBeenCalled()
    expect(lines.map((l) => [l.source, l.meds[0].brand])).toEqual([['rules', 'Napa'], ['rules', 'Seclo']])
  })
})

describe('userMessage', () => {
  it('matches the training format', () => {
    expect(userMessage('Tab. Napa 500 1+1+1', ['Napa | Paracetamol | 500 mg | Tablet'])).toBe(
      'Candidates:\n- Napa | Paracetamol | 500 mg | Tablet\n\nLine: Tab. Napa 500 1+1+1',
    )
    expect(userMessage('x', [])).toBe('Candidates:\n- (none)\n\nLine: x')
  })
})
