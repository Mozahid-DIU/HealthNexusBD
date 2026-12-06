import { prisma } from '../../../config/prisma.ts'
import { safeDecrypt } from '../../../utils/crypto.ts'
import { deidentifyNote } from '../../../services/ai.ts'
import { reportText } from '../../assistant/assistant.context.ts'

/**
 * "Ask the chart", step 1: the patient's record as searchable pieces ("chunks").
 *
 * Every chunk is DE-IDENTIFIED (the patient's name, UHID, NID, phone and email removed) and
 * is rebuilt from the encrypted source each time a doctor asks: no chunk text is ever stored.
 */

export type ChunkKind = 'profile' | 'visit' | 'prescription' | 'lab'

export interface Chunk {
  /** Stable key: kind, source id and piece number. */
  key: string
  kind: ChunkKind
  sourceId: string
  chunkNo: number
  /** The visit a prescription belongs to (so the chart can open it); the visit itself for a visit. */
  recordId: string | null
  date: Date
  /** Shown on the citation: a diagnosis, "Prescription" or a test name. */
  title: string
  /** De-identified text the search and the AI read. */
  text: string
}

/** Long notes and reports are cut into pieces of about this many characters. */
export const CHUNK_CHARS = 1200
/** A patient's newest visits and reports are searched; older ones beyond this are not. */
const MAX_VISITS = 60
const MAX_LAB_REPORTS = 30
/** However long the notes, a question never searches (or embeds) more pieces than this. */
export const MAX_CHUNKS = 300
/** Report PDFs read at once (each is parsed on the server's CPU). */
const PDF_CONCURRENCY = 4

/** Calendar date in Bangladesh, as the doctor and the chart see it (UTC would be a day behind before 06:00). */
export const day = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(date)

const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : []

/** Split long text on paragraph, then sentence, boundaries; never mid-word if avoidable. */
export function splitText(text: string, size = CHUNK_CHARS): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim()
  if (clean.length <= size) return clean ? [clean] : []
  const parts: string[] = []
  let rest = clean
  while (rest.length > size) {
    const window = rest.slice(0, size)
    const cut = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('. '), window.lastIndexOf('। '), window.lastIndexOf(' '))
    const at = cut > size / 2 ? cut + 1 : size
    parts.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest) parts.push(rest)
  return parts
}

/** "Napa (Paracetamol), 500 mg, 1+1+1 pc, 5 days" from one saved medication. */
export function medicineText(m: unknown): string | null {
  if (!m || typeof m !== 'object') return null
  const { name, generic, dose, frequency, duration } = m as Record<string, unknown>
  if (typeof name !== 'string' || !name.trim()) return null
  const label = typeof generic === 'string' && generic.trim() ? `${name} (${generic})` : name
  return [label, dose, frequency, duration].filter((v) => typeof v === 'string' && v.trim()).join(', ')
}

function pieces(base: Omit<Chunk, 'key' | 'chunkNo' | 'text'>, header: string, body: string, scrub: (t: string) => string): Chunk[] {
  const bodies = splitText(scrub(body), CHUNK_CHARS - header.length)
  return (bodies.length ? bodies : ['']).map((piece, chunkNo) => ({
    ...base,
    key: `${base.kind}:${base.sourceId}:${chunkNo}`,
    chunkNo,
    text: [header, piece].filter(Boolean).join('\n'),
  }))
}

