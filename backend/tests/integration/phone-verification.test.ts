import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.ts'
import { env } from '../../src/config/env.ts'
import { prisma } from '../../src/config/prisma.ts'
import { resetSmsBudget } from '../../src/services/sms.ts'
import { encryptLegacyNids, nidHash } from '../../src/utils/nid.ts'
import { resetDb } from '../helpers/db.ts'
import { createAdmin, createPatient } from '../helpers/factories.ts'

const app = createApp()
const PHONE = '01755555555'

beforeEach(resetDb)

const sendCode = (phone = PHONE) => request(app).post('/api/auth/register/phone').send({ phone })
const verify = (code: string, phone = PHONE) =>
  request(app).post('/api/auth/register/phone/verify').send({ phone, code })
const register = (body: Record<string, unknown>) =>
  request(app)
    .post('/api/auth/register')
    .send({ role: 'patient', fullName: 'Nasima Khatun', phone: PHONE, password: 'Secret@123', ...body })

/** Steps 1 and 2 for `phone`: the token step 3 needs. */
async function tokenFor(phone = PHONE): Promise<string> {
  const code = (await sendCode(phone)).body.data.devOtp
  return (await verify(code, phone)).body.data.phoneToken
}

/** Move every code for the number back in time, so the one-a-minute rule lets a new one through. */
async function ageCodes(phone = PHONE, ms = 2 * 60_000) {
  const rows = await prisma.phoneVerification.findMany({ where: { phone } })
  for (const row of rows) {
    await prisma.phoneVerification.update({
      where: { id: row.id },
      data: { createdAt: new Date(row.createdAt.getTime() - ms) },
    })
  }
}

const wrongCode = (code: string) => (code === '000000' ? '111111' : '000000')

describe('registration step 1: POST /api/auth/register/phone', () => {
  it('texts a code, keeps only its hash, and shows it when no SMS really went out', async () => {
    const res = await sendCode()

    expect(res.status).toBe(200)
    expect(res.body.data).toEqual({ expiresInMinutes: env.OTP_TTL_MINUTES, devOtp: expect.stringMatching(/^\d{6}$/) })
    const row = await prisma.phoneVerification.findFirstOrThrow({ where: { phone: PHONE } })
    expect(row.codeHash).not.toContain(res.body.data.devOtp)
    expect(row.codeHash).toMatch(/^\$2[aby]\$/)
  })

  it('refuses a number that already has an account, without sending anything', async () => {
    const { user } = await createPatient()

    const res = await sendCode(user.phone)

    expect(res.status).toBe(409)
    expect(res.body.error).toMatch(/phone number already exists/)
    expect(await prisma.phoneVerification.count()).toBe(0)
  })

  it('rejects a number that is not a Bangladeshi mobile', async () => {
    expect((await sendCode('12345')).status).toBe(400)
  })

  it('sends at most one code a minute and five an hour per number', async () => {
    expect((await sendCode()).status).toBe(200)
    const tooSoon = await sendCode()
    expect(tooSoon.status).toBe(429)
    expect(tooSoon.body.error).toMatch(/wait a minute/)

    for (let i = 0; i < 4; i++) {
      await ageCodes()
      expect((await sendCode()).status).toBe(200)
    }
    await ageCodes()
    const sixth = await sendCode()
    expect(sixth.status).toBe(429)
    expect(sixth.body.error).toMatch(/Too many codes/)
    expect(await prisma.phoneVerification.count()).toBe(5)
  })

  it('gives parallel requests for one number a single code', async () => {
    const results = await Promise.all([sendCode(), sendCode(), sendCode()])

    expect(results.filter((r) => r.status === 200)).toHaveLength(1)
    expect(await prisma.phoneVerification.count()).toBe(1)
  })

  describe('in production', () => {
    const nodeEnv = env.NODE_ENV
    beforeEach(() => {
      env.NODE_ENV = 'production'
    })
    afterEach(() => {
      env.NODE_ENV = nodeEnv
    })

    it('never shows a registration code, even in demo mode or for a demo number', async () => {
      for (const phone of [PHONE, '01810000005']) {
        const res = await sendCode(phone)
        expect(res.status).toBe(200)
        expect(res.body.data).not.toHaveProperty('devOtp')
      }
    })

    it("shows the code only to a seeded demo account confirming its own number", async () => {
      const demo = await createPatient({ phoneVerified: false })
      await prisma.user.update({ where: { id: demo.user.id }, data: { phone: '01810000005' } })
      const real = await createPatient({ phoneVerified: false })

      const demoRes = await request(app).post('/api/auth/phone/code').set('Authorization', demo.auth)
      const realRes = await request(app).post('/api/auth/phone/code').set('Authorization', real.auth)

      expect(demoRes.body.data.devOtp).toMatch(/^\d{6}$/)
      expect(realRes.status).toBe(200)
      expect(realRes.body.data).not.toHaveProperty('devOtp')
    })
  })

  describe('by real SMS', () => {
    const saved = { OTP_MODE: env.OTP_MODE, SMS_API_KEY: env.SMS_API_KEY, SMS_SENDER_ID: env.SMS_SENDER_ID }
    beforeEach(() => {
      Object.assign(env, { OTP_MODE: 'real', SMS_API_KEY: 'test-key', SMS_SENDER_ID: '8809617000000' })
      resetSmsBudget()
    })
    afterEach(() => {
      Object.assign(env, saved)
      vi.unstubAllGlobals()
    })

    it('sends the code to that number and never shows it', async () => {
      const gateway = vi.fn(async () => new Response(JSON.stringify({ response_code: 202 })))
      vi.stubGlobal('fetch', gateway)

      const res = await sendCode()

      expect(res.status).toBe(200)
      expect(res.body.data).not.toHaveProperty('devOtp')
      const sent = new URLSearchParams(String((gateway.mock.calls[0] as unknown as [string, RequestInit])[1].body))
      expect(sent.get('number')).toBe(PHONE)
      expect(sent.get('message')).toMatch(/verification code is \d{6}/)
    })

    it('answers 503 and drops the code when the SMS cannot be sent, so a retry is allowed at once', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ response_code: 1007 }))))

      const res = await sendCode()

      expect(res.status).toBe(503)
      expect(res.body.code).toBe('SMS_UNAVAILABLE')
      expect(await prisma.phoneVerification.count()).toBe(0)

      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ response_code: 202 }))))
      expect((await sendCode()).status).toBe(200)
    })
  })
})

