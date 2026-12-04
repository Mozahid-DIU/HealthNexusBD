import { z } from 'zod'
import { nidField } from '../auth/auth.schema.ts'

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    dateOfBirth: z.coerce.date().optional(),
    gender: z.enum(['male', 'female', 'other']).optional(),
    bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).optional(),
    allergies: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
    chronicDiseases: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'Provide at least one field to update',
  })

export const addNidSchema = z.object({ nid: nidField })

/** An emergency nominee: someone the patient trusts, reachable on a Bangladeshi mobile. */
export const addNomineeSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(80),
  relation: z.string().trim().min(2, 'Relation is required').max(40),
  phone: z.string().trim().regex(/^01\d{9}$/, 'Phone must be a valid Bangladeshi number (e.g. 01700000000)'),
})

export const nomineeCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'The code must be exactly 6 digits'),
})

export const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
})

export const idParamSchema = z.object({
  id: z.string().uuid('Invalid id'),
})

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>
export type AddNomineeInput = z.infer<typeof addNomineeSchema>
export type ListQuery = z.infer<typeof listQuerySchema>
