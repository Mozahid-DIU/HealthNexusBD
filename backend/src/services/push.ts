import crypto from 'node:crypto'
import type { NotificationType } from '@prisma/client'
import { env } from '../config/env.ts'
import { prisma } from '../config/prisma.ts'
import { logger } from '../utils/logger.ts'

/**
 * v2 push notifications to the Android app, through Firebase Cloud Messaging (HTTP v1).
 *
 * Privacy: the lock screen shows only what happened ("a new lab report"), never a test
 * name, a result, a diagnosis or an emergency reason; those stay inside the app.
 * Best-effort: without FIREBASE_SERVICE_ACCOUNT nothing is sent, and a failure never
 * reaches the action that caused it.
 */

interface ServiceAccount {
  project_id: string
  client_email: string
  private_key: string
}

const PUSH_TIMEOUT_MS = 8_000
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'

let account: ServiceAccount | null | undefined
function serviceAccount(): ServiceAccount | null {
  if (account !== undefined) return account
  account = null
  if (!env.FIREBASE_SERVICE_ACCOUNT) return account
  try {
    const parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as Partial<ServiceAccount>
    if (parsed.project_id && parsed.client_email && parsed.private_key) {
      account = { project_id: parsed.project_id, client_email: parsed.client_email, private_key: parsed.private_key }
    } else logger.error('FIREBASE_SERVICE_ACCOUNT is missing project_id, client_email or private_key; push is off')
  } catch {
    logger.error('FIREBASE_SERVICE_ACCOUNT is not valid JSON; push is off')
  }
  return account
}

export const isPushConfigured = (): boolean => serviceAccount() !== null

/** For tests: read the env again. */
export function resetPushConfig(): void {
  account = undefined
  cachedToken = null
}

const base64url = (data: string | Buffer) => Buffer.from(data).toString('base64url')

let cachedToken: { value: string; expiresAt: number } | null = null

/** A Google OAuth access token from a self-signed JWT, cached until a minute before it expires. */
async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(
    JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }),
  )}`
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key)
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${base64url(signature)}` }),
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Google token error: ${res.status}`)
  const body = (await res.json()) as { access_token: string; expires_in: number }
  cachedToken = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 }
  return body.access_token
}

type Lang = 'bn' | 'en'
interface PushText {
  title: Record<Lang, string>
  body: Record<Lang, (doctor: string) => string>
  /** The app page a tap opens. */
  path: string
}

const someone = { bn: 'একজন ডাক্তার', en: 'A doctor' }

/** What each notification says on the lock screen: who and what, never clinical detail. */
export const PUSH_TEXT: Record<NotificationType, PushText> = {
  lab_report: {
    title: { bn: 'নতুন ল্যাব রিপোর্ট এসেছে', en: 'New lab report' },
    body: { bn: () => 'আপনার একটি পরীক্ষার রিপোর্ট দেখার জন্য তৈরি।', en: () => 'One of your test reports is ready to view.' },
    path: '/patient/lab-reports',
  },
  follow_up: {
    title: { bn: 'আগামীকাল ফলো-আপ ভিজিট', en: 'Follow-up visit tomorrow' },
    body: { bn: () => 'ডাক্তারের সাথে আপনার ফলো-আপ ভিজিট কাল।', en: () => 'Your follow-up visit with your doctor is tomorrow.' },
    path: '/patient/records',
  },
  consent_request: {
    title: { bn: 'ডাক্তার অনুমতি চাইছেন', en: 'A doctor asks for access' },
    body: {
      bn: (d) => `${d || someone.bn} আপনার রেকর্ড দেখার অনুমতি চেয়েছেন।`,
      en: (d) => `${d || someone.en} asked to see your records.`,
    },
    path: '/patient/consent',
  },
  access_granted: {
    title: { bn: 'রেকর্ড দেখার অনুমতি চালু', en: 'Access granted' },
    body: {
      bn: (d) => `${d || someone.bn} এখন আপনার রেকর্ড দেখতে পারছেন।`,
      en: (d) => `${d || someone.en} can now see your records.`,
    },
    path: '/patient/consent',
  },
  new_record: {
    title: { bn: 'নতুন প্রেসক্রিপশন', en: 'New prescription' },
    body: {
      bn: (d) => `${d || someone.bn} আপনার নতুন ভিজিট লিখেছেন।`,
      en: (d) => `${d || someone.en} added a new visit to your records.`,
    },
    path: '/patient/records',
  },
  emergency_access: {
    title: { bn: 'জরুরি: আপনার রেকর্ড খোলা হয়েছে', en: 'Emergency access to your records' },
    body: {
      bn: (d) => `${d || someone.bn} জরুরি অবস্থায় আপনার রেকর্ড দেখছেন। বিস্তারিত দেখুন।`,
      en: (d) => `${d || someone.en} is viewing your records in an emergency. Tap for details.`,
    },
    path: '/patient/notifications',
  },
}

/** Android channels the app creates: emergencies ring loudest. */
const channelOf = (type: NotificationType) => (type === 'emergency_access' ? 'emergency' : 'updates')

/** FCM says this install is gone (uninstalled, or the token was replaced). */
const isDeadToken = (status: number, body: string) => status === 404 || (status === 400 && /UNREGISTERED|registration token/i.test(body))

async function sendOne(sa: ServiceAccount, token: string, message: Record<string, unknown>): Promise<'sent' | 'dead' | 'failed'> {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await accessToken(sa)}` },
    body: JSON.stringify({ message: { ...message, token } }),
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
  })
  if (res.ok) return 'sent'
  return isDeadToken(res.status, await res.text()) ? 'dead' : 'failed'
}

/** Push one notification to every app install of this patient. Never throws. */
export async function pushToPatient(patientId: string, type: NotificationType, params: Record<string, string>): Promise<void> {
  const sa = serviceAccount()
  if (!sa) return
  try {
    const devices = await prisma.pushDevice.findMany({ where: { patientId }, select: { id: true, token: true, lang: true } })
    const text = PUSH_TEXT[type]
    for (const device of devices) {
      const lang: Lang = device.lang === 'en' ? 'en' : 'bn'
      const outcome = await sendOne(sa, device.token, {
        notification: { title: text.title[lang], body: text.body[lang](params.doctorName ?? '') },
        data: { path: text.path, type },
        android: { priority: 'HIGH', notification: { channel_id: channelOf(type) } },
      })
      if (outcome === 'dead') await prisma.pushDevice.delete({ where: { id: device.id } }).catch(() => undefined)
      if (outcome === 'failed') logger.warn({ patientId, type }, 'Push notification was not accepted')
    }
  } catch (err) {
    logger.warn({ patientId, type, reason: err instanceof Error ? err.message : 'unknown' }, 'Push notification failed')
  }
}
