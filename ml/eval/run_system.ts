/**
 * Run the whole production chain on the test set, as the doctor's quick entry does:
 * backend retrieval → HealthNexus-Med (or Gemini, then rules, on failure) → drug-list check.
 * Writes ml/results/preds_system-<label>.jsonl for score_preds.py and prints which source
 * answered each line and how long it took.
 *
 * Top-level await is avoided: this file loads as CommonJS from ml/.
 *
 * Usage (from backend/, with RX_MODEL_URL / RX_MODEL_API_KEY in .env):
 *   npx tsx ../ml/eval/run_system.ts 1.7b
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parsePrescription } from '../../backend/src/services/rx/rxParser.ts'

const label = process.argv[2] ?? 'default'
const ml = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cases: Array<{ id: number; tag: string; line: string }> = readFileSync(resolve(ml, 'data/test.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l))

async function main(): Promise<void> {
  const preds: Array<Record<string, unknown>> = []
  const sources: Record<string, number> = {}
  const times: number[] = []
  for (const c of cases) {
    const start = performance.now()
    const [parsed] = await parsePrescription(c.line)
    const ms = performance.now() - start
    times.push(ms)
    sources[parsed.source] = (sources[parsed.source] ?? 0) + 1
    preds.push({ id: c.id, tag: c.tag, line: c.line, source: parsed.source, ms: Math.round(ms), answer: JSON.stringify({ meds: parsed.meds }) })
  }

  const sorted = [...times].sort((a, b) => a - b)
  const pct = (p: number): number => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))])
  mkdirSync(resolve(ml, 'results'), { recursive: true })
  writeFileSync(resolve(ml, `results/preds_system-${label}.jsonl`), preds.map((p) => JSON.stringify(p)).join('\n'))
  process.stdout.write(
    `system-${label}: ${preds.length} lines; sources ${JSON.stringify(sources)}; ` +
      `ms per line median ${pct(0.5)}, p90 ${pct(0.9)}, max ${Math.round(sorted[sorted.length - 1])}\n`,
  )
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`)
  process.exit(1)
})