/** Every searchable chunk of one patient's record, newest first. */
export async function buildChunks(patientId: string): Promise<Chunk[]> {
  const [patient, records, reports] = await Promise.all([
    prisma.patient.findUniqueOrThrow({
      where: { id: patientId },
      select: { fullName: true, dateOfBirth: true, gender: true, bloodGroup: true, allergies: true, chronicDiseases: true, createdAt: true },
    }),
    prisma.medicalRecord.findMany({
      where: { patientId },
      orderBy: { createdAt: 'desc' },
      take: MAX_VISITS,
      include: {
        prescriptions: { orderBy: { createdAt: 'asc' } },
        doctor: { select: { specialization: true } },
      },
    }),
    prisma.labReport.findMany({
      where: { patientId },
      orderBy: { uploadedAt: 'desc' },
      take: MAX_LAB_REPORTS,
      include: { lab: { select: { centerName: true } } },
    }),
  ])
  const scrub = (text: string) => deidentifyNote(text, [patient.fullName])
  // The standing facts (allergies, long-term conditions) answer many questions on their own.
  const chunks: Chunk[] = [
    {
      key: `profile:${patientId}:0`,
      kind: 'profile',
      sourceId: patientId,
      chunkNo: 0,
      recordId: null,
      date: patient.createdAt,
      title: 'Profile',
      text: scrub(
        [
          `Patient profile. Born: ${patient.dateOfBirth ? day(patient.dateOfBirth).slice(0, 4) : 'unknown'}; sex: ${patient.gender ?? 'unknown'}; blood group: ${patient.bloodGroup ?? 'unknown'}.`,
          `Allergies: ${list(patient.allergies).join(', ') || 'none recorded'}.`,
          `Long-term conditions: ${list(patient.chronicDiseases).join(', ') || 'none recorded'}.`,
        ].join('\n'),
      ),
    },
  ]

  for (const r of records) {
    const title = r.diagnosis ?? 'Visit'
    const header = [
      `Visit on ${day(r.createdAt)}${r.doctor?.specialization ? ` (${r.doctor.specialization})` : ''}.`,
      `Diagnosis: ${r.diagnosis ?? 'not recorded'}.`,
      `Symptoms: ${list(r.symptoms).join(', ') || 'none recorded'}.`,
      ...(r.followUpDate ? [`Follow-up: ${day(r.followUpDate)}.`] : []),
    ].join(' ')
    const decrypted = safeDecrypt(r.contentEncrypted)
    // An unreadable note is left out rather than searched as "[unable to decrypt]".
    const note = decrypted === '[unable to decrypt]' ? '' : decrypted
    chunks.push(
      ...pieces({ kind: 'visit', sourceId: r.id, recordId: r.id, date: r.createdAt, title }, scrub(header), note ? `Doctor's note: ${note}` : '', scrub),
    )

    for (const p of r.prescriptions) {
      const medicines = (Array.isArray(p.medications) ? p.medications : []).map(medicineText).filter((m): m is string => m !== null)
      const tests = list(p.recommendedTests)
      const body = [
        `Medicines: ${medicines.join('; ') || 'none'}.`,
        ...(tests.length ? [`Tests ordered: ${tests.join(', ')}.`] : []),
        ...(p.notes ? [`Advice: ${p.notes}`] : []),
      ].join('\n')
      const header = `Prescription on ${day(p.createdAt)} for ${r.diagnosis ?? 'a visit'}.`
      chunks.push(...pieces({ kind: 'prescription', sourceId: p.id, recordId: r.id, date: p.createdAt, title }, scrub(header), body, scrub))
    }
  }

  // Report PDFs are read a few at a time (each is cached after its first read).
  const reportTexts: string[] = []
  for (let i = 0; i < reports.length; i += PDF_CONCURRENCY) {
    const batch = reports.slice(i, i + PDF_CONCURRENCY)
    reportTexts.push(...(await Promise.all(batch.map((r) => reportText(r.id, r.fileRefEncrypted, patient.fullName)))))
  }
  for (const [i, report] of reports.entries()) {
    const text = reportTexts[i]
    const header = `Lab report: ${report.testName}, ${day(report.uploadedAt)}${report.lab?.centerName ? `, ${report.lab.centerName}` : ''}.`
    chunks.push(
      ...pieces(
        { kind: 'lab', sourceId: report.id, recordId: report.recordId, date: report.uploadedAt, title: report.testName },
        scrub(header),
        text || '(No readable text: the report may be a scanned image.)',
        // reportText is already de-identified; scrubbing twice is harmless.
        scrub,
      ),
    )
  }

  // The profile first, then the newest pieces, up to the cap.
  const [profile, ...rest] = chunks
  return [profile, ...rest.sort((a, b) => b.date.getTime() - a.date.getTime())].slice(0, MAX_CHUNKS)
}
