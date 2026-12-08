import { z } from 'zod'

/**
 * v2 command bar: the user says (or types) what they want in their own words, in Bangla
 * or English, and Gemini picks ONE action from this catalogue. The catalogue is for the
 * model, not the user: nobody has to learn commands. The server, not the model, turns the
 * action into a page address, so the model can never send anyone to an arbitrary place,
 * and no action changes data: sensitive steps (consent, emergency) still need a tap.
 */

export type CommandRole = 'patient' | 'doctor'

export const PATIENT_PAGES = {
  home: '/patient',
  records: '/patient/records',
  lab_reports: '/patient/lab-reports',
  assistant: '/patient/assistant',
  consent: '/patient/consent',
  notifications: '/patient/notifications',
  access_history: '/patient/audit',
  profile: '/patient/profile',
} as const

export const DOCTOR_PAGES = {
  home: '/doctor',
  find: '/doctor/find',
  my_patients: '/doctor/patients',
} as const

export const CHART_TABS = ['records', 'labs', 'visit'] as const

const PATIENT_GUIDE = `You are the command bar of HealthNexus BD, used by a PATIENT.
Actions:
- "open": open a page. "page" is one of:
  home (dashboard), records (prescriptions and visit records from doctors), lab_reports (test results),
  assistant (Health Assistant chat), consent (share records with a doctor, consent codes, active doctors),
  notifications, access_history (who opened my records), profile (personal details, allergies, emergency nominees, face ID).
- "ask_assistant": a question about health, a medicine, a symptom or the patient's own records
  ("what did the doctor give me last month", "can I take paracetamol with my medicine").
  Put the question, cleaned up but in the user's language, in "question".
- "clarify": the request is unclear; ask ONE short question in "reply".
- "none": nothing in the app can do it; say so briefly in "reply" and suggest what can be done.`

const DOCTOR_GUIDE = `You are the command bar of HealthNexus BD, used by a DOCTOR.
Actions:
- "open": open a page. "page" is one of: home, find (find a patient / emergency face search), my_patients (patients who gave consent).
- "find_patient": look a patient up by UHID (like BD-2026-01234) or phone (01XXXXXXXXX). Put it, as said, in "patient".
- "open_chart": open a patient's chart. "patient" = the name, UHID or phone as said; "tab" = records | labs | visit.
- "ask_chart": a question about a patient's record ("does he have diabetes", "last HbA1c", "রোগীর এলার্জি আছে?").
  "patient" = who, if named; leave it empty when the doctor means the patient on screen. "question" = the question.
- "write_prescription": start a visit / prescription for "patient".
- "face_search": find an unconscious or unknown patient by their face.
- "clarify": unclear; ask ONE short question in "reply".
- "none": nothing in the app can do it; say so briefly in "reply".`

const COMMON_RULES = `Rules:
- The user may speak Bangla, English or a mix (Banglish), with speech-to-text mistakes. Understand the intent.
- Pick exactly ONE action. Never invent pages, tabs or actions outside the lists.
- Bangla digits are digits: "বিডি ২০২৬ ০১২৩৪" is BD-2026-01234.
- When "patient" is a person's name, also give "patient_latin": the same name in English letters.
- "reply": one short, friendly sentence in the user's language ({lang}) saying what you are doing, e.g. "রেকর্ড খুলছি।".
- Earlier turns may be included: use them to understand a follow-up answer.
- Never give medical advice yourself; health questions go to the assistant (patients) or the chart (doctors).
Answer with JSON only: {"action":"...","page":"","patient":"","patient_latin":"","tab":"","question":"","reply":"..."}`

export function commandSystemPrompt(role: CommandRole, lang: 'bn' | 'en'): string {
  const guide = role === 'patient' ? PATIENT_GUIDE : DOCTOR_GUIDE
  return `${guide}\n\n${COMMON_RULES.replace('{lang}', lang === 'bn' ? 'Bangla' : 'English')}`
}

/** What the model answered, read defensively: unknown fields are dropped, long ones cut. */
const text = (max: number) =>
  z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, max) : ''), z.string())

export const modelAnswerSchema = z.object({
  action: text(40),
  page: text(40),
  patient: text(80),
  patient_latin: text(80),
  tab: text(20),
  question: text(500),
  reply: text(300),
})
export type ModelAnswer = z.infer<typeof modelAnswerSchema>

/** The request from the command bar. */
export const commandSchema = z.object({
  text: z.string().trim().min(2, 'Say or type what you want').max(300),
  lang: z.enum(['bn', 'en']).default('en'),
  /** The patient chart on screen, if any, for "ask about this patient". */
  patientId: z.string().uuid().optional(),
  /** The last few turns, for follow-ups after a clarifying question. */
  history: z
    .array(z.object({ role: z.enum(['user', 'model']), text: z.string().max(300) }))
    .max(6)
    .default([]),
})
export type CommandInput = z.infer<typeof commandSchema>

