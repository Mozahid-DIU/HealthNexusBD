import { z } from 'zod'

const UHID_REGEX = /^BD-\d{4}-\d{5}$/
const PHONE_REGEX = /^01\d{9}$/

/** Search for a patient by UHID or phone (at least one required). */
export const searchQuerySchema = z
  .object({
    uhid: z.string().trim().toUpperCase().regex(UHID_REGEX, 'Invalid UHID').optional(),
    phone: z.string().trim().regex(PHONE_REGEX, 'Invalid phone').optional(),
  })
  .refine((v) => Boolean(v.uhid) || Boolean(v.phone), {
    message: 'Provide a uhid or phone to search',
  })

export const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
})

const medicationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  dose: z.string().trim().min(1).max(60),
  frequency: z.string().trim().min(1).max(60),
  duration: z.string().trim().max(60).optional(),
  // v2 Phase 3, optional: structure from the prescription parser, so the patient sees a
  // schedule ("morning 1, night 1, after food") without re-reading the frequency text.
  generic: z.string().trim().min(1).max(200).optional(),
  schedule: z.array(z.number().min(0).max(20)).min(1).max(6).optional(),
  timing: z.enum(['before_food', 'after_food']).optional(),
  asNeeded: z.boolean().optional(),
})

/** Free-text prescription lines for the parser: up to 15 lines of up to 300 characters. */
export const parsePrescriptionSchema = z.object({
  text: z
    .string()
    .trim()
    .min(2, 'Write at least one medicine')
    .max(3000)
    .refine((t) => t.split(/\r?\n/).filter((l) => l.trim()).length <= 15, 'Up to 15 lines at a time')
    .refine((t) => t.split(/\r?\n/).every((l) => l.trim().length <= 300), 'Each line can be up to 300 characters'),
})

/** v2 Phase 4: a question about one patient's record (never stored, only audited as asked). */
export const askChartSchema = z.object({
  question: z.string().trim().min(3, 'Write a question').max(500, 'Up to 500 characters'),
})

export const createRecordSchema = z.object({
  patientId: z.string().uuid('Invalid patient id'),
  diagnosis: z.string().trim().min(2, 'Diagnosis is required').max(200),
  content: z.string().trim().min(2, 'Clinical note is required').max(5000),
  symptoms: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  followUpDate: z.coerce.date().optional(),
})

/** Medicines, tests, or both: a first visit often orders tests before prescribing. */
export const prescriptionSchema = z
  .object({
    medications: z.array(medicationSchema).max(30).default([]),
    recommendedTests: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.medications.length > 0 || (v.recommendedTests?.length ?? 0) > 0, {
    message: 'Add at least one medication or recommended test',
    path: ['medications'],
  })

export const idParamSchema = z.object({
  id: z.string().uuid('Invalid id'),
})

/** /patients/:id/lab-reports/:reportId/file */
export const patientReportParamsSchema = z.object({
  id: z.string().uuid('Invalid patient id'),
  reportId: z.string().uuid('Invalid report id'),
})

export type SearchQuery = z.infer<typeof searchQuerySchema>
export type ListQuery = z.infer<typeof listQuerySchema>
export type CreateRecordInput = z.infer<typeof createRecordSchema>
export type PrescriptionInput = z.infer<typeof prescriptionSchema>
export type ParsePrescriptionInput = z.infer<typeof parsePrescriptionSchema>
export type AskChartInput = z.infer<typeof askChartSchema>
