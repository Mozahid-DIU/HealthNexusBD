import { z } from 'zod'

const passwordField = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password is too long')

const phoneField = z
  .string()
  .regex(/^01\d{9}$/, 'Phone must be a valid Bangladeshi number (e.g. 01700000000)')

const emailField = z.string().email('Invalid email address').toLowerCase()

/** National ID (10 or 13 digits today, 17 for older ones) or a 17-digit birth registration number. */
export const nidField = z.string().trim().regex(/^\d{10,17}$/, 'NID must be 10–17 digits')

const codeField = z.string().trim().regex(/^\d{6}$/, 'The code must be exactly 6 digits')

/**
 * Patient registration. The phone must have been verified first (/auth/register/phone),
 * which gives `phoneToken`. Email and NID are optional: many patients have neither.
 */
export const registerPatientSchema = z.object({
  role: z.literal('patient'),
  fullName: z.string().min(2, 'Full name is required').max(120),
  email: emailField.optional(),
  phone: phoneField,
  phoneToken: z.string().min(20, 'Verify your phone number first').max(200),
  password: passwordField,
  nid: nidField.optional(),
  dateOfBirth: z.coerce.date().optional(),
  gender: z.enum(['male', 'female', 'other']).optional(),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).optional(),
})

/** Doctor registration. */
export const registerDoctorSchema = z.object({
  role: z.literal('doctor'),
  fullName: z.string().min(2, 'Full name is required').max(120),
  email: emailField,
  phone: phoneField,
  password: passwordField,
  bmdcNumber: z.string().min(3, 'BMDC registration number is required').max(40),
  specialization: z.string().min(2).max(80).optional(),
})

/** Lab registration. */
export const registerLabSchema = z.object({
  role: z.literal('lab'),
  centerName: z.string().min(2, 'Center name is required').max(160),
  email: emailField,
  phone: phoneField,
  password: passwordField,
  licenseNumber: z.string().min(3, 'DGHS license number is required').max(60),
  address: z.string().max(255).optional(),
})

/** Discriminated union — one endpoint, three role shapes. */
export const registerSchema = z.discriminatedUnion('role', [
  registerPatientSchema,
  registerDoctorSchema,
  registerLabSchema,
])

export const loginSchema = z.object({
  identifier: z.string().min(3, 'Enter your email or phone'), // email OR phone
  password: z.string().min(1, 'Password is required'),
  /** Set by the admin console: only an admin may sign in through it. */
  portal: z.literal('admin').optional(),
})

/** Registration step 1: text a code to this number. */
export const registerPhoneSchema = z.object({ phone: phoneField })

/** Registration step 2: the code from the SMS. */
export const verifyRegisterPhoneSchema = z.object({ phone: phoneField, code: codeField })

/** A signed-in account confirming its own number. */
export const verifyAccountPhoneSchema = z.object({ code: codeField })

export const refreshSchema = z.object({
  refreshToken: z.string().min(10, 'Refresh token is required'),
})

/** Email or mobile number: the code goes to whichever one is given. */
const accountField = z.string().trim().min(3, 'Enter your email or phone').max(160)

export const forgotPasswordSchema = z.object({
  identifier: accountField,
})

export const resetPasswordSchema = z.object({
  identifier: accountField,
  code: codeField,
  newPassword: passwordField,
})

export type RegisterInput = z.infer<typeof registerSchema>
export type LoginInput = z.infer<typeof loginSchema>
export type RefreshInput = z.infer<typeof refreshSchema>
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>
