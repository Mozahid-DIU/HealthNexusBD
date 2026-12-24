/**
 * HealthNexus BD — password-reset email relay (Google Apps Script).
 *
 * Render's free plan blocks SMTP, so the backend asks this script over HTTPS to send
 * the reset code from the project's own Gmail. It sends only the reset-code email, so
 * a leaked secret can't be used to send anything else.
 *
 * Setup (once, signed in to the project Gmail):
 *   1. script.google.com → New project → paste this file → Save.
 *   2. Project Settings (gear) → Script Properties → add RELAY_SECRET = a long random string.
 *   3. Deploy → New deployment → type "Web app"; Execute as: Me; Who has access: Anyone.
 *      Authorize when asked (Advanced → Go to project).
 *   4. On Render: EMAIL_SCRIPT_URL = the web app URL (…/exec), EMAIL_SCRIPT_SECRET = the same secret.
 */

function doPost(e) {
  try {
    var secret = PropertiesService.getScriptProperties().getProperty('RELAY_SECRET')
    var body = JSON.parse(e.postData.contents)
    if (!secret || body.secret !== secret) return reply({ ok: false, error: 'forbidden' })

    var to = String(body.to || '')
    var code = String(body.code || '')
    var minutes = Math.min(Math.max(Number(body.minutes) || 5, 1), 60)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !/^\d{6}$/.test(code)) {
      return reply({ ok: false, error: 'bad request' })
    }

    MailApp.sendEmail({
      to: to,
      name: 'HealthNexus BD',
      // The code in the subject shows in the inbox and keeps each new code out of the old thread.
      subject: code + ' is your HealthNexus BD password reset code',
      body:
        'Your password reset code is ' + code + '. It expires in ' + minutes + ' minutes. ' +
        'If you did not request this, you can safely ignore this email.',
      htmlBody:
        '<p>Your HealthNexus BD password reset code is:</p>' +
        '<p style="font-size:24px;font-weight:bold;letter-spacing:3px">' + code + '</p>' +
        '<p>It expires in ' + minutes + ' minutes. If you did not request this, ignore this email.</p>',
    })
    return reply({ ok: true })
  } catch (err) {
    return reply({ ok: false, error: String(err) })
  }
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON)
}
