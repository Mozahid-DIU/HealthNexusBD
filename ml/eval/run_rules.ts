/**
 * Run the backend's rule-based parser (the production fallback) on the test set and write
 * its answers for scoring: ml/results/preds_rules.jsonl.
 *
 * Usage (from backend/):  npx tsx ../ml/eval/run_rules.ts
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseWithRules } from '../../backend/src/services/rx/rules.ts'
import { parseCandidateLine } from '../../backend/src/services/rx/types.ts'

const ml = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cases = readFileSync(resolve(ml, 'data/test_prompts.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))

const start = performance.now()
const preds = cases.map((c: { id: number; tag: string; line: string; candidates: string[] }) => ({
  id: c.id,
  tag: c.tag,
  line: c.line,
  answer: JSON.stringify({ meds: parseWithRules(c.line, c.candidates.map(parseCandidateLine)) }),
}))
const ms = (performance.now() - start) / cases.length

mkdirSync(resolve(ml, 'results'), { recursive: true })
writeFileSync(resolve(ml, 'results/preds_rules.jsonl'), preds.map((p) => JSON.stringify(p)).join('\n'))
process.stdout.write(`rules: ${preds.length} lines, ${ms.toFixed(3)} ms per line\n`)
