import { z } from 'zod'

/** UHID format issued by the app: BD-YYYY-XXXXX (e.g. BD-2026-01234). */
const UHID_REGEX = /^BD-\d{4}-\d{5}$/

export const requestAccessSchema = z.object({
  uhid: z
    .string()
    .trim()
    .toUpperCase()
    .regex(UHID_REGEX, 'Invalid UHID format (expected BD-YYYY-XXXXX)'),
  reason: z.string().trim().max(200).optional(),
})

/**
 * Why emergency access is needed. At least 20 characters and three words, so "emergency"
 * alone is not enough: the patient and the admin read this.
 */
const emergencyReason = z
  .string()
  .trim()
  .min(20, 'Describe the emergency in at least 20 characters')
  .max(500)
  .refine((v) => v.split(/\s+/).filter(Boolean).length >= 3, 'Describe the emergency in a few words')

const uhidField = z
  .string()
  .trim()
  .toUpperCase()
  .regex(UHID_REGEX, 'Invalid UHID format (expected BD-YYYY-XXXXX)')

/** Emergency: text the code to the patient's verified nominees. */
export const emergencyRequestSchema = z.object({ uhid: uhidField, reason: emergencyReason })

/** Emergency: open read-only access at once (break-glass). */
export const breakGlassSchema = z.object({ uhid: uhidField, reason: emergencyReason })

export const verifyOtpSchema = z.object({
  requestId: z.string().uuid('Invalid request id'),
  code: z.string().regex(/^\d{6}$/, 'The code must be exactly 6 digits'),
})

/** Shared schema for :id route params that must be a UUID. */
export const idParamSchema = z.object({
  id: z.string().uuid('Invalid id'),
})

export type RequestAccessInput = z.infer<typeof requestAccessSchema>
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>
export type EmergencyRequestInput = z.infer<typeof emergencyRequestSchema>
export type BreakGlassInput = z.infer<typeof breakGlassSchema>
