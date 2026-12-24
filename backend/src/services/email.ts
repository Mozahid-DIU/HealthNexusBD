import nodemailer from 'nodemailer'
import type { Transporter } from 'nodemailer'
import { env } from '../config/env.ts'
import { logger } from '../utils/logger.ts'

/**
 * Transactional email (password-reset OTP).
 *
 * Modes, picked from the environment (first match wins):
 *   - relay: EMAIL_SCRIPT_URL + EMAIL_SCRIPT_SECRET are set. A Google Apps Script web app
 *     (scripts/email-relay.gs) sends it from the project Gmail, over HTTPS. Use this on
 *     Render: its free plan blocks the SMTP ports (25, 465, 587).
 *   - brevo: BREVO_API_KEY is set. Sent over Brevo's HTTPS API (port 443).
 *   - smtp: EMAIL_USER + EMAIL_APP_PASSWORD are set. Sent through Gmail SMTP with an App
 *     Password (fine locally and on hosts that allow SMTP).
 *   - demo: neither is set. Nothing is sent; outside production the code is logged (and
 *     returned to the caller) so the flow can be tested without a mailbox.
 */

export type EmailMode = 'demo' | 'real'

export interface EmailResult {
  delivered: boolean
  mode: EmailMode
}

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email'
const SEND_TIMEOUT_MS = 10_000
/** Apps Script can take a few seconds to wake up. */
const RELAY_TIMEOUT_MS = 20_000

let transporter: Transporter | null = null
function getTransporter(): Transporter {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: env.EMAIL_USER, pass: env.EMAIL_APP_PASSWORD },
      // Fail fast when the network blocks SMTP, instead of nodemailer's two-minute wait.
      connectionTimeout: SEND_TIMEOUT_MS,
      greetingTimeout: SEND_TIMEOUT_MS,
    })
  }
  return transporter
}

function relayConfigured(): boolean {
  return Boolean(env.EMAIL_SCRIPT_URL && env.EMAIL_SCRIPT_SECRET)
}

export function isEmailConfigured(): boolean {
  return Boolean(relayConfigured() || env.BREVO_API_KEY || (env.EMAIL_USER && env.EMAIL_APP_PASSWORD))
}

/** "HealthNexus BD <a@b.c>" → { name, email }; a bare address keeps the app's name. */
export function parseSender(from: string): { name: string; email: string } {
  const match = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from)
  if (match) return { name: match[1].trim() || 'HealthNexus BD', email: match[2].trim() }
  return { name: 'HealthNexus BD', email: from.trim() }
}

interface Mail {
  to: string
  subject: string
  text: string
  html: string
}

/** The relay writes the email itself; it is only told where, which code and for how long. */
async function sendWithRelay(to: string, code: string, minutes: number): Promise<void> {
  const res = await fetch(env.EMAIL_SCRIPT_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: env.EMAIL_SCRIPT_SECRET, to, code, minutes }),
    redirect: 'follow', // Apps Script answers through a redirect to googleusercontent.com
    signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
  })
  const answer = (await res.json().catch(() => null)) as { ok?: unknown; error?: unknown } | null
  if (!res.ok || answer?.ok !== true) {
    throw new Error(`Email relay refused (HTTP ${res.status}): ${String(answer?.error ?? 'no answer')}`.slice(0, 300))
  }
}

async function sendWithBrevo(mail: Mail): Promise<void> {
  const res = await fetch(BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: parseSender(env.EMAIL_FROM),
      to: [{ email: mail.to }],
      subject: mail.subject,
      textContent: mail.text,
      htmlContent: mail.html,
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  })
  if (!res.ok) {
    // Brevo explains refusals (unverified sender, bad key) in a short JSON message.
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    throw new Error(`Brevo refused the email (HTTP ${res.status}): ${detail}`)
  }
}

/**
 * The code is in the subject: it shows in the inbox and the phone's notification, and a
 * new code is not folded into the earlier email's thread, where it is easy to miss.
 */
export function resetSubject(code: string): string {
  return `${code} is your HealthNexus BD password reset code`
}

export async function sendPasswordResetOtp(
  to: string,
  code: string,
  minutes: number = env.OTP_TTL_MINUTES,
): Promise<EmailResult> {
  const subject = resetSubject(code)
  const text =
    `Your password reset code is ${code}. ` +
    `It expires in ${minutes} minutes. ` +
    `If you did not request this, you can safely ignore this email.`
  const html =
    `<p>Your HealthNexus BD password reset code is:</p>` +
    `<p style="font-size:24px;font-weight:bold;letter-spacing:3px">${code}</p>` +
    `<p>It expires in ${minutes} minutes. If you did not request this, ignore this email.</p>`

  if (!isEmailConfigured()) {
    // Never write a reset code into production logs.
    const detail = env.NODE_ENV === 'production' ? {} : { code }
    logger.info({ to, ...detail }, '📧 [DEMO] password reset OTP — not actually emailed')
    return { delivered: false, mode: 'demo' }
  }

  const via = relayConfigured() ? 'relay' : env.BREVO_API_KEY ? 'brevo' : 'smtp'
  const mail = { to, subject, text, html }
  if (via === 'relay') await sendWithRelay(to, code, minutes)
  else if (via === 'brevo') await sendWithBrevo(mail)
  else await getTransporter().sendMail({ from: env.EMAIL_FROM, ...mail })
  logger.info({ via }, 'Password reset OTP emailed')
  return { delivered: true, mode: 'real' }
}
