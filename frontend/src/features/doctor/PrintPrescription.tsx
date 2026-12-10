import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useLanguage } from '@/i18n/useLanguage'
import { formatDate, formatDay, formatNumber } from '@/lib/format'
import { useAuthStore } from '@/stores/auth'
import { ageFrom } from './helpers'
import type { ClinicalProfile } from './types'
import { isBlankMedication, type VisitValues } from './visitForm'

/**
 * Only this sheet prints: it is placed straight under <body>, and while printing every other
 * child of <body> (the app, toasts, dialogs) is hidden. On screen the sheet is never shown.
 */
const PRINT_CSS = `
.rx-print { display: none; }
@media print {
  body > :not(.rx-print) { display: none !important; }
  .rx-print { display: block; color: #000; font: 12pt/1.45 system-ui, sans-serif; }
  @page { margin: 16mm; }
}
`

interface PrintPrescriptionProps {
  profile: ClinicalProfile
  /** The visit exactly as saved. */
  visit: VisitValues
  /** When the record was saved (from the server). */
  savedAt: string
}

/** A plain printable prescription from the saved visit: nothing on it that was not recorded. */
export function PrintPrescription({ profile, visit, savedAt }: PrintPrescriptionProps) {
  const { t } = useTranslation()
  const lang = useLanguage()
  const doctor = useAuthStore((s) => s.user?.doctor)
  const age = ageFrom(profile.dateOfBirth)
  const sex =
    profile.gender === 'male' || profile.gender === 'female' || profile.gender === 'other' ? t(`clinical.${profile.gender}`) : null
  const ageSex = [age !== null ? t('doctor.chart.age', { age: formatNumber(age, lang) }) : null, sex].filter(Boolean).join(' / ')
  const meds = visit.medications.filter((m) => !isBlankMedication(m))
  const advice = visit.notes.trim()

  return createPortal(
    <div className="rx-print" aria-hidden>
      <style>{PRINT_CSS}</style>
      <header style={{ borderBottom: '2px solid #000', paddingBottom: '8pt', marginBottom: '12pt' }}>
        {doctor && (
          <>
            <p style={{ fontSize: '15pt', fontWeight: 700 }}>{doctor.fullName}</p>
            {doctor.specialization && <p>{doctor.specialization}</p>}
            <p>{t('doctor.visit.printBmdc', { number: doctor.bmdcNumber })}</p>
          </>
        )}
        <p style={{ marginTop: '4pt' }}>{t('doctor.visit.printDate', { date: formatDate(savedAt, lang) })}</p>
      </header>

      <table style={{ width: '100%', marginBottom: '12pt', borderCollapse: 'collapse' }}>
        <tbody>
          <tr>
            <th style={cellHead}>{t('doctor.visit.printPatient')}</th>
            <td style={cell}>{profile.fullName}</td>
            <th style={cellHead}>{t('doctor.visit.printUhid')}</th>
            <td style={cell}>{profile.uhid}</td>
          </tr>
          {ageSex && (
            <tr>
              <th style={cellHead}>{t('doctor.visit.printAgeSex')}</th>
              <td style={cell} colSpan={3}>
                {ageSex}
              </td>
            </tr>
          )}
          <tr>
            <th style={cellHead}>{t('doctor.visit.printDiagnosis')}</th>
            <td style={cell} colSpan={3}>
              {visit.diagnosis.trim()}
            </td>
          </tr>
        </tbody>
      </table>

      <p style={{ fontSize: '20pt', fontWeight: 700, fontFamily: 'serif' }}>℞</p>
      {meds.length > 0 && (
        <section style={{ marginBottom: '12pt' }}>
          <h2 style={heading}>{t('doctor.visit.printMedicines')}</h2>
          <ol style={{ paddingLeft: '18pt' }}>
            {meds.map((m, i) => (
              <li key={i} style={{ marginBottom: '4pt' }}>
                <strong>{m.name.trim()}</strong> {m.dose.trim()}
                <br />
                {[m.frequency.trim(), m.duration.trim()].filter(Boolean).join(' · ')}
              </li>
            ))}
          </ol>
        </section>
      )}
      {visit.recommendedTests.length > 0 && (
        <section style={{ marginBottom: '12pt' }}>
          <h2 style={heading}>{t('doctor.visit.printTests')}</h2>
          <p>{visit.recommendedTests.join(', ')}</p>
        </section>
      )}
      {advice && (
        <section style={{ marginBottom: '12pt' }}>
          <h2 style={heading}>{t('doctor.visit.printAdvice')}</h2>
          <p style={{ whiteSpace: 'pre-line' }}>{advice}</p>
        </section>
      )}
      {visit.followUpDate && <p style={{ fontWeight: 600 }}>{t('doctor.visit.printFollowUp', { date: formatDay(visit.followUpDate, lang) })}</p>}

      <p style={{ marginTop: '24pt', borderTop: '1px solid #999', paddingTop: '4pt', fontSize: '9pt' }}>{t('doctor.visit.printFooter')}</p>
    </div>,
    document.body,
  )
}

const cell = { border: '1px solid #999', padding: '4pt 6pt', textAlign: 'left' as const }
const cellHead = { ...cell, fontWeight: 600, width: '18%', background: '#f3f3f3' }
const heading = { fontSize: '12pt', fontWeight: 700, marginBottom: '4pt' }
