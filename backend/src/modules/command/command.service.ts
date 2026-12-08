import { geminiJson, isGeminiConfigured, failureReason } from '../../services/gemini.ts'
import { AppError } from '../../utils/AppError.ts'
import { logger } from '../../utils/logger.ts'
import { listMyPatients } from '../doctor/doctor.service.ts'
import {
  CHART_TABS,
  DOCTOR_PAGES,
  PATIENT_PAGES,
  asPhone,
  asUhid,
  commandSystemPrompt,
  fallbackAnswer,
  modelAnswerSchema,
  nameMatches,
  type CommandInput,
  type CommandRole,
  type ModelAnswer,
} from './command.catalog.ts'

export interface ChoiceOption {
  label: string
  detail: string
  to: string
}

/** What the command bar does next. Every address comes from the server's own lists. */
export type CommandResult =
  | { kind: 'go'; to: string; reply: string; question?: string }
  | { kind: 'choose'; reply: string; options: ChoiceOption[]; question?: string }
  | { kind: 'say'; reply: string }

type Lang = 'bn' | 'en'

const SAY = {
  unclear: { bn: 'ঠিক বুঝতে পারিনি। আরেকটু অন্যভাবে বলবেন?', en: "Sorry, I didn't catch that. Could you say it another way?" },
  whichPatient: { bn: 'কোন রোগীর কথা বলছেন? নাম বা UHID বলুন।', en: 'Which patient? Say their name or UHID.' },
  noSuchPatient: {
    bn: (who: string) => `আপনার সম্মতি পাওয়া রোগীদের মধ্যে "${who}" নেই। UHID বা ফোন নম্বর দিয়ে খুঁজুন।`,
    en: (who: string) => `No patient called "${who}" has given you consent. Search by UHID or phone instead.`,
  },
  several: { bn: 'কয়েকজন মিলেছে। কোনজন?', en: 'A few patients match. Which one?' },
  needsConsent: {
    bn: 'রোগী খুঁজছি। চার্ট দেখতে আগে সম্মতি লাগবে।',
    en: 'Finding the patient. You will need their consent to open the chart.',
  },
  finding: { bn: 'রোগী খুঁজছি।', en: 'Finding the patient.' },
} as const

const say = (reply: string): CommandResult => ({ kind: 'say', reply })
const replyOr = (answer: ModelAnswer, fallback: string) => answer.reply || fallback

/** A person is waiting with the sheet open: past this, the familiar-words guess answers. */
export const COMMAND_DEADLINE_MS = 9_000

