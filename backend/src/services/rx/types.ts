/**
 * Shared shapes for the prescription-line parser (v2 Phase 3). The same contract as
 * ml/rx/schema.py: change both together.
 */

export const RX_FORMS = [
  'Tablet', 'Capsule', 'Syrup', 'Suspension', 'Injection', 'Drops', 'Cream', 'Ointment',
  'Gel', 'Inhaler', 'Spray', 'Sachet', 'Suppository',
] as const
export type RxForm = (typeof RX_FORMS)[number]

export type RxTiming = 'before_food' | 'after_food'

/** One medicine read from a prescription line. */
export interface ParsedMed {
  /** Drug-list brand when a candidate matched, else as written. */
  brand: string
  /** Generic from the matched candidate; null when no candidate matched. */
  generic: string | null
  strength: string | null
  form: RxForm | null
  /** Doses per time of day: [morning, noon, night] or four slots for 4x a day. */
  schedule: number[] | null
  timing: RxTiming | null
  days: number | null
  ongoing: boolean
  prn: boolean
  note: string | null
}

/** A drug-list brand offered to the parser (what retrieval found for the line). */
export interface RxCandidate {
  name: string
  /** Primary medicine first. */
  generics: string[]
  strengths: string[]
  forms: string[]
}

/** The candidate line exactly as the model saw it in training: "Napa | Paracetamol | 500 mg | Tablet". */
export function describeCandidate(c: RxCandidate): string {
  return `${c.name} | ${c.generics.join(' / ')} | ${c.strengths.join(', ') || '-'} | ${c.forms.join(', ') || '-'}`
}

export function parseCandidateLine(line: string): RxCandidate {
  const [name = '', generics = '', strengths = '', forms = ''] = line.split(' | ')
  const list = (s: string, sep: string) => (s.trim() === '-' ? [] : s.split(sep).map((x) => x.trim()).filter(Boolean))
  return { name: name.trim(), generics: list(generics, ' / '), strengths: list(strengths, ', '), forms: list(forms, ', ') }
}
