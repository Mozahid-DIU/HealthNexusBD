import { describe, expect, it } from 'vitest'
import { bm25Scores, cosine, rankChunks, tokenize } from '../../src/modules/doctor/chart/search.ts'
import { medicineText, splitText } from '../../src/modules/doctor/chart/chunks.ts'
import { answerLanguageRule, checkCitations, chunkHash, isBanglaQuestion, normaliseMarkers, notFound } from '../../src/modules/doctor/chart/ask.ts'

describe('Ask the chart: words', () => {
  it('splits words of any script, normalises Bangla digits and drops stopwords', () => {
    expect(tokenize('Is the patient on Metformin 500mg?')).toEqual(['metformin', '500mg'])
    expect(tokenize('রোগীর ডায়াবেটিস ১০ বছর')).toEqual(['রোগীর', 'ডায়াবেটিস', '10', 'বছর'])
  })

  it('scores documents that share rare words higher, and others zero', () => {
    const docs = ['Metformin 500mg BD for diabetes', 'Amlodipine 5mg OD for hypertension', 'Visit for fever']
    const [diabetes, bp, fever] = bm25Scores('metformin dose', docs)
    expect(diabetes).toBeGreaterThan(0)
    expect(bp).toBe(0)
    expect(fever).toBe(0)
  })
})

describe('Ask the chart: ranking', () => {
  const docs = ['CKD stage 2, creatinine 1.6', 'Fever and cough for 3 days', 'Metformin for diabetes']

  it('ranks by words alone when there are no embeddings', () => {
    expect(rankChunks('creatinine result', docs, { limit: 3 })).toEqual([0])
  })

  it('lets meaning find a chunk that shares no word with the question', () => {
    const embeddings = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
    // "kidney problem" shares no word with "CKD stage 2" but points the same way.
    const order = rankChunks('kidney problem', docs, { embeddings, queryEmbedding: [0.9, 0.1, 0.05], limit: 2 })
    expect(order[0]).toBe(0)
    expect(order).toHaveLength(2)
  })

  it('fuses both lists: a chunk found by words and meaning wins', () => {
    const embeddings = [[1, 0, 0], [0.8, 0.2, 0], null]
    const order = rankChunks('fever', docs, { embeddings, queryEmbedding: [0.7, 0.3, 0], limit: 3 })
    expect(order[0]).toBe(1)
  })

  it('measures cosine similarity safely', () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1)
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0)
    expect(cosine([0, 0], [1, 1])).toBe(0)
  })
})

describe('Ask the chart: chunks', () => {
  it('keeps short text whole and cuts long text on boundaries', () => {
    expect(splitText('Short note.')).toEqual(['Short note.'])
    expect(splitText('')).toEqual([])
    const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} about the patient.`).join(' ')
    const parts = splitText(long, 300)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((p) => p.length <= 300)).toBe(true)
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(long)
  })

  it('writes a medicine with its generic, dose, frequency and duration', () => {
    expect(medicineText({ name: 'Napa', generic: 'Paracetamol', dose: '500 mg', frequency: '1+1+1 pc', duration: '5 days' })).toBe(
      'Napa (Paracetamol), 500 mg, 1+1+1 pc, 5 days',
    )
    expect(medicineText({ name: 'Seclo', dose: '20 mg' })).toBe('Seclo, 20 mg')
    expect(medicineText({ dose: '20 mg' })).toBeNull()
    expect(medicineText('Napa')).toBeNull()
  })

  it('hashes chunk text with a secret key, the same text to the same hash', () => {
    expect(chunkHash('BP 150/95')).toBe(chunkHash('BP 150/95'))
    expect(chunkHash('BP 150/95')).not.toBe(chunkHash('BP 150/96'))
    expect(chunkHash('BP 150/95')).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('Ask the chart: citations', () => {
  it('keeps real source numbers in order of first use', () => {
    expect(checkCitations('On Metformin [2]. Also Gliclazide [1][2].', 3)).toEqual({
      text: 'On Metformin [2]. Also Gliclazide [1][2].',
      used: [2, 1],
    })
  })

  it('removes numbers that point at no source, never showing them as real', () => {
    const checked = checkCitations('Had a fracture [9]. Takes Napa [1].', 3)
    expect(checked.used).toEqual([1])
    expect(checked.text).toBe('Had a fracture. Takes Napa [1].')
  })

  it('finds no citation in an answer without markers', () => {
    expect(checkCitations('The patient is fine.', 3)).toEqual({ text: '', used: [] })
  })

  it('drops a point that cites no real source, keeping the cited ones', () => {
    const checked = checkCitations('- On Metformin [1]\n- Smokes 10 a day\n- Allergic to penicillin [7]\n- HbA1c 8.4% [2]', 3)
    expect(checked.text).toBe('- On Metformin [1]\n- HbA1c 8.4% [2]')
    expect(checked.used).toEqual([1, 2])
  })

  it('keeps a short "not recorded" sentence for the question, without source numbers', () => {
    expect(notFound('No kidney problem is recorded [2].')).toEqual({ mode: 'ai', found: false, answer: 'No kidney problem is recorded.', citations: [] })
    expect(notFound('কিডনির কোনো সমস্যার উল্লেখ নেই।').answer).toBe('কিডনির কোনো সমস্যার উল্লেখ নেই।')
    expect(notFound('x'.repeat(300)).answer).toBe('')
  })

  it('reads source numbers written in Bangla digits, as Bangla answers often do', () => {
    expect(normaliseMarkers('পরীক্ষা করতে বলা হয়েছে [১]। সাপ্লিমেন্ট শুরু [১][২]।')).toBe('পরীক্ষা করতে বলা হয়েছে [1]। সাপ্লিমেন্ট শুরু [1][2]।')
    expect(checkCitations('ভিটামিন ডি শুরু হয়েছে [২]।', 3).used).toEqual([2])
    expect(normaliseMarkers('অ্যালার্জি আছে [1]। নথিতে আছে [1।')).toBe('অ্যালার্জি আছে [1]। নথিতে আছে ।')
  })

  it('reads lists and ranges of source numbers', () => {
    expect(normaliseMarkers('BP high [1, 3]. Sugar [2-4].')).toBe('BP high [1][3]. Sugar [2][3][4].')
    expect(normaliseMarkers('Odd range [5-2] and [1–2].')).toBe('Odd range  and [1][2].')
    expect(checkCitations('On Amlodipine [1, 2].', 2).used).toEqual([1, 2])
  })
})

describe('Ask the chart: answer language', () => {
  it('detects a Bangla question by its script, also when mixed with English terms', () => {
    expect(isBanglaQuestion('রোগীর কি ডায়াবেটিস আছে?')).toBe(true)
    expect(isBanglaQuestion('HbA1c কত ছিল?')).toBe(true)
    expect(isBanglaQuestion('৫')).toBe(true)
    expect(isBanglaQuestion('Is the patient on Metformin?')).toBe(false)
    expect(isBanglaQuestion('')).toBe(false)
  })

  it('tells the model which language to answer in', () => {
    expect(answerLanguageRule('রক্তচাপ কেমন?')).toMatch(/in Bangla/)
    expect(answerLanguageRule('Blood pressure?')).toMatch(/in English/)
    expect(answerLanguageRule('Blood pressure?')).not.toMatch(/Bangla/)
  })
})