/** Ask Gemini what the user meant; if it is busy or slow, fall back to familiar words. Logs never carry what they said. */
async function understand(role: CommandRole, input: CommandInput): Promise<ModelAnswer> {
  const unavailable = () => AppError.unavailable('The command bar is busy. Please try again, or use the menu.', 'AI_UNAVAILABLE')
  const fallback = () => {
    const guess = fallbackAnswer(role, input.text)
    if (!guess) throw unavailable()
    return guess
  }
  if (!isGeminiConfigured()) return fallback()

  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Gemini: no answer within ${COMMAND_DEADLINE_MS} ms`)), COMMAND_DEADLINE_MS)
  })
  try {
    const { answer } = await Promise.race([
      geminiJson({
        system: commandSystemPrompt(role, input.lang),
        contents: [...input.history, { role: 'user', text: input.text }],
        temperature: 0,
      }),
      deadline,
    ])
    return modelAnswerSchema.parse(answer)
  } catch (err) {
    logger.warn({ reason: failureReason(err) }, 'Command bar: Gemini did not answer; using familiar words')
    return fallback()
  } finally {
    clearTimeout(timer)
  }
}

// ---------------------------------------------------------------- patient

export function patientResult(answer: ModelAnswer, input: CommandInput): CommandResult {
  const lang: Lang = input.lang
  switch (answer.action) {
    case 'open': {
      const to = PATIENT_PAGES[answer.page as keyof typeof PATIENT_PAGES]
      return to ? { kind: 'go', to, reply: replyOr(answer, '') } : say(SAY.unclear[lang])
    }
    case 'ask_assistant':
      return { kind: 'go', to: PATIENT_PAGES.assistant, reply: replyOr(answer, ''), question: answer.question || input.text }
    case 'clarify':
    case 'none':
      return say(replyOr(answer, SAY.unclear[lang]))
    default:
      return say(SAY.unclear[lang])
  }
}

// ---------------------------------------------------------------- doctor

type MyPatient = Awaited<ReturnType<typeof listMyPatients>>[number]

const chartOf = (p: MyPatient) => `/doctor/patients/${p.id}`
const findPage = (q: string) => `${DOCTOR_PAGES.find}?q=${encodeURIComponent(q)}`

type Resolved = { kind: 'one'; patient: MyPatient } | { kind: 'result'; result: CommandResult }

/**
 * Who the doctor means, among the patients who gave them consent (names are matched only
 * there, never across all patients). A UHID or phone without consent goes to Find patient.
 */
async function resolvePatient(userId: string, answer: ModelAnswer, input: CommandInput, to: (p: MyPatient) => string): Promise<Resolved> {
  const lang: Lang = input.lang
  const mine = await listMyPatients(userId)
  const said = answer.patient

  if (!said) {
    const onScreen = input.patientId ? mine.find((p) => p.id === input.patientId) : undefined
    if (onScreen) return { kind: 'one', patient: onScreen }
    if (mine.length === 1) return { kind: 'one', patient: mine[0]! }
    return { kind: 'result', result: say(SAY.whichPatient[lang]) }
  }

  const uhid = asUhid(said)
  if (uhid) {
    const match = mine.find((p) => p.uhid === uhid)
    return match
      ? { kind: 'one', patient: match }
      : { kind: 'result', result: { kind: 'go', to: findPage(uhid), reply: SAY.needsConsent[lang] } }
  }
  const phone = asPhone(said)
  if (phone) return { kind: 'result', result: { kind: 'go', to: findPage(phone), reply: SAY.needsConsent[lang] } }

  const matches = mine.filter((p) => nameMatches(p.fullName, said) || (answer.patient_latin !== '' && nameMatches(p.fullName, answer.patient_latin)))
  if (matches.length === 1) return { kind: 'one', patient: matches[0]! }
  if (matches.length === 0) return { kind: 'result', result: say(SAY.noSuchPatient[lang](said)) }
  return {
    kind: 'result',
    result: {
      kind: 'choose',
      reply: SAY.several[lang],
      options: matches.slice(0, 5).map((p) => ({ label: p.fullName, detail: p.uhid, to: to(p) })),
    },
  }
}

export async function doctorResult(userId: string, answer: ModelAnswer, input: CommandInput): Promise<CommandResult> {
  const lang: Lang = input.lang
  switch (answer.action) {
    case 'open': {
      const to = DOCTOR_PAGES[answer.page as keyof typeof DOCTOR_PAGES]
      return to ? { kind: 'go', to, reply: replyOr(answer, '') } : say(SAY.unclear[lang])
    }
    case 'face_search':
      return { kind: 'go', to: DOCTOR_PAGES.find, reply: replyOr(answer, '') }
    case 'find_patient': {
      const id = asUhid(answer.patient) ?? asPhone(answer.patient) ?? asUhid(input.text) ?? asPhone(input.text)
      if (id) return { kind: 'go', to: findPage(id), reply: SAY.finding[lang] }
      // A name: only the doctor's own consented patients can be found that way.
      break
    }
    case 'clarify':
    case 'none':
      return say(replyOr(answer, SAY.unclear[lang]))
  }

  const tab = (CHART_TABS as readonly string[]).includes(answer.tab) ? answer.tab : 'records'
  const target: Record<string, ((p: MyPatient) => string) | undefined> = {
    find_patient: chartOf,
    open_chart: (p) => (tab === 'records' ? chartOf(p) : `${chartOf(p)}?tab=${tab}`),
    write_prescription: (p) => `${chartOf(p)}?tab=visit`,
    ask_chart: (p) => `${chartOf(p)}/ask`,
  }
  const to = target[answer.action]
  if (!to) return say(SAY.unclear[lang])

  const resolved = await resolvePatient(userId, answer, input, to)
  const question = answer.action === 'ask_chart' ? answer.question || input.text : undefined
  if (resolved.kind === 'result') {
    return resolved.result.kind === 'choose' && question ? { ...resolved.result, question } : resolved.result
  }
  return { kind: 'go', to: to(resolved.patient), reply: replyOr(answer, ''), ...(question ? { question } : {}) }
}

export async function runCommand(userId: string, role: CommandRole, input: CommandInput): Promise<CommandResult> {
  const answer = await understand(role, input)
  return role === 'patient' ? patientResult(answer, input) : doctorResult(userId, answer, input)
}