describe('registration step 2: POST /api/auth/register/phone/verify', () => {
  it('turns the right code into a single-use token, stored only as a hash', async () => {
    const code = (await sendCode()).body.data.devOtp

    const res = await verify(code)

    expect(res.status).toBe(200)
    expect(res.body.data.phoneToken).toMatch(/^[\w-]{40,}$/)
    const row = await prisma.phoneVerification.findFirstOrThrow({ where: { phone: PHONE } })
    expect(row.verifiedAt).not.toBeNull()
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/)
    expect(row.tokenHash).not.toBe(res.body.data.phoneToken)
  })

  it('rejects a wrong code but still accepts the right one afterwards', async () => {
    const code = (await sendCode()).body.data.devOtp

    expect((await verify(wrongCode(code))).status).toBe(400)
    expect((await verify(code)).status).toBe(200)
  })

  it('works once: the same code cannot be used again', async () => {
    const code = (await sendCode()).body.data.devOtp
    expect((await verify(code)).status).toBe(200)

    expect((await verify(code)).status).toBe(400)
  })

  it('locks the code after too many wrong guesses, even the right one', async () => {
    const code = (await sendCode()).body.data.devOtp
    for (let i = 0; i < env.OTP_MAX_ATTEMPTS; i++) {
      expect((await verify(wrongCode(code))).status).toBe(400)
    }

    const res = await verify(code)

    expect(res.status).toBe(429)
    expect(res.body.code).toBe('OTP_LOCKED')
    expect(res.body.error).toMatch(/request a new code/)
  })

  it('lets parallel guesses use no more than the allowed attempts', async () => {
    const code = (await sendCode()).body.data.devOtp
    await Promise.all(Array.from({ length: env.OTP_MAX_ATTEMPTS + 3 }, () => verify(wrongCode(code))))

    const row = await prisma.phoneVerification.findFirstOrThrow({ where: { phone: PHONE } })
    expect(row.attempts).toBe(env.OTP_MAX_ATTEMPTS)
  })

  it('rejects an expired code', async () => {
    const code = (await sendCode()).body.data.devOtp
    await prisma.phoneVerification.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } })

    expect((await verify(code)).status).toBe(400)
  })

  it('only accepts the newest code', async () => {
    const first = (await sendCode()).body.data.devOtp
    await ageCodes()
    const second = (await sendCode()).body.data.devOtp

    if (first !== second) expect((await verify(first)).status).toBe(400)
    expect((await verify(second)).status).toBe(200)
  })

  it('does not accept a code sent to another number', async () => {
    const code = (await sendCode()).body.data.devOtp

    expect((await verify(code, '01766666666')).status).toBe(400)
  })
})

