import { api } from '@/lib/api'
import type { AuthResult, AuthUser } from '@/types/api'

/** `devOtp` only when no real SMS went out (demo mode or a seeded demo number). */
export interface PhoneCodeSent {
  expiresInMinutes: number
  devOtp?: string
}

/** React Query key for the live /auth/me profile. */
export const meQueryKey = ['auth', 'me'] as const

export const authApi = {
  /** `portal: 'admin'` (the admin console) makes the server refuse every other role. */
  login: (body: { identifier: string; password: string; portal?: 'admin' }) =>
    api.post<AuthResult>('/auth/login', body),

  register: (body: Record<string, unknown>) => api.post<AuthResult>('/auth/register', body),

  /** Patient registration step 1: text a code to a number no account uses yet. */
  registerPhone: (phone: string) => api.post<PhoneCodeSent>('/auth/register/phone', { phone }),

  /** Step 2: the code back, for the token that /auth/register needs. */
  verifyRegisterPhone: (phone: string, code: string) =>
    api.post<{ phoneToken: string; expiresInMinutes: number }>('/auth/register/phone/verify', { phone, code }),

  /** A signed-in account made before phone verification confirms its number. */
  sendAccountCode: () => api.post<PhoneCodeSent>('/auth/phone/code'),
  verifyAccountPhone: (code: string) => api.post<{ phoneVerifiedAt: string }>('/auth/phone/verify', { code }),

  me: () => api.get<AuthUser>('/auth/me'),

  /** `identifier` is an email or a mobile number; the code goes there (email or SMS). */
  forgotPassword: (identifier: string) =>
    api.post<{ message: string; devOtp?: string }>('/auth/forgot-password', { identifier }),

  resetPassword: (body: { identifier: string; code: string; newPassword: string }) =>
    api.post<{ message: string }>('/auth/reset-password', body),
}
