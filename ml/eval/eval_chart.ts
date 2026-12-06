/**
 * Evaluate "Ask the chart" on the seeded demo patients (ml/eval/chart_questions.json):
 *   - retrieval hit@5, words only vs words + meaning (Gemini embeddings);
 *   - answers: a correct source cited for answerable questions, and an honest
 *     "not in the record" for the rest.
 * Writes ml/results/score_chart.json and preds_chart.jsonl.
 *
 * Run against a LOCAL seeded database only (it reads every demo patient), from backend/:
 *   DATABASE_URL=postgresql://…localhost…/hnx npx tsx ../ml/eval/eval_chart.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prisma } from '../../backend/src/config/prisma.ts'
import { retrieve, writeAnswer } from '../../backend/src/modules/doctor/chart/ask.ts'
import type { Chunk } from '../../backend/src/modules/doctor/chart/chunks.ts'

interface Gold {
  kind: string
  title?: string
}
interface Question {
  uhid: string
  q: string
  gold: Gold[]
}

const ml = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { questions } = JSON.parse(readFileSync(resolve(ml, 'eval/chart_questions.json'), 'utf8')) as { questions: Question[] }
const K = 5

const matches = (c: { kind: string; title: string }, gold: Gold[]) =>
  gold.some((g) => g.kind === c.kind && (!g.title || new RegExp(g.title, 'i').test(c.title)))
const pct = (n: number, d: number) => (d ? Math.round((1000 * n) / d) / 10 : 0)

async function main(): Promise<void> {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? '')) throw new Error('Run against a local seeded database only')
  const patients = new Map((await prisma.patient.findMany({ select: { id: true, uhid: true } })).map((p) => [p.uhid, p.id]))

  const rows: Array<Record<string, unknown>> = []
  for (const item of questions) {
    const patientId = patients.get(item.uhid)
    if (!patientId) throw new Error(`Seeded patient ${item.uhid} not found: run the seed first`)
    const words = await retrieve(patientId, item.q, { semantic: false })
    const hybrid = await retrieve(patientId, item.q)
    const started = performance.now()
    const answer = await writeAnswer(item.q, hybrid)
    const ms = Math.round(performance.now() - started)
    const answerable = item.gold.length > 0
    const top = (list: Chunk[]) => list.slice(0, K)
    rows.push({
      uhid: item.uhid,
      q: item.q,
      answerable,
      hitWords: answerable ? top(words).some((c) => matches(c, item.gold)) : null,
      hitHybrid: answerable ? top(hybrid).some((c) => matches(c, item.gold)) : null,
      mode: answer.mode,
      found: answer.found,
      citedCorrect: answerable ? answer.found === true && answer.citations.some((c) => matches(c, item.gold)) : null,
      citedWrong: answer.citations.filter((c) => !matches(c, item.gold)).length,
      honest: answerable ? null : answer.found === false,
      answer: answer.answer,
      ms,
    })
    process.stdout.write('.')
  }

  const answerable = rows.filter((r) => r.answerable)
  const unanswerable = rows.filter((r) => !r.answerable)
  const ai = rows.filter((r) => r.mode === 'ai')
  const citations = rows.reduce((n, r) => n + (r.answer ? ((r.answer as string).match(/\[\d+\]/g) ?? []).length : 0), 0)
  const score = {
    questions: rows.length,
    answerable: answerable.length,
    unanswerable: unanswerable.length,
    'hit@5_words_%': pct(answerable.filter((r) => r.hitWords).length, answerable.length),
    'hit@5_hybrid_%': pct(answerable.filter((r) => r.hitHybrid).length, answerable.length),
    'answered_with_correct_source_%': pct(answerable.filter((r) => r.citedCorrect).length, answerable.length),
    'honest_not_found_%': pct(unanswerable.filter((r) => r.honest).length, unanswerable.length),
    'answered_by_ai_%': pct(ai.length, rows.length),
    citation_markers: citations,
    median_answer_ms: [...rows.map((r) => r.ms as number)].sort((a, b) => a - b)[Math.floor(rows.length / 2)],
  }
  mkdirSync(resolve(ml, 'results'), { recursive: true })
  writeFileSync(resolve(ml, 'results/preds_chart.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n'))
  writeFileSync(resolve(ml, 'results/score_chart.json'), `${JSON.stringify(score, null, 1)}\n`)
  process.stdout.write(`\n${JSON.stringify(score, null, 1)}\n`)
  await prisma.$disconnect()
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`)
  process.exit(1)
})
