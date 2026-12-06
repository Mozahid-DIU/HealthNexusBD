import { describe, expect, it } from 'vitest'
import { i18n } from '@/i18n'
import type { ParsedMed } from '../types'
import { emptyMedication, rowFromParsed, toPayloads, visitSchema, type VisitValues } from '../visitForm'

const base: VisitValues = {
  diagnosis: 'Pneumonia',
  content: 'Fever for 3 days, crackles on the right.',
  symptoms: ['fever'],
  followUpDate: '',
  medications: [emptyMedication()],
  recommendedTests: [],
  notes: '',
}

describe('visit form', () => {
  it('ignores blank medicine rows and sends no prescription when nothing is prescribed', () => {
    expect(visitSchema.safeParse(base).success).toBe(true)
    const { record, prescription } = toPayloads('p1', base)
    expect(record).toEqual({ patientId: 'p1', diagnosis: 'Pneumonia', content: base.content, symptoms: ['fever'] })
    expect(prescription).toBeNull()
  })

  it('builds a prescription from filled rows and tests, trimming and omitting empty duration', () => {
    const v = {
      ...base,
      followUpDate: '2999-01-01',
      medications: [{ name: ' Amoxicillin ', dose: '500 mg', frequency: 'TDS', duration: '' }, emptyMedication()],
      recommendedTests: ['CBC'],
      notes: ' Rest ',
    }
    const { record, prescription } = toPayloads('p1', v)
    expect(record.followUpDate).toBe('2999-01-01')
    expect(prescription).toEqual({
      medications: [{ name: 'Amoxicillin', dose: '500 mg', frequency: 'TDS' }],
      recommendedTests: ['CBC'],
      notes: 'Rest',
    })
  })

  it('sends a tests-only prescription', () => {
    const { prescription } = toPayloads('p1', { ...base, recommendedTests: ['HbA1c'] })
    expect(prescription).toEqual({ medications: [], recommendedTests: ['HbA1c'] })
  })

  it('refuses advice that would be dropped because nothing is prescribed', () => {
    const bad = visitSchema.safeParse({ ...base, notes: 'Drink water' })
    expect(bad.success).toBe(false)
    expect(bad.success ? [] : bad.error.issues.map((i) => i.message)).toContain('doctor.visit.notesNeedRx')
  })

  it('flags half-filled medicine rows and past follow-up dates with translation keys', () => {
    const bad = visitSchema.safeParse({
      ...base,
      diagnosis: 'x',
      followUpDate: '2000-01-01',
      medications: [{ name: 'Paracetamol', dose: '', frequency: '', duration: '' }],
    })
    expect(bad.success).toBe(false)
    const messages = bad.success ? [] : bad.error.issues.map((i) => i.message)
    expect(messages).toEqual(expect.arrayContaining(['doctor.visit.medIncomplete', 'doctor.visit.futureOnly']))
    for (const m of messages) expect(i18n.exists(m), m).toBe(true)
  })
})

describe('rows from the prescription parser', () => {
  const parsed: ParsedMed = {
    brand: 'Tusca', generic: 'Pseudoephedrine + Guaiphenasine + Triprolidine', strength: null, form: 'Syrup',
    schedule: [2, 2, 2], timing: null, days: 7, ongoing: false, prn: false, note: null, verified: true,
  }

  it('writes the usual notation and keeps the structure while the text is unchanged', () => {
    const row = rowFromParsed(parsed)
    expect(row).toMatchObject({ name: 'Tusca', dose: '2 tsf', frequency: '2+2+2', duration: '7 days' })
    const { prescription } = toPayloads('p1', { ...base, medications: [row] })
    expect(prescription!.medications[0]).toEqual({
      name: 'Tusca', dose: '2 tsf', frequency: '2+2+2', duration: '7 days',
      generic: 'Pseudoephedrine + Guaiphenasine + Triprolidine', schedule: [2, 2, 2],
    })
  })

  it('drops the generic when the name is edited and the schedule when the frequency is', () => {
    const row = { ...rowFromParsed(parsed), name: 'Other', frequency: 'TDS' }
    const { prescription } = toPayloads('p1', { ...base, medications: [row] })
    expect(prescription!.medications[0]).toEqual({ name: 'Other', dose: '2 tsf', frequency: 'TDS', duration: '7 days' })
  })

  it('marks as-needed, before food, halves and ongoing; never sends an unverified generic', () => {
    const row = rowFromParsed({ ...parsed, brand: 'Napa', strength: '500 mg', form: 'Tablet', schedule: [0.5, 0, 0.5],
      timing: 'before_food', days: null, ongoing: true, prn: true, note: 'if fever', verified: false, generic: 'Paracetamol' })
    expect(row).toMatchObject({ dose: '500 mg (if fever)', frequency: '½+0+½ SOS ac', duration: 'Continue' })
    expect(row.auto).toEqual({ name: 'Napa', frequency: '½+0+½ SOS ac', schedule: [0.5, 0, 0.5], timing: 'before_food', asNeeded: true })
  })

  it('leaves fields it could not read empty, so the form asks for them', () => {
    const row = rowFromParsed({ ...parsed, form: null, schedule: null, days: 1 })
    expect(row).toMatchObject({ dose: '', frequency: '', duration: '1 day' })
    expect(visitSchema.safeParse({ ...base, medications: [row] }).success).toBe(false)
  })
})