const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯'
const toAsciiDigits = (s: string) => s.replace(/[০-৯]/g, (d) => String(BANGLA_DIGITS.indexOf(d)))

/** "বিডি ২০২৬ ০১২৩৪", "bd 2026 01234", "BD-2026-01234" → "BD-2026-01234"; else null. */
export function asUhid(raw: string): string | null {
  const s = toAsciiDigits(raw).toUpperCase().replace(/বিডি/g, 'BD')
  const m = s.match(/B\s*D[\s-]*(\d{4})[\s-]*(\d{5})/)
  return m ? `BD-${m[1]}-${m[2]}` : null
}

/** A Bangladeshi mobile number said with spaces, dashes, +88 or Bangla digits; else null. */
export function asPhone(raw: string): string | null {
  const digits = toAsciiDigits(raw).replace(/\D/g, '').replace(/^88(?=01)/, '')
  return /^01\d{9}$/.test(digits) ? digits : null
}

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w.length > 0)

/** Every word the user said starts a word of the name ("karim" ⊂ "Abdul Karim Mia"). */
export function nameMatches(name: string, said: string): boolean {
  const target = words(name)
  const query = words(said).filter((w) => !['mr', 'mrs', 'md', 'patient', 'রোগী'].includes(w))
  return query.length > 0 && query.every((q) => target.some((t) => t.startsWith(q)))
}

// ---------------------------------------------------------------- when the AI is busy

/** Ordered: the first that matches wins ("who opened my records" is history, not records). */
const PATIENT_WORDS: Array<[keyof typeof PATIENT_PAGES, RegExp]> = [
  ['access_history', /কে\s*কে|কারা|who\b.*\b(saw|seen|view|open|look|access)|history|audit|অডিট|ইতিহাস/i],
  ['consent', /সম্মতি|পারমিশন|অনুমতি|শেয়ার|কোড|consent|share|permission|\bcode\b|access/i],
  ['lab_reports', /ল্যাব|রিপোর্ট|পরীক্ষা|টেস্ট|রক্ত|\blab|report|test|result/i],
  ['records', /প্রেসক্রিপশন|রেকর্ড|ভিজিট|prescription|record|visit/i],
  ['notifications', /নোটিফিকেশন|বার্তা|notification|alert|message/i],
  ['profile', /প্রোফাইল|ফেস|ফেইস|মুখ|নমিনি|এলার্জি|অ্যালার্জি|profile|face|nominee|allerg/i],
  ['assistant', /সহকারী|অ্যাসিস্ট্যান্ট|assistant|\bchat/i],
  ['home', /হোম|ড্যাশবোর্ড|home|dashboard/i],
]

const DOCTOR_WORDS: Array<[keyof typeof DOCTOR_PAGES, RegExp]> = [
  ['find', /ফেস|ফেইস|মুখ|অজ্ঞান|অচেতন|জরুরি|ইমার্জেন্সি|face|unconscious|unknown|emergency|খুঁজ|খোঁজ|find|search/i],
  ['my_patients', /আমার\s*রোগী|রোগীদের|রোগীর\s*তালিকা|my\s*patients|patient\s*list/i],
  ['home', /হোম|ড্যাশবোর্ড|home|dashboard/i],
]

const QUESTION = /\?|？|কি\s|কী|কেন|কিভাবে|কীভাবে|খাওয়া যাবে|\b(what|why|how|can i|should i|is it)\b/i

/**
 * A plain best guess from familiar words, used only when Gemini is busy or slow, so the
 * bar still helps on a bad day. Null when nothing familiar was said.
 */
export function fallbackAnswer(role: CommandRole, said: string): ModelAnswer | null {
  const blank: ModelAnswer = { action: 'open', page: '', patient: '', patient_latin: '', tab: '', question: '', reply: '' }
  if (role === 'doctor') {
    const id = asUhid(said) ?? asPhone(said)
    if (id) return { ...blank, action: 'find_patient', patient: id }
    const page = DOCTOR_WORDS.find(([, re]) => re.test(said))?.[0]
    return page ? { ...blank, page } : null
  }
  const page = PATIENT_WORDS.find(([, re]) => re.test(said))?.[0]
  if (QUESTION.test(said) && (page === undefined || page === 'records' || page === 'lab_reports')) {
    return { ...blank, action: 'ask_assistant', question: said }
  }
  return page ? { ...blank, page } : null
}
