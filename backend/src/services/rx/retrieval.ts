import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { RxCandidate } from './types.ts'
import { parseCandidateLine } from './types.ts'

/**
 * Drug candidate retrieval for the prescription parser: which drug-list brands a line most
 * likely mentions. A line-for-line port of ml/rx/retrieval.py (pg_trgm-style word
 * similarity over character trigrams), so the HealthNexus-Med model sees the same
 * candidates in use as in training. tests/unit/rxRetrieval.test.ts checks the two agree on
 * ~300 lines (backend/data/retrieval-parity.json, written by the Python side).
 *
 * The drug list (backend/data/drug-index.json, from the DGDA registry and the Mendeley
 * dataset; see ml/data/SOURCES.md) loads on first use and stays in memory (~25k brands).
 */

interface IndexFile {
  stopwords: string[]
  minScore: number
  maxCandidates: number
  brands: Array<{ k: string; n: string; g: string; s: string; f: string }>
}

interface Entry {
  key: string
  candidate: RxCandidate
  /** The candidate line exactly as the model saw it in training. */
  line: string
  trigramCount: number
}

export interface Found {
  candidate: RxCandidate
  line: string
  score: number
}

const INDEX_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../../data/drug-index.json')

// Python's [^\W_]+ : letters and numbers (not combining marks, not underscore).
const WORD = /[\p{L}\p{N}]+/gu
const NUMBERISH = /^\p{Nd}+[a-z%]*$/u

export function words(text: string): string[] {
  return text.normalize('NFKC').toLowerCase().match(WORD) ?? []
}

function wordTrigrams(word: string, into: Set<string>): Set<string> {
  const padded = Array.from(`  ${word} `)
  for (let i = 0; i + 3 <= padded.length; i++) into.add(padded[i] + padded[i + 1] + padded[i + 2])
  return into
}

function trigrams(text: string): Set<string> {
  const out = new Set<string>()
  for (const w of words(text)) wordTrigrams(w, out)
  return out
}

/** Share of the needle's trigrams found in the best run of haystack words (pg_trgm word_similarity). */
export function wordSimilarity(needle: string, haystack: string[]): number {
  const target = trigrams(needle)
  if (target.size === 0 || haystack.length === 0) return 0
  const span = Math.max(1, words(needle).length)
  let best = 0
  for (let start = 0; start < haystack.length; start++) {
    const acc = new Set<string>()
    for (let end = start; end < Math.min(haystack.length, start + span + 1); end++) {
      wordTrigrams(haystack[end], acc)
      let shared = 0
      for (const t of target) if (acc.has(t)) shared++
      const score = shared / target.size
      if (score > best) best = score
    }
  }
  return best
}

class DrugIndex {
  readonly minScore: number
  readonly maxCandidates: number
  private readonly stopwords: Set<string>
  private readonly entries = new Map<string, Entry>()
  private readonly byTrigram = new Map<string, string[]>()

  constructor(file: IndexFile) {
    this.minScore = file.minScore
    this.maxCandidates = file.maxCandidates
    this.stopwords = new Set(file.stopwords)
    for (const b of file.brands) {
      const line = `${b.n} | ${b.g} | ${b.s} | ${b.f}`
      const tg = trigrams(b.k)
      this.entries.set(b.k, { key: b.k, candidate: parseCandidateLine(line), line, trigramCount: tg.size })
      for (const t of tg) {
        const list = this.byTrigram.get(t)
        if (list) list.push(b.k)
        else this.byTrigram.set(t, [b.k])
      }
    }
  }

  get size(): number {
    return this.entries.size
  }

  private isContent(word: string): boolean {
    return !this.stopwords.has(word) && !NUMBERISH.test(word)
  }

  search(line: string, limit = this.maxCandidates): Found[] {
    const content = words(line).filter((w) => this.isContent(w))
    if (content.length === 0) return []
    const lineTrigrams = new Set<string>()
    for (const w of content) wordTrigrams(w, lineTrigrams)

    // Shared trigrams with the whole line bound the score from above: only brands that could
    // reach minScore get the exact word-by-word scoring.
    const shared = new Map<string, number>()
    for (const t of lineTrigrams) for (const k of this.byTrigram.get(t) ?? []) shared.set(k, (shared.get(k) ?? 0) + 1)

    const scored: Array<{ score: number; key: string }> = []
    for (const [key, n] of shared) {
      const entry = this.entries.get(key)!
      // One- or two-letter names ("T", "C-2") would match stray letters on any line.
      if (n / entry.trigramCount < this.minScore || Array.from(key.replace(/ /g, '')).length < 3) continue
      const score = wordSimilarity(key, content)
      if (score >= this.minScore) scored.push({ score, key })
    }
    // Python sorts (score, len, key) descending: higher score, then the longer (more specific)
    // name, then reverse code-point order.
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      const la = Array.from(a.key).length
      const lb = Array.from(b.key).length
      if (lb !== la) return lb - la
      return a.key < b.key ? 1 : a.key > b.key ? -1 : 0
    })
    return scored.slice(0, limit).map(({ key, score }) => {
      const e = this.entries.get(key)!
      return { candidate: e.candidate, line: e.line, score }
    })
  }
}

let index: DrugIndex | null = null

/** The drug index, loaded on first use. */
export function drugIndex(): DrugIndex {
  index ??= new DrugIndex(JSON.parse(readFileSync(INDEX_PATH, 'utf8')) as IndexFile)
  return index
}

export function findCandidates(line: string): Found[] {
  return drugIndex().search(line)
}
