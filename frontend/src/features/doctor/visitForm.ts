import { z } from 'zod'
import type { TranslationKey } from '@/i18n'
import { formatSchedule } from '@/features/clinical/schedule'
import { todayIso } from '@/lib/format'
import type { NewPrescription, NewRecord, ParsedMed } from './types'

const msg = (key: TranslationKey) => ({ message: key })

/**
 * What the prescription parser filled in. The structure is saved only while the doctor
 * leaves the matching text as filled: an edited frequency drops the schedule, an edited
 * name drops the generic, so the patient never sees a schedule that disagrees with the text.
 */
const autoFill = z.object({
  name: z.string(),
  frequency: z.string(),
  generic: z.string().optional(),
  schedule: z.array(z.number()).optional(),
  timing: z.enum(['before_food', 'after_food']).optional(),
  asNeeded: z.boolean().optional(),
})

const medication = z.object({
  name: z.string().max(120, msg('validation.tooLong')),
  dose: z.string().max(60, msg('validation.tooLong')),
  frequency: z.string().max(60, msg('validation.tooLong')),
  duration: z.string().max(60, msg('validation.tooLong')),
  auto: autoFill.optional(),
})

export type MedicationRow = z.infer<typeof medication>

export const emptyMedication = (): MedicationRow => ({ name: '', dose: '', frequency: '', duration: '' })

/** The backend takes up to 30 medicines per prescription. */
export const MAX_MEDICATIONS = 30

export const isBlankMedication = (m: MedicationRow) => !m.name.trim() && !m.dose.trim() && !m.frequency.trim() && !m.duration.trim()
const isBlank = isBlankMedication
const isComplete = (m: MedicationRow) => Boolean(m.name.trim() && m.dose.trim() && m.frequency.trim())

/** Mirrors backend createRecordSchema + prescriptionSchema (lengths, required fields). */
export const visitSchema = z.object({
  diagnosis: z.string().trim().min(2, msg('validation.required')).max(200, msg('validation.tooLong')),
  content: z.string().trim().min(2, msg('validation.required')).max(5000, msg('validation.tooLong')),
  symptoms: z.array(z.string()).max(30, msg('validation.tooLong')),
  followUpDate: z.string().refine((v) => v === '' || v >= todayIso(), msg('doctor.visit.futureOnly')),
  // A blank row is fine (ignored); a started row must have name, dose and frequency.
  medications: z.array(
    medication.superRefine((m, ctx) => {
      if (!isBlank(m) && !isComplete(m)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'doctor.visit.medIncomplete', path: ['name'] })
      }
    }),
  ),
  recommendedTests: z.array(z.string()).max(30, msg('validation.tooLong')),
  notes: z.string().max(500, msg('validation.tooLong')),
}).superRefine((v, ctx) => {
  // Advice is stored on the prescription; never drop it silently when there is none.
  const prescribed = v.medications.some((m) => !isBlank(m)) || v.recommendedTests.length > 0
  if (v.notes.trim() && !prescribed) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'doctor.visit.notesNeedRx', path: ['notes'] })
  }
})

export type VisitValues = z.infer<typeof visitSchema>

export const emptyVisit = (): VisitValues => ({
  diagnosis: '',
  content: '',
  symptoms: [],
  followUpDate: '',
  medications: [emptyMedication()],
  recommendedTests: [],
  notes: '',
})

/** The two API calls a visit becomes: the record, and a prescription only if anything was prescribed. */
export function toPayloads(patientId: string, v: VisitValues): { record: NewRecord; prescription: NewPrescription | null } {
  const record: NewRecord = {
    patientId,
    diagnosis: v.diagnosis.trim(),
    content: v.content.trim(),
    ...(v.symptoms.length ? { symptoms: v.symptoms } : {}),
    ...(v.followUpDate ? { followUpDate: v.followUpDate } : {}),
  }
  const medications = v.medications.filter((m) => !isBlank(m)).map((m) => ({
    name: m.name.trim(),
    dose: m.dose.trim(),
    frequency: m.frequency.trim(),
    ...(m.duration.trim() ? { duration: m.duration.trim() } : {}),
    ...structureOf(m),
  }))
  const notes = v.notes.trim()
  const prescription: NewPrescription | null =
    medications.length || v.recommendedTests.length
      ? {
          medications,
          ...(v.recommendedTests.length ? { recommendedTests: v.recommendedTests } : {}),
          ...(notes ? { notes } : {}),
        }
      : null
  return { record, prescription }
}

/** The parser's structure for a row, only for the parts the doctor did not change. */
function structureOf(m: MedicationRow) {
  const auto = m.auto
  if (!auto) return {}
  const nameKept = m.name.trim() === auto.name
  const frequencyKept = m.frequency.trim() === auto.frequency
  return {
    ...(nameKept && auto.generic ? { generic: auto.generic } : {}),
    ...(frequencyKept && auto.schedule ? { schedule: auto.schedule } : {}),
    ...(frequencyKept && auto.timing ? { timing: auto.timing } : {}),
    ...(frequencyKept && auto.asNeeded ? { asNeeded: true } : {}),
  }
}

const UNIT_BY_FORM: Record<string, string> = {
  Tablet: 'tab', Capsule: 'cap', Syrup: 'tsf', Suspension: 'tsf', Drops: 'drops', Inhaler: 'puffs', Spray: 'puffs',
  Sachet: 'sachet', Suppository: 'supp',
}

/** "2 tsf" from a syrup's schedule when no strength is written: every dose the same amount. */
function amountOf(med: ParsedMed): string {
  const unit = med.form ? UNIT_BY_FORM[med.form] : undefined
  const doses = (med.schedule ?? []).filter((n) => n > 0)
  if (!unit || doses.length === 0 || new Set(doses).size !== 1) return ''
  return `${formatSchedule([doses[0]])} ${unit}`
}

const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max).trimEnd() : text)

/**
 * A form row from a parsed medicine, in the notation doctors use: frequency "1+0+1 pc",
 * "SOS"; duration "5 days" / "Continue". Fields the parser could not read stay empty, so
 * the form asks the doctor for them.
 */
export function rowFromParsed(med: ParsedMed): MedicationRow {
  const name = clip(med.brand.trim(), 120)
  const timing = med.timing === 'after_food' ? 'pc' : med.timing === 'before_food' ? 'ac' : ''
  const frequency = clip(
    [med.schedule ? formatSchedule(med.schedule) : '', med.prn ? 'SOS' : '', med.schedule || med.prn ? timing : '']
      .filter(Boolean)
      .join(' '),
    60,
  )
  const base = med.strength?.trim() || amountOf(med)
  const dose = clip(med.note ? [base, `(${med.note})`].filter(Boolean).join(' ') : base, 60)
  const duration = med.ongoing ? 'Continue' : med.days ? `${med.days} ${med.days === 1 ? 'day' : 'days'}` : ''
  return {
    name,
    dose,
    frequency,
    duration,
    auto: {
      name,
      frequency,
      ...(med.verified && med.generic ? { generic: med.generic } : {}),
      ...(med.schedule ? { schedule: med.schedule } : {}),
      ...(med.timing ? { timing: med.timing } : {}),
      ...(med.prn ? { asNeeded: true } : {}),
    },
  }
}

/** Common dosing abbreviations offered as suggestions in the frequency field. */
export const FREQUENCIES = ['OD', 'BD', 'TDS', 'QID', 'HS', 'SOS', 'Stat'] as const
