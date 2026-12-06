/**
 * "Ask the chart", step 2: find the chunks that answer a question. Two rankings are fused:
 *
 * - words (BM25, written here): exact terms such as "creatinine" or "Metformin";
 * - meaning (cosine similarity of Gemini embeddings): "kidney problem" finds "CKD stage 2",
 *   and a Bangla question finds English notes.
 *
 * Reciprocal rank fusion combines them without tuning weights. With no embeddings (Gemini
 * down, or tests) the word ranking works alone.
 */

const STOPWORDS = new Set(
  'a an and are as at be been by did do does for from had has have he her his in is it its me of on or she that the their there this to was were what when which who why with any ever patient patients'.split(' '),
)

/** Lower-case words of any script (Bangla included), digits normalised, stopwords dropped. */
export function tokenize(text: string): string[] {
  const ascii = text.normalize('NFC').replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
  return (ascii.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOPWORDS.has(w))
}

const K1 = 1.2
const B = 0.75

/** BM25 score of every document for the query (0 when no word is shared). */
export function bm25Scores(query: string, documents: string[]): number[] {
  const docs = documents.map(tokenize)
  const avgLength = docs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, docs.length)
  const terms = [...new Set(tokenize(query))]
  const docFreq = new Map(terms.map((t) => [t, docs.filter((d) => d.includes(t)).length]))
  return docs.map((doc) => {
    const counts = new Map<string, number>()
    for (const w of doc) counts.set(w, (counts.get(w) ?? 0) + 1)
    return terms.reduce((score, t) => {
      const tf = counts.get(t) ?? 0
      if (tf === 0) return score
      const df = docFreq.get(t) ?? 0
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5))
      return score + (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * doc.length) / Math.max(1, avgLength)))
    }, 0)
  })
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0
}

/** Indices sorted by score, best first; documents scoring 0 or less are left out. */
function ranking(scores: number[]): number[] {
  return scores
    .map((score, i) => ({ score, i }))
    .filter((s) => s.score > 0)
    .sort((x, y) => y.score - x.score || x.i - y.i)
    .map((s) => s.i)
}

/** Reciprocal rank fusion constant: the usual 60 keeps one list from dominating. */
const RRF_K = 60

/**
 * The best `limit` documents for the query, as indices. `embeddings` (one per document, or
 * null where missing) and `queryEmbedding` are optional; without them only words count.
 */
export function rankChunks(
  query: string,
  documents: string[],
  options: { embeddings?: Array<readonly number[] | null>; queryEmbedding?: readonly number[] | null; limit: number },
): number[] {
  const lists = [ranking(bm25Scores(query, documents))]
  const { embeddings, queryEmbedding } = options
  if (embeddings && queryEmbedding) {
    lists.push(ranking(embeddings.map((e) => (e ? cosine(e, queryEmbedding) : 0))))
  }
  const fused = new Map<number, number>()
  for (const list of lists) {
    list.forEach((docIndex, rank) => fused.set(docIndex, (fused.get(docIndex) ?? 0) + 1 / (RRF_K + rank + 1)))
  }
  return [...fused.entries()]
    .sort((x, y) => y[1] - x[1] || x[0] - y[0])
    .slice(0, options.limit)
    .map(([docIndex]) => docIndex)
}
