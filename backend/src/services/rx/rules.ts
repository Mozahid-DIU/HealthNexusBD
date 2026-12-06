import type { ParsedMed, RxCandidate, RxForm, RxTiming } from './types.ts'

/**
 * Rule-based prescription-line parser: the last fallback when neither the HealthNexus-Med
 * model nor Gemini answers, and the "rules" baseline in the evaluation (docs/ML-RESULTS.md).
 *
 * Deterministic and fast. It knows the common Bangladeshi notations (1+0+1, BD/TDS/HS,
 * দিনে ২ বার, খাবারের পরে, ৫ দিন, চলবে) but not free-form sentences; the models handle those.
 */

const BN_DIGITS = '০১২৩৪৫৬৭৮৯'

/** Bangla digits to ASCII, '½' to '0.5'. */
export function asciiDigits(text: string): string {
  return text.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d))).replace(/½/g, '0.5')
}

const FORM_PREFIXES: Array<[RegExp, RxForm]> = [
  [/^(tab|tabs|t)\b\.?/i, 'Tablet'], [/^ট্যাব\.?/, 'Tablet'],
  [/^(cap|caps|c)\b\.?/i, 'Capsule'], [/^ক্যাপ\.?/, 'Capsule'],
  [/^(syp|syr|syrup)\b\.?/i, 'Syrup'], [/^সিরাপ/, 'Syrup'],
  [/^(susp)\b\.?/i, 'Suspension'],
  [/^(inj)\b\.?/i, 'Injection'],
  [/^(e\/d|eye drops?|ped\.? drops?|drops?)\b\.?/i, 'Drops'],
  [/^(cream|crm)\b\.?/i, 'Cream'],
  [/^(oint|ointment)\b\.?/i, 'Ointment'],
  [/^gel\b/i, 'Gel'],
  [/^(inh|inhaler)\b\.?/i, 'Inhaler'],
  [/^(nasal spray|spray)\b/i, 'Spray'],
  [/^(sachet|sach)\b\.?/i, 'Sachet'],
  [/^(supp|suppo)\b\.?/i, 'Suppository'],
]

/** Frequency words → schedule shape (doses of 1). */
const FREQUENCIES: Array<[RegExp, number[]]> = [
  [/\b(qid|qds)\b|দিনে\s*৪\s*বার|দিনে\s*4\s*বার|\b6\s*(hourly|hrly)\b|৬\s*ঘণ্টা\s*পর\s*পর|\bevery\s*6\s*hours?\b|\b4\s*times\b/i, [1, 1, 1, 1]],
  [/\b(tds|tid|thrice)\b|দিনে\s*[৩3]\s*বার|\b8\s*(hourly|hrly)\b|৮\s*ঘণ্টা\s*পর\s*পর|\bevery\s*8\s*hours?\b|\b(3|three)\s*times\b/i, [1, 1, 1]],
  [/\b(bd|bid|twice)\b|দিনে\s*[২2]\s*বার|\b12\s*(hourly|hrly)\b|১২\s*ঘণ্টা\s*পর\s*পর|\bevery\s*12\s*hours?\b|\b(2|two)\s*times\b/i, [1, 0, 1]],
  [/\b(hs|at night|bedtime)\b|রাতে/i, [0, 0, 1]],
  [/\b(od|once daily|once a day|daily)\b|দিনে\s*[১1]\s*বার|সকালে/i, [1, 0, 0]],
]

const AFTER = /খাবার(ের)?\s*(পর|পরে)|ভরা\s*পেটে|\bafter\s*(meal|food|breakfast|lunch|dinner)s?\b|\bpc\b|\(a\/f\)|with\s*meal|নাস্তার\s*পর/i
const BEFORE = /খাবার(ের)?\s*(আগে|পূর্বে)|খাবারের\s*[০-৯\d]+\s*মিনিট\s*(আগে|পূর্বে)|খালি\s*পেটে|\bbefore\s*(meal|food|breakfast)s?\b|\bac\b|\(b\/f\)|নাস্তার\s*আগে/i
const ONGOING = /চলবে|\bcont(inue)?\b\.?|সারা\s*জীবন|আজীবন/i
const PRN = /প্রয়োজনে|\bsos\b|\bprn\b|\bif\s+\w+|হলে|\bwhen\s+\w+|লাগলে/i

function matchSchedule(seg: string): number[] | null {
  const plus = seg.match(/(\d+(?:\.\d+)?|1\/2)(?:\s*[+-]\s*(\d+(?:\.\d+)?|1\/2)){2,3}/)
  if (plus) {
    return plus[0].split(/\s*[+-]\s*/).map((x) => (x === '1/2' ? 0.5 : Number(x)))
  }
  for (const [re, shape] of FREQUENCIES) {
    if (re.test(seg)) {
      // "2 চামচ দিনে ৩ বার" / "2 puffs BD": the amount multiplies the shape.
      // (?!\p{L}) rather than \b: JavaScript's \b does not treat Bangla letters as word characters.
      const amount = seg.match(/(\d+(?:\.\d+)?)\s*(চামচ|tsf|tsp|puffs?|চাপ|drops?|ফোঁটা|tabs?|টা)(?!\p{L})/iu)
      const n = amount ? Number(amount[1]) : 1
      return shape.map((x) => x * n)
    }
  }
  return null
}

