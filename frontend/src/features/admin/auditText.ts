import type { TFunction } from 'i18next'
import type { AdminMessages } from '@/i18n/locales/areas/admin'
import type { AuditRow } from './types'

type EventKey = keyof AdminMessages['audit']['events']

/** (action, resource prefix) pairs the backend writes, as readable events. */
const EVENTS: Record<string, EventKey> = {
  'view:patient_records': 'viewedRecords',
  'view:patient_profile': 'viewedProfile',
  'view:lab_reports': 'viewedLabList',
  'view:lab_report_file': 'openedReport',
  'view:patient_search': 'searchedPatient',
  'create:medical_record': 'addedRecord',
  'create:prescription': 'addedPrescription',
  'create:ai_summary': 'generatedSummary',
  'view:ai_overview': 'viewedAiOverview',
  'view:chart_question': 'askedChart',
  'view:ai_assistant': 'sharedWithAssistant',
  'create:lab_report': 'uploadedReport',
  'create:consent_request': 'requestedAccess',
  'grant:session': 'accessGranted',
  'revoke:session': 'accessRevoked',
  'revoke:consent_request': 'requestDenied',
  'update:doctor_approved': 'doctorApproved',
  'emergency:face_search': 'faceSearched',
  'update:face_enrolled': 'faceOn',
  'update:face_removed': 'faceOff',
  'update:doctor_rejected': 'doctorRejected',
  'update:lab_approved': 'labApproved',
  'update:lab_rejected': 'labRejected',
  'update:user_suspended': 'userSuspended',
  'update:user_reactivated': 'userReactivated',
  'update:phone_verified': 'phoneVerified',
  'update:nid_added': 'nidAdded',
  'emergency:break_glass': 'brokeGlass',
  'emergency:nominee_request': 'askedNominees',
  'update:emergency_reviewed': 'emergencyReviewed',
  'update:doctor_emergency_dept': 'emergencyDept',
  'update:emergency_flagged': 'emergencyFlagged',
  'update:nominee_added': 'nomineeAdded',
  'update:nominee_verified': 'nomineeVerified',
  'update:nominee_removed': 'nomineeRemoved',
}

/** How the admin recognises who acted: the email, or the phone for a phone-only patient. */
export function actorContact(actor: AuditRow['actor']): string {
  return actor.email ?? actor.phone
}

/** Who an admin action was done to, as "→ Dr. Ritu Barua"; null when it names no one. */
export function auditTarget(row: Pick<AuditRow, 'targetName'>): string | null {
  return row.targetName ? `→ ${row.targetName}` : null
}

export interface AuditDescription {
  text: string
  /** The admin's reason for a rejection (stored as "…_rejected:<id> (reason)"). */
  reason: string | null
  /** Who the action was done to, e.g. "→ Dr. Ritu Barua". */
  target: string | null
}

/**
 * A readable sentence for an audit entry, with the rejection reason and the account
 * acted on where there is one. Unknown entries say "Other activity" rather than
 * leaking raw resource strings.
 */
export function describeAudit(row: AuditRow, t: TFunction): AuditDescription {
  if (row.action === 'login') return { text: t('admin.audit.events.signedIn'), reason: null, target: null }
  const prefix = row.resource?.split(':')[0] ?? ''
  const event = EVENTS[`${row.action}:${prefix}`] ?? 'other'
  const reason = event === 'doctorRejected' || event === 'labRejected' ? (row.resource?.match(/\((.+)\)$/)?.[1] ?? null) : null
  return { text: t(`admin.audit.events.${event}`), reason, target: auditTarget(row) }
}
