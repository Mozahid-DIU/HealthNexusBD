import type { AiSummary, LabReport, Medication, Prescription, RecordAuthor } from '@/features/patient/types'

export type { AiSummary, LabReport, Medication, Prescription } from '@/features/patient/types'

/** GET /doctor/patients/:id/ai-overview: an AI briefing on the whole history. */
export interface AiOverview {
  summary: string
  alerts: string[]
  model: string
  visitCount: number
  generatedAt: string
}

/** How the doctor's access was opened: the patient's code, a nominee's code, or break-glass. */
export type AccessKind = 'consent' | 'nominee' | 'emergency'

/** GET /doctor/search */
export interface SearchResult {
  patientId: string
  uhid: string
  fullName: string
  gender: string | null
  phone: string // masked, e.g. ********007
  hasActiveConsent: boolean
  consentExpiresAt: string | null
  accessKind: AccessKind | null
  /** Has a confirmed emergency nominee (the code can go to them). */
  hasNominee: boolean
}

/** A code waiting to be entered: sent to the patient, or (emergency) to their nominees. */
export interface PendingCode {
  requestId: string
  expiresAt: string
  devOtp?: string
  /** Set when the code went to the patient's nominees. */
  nominees?: string[]
}

/** POST /consent/emergency/nominee */
export interface NomineeCodeRequest extends PendingCode {
  patient: { uhid: string; fullName: string }
  nominees: string[]
}

/** POST /consent/emergency/break-glass */
export interface BreakGlassResult {
  sessionId: string
  patient: { uhid: string; fullName: string }
  grantedAt: string
  expiresAt: string
  readOnly: true
  overLimit: boolean
  usedToday: number
  allowance: number
}

/** POST /consent/request */
export interface AccessRequest {
  requestId: string
  patient: { uhid: string; fullName: string }
  reason: string | null
  expiresAt: string
  otpMode: 'demo' | 'real'
  smsSent: boolean
  devOtp?: string
}

/** POST /consent/verify */
export interface AccessGrant {
  sessionId: string
  patient: { uhid: string; fullName: string }
  expiresAt: string
}

/** GET /doctor/patients (patients with live consent) */
export interface ConsentedPatient {
  id: string
  uhid: string
  fullName: string
  gender: string | null
  bloodGroup: string | null
  consentExpiresAt: string
  accessKind?: AccessKind
}

/** GET /doctor/patients/:id */
export interface ClinicalProfile {
  id: string
  uhid: string
  fullName: string
  dateOfBirth: string | null
  gender: string | null
  bloodGroup: string | null
  allergies: string[]
  chronicDiseases: string[]
  consentExpiresAt: string
  /** 'emergency' (break-glass) is read-only. */
  accessKind?: AccessKind
}

/** GET /doctor/patients/:id/records */
export interface ChartRecord {
  id: string
  diagnosis: string | null
  content: string
  symptoms: string[]
  isVerified: boolean
  followUpDate: string | null
  createdAt: string
  author: RecordAuthor | null
  prescriptions: Prescription[]
  aiSummaries: AiSummary[]
}

export interface DoctorLabReport extends LabReport {
  recordId: string | null
}

export interface NewRecord {
  patientId: string
  diagnosis: string
  content: string
  symptoms?: string[]
  followUpDate?: string
}

export interface NewPrescription {
  medications: Medication[]
  recommendedTests?: string[]
  notes?: string
}

/** Prescription parser (v2 Phase 3): POST /doctor/prescriptions/parse. */
export type RxSource = 'healthnexus-med' | 'gemini' | 'rules'

export interface ParsedMed {
  brand: string
  generic: string | null
  strength: string | null
  form: string | null
  schedule: number[] | null
  timing: 'before_food' | 'after_food' | null
  days: number | null
  ongoing: boolean
  prn: boolean
  note: string | null
  /** The brand is in the DGDA drug list and the generic is the list's. */
  verified: boolean
}

export interface ParsedLine {
  line: string
  meds: ParsedMed[]
  source: RxSource
}