describe('registration step 3: POST /api/auth/register (patient)', () => {
  it('creates an account with only a phone: no email, no NID', async () => {
    const res = await register({ phoneToken: await tokenFor() })

    expect(res.status).toBe(201)
    expect(res.body.data.user.email).toBeNull()
    expect(res.body.data.user.phoneVerifiedAt).toEqual(expect.any(String))
    const patient = await prisma.patient.findFirstOrThrow()
    expect(patient.nidEncrypted).toBeNull()
    expect(patient.nidHash).toBeNull()

    const login = await request(app).post('/api/auth/login').send({ identifier: PHONE, password: 'Secret@123' })
    expect(login.status).toBe(200)
  })

  it('lets a phone-only account reset its password by SMS', async () => {
    await register({ phoneToken: await tokenFor() })

    const forgot = await request(app).post('/api/auth/forgot-password').send({ identifier: PHONE })

    expect(forgot.body.data.devOtp).toMatch(/^\d{6}$/)
  })

  it('refuses a patient without a phone token', async () => {
    const res = await register({})

    expect(res.status).toBe(400)
    expect(await prisma.user.count()).toBe(0)
  })

  it('refuses a made-up token', async () => {
    const res = await register({ phoneToken: 'x'.repeat(43) })

    expect(res.status).toBe(400)
    expect(res.body.code).toBe('PHONE_NOT_VERIFIED')
  })

  it('refuses a token that was issued for another number', async () => {
    const token = await tokenFor('01766666666')

    const res = await register({ phoneToken: token })

    expect(res.status).toBe(400)
    expect(res.body.code).toBe('PHONE_NOT_VERIFIED')
  })

  it('refuses a token after its time is up', async () => {
    const token = await tokenFor()
    await prisma.phoneVerification.updateMany({ data: { verifiedAt: new Date(Date.now() - 31 * 60_000) } })

    expect((await register({ phoneToken: token })).body.code).toBe('PHONE_NOT_VERIFIED')
  })

  it('uses a token once', async () => {
    const token = await tokenFor()
    expect((await register({ phoneToken: token })).status).toBe(201)
    await prisma.user.deleteMany()

    const again = await register({ phoneToken: token })

    expect(again.status).toBe(400)
    expect(again.body.code).toBe('PHONE_NOT_VERIFIED')
  })

  it('keeps the token usable when the account could not be created', async () => {
    const { user } = await createPatient()
    const token = await tokenFor()

    const clash = await register({ phoneToken: token, email: user.email })
    expect(clash.status).toBe(409)

    expect((await register({ phoneToken: token, email: 'new.person@test.bd' })).status).toBe(201)
  })

  it('does not let a phone token stand in for a doctor or lab registry check', async () => {
    const res = await request(app).post('/api/auth/register').send({
      role: 'doctor',
      fullName: 'Dr. X',
      email: 'dr.x@test.bd',
      phone: PHONE,
      password: 'Secret@123',
      bmdcNumber: 'NOT-IN-REGISTRY',
      phoneToken: await tokenFor(),
    })

    expect(res.status).toBe(400)
  })
})

describe('NID at rest', () => {
  const NID = '1985123456789'

  it('stores the NID encrypted with a keyed hash, and shows it only to its owner', async () => {
    const res = await register({ phoneToken: await tokenFor(), nid: NID })
    expect(res.status).toBe(201)
    expect(JSON.stringify(res.body)).not.toContain(NID)
    expect(res.body.data.user.patient).not.toHaveProperty('nidEncrypted')
    expect(res.body.data.user.patient).not.toHaveProperty('nidHash')

    const [raw] = await prisma.$queryRaw<Array<{ nid: string; nid_hash: string }>>`SELECT nid, nid_hash FROM patients`
    expect(raw.nid).not.toContain(NID)
    expect(raw.nid.split(':')).toHaveLength(3)
    expect(raw.nid_hash).toBe(nidHash(NID))
    expect(raw.nid_hash).not.toContain(NID)

    const profile = await request(app)
      .get('/api/patient/profile')
      .set('Authorization', `Bearer ${res.body.data.accessToken}`)
    expect(profile.body.data.nid).toBe(NID)
  })

  it('finds a duplicate NID through the hash', async () => {
    expect((await register({ phoneToken: await tokenFor(), nid: NID })).status).toBe(201)

    const other = '01766666666'
    const dup = await register({ phone: other, phoneToken: await tokenFor(other), nid: NID })

    expect(dup.status).toBe(409)
    expect(dup.body.error).toBe('An account with this NID already exists')
  })

  it('encrypts NIDs that v1 stored as plain text, once', async () => {
    const { patient, auth } = await createPatient()
    await prisma.$executeRaw`UPDATE patients SET nid = ${NID}, nid_hash = NULL WHERE id = ${patient.id}::uuid`

    // Before the migration runs, the owner still sees the number.
    expect((await request(app).get('/api/patient/profile').set('Authorization', auth)).body.data.nid).toBe(NID)

    expect(await encryptLegacyNids()).toBe(1)
    const row = await prisma.patient.findUniqueOrThrow({ where: { id: patient.id } })
    expect(row.nidEncrypted).not.toContain(NID)
    expect(row.nidHash).toBe(nidHash(NID))
    expect((await request(app).get('/api/patient/profile').set('Authorization', auth)).body.data.nid).toBe(NID)

    expect(await encryptLegacyNids()).toBe(0)
  })
})