function matchDays(seg: string): number | null {
  const slash = seg.match(/\b(\d+)\s*\/\s*(7|52|12)\b/)
  if (slash) return Number(slash[1]) * ({ '7': 1, '52': 7, '12': 30 } as const)[slash[2] as '7' | '52' | '12']
  const unit = seg.match(/(\d+)\s*(দিন|days?|d\b|সপ্তাহ|weeks?|wks?|মাস|months?)/i)
  if (unit) {
    const n = Number(unit[1])
    const u = unit[2].toLowerCase()
    if (/সপ্তাহ|week|wk/.test(u)) return n * 7
    if (/মাস|month/.test(u)) return n * 30
    return n
  }
  if (/এক\s*মাস|one\s*month/i.test(seg)) return 30
  return null
}

function matchTiming(seg: string): RxTiming | null {
  if (BEFORE.test(seg)) return 'before_food'
  if (AFTER.test(seg)) return 'after_food'
  return null
}

function matchForm(seg: string): RxForm | null {
  const s = seg.trim()
  for (const [re, form] of FORM_PREFIXES) if (re.test(s)) return form
  return null
}

/** Strength written after the brand: "500mg", "1 gm", or a bare number matched to the candidate's strengths. */
function matchStrength(afterBrand: string, candidate: RxCandidate | null): string | null {
  const withUnit = afterBrand.match(/^\s*[-–(]?\s*(\d+(?:\.\d+)?)\s*(mg|mcg|gm|g|iu|ml|%)\b/i)
  if (withUnit) return `${withUnit[1]} ${withUnit[2].toLowerCase()}`
  const bare = afterBrand.match(/^\s*[-–(]?\s*(\d+(?:\.\d+)?)(?![\d.]*\s*[+-]\s*\d)/)
  if (!bare) return null
  const unit = candidate?.strengths
    .map((s) => s.match(new RegExp(`^${bare[1].replace('.', '\\.')}\\s*(mg|mcg|gm|g|iu)$`, 'i')))
    .find(Boolean)
  return unit ? `${bare[1]} ${unit[1].toLowerCase()}` : null
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

interface Mention {
  start: number
  end: number
  candidate: RxCandidate | null
  text: string
}

/** Where each candidate brand appears in the line, left to right, without overlaps. */
function findMentions(line: string, candidates: RxCandidate[]): Mention[] {
  const found: Mention[] = []
  for (const c of candidates) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRe(c.name).replace(/[\s-]+/g, '[\\s-]*')})(?=$|[^\\p{L}])`, 'iu')
    const m = re.exec(line)
    if (m) {
      const start = m.index + m[1].length
      found.push({ start, end: start + m[2].length, candidate: c, text: m[2] })
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end)
  return found.filter((m, i) => i === 0 || m.start >= found[i - 1].end)
}

function parseSegment(prefix: string, mention: Mention | null, rest: string): ParsedMed {
  const seg = asciiDigits(rest)
  const brand = mention?.candidate?.name ?? (mention?.text || prefix.trim())
  return {
    brand,
    generic: mention?.candidate?.generics[0] ?? null,
    strength: matchStrength(seg, mention?.candidate ?? null),
    form: matchForm(prefix),
    schedule: matchSchedule(seg),
    timing: matchTiming(rest),
    days: ONGOING.test(rest) ? null : matchDays(seg),
    ongoing: ONGOING.test(rest),
    prn: PRN.test(rest),
    note: null,
  }
}

/** Parse one prescription line using the retrieval candidates. Never throws. */
export function parseWithRules(line: string, candidates: RxCandidate[]): ParsedMed[] {
  const text = line.trim()
  if (!text) return []
  const mentions = findMentions(text, candidates)
  if (mentions.length === 0) {
    // No known brand: treat the first word after any form prefix as the brand.
    const form = matchForm(text)
    const body = text.replace(/^\s*(tab|cap|syp|syr|susp|inj|t|c)\b\.?\s*/i, '')
    const name = body.match(/^[\p{L}][\p{L}\p{N}-]*/u)?.[0] ?? body.split(/\s+/)[0]
    return [{ ...parseSegment(text.slice(0, text.length - body.length), null, body.slice(name.length)), brand: name, form }]
  }
  return mentions.map((m, i) => {
    const prevEnd = i === 0 ? 0 : mentions[i - 1].end
    const prefixStart = Math.max(prevEnd, text.lastIndexOf(' ', Math.max(0, m.start - 2)) + 1)
    const prefix = i === 0 ? text.slice(0, m.start) : text.slice(prefixStart, m.start)
    const end = i + 1 < mentions.length ? mentions[i + 1].start : text.length
    return parseSegment(prefix, m, text.slice(m.end, end))
  })
}
