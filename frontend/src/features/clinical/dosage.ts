import type { Language } from '@/i18n'
import { formatNumber } from '@/lib/format'

/**
 * Prescription shorthand in plain words for patients: "BD" is "twice a day", "1+0+1" is
 * "morning and night". Pure, so it is easy to test. Anything it does not fully
 * understand returns null, and the caller shows the doctor's text unchanged.
 */

type Words = Record<Language, string>

const timesADay = (n: number): Words => ({
  en: n === 1 ? 'once a day' : n === 2 ? 'twice a day' : `${n} times a day`,
  bn: `দিনে ${formatNumber(n, 'bn')} বার`,
})

/** Single codes, written upper-case without dots ("b.d." and "Bd" both become "BD"). */
const CODES: Record<string, Words> = {
  OD: timesADay(1),
  QD: timesADay(1),
  DAILY: timesADay(1),
  BD: timesADay(2),
  BID: timesADay(2),
  TDS: timesADay(3),
  TID: timesADay(3),
  QID: timesADay(4),
  QDS: timesADay(4),
  HS: { en: 'at bedtime', bn: 'ঘুমানোর আগে' },
  PRN: { en: 'when needed', bn: 'প্রয়োজনে' },
  SOS: { en: 'when needed', bn: 'প্রয়োজনে' },
  STAT: { en: 'once, right away', bn: 'এখনই একবার' },
  WEEKLY: { en: 'once a week', bn: 'সপ্তাহে ১ বার' },
  AC: { en: 'before food', bn: 'খাবারের আগে' },
  PC: { en: 'after food', bn: 'খাবারের পরে' },
  MANE: { en: 'in the morning', bn: 'সকালে' },
  NOCTE: { en: 'at night', bn: 'রাতে' },
}

type Slot = 'morning' | 'noon' | 'evening' | 'night'

/** In a list ("morning and night") and alone ("at night"); Bangla uses the locative last. */
const SLOT_WORDS: Record<Slot, { en: string; enAlone: string; bn: string; bnAt: string }> = {
  morning: { en: 'morning', enAlone: 'in the morning', bn: 'সকাল', bnAt: 'সকালে' },
  noon: { en: 'noon', enAlone: 'at noon', bn: 'দুপুর', bnAt: 'দুপুরে' },
  evening: { en: 'evening', enAlone: 'in the evening', bn: 'সন্ধ্যা', bnAt: 'সন্ধ্যায়' },
  night: { en: 'night', enAlone: 'at night', bn: 'রাত', bnAt: 'রাতে' },
}

function slotsFor(count: number): Slot[] | null {
  if (count === 2) return ['morning', 'night']
  if (count === 3) return ['morning', 'noon', 'night']
  if (count === 4) return ['morning', 'noon', 'evening', 'night']
  return null
}

function parseAmount(part: string): number | null {
  if (part === '½') return 0.5
  const n = Number(part.replace('½', '.5'))
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** "morning and night" / "সকাল ও রাতে"; one slot alone reads "at night" / "রাতে". */
function slotList(slots: Slot[], lang: Language): string {
  const last = slots[slots.length - 1]
  if (slots.length === 1) return lang === 'bn' ? SLOT_WORDS[last].bnAt : SLOT_WORDS[last].enAlone
  const head = slots.slice(0, -1).map((s) => SLOT_WORDS[s][lang]).join(', ')
  return lang === 'bn' ? `${head} ও ${SLOT_WORDS[last].bnAt}` : `${head} and ${SLOT_WORDS[last].en}`
}

/** "1+0+1" style: doses at morning, (noon,) (evening,) night. */
function describeSchedule(code: string, lang: Language): string | null {
  if (!/^[\d½.]+(\+[\d½.]+){1,3}$/.test(code)) return null
  const amounts = code.split('+').map(parseAmount)
  if (amounts.some((a) => a === null)) return null
  const slots = slotsFor(amounts.length)
  if (!slots) return null
  const taken = slots.flatMap((slot, i) => ((amounts[i] as number) > 0 ? [{ slot, amount: amounts[i] as number }] : []))
  if (taken.length === 0) return null

  // Plain "1 each time": "3 times a day" when every slot is used, else the times of day.
  if (taken.every((x) => x.amount === 1)) {
    if (taken.length === slots.length && slots.length >= 3) return timesADay(taken.length)[lang]
    return slotList(taken.map((x) => x.slot), lang)
  }
  // Other amounts matter, so say how many at each time: "morning 2, night 2".
  const amount = (n: number) => (n === 0.5 ? '½' : Number.isInteger(n) ? formatNumber(n, lang) : String(n).replace('.5', '½'))
  return taken.map((x) => `${SLOT_WORDS[x.slot][lang]} ${amount(x.amount)}`).join(', ')
}

/** "Q8H" / "every 8 hours". */
function describeInterval(code: string, lang: Language): string | null {
  const match = /^Q(\d{1,2})H$/.exec(code)
  if (!match) return null
  const hours = Number(match[1])
  if (hours < 1 || hours > 72) return null
  return lang === 'bn' ? `প্রতি ${formatNumber(hours, 'bn')} ঘণ্টা পর পর` : `every ${hours} hours`
}

function describeToken(token: string, lang: Language): string | null {
  const code = token.toUpperCase().replace(/\./g, '')
  return CODES[code]?.[lang] ?? describeSchedule(code, lang) ?? describeInterval(code, lang)
}

/**
 * How often to take a medicine, in plain words, or null when the text is not shorthand
 * this knows (then show it as the doctor wrote it). Combined codes such as
 * "1+0+1 pc" become "morning and night, after food".
 */
export function plainFrequency(raw: string | null | undefined, lang: Language): string | null {
  if (typeof raw !== 'string') return null
  const tokens = raw.trim().split(/[\s,;/]+/).filter(Boolean)
  if (tokens.length === 0 || tokens.length > 4) return null
  const words: string[] = []
  for (const token of tokens) {
    const said = describeToken(token, lang)
    if (!said) return null
    words.push(said)
  }
  return words.join(', ')
}
