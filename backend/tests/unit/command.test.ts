import { describe, expect, it } from 'vitest'
import { asPhone, asUhid, commandSystemPrompt, fallbackAnswer, modelAnswerSchema, nameMatches } from '../../src/modules/command/command.catalog.ts'
import { patientResult } from '../../src/modules/command/command.service.ts'

const answer = (a: Record<string, unknown>) => modelAnswerSchema.parse(a)
const input = { text: 'records', lang: 'en' as const, history: [] }

describe('command bar: reading what was said', () => {
  it('reads a UHID said with spaces, lower case or Bangla digits', () => {
    expect(asUhid('bd 2026 01234')).toBe('BD-2026-01234')
    expect(asUhid('BD-2026-01234')).toBe('BD-2026-01234')
    expect(asUhid('বিডি ২০২৬ ০১২৩৪')).toBe('BD-2026-01234')
    expect(asUhid('Karim')).toBeNull()
  })

  it('reads a Bangladeshi mobile number, with +88 or Bangla digits', () => {
    expect(asPhone('017 1234 5678')).toBe('01712345678')
    expect(asPhone('+8801712345678')).toBe('01712345678')
    expect(asPhone('০১৭১২৩৪৫৬৭৮')).toBe('01712345678')
    expect(asPhone('12345')).toBeNull()
  })

  it('matches a name by the words said, ignoring case and titles', () => {
    expect(nameMatches('Abdul Karim Mia', 'karim')).toBe(true)
    expect(nameMatches('Abdul Karim Mia', 'Mr. Abdul Kar')).toBe(true)
    expect(nameMatches('Abdul Karim Mia', 'Rahim')).toBe(false)
    expect(nameMatches('Abdul Karim Mia', 'patient')).toBe(false)
  })

  it('reads the model answer defensively', () => {
    const parsed = answer({ action: 'open', page: 'records', extra: 'x', reply: 5 })
    expect(parsed).toEqual({ action: 'open', page: 'records', patient: '', patient_latin: '', tab: '', question: '', reply: '' })
  })

  it('tells the model the reply language and the role', () => {
    expect(commandSystemPrompt('patient', 'bn')).toMatch(/PATIENT[\s\S]*Bangla/)
    expect(commandSystemPrompt('doctor', 'en')).toMatch(/DOCTOR[\s\S]*English/)
  })
})

describe('command bar: patient actions', () => {
  it('opens only pages on the list', () => {
    expect(patientResult(answer({ action: 'open', page: 'lab_reports', reply: 'Opening' }), input)).toEqual({
      kind: 'go',
      to: '/patient/lab-reports',
      reply: 'Opening',
    })
    expect(patientResult(answer({ action: 'open', page: 'https://evil.example' }), input).kind).toBe('say')
    expect(patientResult(answer({ action: 'delete_everything' }), input).kind).toBe('say')
  })

  it('hands health questions to the assistant', () => {
    expect(patientResult(answer({ action: 'ask_assistant', question: 'What did my doctor give me?' }), input)).toMatchObject({
      kind: 'go',
      to: '/patient/assistant',
      question: 'What did my doctor give me?',
    })
  })

  it('passes a clarifying question through', () => {
    expect(patientResult(answer({ action: 'clarify', reply: 'Which report?' }), input)).toEqual({ kind: 'say', reply: 'Which report?' })
  })
})

describe('command bar: familiar words when the AI is busy', () => {
  it('guesses the patient page, history before records', () => {
    expect(fallbackAnswer('patient', 'আমার রেকর্ড কে কে দেখেছে')?.page).toBe('access_history')
    expect(fallbackAnswer('patient', 'show my lab reports')?.page).toBe('lab_reports')
    expect(fallbackAnswer('patient', 'ডাক্তারকে পারমিশন দিতে চাই')?.page).toBe('consent')
    expect(fallbackAnswer('patient', 'মাথা ব্যথায় নাপা খাওয়া যাবে?')).toMatchObject({ action: 'ask_assistant' })
    expect(fallbackAnswer('patient', 'hmm okay')).toBeNull()
  })

  it('finds a patient by UHID or phone for a doctor', () => {
    expect(fallbackAnswer('doctor', 'বিডি ২০২৬ ০১২৩৪')).toMatchObject({ action: 'find_patient', patient: 'BD-2026-01234' })
    expect(fallbackAnswer('doctor', 'অজ্ঞান রোগী এসেছে')?.page).toBe('find')
    expect(fallbackAnswer('doctor', 'আমার রোগীদের দেখাও')?.page).toBe('my_patients')
  })
})
