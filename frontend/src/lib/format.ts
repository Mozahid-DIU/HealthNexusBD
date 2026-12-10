import type { Language } from '@/i18n'

/** All clinical times are shown in Bangladesh time, wherever the viewer is. */
export const TIME_ZONE = 'Asia/Dhaka'

const LOCALE: Record<Language, string> = { en: 'en-GB', bn: 'bn-BD' }

type DateInput = string | number | Date | null | undefined

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

interface DateOptions {
  /** For DB DATE columns (sent as midnight UTC): format the calendar day as stored. */
  dateOnly?: boolean
}

/** e.g. "11 Mar 2026" / "১১ মার্চ, ২০২৬". Empty string for missing/invalid input. */
export function formatDate(value: DateInput, lang: Language, opts: DateOptions = {}): string {
  const date = toDate(value)
  if (!date) return ''
  return new Intl.DateTimeFormat(LOCALE[lang], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: opts.dateOnly ? 'UTC' : TIME_ZONE,
  }).format(date)
}

/** The hour of the day in Bangladesh, 0-23. */
function dhakaHour(date: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: TIME_ZONE }).format(date))
}

/**
 * The part of the day as Bangladeshis say it before a 12-hour time ("রাত ১০:১৩"), fixed
 * here rather than left to the browser, whose Bangla locale data writes a Latin "AM/PM".
 */
function banglaDayPeriod(hour: number): string {
  if (hour >= 4 && hour < 6) return 'ভোর'
  if (hour >= 6 && hour < 12) return 'সকাল'
  if (hour >= 12 && hour < 15) return 'দুপুর'
  if (hour >= 15 && hour < 18) return 'বিকেল'
  if (hour >= 18 && hour < 20) return 'সন্ধ্যা'
  return 'রাত'
}

/**
 * e.g. "11 Mar 2026, 10:13 PM" / "১১ মার্চ, ২০২৬, রাত ১০:১৩": a 12-hour clock, as people in
 * Bangladesh read time. Bangla names the part of the day instead of a Latin AM/PM.
 */
export function formatDateTime(value: DateInput, lang: Language): string {
  const date = toDate(value)
  if (!date) return ''
  const parts = new Intl.DateTimeFormat(LOCALE[lang], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
    timeZone: TIME_ZONE,
  }).formatToParts(date)
  const period = lang === 'bn' ? banglaDayPeriod(dhakaHour(date)) : null
  return parts
    .map((part, i) => {
      if (part.type === 'dayPeriod') return period ? '' : part.value.toUpperCase()
      // The space before a dropped Bangla AM/PM goes with it.
      if (period && part.type === 'literal' && parts[i + 1]?.type === 'dayPeriod') return ''
      if (period && part.type === 'hour') return `${period} ${part.value}`
      return part.value
    })
    .join('')
    .trim()
}

/** e.g. "Wednesday, 11 March 2026" / "বুধবার, ১১ মার্চ, ২০২৬". */
export function formatLongDate(value: DateInput, lang: Language): string {
  const date = toDate(value)
  if (!date) return ''
  return new Intl.DateTimeFormat(LOCALE[lang], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: TIME_ZONE,
  }).format(date)
}

/** Today's calendar date in Bangladesh as "YYYY-MM-DD" (UTC would be a day behind before 06:00). */
export function todayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(now)
}

export function formatNumber(value: number, lang: Language): string {
  return new Intl.NumberFormat(LOCALE[lang]).format(value)
}

/** "5 Nov" for a calendar day ("2026-11-05"), read as that day wherever the viewer is. */
export function formatDay(isoDate: string, lang: Language): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(LOCALE[lang], { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(date)
}

const RELATIVE_STEPS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['minute', 60],
  ['hour', 3600],
  ['day', 86_400],
]

/** "5 minutes ago", "yesterday", "10 days ago"; under a minute is "now". */
export function formatRelative(value: DateInput, lang: Language, now: Date = new Date()): string {
  const date = toDate(value)
  if (!date) return ''
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000)
  const rtf = new Intl.RelativeTimeFormat(LOCALE[lang], { numeric: 'auto' })
  if (Math.abs(seconds) < 60) return rtf.format(0, 'second')
  let unit: Intl.RelativeTimeFormatUnit = 'minute'
  let size = 60
  for (const [u, s] of RELATIVE_STEPS) if (Math.abs(seconds) >= s) [unit, size] = [u, s]
  return rtf.format(Math.round(seconds / size), unit)
}

const MB = 1024 * 1024

/** "47 KB" / "2.5 MB", in the reader's digits. Never "0.0 MB" for a small file. */
export function formatFileSize(bytes: number, lang: Language): string {
  if (bytes < MB) return `${formatNumber(Math.max(1, Math.round(bytes / 1024)), lang)} KB`
  const mb = new Intl.NumberFormat(LOCALE[lang], { maximumFractionDigits: 1 }).format(bytes / MB)
  return `${mb} MB`
}

/** Up to two initials for an avatar, skipping titles like "Dr.". */
export function initials(name: string): string {
  const words = name
    .split(/\s+/)
    .filter((w) => w && !/^(dr|prof|mr|mrs|ms)\.?$/i.test(w))
  if (words.length === 0) return '?'
  return words
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
}
