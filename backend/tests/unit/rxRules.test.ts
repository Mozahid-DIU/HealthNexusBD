import { describe, expect, it } from 'vitest'
import { asciiDigits, parseWithRules } from '../../src/services/rx/rules.ts'
import type { RxCandidate } from '../../src/services/rx/types.ts'
import { describeCandidate, parseCandidateLine } from '../../src/services/rx/types.ts'

const c = (name: string, generic: string, strengths: string[] = [], forms: string[] = ['Tablet']): RxCandidate => ({
  name, generics: [generic], strengths, forms,
})
const napa = c('Napa', 'Paracetamol', ['500 mg', '665 mg'])
const seclo = c('Seclo', 'Omeprazole', ['20 mg', '40 mg'], ['Capsule'])
const tusca = c('Tusca', 'Pseudoephedrine + Guaiphenasine + Triprolidine', [], ['Syrup'])

describe('rule-based prescription parser', () => {
  it('reads the common Bangladeshi notation', () => {
    expect(parseWithRules('Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন', [napa])).toEqual([
      { brand: 'Napa', generic: 'Paracetamol', strength: '500 mg', form: 'Tablet', schedule: [1, 1, 1],
        timing: 'after_food', days: 5, ongoing: false, prn: false, note: null },
    ])
  })

  it('reads Bangla digits, half doses, before food and ongoing', () => {
    const [m] = parseWithRules('Cap Seclo ২০ ½+০+½ খাবারের আগে চলবে', [seclo])
    expect(m).toMatchObject({ form: 'Capsule', strength: '20 mg', schedule: [0.5, 0, 0.5], timing: 'before_food', ongoing: true, days: null })
  })

  it('reads abbreviations, amounts and weeks', () => {
    expect(parseWithRules('Syp. Tusca 2 চামচ দিনে ৩ বার ২ সপ্তাহ', [tusca])[0]).toMatchObject({ form: 'Syrup', schedule: [2, 2, 2], days: 14 })
    expect(parseWithRules('Cap Seclo 20 1 BD ac x 2/52', [seclo])[0]).toMatchObject({ schedule: [1, 0, 1], timing: 'before_food', days: 14 })
    expect(parseWithRules('Tab Napa 500 HS 1 month', [napa])[0]).toMatchObject({ schedule: [0, 0, 1], days: 30 })
  })

  it('reads as-needed lines', () => {
    expect(parseWithRules('Tab. Napa 500 জ্বর হলে', [napa])[0]).toMatchObject({ prn: true, schedule: null })
  })

  it('splits several medicines on one line', () => {
    const meds = parseWithRules('Tab. Napa 500 1+1+1 pc 5d; Cap. Seclo 20 1+0+1 ac 1 month', [seclo, napa])
    expect(meds.map((m) => [m.brand, m.form, m.schedule, m.timing, m.days])).toEqual([
      ['Napa', 'Tablet', [1, 1, 1], 'after_food', 5],
      ['Seclo', 'Capsule', [1, 0, 1], 'before_food', 30],
    ])
  })

  it('keeps an unknown brand as written, with no generic', () => {
    expect(parseWithRules('Tab. Unknownol 10 1+0+1', [])).toEqual([
      expect.objectContaining({ brand: 'Unknownol', generic: null, form: 'Tablet', schedule: [1, 0, 1] }),
    ])
  })

  it('returns nothing for an empty line', () => {
    expect(parseWithRules('   ', [napa])).toEqual([])
  })

  it('converts digits and reads candidate lines both ways', () => {
    expect(asciiDigits('১+০+১ ½')).toBe('1+0+1 0.5')
    const line = 'Napa | Paracetamol / Caffeine + Paracetamol | 500 mg, 665 mg | Tablet'
    expect(describeCandidate(parseCandidateLine(line))).toBe(line)
    expect(parseCandidateLine('X | - | - | -')).toEqual({ name: 'X', generics: [], strengths: [], forms: [] })
  })
})
