import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { drugIndex, findCandidates, wordSimilarity, words } from '../../src/services/rx/retrieval.ts'

/**
 * The backend must retrieve exactly the candidates the Python side (ml/rx/retrieval.py)
 * retrieved when the training data was made, or the model sees unfamiliar prompts in use.
 */
const parity = JSON.parse(readFileSync(resolve(__dirname, '../../data/retrieval-parity.json'), 'utf8')) as Array<{
  line: string
  candidates: string[]
}>

describe('drug retrieval', () => {
  it('loads the whole drug list', () => {
    expect(drugIndex().size).toBeGreaterThan(20_000)
  })

  it('returns the same candidates as the Python retrieval, in the same order', () => {
    expect(parity.length).toBeGreaterThan(250)
    const mismatches = parity
      .map(({ line, candidates }) => ({ line, expected: candidates, got: findCandidates(line).map((f) => f.line) }))
      .filter(({ expected, got }) => JSON.stringify(expected) !== JSON.stringify(got))
    expect(mismatches.slice(0, 3)).toEqual([])
  })

  it('finds a brand despite a typo and ranks the exact brand first', () => {
    expect(findCandidates('Cap. Seclo 20mg 1+0+1')[0].candidate.name).toBe('Seclo')
    expect(findCandidates('Cap Losectill 20 1+0+1').map((f) => f.candidate.name)).toContain('Losectil')
  })

  it('keeps brands that differ by a letter apart', () => {
    const names = findCandidates('Tab B-Cef 10 0+0+1').map((f) => f.candidate)
    expect(names[0].name).toBe('B-Cef')
    expect(names[0].generics[0]).toMatch(/cetirizine/i)
  })

  it('returns nothing for a line with no brand-like words', () => {
    expect(findCandidates('1+0+1 খাবারের পরে ৫ দিন')).toEqual([])
    expect(findCandidates('')).toEqual([])
  })

  it('splits words like Python and scores partial matches', () => {
    expect(words('Tab. NAPA-500, x5d')).toEqual(['tab', 'napa', '500', 'x5d'])
    expect(wordSimilarity('napa', ['napa'])).toBe(1)
    expect(wordSimilarity('napa', ['nappa'])).toBeGreaterThan(0.5)
    expect(wordSimilarity('', ['napa'])).toBe(0)
  })
})
