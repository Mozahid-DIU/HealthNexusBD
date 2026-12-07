/** Shapes returned by the /patient and patient-side /consent endpoints. */

export interface PatientProfileDetail {
  id: string
  uhid: string
  /** Optional since v2: many patients register without one. */
  nid: string | null
  /** v2 emergency face ID is on. */
  faceEnrolled?: boolean
  fullName: string
  email: string | null
  phone: string
  /** When the phone number was confirmed by SMS; null until then. */
  phoneVerifiedAt: string | null
  dateOfBirth: string | null
  gender: string | null
  bloodGroup: string | null
  allergies: string[]
  chronicDiseases: string[]
  createdAt: string
}

export interface Medication {
  name: string
  dose: string
  frequency: string
  duration?: string
  /** v2: set when the doctor filled the row with the prescription parser (and kept it). */
  generic?: string
  /** Doses per time of day: [morning, noon, night] or [morning, noon, evening, night]. */
  schedule?: number[]
  timing?: 'before_food' | 'after_food'
  asNeeded?: boolean
}

export interface Prescription {
  id: string
  medications: Medication[]
  recommendedTests: string[]
  notes: string | null
  createdAt: string
}

export interface SideEffectText {
  common: string[]
  serious: string[]
  advice: string
}

/** Patient-friendly notes on one prescribed medicine, in both languages. */
export interface SideEffect {
  drug: string
  /** `reviewed`: the built-in list; `ai`: written by Gemini and labelled as such. */
  source?: 'reviewed' | 'ai'
  en: SideEffectText
  bn: SideEffectText
}

export interface AiSummary {
  id: string
  summary: string
  interactionAlerts: string[]
  allergyAlerts: string[]
  /** Absent on summaries generated before side effects existed. */
  sideEffects?: SideEffect[]
  model: string
  generatedAt: string
}

export interface RecordAuthor {
  fullName: string
  specialization: string | null
}

export interface MedicalRecordSummary {
  id: string
  diagnosis: string | null
  content: string
  symptoms: string[]
  followUpDate: string | null
  createdAt: string
  doctor: RecordAuthor | null
  prescriptions: Prescription[]
}

export interface MedicalRecordDetail extends MedicalRecordSummary {
  aiSummaries: AiSummary[]
}

export interface LabReport {
  id: string
  testName: string
  fileUrl: string
  lab: string
  isVerified: boolean
  uploadedAt: string
}

export type AuditAction = 'view' | 'create' | 'update' | 'grant' | 'revoke' | 'login' | 'emergency'

export interface AuditEntry {
  id: string
  action: AuditAction
  by: string
  role: 'patient' | 'doctor' | 'lab' | 'admin'
  resource: string | null
  at: string
  /** Set on the entry that opened emergency access (break-glass or via a nominee). */
  emergency?: EmergencyInfo | null
}

export interface EmergencyInfo {
  sessionId: string
  kind: 'emergency' | 'nominee'
  reason: string | null
  /** When the patient reported it as not right. */
  flaggedAt: string | null
}

/** Someone the patient trusts to pass an emergency code to a doctor. */
export interface Nominee {
  id: string
  name: string
  relation: string
  phone: string
  verifiedAt: string | null
  createdAt: string
}

export type NotificationType =
  | 'lab_report'
  | 'follow_up'
  | 'consent_request'
  | 'access_granted'
  | 'new_record'
  | 'emergency_access'

export interface PatientNotification {
  id: string
  type: NotificationType
  /** English fallback text, used when `params` is empty (older notifications). */
  title: string
  body: string
  params: Record<string, string>
  readAt: string | null
  createdAt: string
}

export interface NotificationInbox {
  notifications: PatientNotification[]
  unreadCount: number
}

export interface ConsentDoctor {
  fullName: string
  specialization: string | null
  bmdcNumber: string
}

export interface PendingRequest {
  requestId: string
  doctor: ConsentDoctor
  reason: string | null
  /** 'nominee': an emergency code sent to the patient's nominees. */
  sentTo?: 'patient' | 'nominee'
  requestedAt: string
  expiresAt: string
}

export interface ActiveSession {
  sessionId: string
  doctor: ConsentDoctor
  grantedAt: string
  expiresAt: string
  kind?: 'consent' | 'nominee' | 'emergency'
  reason?: string | null
}

export interface ConsentActivity {
  pendingRequests: PendingRequest[]
  activeSessions: ActiveSession[]
}

export interface ProfileUpdate {
  fullName?: string
  dateOfBirth?: string
  gender?: 'male' | 'female' | 'other'
  bloodGroup?: string
  allergies?: string[]
  chronicDiseases?: string[]
}

/** One turn of a Health Assistant chat (`model` is the assistant). */
export interface ChatTurn {
  role: 'user' | 'model'
  text: string
  /** The server's signature on its own answer; sent back with it as history. */
  sig?: string
}

/** One of the patient's own visits or lab reports, shared with the assistant to explain. */
export interface ChatAttachment {
  kind: 'record' | 'labReport'
  id: string
  title: string
}

/** POST /assistant/chat */
export interface ChatReply {
  reply: string
  sig: string
  /** The question may describe an emergency: show the 999 call-out first. */
  emergency: boolean
  /** The answer mentions doses or stopping a medicine: add an "ask your doctor" reminder. */
  medicineCaution: boolean
  model: string
  attachment: ChatAttachment | null
}
