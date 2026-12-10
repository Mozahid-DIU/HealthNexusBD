import type { Role } from '@/types/api'

/** GET /admin/dashboard: live totals. */
export interface Dashboard {
  users: { patients: number; doctors: number; labs: number; total: number }
  pending: { doctors: number; labs: number }
  suspended: number
  activeSessions: number
  clinical: { records: number; labReports: number }
  /** Break-glass waiting for review; `alerts`: over the daily limit or reported by the patient. */
  emergency: { awaitingReview: number; alerts: number }
}

export type Metric = 'patients' | 'doctors' | 'labs' | 'records' | 'labReports' | 'consents'
export type TrendPoint = { date: string } & Record<Metric, number>
export type RangeDays = 7 | 30 | 90

/** GET /admin/trends?days=… : one point per Dhaka day, plus this vs previous period. */
export interface Trends {
  days: number
  series: TrendPoint[]
  totals: { current: Record<Metric, number>; previous: Record<Metric, number> }
}

export type AccountStatus = 'active' | 'pending' | 'suspended'

/** Why a rejected doctor or lab was turned down (the latest rejection still in force). */
export interface Rejection {
  at: string
  reason: string | null
}

export interface AccountSummary {
  id: string
  email: string
  phone: string
  status: AccountStatus
  createdAt: string
}

export interface DoctorApplication {
  id: string
  fullName: string
  bmdcNumber: string
  specialization: string | null
  isBmdcVerified: boolean
  approvedAt: string | null
  /** A higher daily break-glass allowance (v2). */
  isEmergencyDept?: boolean
  account: AccountSummary
  /** The council's own record for this BMDC number, if any. */
  registry: { fullName: string; specialization: string | null } | null
  rejection?: Rejection | null
}

export interface LabApplication {
  id: string
  centerName: string
  licenseNumber: string
  address: string | null
  isApproved: boolean
  account: AccountSummary
  registry: { centerName: string; address: string | null } | null
  rejection?: Rejection | null
}

export interface AdminUser {
  id: string
  /** Patients may register with a phone number only. */
  email: string | null
  phone: string
  role: Role
  status: AccountStatus
  createdAt: string
  patient: { fullName: string; uhid: string } | null
  doctor: { fullName: string; bmdcNumber: string; isBmdcVerified?: boolean } | null
  lab: { centerName: string; licenseNumber: string; isApproved?: boolean } | null
  admin: { fullName: string; adminLevel?: string | null } | null
}

export type AuditAction = 'view' | 'create' | 'update' | 'grant' | 'revoke' | 'login' | 'emergency'

export interface AuditRow {
  id: string
  action: AuditAction
  resource: string | null
  ipAddress: string | null
  createdAt: string
  actor: { email: string | null; phone: string; role: Role }
  patient: { uhid: string; fullName: string } | null
  /** Who an admin action was done to (a doctor, lab or account), by name. */
  targetName?: string | null
}

export type EmergencyStatus = 'pending' | 'reviewed' | 'all'

/** Warning signs the server works out for one break-glass. */
export interface EmergencySignals {
  overLimit: boolean
  flaggedByPatient: boolean
  repeatPatient: boolean
  noFollowUp: boolean
  nightPattern: boolean
}

/** GET /admin/emergency: one break-glass and its review. */
export interface EmergencyRow {
  id: string
  grantedAt: string
  expiresAt: string
  reason: string | null
  doctor: { id: string; userId: string; fullName: string; bmdcNumber: string; isEmergencyDept: boolean; status: AccountStatus }
  patient: { uhid: string; fullName: string }
  patientFlaggedAt: string | null
  review: { at: string; outcome: 'ok' | 'misuse'; note: string | null } | null
  signals: EmergencySignals
}
