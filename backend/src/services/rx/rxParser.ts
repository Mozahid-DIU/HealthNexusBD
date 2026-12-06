import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { env } from '../../config/env.ts'
import { logger } from '../../utils/logger.ts'
import { failureReason, geminiGenerate, isGeminiConfigured } from '../gemini.ts'
import { brandKey, genericKey } from './keys.ts'
import { findCandidates } from './retrieval.ts'
import { parseWithRules } from './rules.ts'
import { RX_FORMS, type ParsedMed, type RxCandidate } from './types.ts'

/**
 * Prescription-line parser (v2 Phase 3): a doctor types lines the way they write them
 * ("Napa 500 1+1+1 খাবার পরে ৫ দিন") and gets the prescription fields back to check.
 *
 * Per line:
 *   1. retrieval finds the drug-list brands the line may mention (retrieval.ts);
 *   2. HealthNexus-Med, our fine-tuned model (ml/serve), reads the line with those
 *      candidates; if it is not configured, slow or wrong-shaped, Gemini does; if Gemini
 *      fails too, the built-in rules do. A doctor is never left without an answer;
 *   3. every medicine is checked against the drug list: the generic must be one the
 *      list gives for that brand, or it is replaced by the list's own (`verified`).
 *
 * Nothing is saved here: the doctor reviews and saves through the prescription API.
 * Prescription text is not patient-identifying, and none of it is logged.
 */

export type RxSource = 'healthnexus-med' | 'gemini' | 'rules'

export interface CheckedMed extends ParsedMed {
  /** The brand is in the drug list and the generic is the list's. */
  verified: boolean
}

export interface ParsedLine {
  line: string
  meds: CheckedMed[]
  source: RxSource
}

const PROMPTS = JSON.parse(
  readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../data/rx-prompts.json'), 'utf8'),
) as { systemFull: string }

/** Our model runs on a small CPU server: a cold start or a long line can be slow. */
export const RX_MODEL_TIMEOUT_MS = 10_000

/** The same user message the model was trained on (ml/rx/schema.py user_message). */
export function userMessage(line: string, candidateLines: string[]): string {
  const listed = candidateLines.length ? candidateLines.map((c) => `- ${c}`).join('\n') : '- (none)'
  return `Candidates:\n${listed}\n\nLine: ${line}`
}

const medSchema = z.object({
  brand: z.string().trim().min(1).max(120),
  generic: z.string().trim().min(1).max(200).nullable().catch(null),
  strength: z.string().trim().min(1).max(60).nullable().catch(null),
  form: z.enum(RX_FORMS).nullable().catch(null),
  schedule: z.array(z.number().min(0).max(20)).min(1).max(6).nullable().catch(null),
  timing: z.enum(['before_food', 'after_food']).nullable().catch(null),
  days: z.number().int().min(1).max(3650).nullable().catch(null),
  ongoing: z.boolean().catch(false),
  prn: z.boolean().catch(false),
  note: z.string().trim().max(200).nullable().catch(null),
})
const answerSchema = z.object({ meds: z.array(medSchema).min(1).max(8) })

/** The model's answer as medicines, or null if it is not the agreed JSON. */
export function readAnswer(text: string): ParsedMed[] | null {
  const body = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    return null
  }
  const parsed = answerSchema.safeParse(json)
  if (!parsed.success) return null
  return parsed.data.meds.map((m) => ({ ...m, generic: m.generic ?? null, note: m.note || null }))
}

/**
 * Hold every medicine to the drug list. A generic the list does not give for that brand is
 * never passed on: it becomes the list's own generic, or null when the brand is unknown.
 */
export function checkAgainstList(meds: ParsedMed[], candidates: RxCandidate[]): CheckedMed[] {
  return meds.map((med) => {
    const match = candidates.find((c) => brandKey(c.name) === brandKey(med.brand))
    if (!match) return { ...med, generic: null, verified: false }
    const listed = med.generic ? match.generics.find((g) => genericKey(g) === genericKey(med.generic!)) : undefined
    const generic = listed ?? match.generics[0] ?? null
    return { ...med, brand: match.name, generic, verified: generic !== null }
  })
}

async function askOwnModel(line: string, candidateLines: string[]): Promise<string> {
  const res = await fetch(`${env.RX_MODEL_URL!.replace(/\/$/, '')}/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.RX_MODEL_API_KEY },
    body: JSON.stringify({ line, candidates: candidateLines }),
    signal: AbortSignal.timeout(RX_MODEL_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`HealthNexus-Med error: ${res.status}`)
  const payload = (await res.json()) as { text?: unknown }
  if (typeof payload.text !== 'string') throw new Error('HealthNexus-Med returned no text')
  return payload.text
}

async function askGemini(line: string, candidateLines: string[]): Promise<string> {
  const { text } = await geminiGenerate({
    system: PROMPTS.systemFull,
    contents: userMessage(line, candidateLines),
    json: true,
    temperature: 0,
  })
  return text
}

const modelConfigured = (): boolean => Boolean(env.RX_MODEL_URL && env.RX_MODEL_API_KEY)

/** Why our model failed, without any prescription text. */
function modelFailure(err: unknown): string {
  if (err instanceof Error && err.name === 'TimeoutError') return `timed out after ${RX_MODEL_TIMEOUT_MS} ms`
  return err instanceof Error && err.message.startsWith('HealthNexus-Med') ? err.message : 'request failed'
}

/** Parse one line, trying our model, then Gemini, then the rules. Never throws. */
async function parseLine(line: string, state: { skipModel: boolean }): Promise<ParsedLine> {
  const found = findCandidates(line)
  const candidates = found.map((f) => f.candidate)
  const candidateLines = found.map((f) => f.line)

  const attempts: Array<[Exclude<RxSource, 'rules'>, () => Promise<string>, boolean]> = [
    ['healthnexus-med', () => askOwnModel(line, candidateLines), modelConfigured() && !state.skipModel],
    ['gemini', () => askGemini(line, candidateLines), isGeminiConfigured()],
  ]
  for (const [source, ask, enabled] of attempts) {
    if (!enabled) continue
    try {
      const meds = readAnswer(await ask())
      if (meds) return { line, meds: checkAgainstList(meds, candidates), source }
      logger.warn({ source }, 'Prescription parser answer was not the agreed JSON; falling back')
    } catch (err) {
      // A timeout usually means a cold start: send the rest of this request elsewhere.
      if (source === 'healthnexus-med') state.skipModel = true
      const reason = source === 'gemini' ? failureReason(err) : modelFailure(err)
      logger.warn({ source, reason }, 'Prescription parser failed; falling back')
    }
  }
  return { line, meds: checkAgainstList(parseWithRules(line, candidates), candidates), source: 'rules' }
}

/** Parse every non-empty line, in order. */
export async function parsePrescription(text: string): Promise<ParsedLine[]> {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const state = { skipModel: false }
  const out: ParsedLine[] = []
  for (const line of lines) out.push(await parseLine(line, state))
  return out
}