describe('adding an NID later: POST /api/patient/profile/nid', () => {
  const NID = '1985123456789'
  const add = (auth: string, nid = NID) =>
    request(app).post('/api/patient/profile/nid').set('Authorization', auth).send({ nid })

  async function patientWithoutNid() {
    const p = await createPatient()
    await prisma.patient.update({ where: { id: p.patient.id }, data: { nidEncrypted: null, nidHash: null } })
    return p
  }

  it('saves it encrypted, shows it on the profile, and records it in the audit log', async () => {
    const { user, auth } = await patientWithoutNid()

    const res = await add(auth)

    expect(res.status).toBe(201)
    expect((await request(app).get('/api/patient/profile').set('Authorization', auth)).body.data.nid).toBe(NID)
    const row = await prisma.patient.findFirstOrThrow({ where: { userId: user.id } })
    expect(row.nidHash).toBe(nidHash(NID))
    expect(await prisma.auditLog.count({ where: { actorUserId: user.id, resource: { startsWith: 'nid_added:' } } })).toBe(1)
  })

  it('sets it once: a saved NID cannot be replaced here', async () => {
    const { auth } = await createPatient()

    const res = await add(auth)

    expect(res.status).toBe(409)
    expect(res.body.error).toMatch(/already saved/)
  })

  it('refuses an NID that another account uses', async () => {
    const first = await patientWithoutNid()
    const second = await patientWithoutNid()
    expect((await add(first.auth)).status).toBe(201)

    const res = await add(second.auth)

    expect(res.status).toBe(409)
    expect(res.body.error).toMatch(/NID already exists/)
  })

  it('rejects a number that is not 10 to 17 digits', async () => {
    const { auth } = await patientWithoutNid()

    expect((await add(auth, '12345')).status).toBe(400)
    expect((await add(auth, '12345abcde')).status).toBe(400)
  })
})

describe('confirming the number of an older account: /api/auth/phone/*', () => {
  const askCode = (auth: string) => request(app).post('/api/auth/phone/code').set('Authorization', auth)
  const confirm = (auth: string, code: string) =>
    request(app).post('/api/auth/phone/verify').set('Authorization', auth).send({ code })

  it('marks the number verified with the right code, and audits it', async () => {
    const { user, auth } = await createPatient({ phoneVerified: false })
    const me = await request(app).get('/api/auth/me').set('Authorization', auth)
    expect(me.body.data.phoneVerifiedAt).toBeNull()

    const code = (await askCode(auth)).body.data.devOtp
    expect((await confirm(auth, wrongCode(code))).status).toBe(400)
    const res = await confirm(auth, code)

    expect(res.status).toBe(200)
    const after = await request(app).get('/api/auth/me').set('Authorization', auth)
    expect(after.body.data.phoneVerifiedAt).toEqual(expect.any(String))
    expect(await prisma.auditLog.count({ where: { actorUserId: user.id, resource: `phone_verified:${user.id}` } })).toBe(1)
  })

  it('has nothing to do for a number that is already verified', async () => {
    const { auth } = await createPatient()

    expect((await askCode(auth)).status).toBe(409)
    expect((await confirm(auth, '123456')).status).toBe(409)
  })

  it('needs a signed-in user', async () => {
    expect((await request(app).post('/api/auth/phone/code')).status).toBe(401)
    expect((await request(app).post('/api/auth/phone/verify').send({ code: '123456' })).status).toBe(401)
  })
})

describe('admin audit log for phone-only accounts', () => {
  it('shows the actor phone when there is no email', async () => {
    await register({ phoneToken: await tokenFor() })
    await request(app).post('/api/auth/login').send({ identifier: PHONE, password: 'Secret@123' })
    const admin = await createAdmin()

    const res = await request(app).get(`/api/admin/audit?q=${PHONE}`).set('Authorization', admin.auth)

    expect(res.status).toBe(200)
    expect(res.body.data.length).toBeGreaterThan(0)
    expect(res.body.data[0].actor).toEqual({ email: null, phone: PHONE, role: 'patient' })
  })
})
