import jwt from 'jsonwebtoken'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.ts'
import { env } from '../../src/config/env.ts'
import { prisma } from '../../src/config/prisma.ts'
import { EMAIL_RESET_TTL_MINUTES } from '../../src/modules/auth/auth.service.ts'
import { resetDb } from '../helpers/db.ts'
import { TEST_PASSWORD, createAdmin, createDoctor, createPatient } from '../helpers/factories.ts'

const app = createApp()

const patientBody = {
  role: 'patient',
  fullName: 'Rahim Uddin',
  email: 'rahim@test.bd',
  phone: '01711111111',
  password: 'Secret@123',
  nid: '1990123456789',
}

/** Registration steps 1 and 2: prove the number, get the token that step 3 needs. */
async function phoneToken(phone: string): Promise<string> {
  const sent = await request(app).post('/api/auth/register/phone').send({ phone })
  expect(sent.status).toBe(200)
  const proved = await request(app)
    .post('/api/auth/register/phone/verify')
    .send({ phone, code: sent.body.data.devOtp })
  expect(proved.status).toBe(200)
  return proved.body.data.phoneToken
}

/** A full patient registration with a verified phone. */
async function registerPatient(body: Record<string, unknown> = patientBody) {
  const token = await phoneToken(body.phone as string)
  return request(app).post('/api/auth/register').send({ ...body, phoneToken: token })
}

beforeEach(resetDb)

describe('POST /api/auth/register', () => {
  it('registers a patient as active and issues a UHID and tokens', async () => {
    const res = await registerPatient()

    expect(res.status).toBe(201)
    expect(res.body.data.user.status).toBe('active')
    expect(res.body.data.user.patient.uhid).toMatch(/^BD-\d{4}-\d{5}$/)
    expect(res.body.data.user.phoneVerifiedAt).toEqual(expect.any(String))
    expect(res.body.data.user).not.toHaveProperty('passwordHash')
    expect(res.body.data.accessToken).toEqual(expect.any(String))
    expect(res.body.data.refreshToken).toEqual(expect.any(String))
  })

  it('stores the password only as a bcrypt hash', async () => {
    await registerPatient()

    const user = await prisma.user.findUniqueOrThrow({ where: { email: patientBody.email } })
    expect(user.passwordHash).not.toContain(patientBody.password)
    expect(user.passwordHash).toMatch(/^\$2[aby]\$/)
  })

  it('rejects a duplicate email with 409', async () => {
    await registerPatient()
    const res = await registerPatient({ ...patientBody, phone: '01722222222', nid: '1990123456700' })

    expect(res.status).toBe(409)
  })

  it('rejects invalid input with 400', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ ...patientBody, phone: '12345', password: 'short' })

    expect(res.status).toBe(400)
    expect(res.body.success).toBe(false)
  })

  describe('doctor (BMDC registry check)', () => {
    const doctorBody = {
      role: 'doctor',
      fullName: 'Ignored Name',
      email: 'doc@test.bd',
      phone: '01733333333',
      password: 'Secret@123',
      bmdcNumber: 'A-11111',
    }

    it('rejects a BMDC number that is not in the registry', async () => {
      const res = await request(app).post('/api/auth/register').send(doctorBody)
      expect(res.status).toBe(400)
    })

    it('registers as pending, takes the name from the registry, and claims the number', async () => {
      await prisma.doctorRegistry.create({
        data: { bmdcNumber: 'A-11111', fullName: 'Dr. Registry Name', specialization: 'Cardiologist' },
      })

      const res = await request(app).post('/api/auth/register').send(doctorBody)

      expect(res.status).toBe(201)
      expect(res.body.data.user.status).toBe('pending')
      expect(res.body.data.user.doctor.fullName).toBe('Dr. Registry Name')
      const entry = await prisma.doctorRegistry.findUniqueOrThrow({ where: { bmdcNumber: 'A-11111' } })
      expect(entry.isClaimed).toBe(true)
    })

    it('refuses a BMDC number that is already claimed', async () => {
      await prisma.doctorRegistry.create({ data: { bmdcNumber: 'A-11111', fullName: 'Dr. X' } })
      await request(app).post('/api/auth/register').send(doctorBody)

      const res = await request(app)
        .post('/api/auth/register')
        .send({ ...doctorBody, email: 'doc2@test.bd', phone: '01744444444' })

      expect(res.status).toBe(409)
    })
  })
})

describe('POST /api/auth/login', () => {
  it('logs in by email and by phone', async () => {
    const { user } = await createPatient()

    const byEmail = await request(app)
      .post('/api/auth/login')
      .send({ identifier: user.email, password: TEST_PASSWORD })
    const byPhone = await request(app)
      .post('/api/auth/login')
      .send({ identifier: user.phone, password: TEST_PASSWORD })

    expect(byEmail.status).toBe(200)
    expect(byPhone.status).toBe(200)
    expect(byEmail.body.data.user.id).toBe(user.id)
  })

  it('gives the same 401 for a wrong password and an unknown user (no enumeration)', async () => {
    const { user } = await createPatient()

    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ identifier: user.email, password: 'Wrong@1234' })
    const unknown = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'nobody@test.bd', password: 'Wrong@1234' })

    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(wrong.body.error).toBe(unknown.body.error)
  })

  it('blocks a suspended account with 403', async () => {
    const { user } = await createPatient({ status: 'suspended' })

    const res = await request(app)
      .post('/api/auth/login')
      .send({ identifier: user.email, password: TEST_PASSWORD })

    expect(res.status).toBe(403)
    expect(res.body.error).toMatch(/suspended/)
  })

  it('writes a login audit entry', async () => {
    const { user } = await createPatient()

    await request(app).post('/api/auth/login').send({ identifier: user.email, password: TEST_PASSWORD })

    const entry = await prisma.auditLog.findFirst({ where: { actorUserId: user.id, action: 'login' } })
    expect(entry).not.toBeNull()
  })

  describe('admin console (portal: admin)', () => {
    it('signs an admin in', async () => {
      const { user } = await createAdmin()

      const res = await request(app)
        .post('/api/auth/login')
        .send({ identifier: user.email, password: TEST_PASSWORD, portal: 'admin' })

      expect(res.status).toBe(200)
      expect(res.body.data.user.role).toBe('admin')
    })

    it('turns away other roles exactly like a wrong password, without issuing tokens', async () => {
      const { user } = await createPatient()
      const { user: suspended } = await createDoctor({ status: 'suspended' })

      const notAdmin = await request(app)
        .post('/api/auth/login')
        .send({ identifier: user.email, password: TEST_PASSWORD, portal: 'admin' })
      const suspendedNotAdmin = await request(app)
        .post('/api/auth/login')
        .send({ identifier: suspended.email, password: TEST_PASSWORD, portal: 'admin' })
      const wrongPassword = await request(app)
        .post('/api/auth/login')
        .send({ identifier: user.email, password: 'Wrong@1234', portal: 'admin' })

      expect(notAdmin.status).toBe(401)
      expect(suspendedNotAdmin.status).toBe(401)
      expect(notAdmin.body).toEqual(wrongPassword.body)
      expect(suspendedNotAdmin.body).toEqual(wrongPassword.body)
      const logins = await prisma.auditLog.count({ where: { actorUserId: user.id, action: 'login' } })
      expect(logins).toBe(0)
    })

    it('rejects an unknown portal value', async () => {
      const { user } = await createAdmin()

      const res = await request(app)
        .post('/api/auth/login')
        .send({ identifier: user.email, password: TEST_PASSWORD, portal: 'doctor' })

      expect(res.status).toBe(400)
    })
  })
})

describe('password hashing cost', () => {
  it('upgrades an old cost-12 hash on sign-in, and the password still works', async () => {
    const { user } = await createPatient()
    const bcrypt = (await import('bcryptjs')).default
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(TEST_PASSWORD, 12) } })
    const login = () => request(app).post('/api/auth/login').send({ identifier: user.email, password: TEST_PASSWORD })

    expect((await login()).status).toBe(200)
    await vi.waitFor(async () => {
      const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: user.id } })
      expect(bcrypt.getRounds(passwordHash)).toBe(10)
    }, { timeout: 10_000 }) // re-hashing runs after the answer; slow on a busy machine
    expect((await login()).status).toBe(200)
  })
})

describe('password reset', () => {
  const forgot = (identifier: string) => request(app).post('/api/auth/forgot-password').send({ identifier })
  const reset = (identifier: string, code: string, newPassword = 'Brand@New1') =>
    request(app).post('/api/auth/reset-password').send({ identifier, code, newPassword })

  it('gives the same answer for unknown emails and phones (no enumeration)', async () => {
    for (const identifier of ['nobody@test.bd', '01999999999']) {
      const res = await forgot(identifier)
      expect(res.status).toBe(200)
      expect(res.body.data).toEqual({ message: expect.stringMatching(/If an account exists/) })
    }
  })

  it('resets the password with the emailed code and logs out old sessions', async () => {
    const { user } = await createPatient()
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: user.email, password: TEST_PASSWORD })
    const { devOtp } = (await forgot(user.email)).body.data

    const res = await reset(user.email, devOtp)

    expect(res.status).toBe(200)
    const newLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: user.email, password: 'Brand@New1' })
    expect(newLogin.status).toBe(200)
    const oldRefresh = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: login.body.data.refreshToken })
    expect(oldRefresh.status).toBe(401)
  })

  it('resets by phone, with the code sent by SMS (number typed with +880 or Bangla digits)', async () => {
    const { user } = await createPatient()
    const typed = `+88${user.phone.replace(/\d/g, (d) => String.fromCharCode(0x09e6 + Number(d)))}`
    const { devOtp } = (await forgot(typed)).body.data
    expect(devOtp).toMatch(/^\d{6}$/)

    expect((await reset(user.phone, devOtp)).status).toBe(200)
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: user.phone, password: 'Brand@New1' })
    expect(login.status).toBe(200)
  })

  it('rejects a wrong code, an unknown account, and a reused code', async () => {
    const { user } = await createPatient()
    const { devOtp } = (await forgot(user.email)).body.data
    const wrong = devOtp === '000000' ? '111111' : '000000'

    expect((await reset(user.email, wrong)).status).toBe(400)
    expect((await reset('nobody@test.bd', devOtp)).status).toBe(400)
    expect((await reset(user.email, devOtp)).status).toBe(200)
    expect((await reset(user.email, devOtp)).status).toBe(400)
  })

  it('still accepts a slow email\'s code after a new one was asked for', async () => {
    const { user } = await createPatient()
    const first = (await forgot(user.email)).body.data.devOtp as string
    // Over a minute later the email has not come, so they ask again.
    await prisma.passwordResetToken.updateMany({
      where: { userId: user.id },
      data: { createdAt: new Date(Date.now() - 2 * 60_000) },
    })
    const second = (await forgot(user.email)).body.data.devOtp as string
    expect(second).toMatch(/^\d{6}$/)

    // Then the first email arrives, and its code works.
    expect((await reset(user.email, first)).status).toBe(200)
    // Every code from that reset is spent now.
    if (second !== first) expect((await reset(user.email, second, 'Other@Pass1')).status).toBe(400)
  })

  it('resets once when two valid codes are used at the same moment', async () => {
    const { user } = await createPatient()
    const first = (await forgot(user.email)).body.data.devOtp as string
    await prisma.passwordResetToken.updateMany({ where: { userId: user.id }, data: { createdAt: new Date(Date.now() - 2 * 60_000) } })
    const second = (await forgot(user.email)).body.data.devOtp as string
    if (second === first) return

    const results = await Promise.all([reset(user.email, first), reset(user.email, second, 'Other@Pass1')])

    expect(results.map((r) => r.status).sort()).toEqual([200, 400])
  })

  it('gives an emailed code 10 minutes and an SMS code 5', async () => {
    const { user } = await createPatient()
    const lifetime = async () => {
      const t = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } })
      return Math.round((t.expiresAt.getTime() - t.createdAt.getTime()) / 60_000)
    }
    await forgot(user.email)
    expect(await lifetime()).toBe(EMAIL_RESET_TTL_MINUTES)
    await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } })
    await forgot(user.phone)
    expect(await lifetime()).toBe(env.OTP_TTL_MINUTES)
  })

  it('does not accept an expired earlier code', async () => {
    const { user } = await createPatient()
    const first = (await forgot(user.email)).body.data.devOtp as string
    await prisma.passwordResetToken.updateMany({
      where: { userId: user.id },
      data: { createdAt: new Date(Date.now() - 11 * 60_000), expiresAt: new Date(Date.now() - 60_000) },
    })
    const second = (await forgot(user.email)).body.data.devOtp as string
    if (second === first) return
    expect((await reset(user.email, first)).status).toBe(400)
    expect((await reset(user.email, second)).status).toBe(200)
  })

  it('rejects an expired code', async () => {
    const { user } = await createPatient()
    const { devOtp } = (await forgot(user.email)).body.data
    await prisma.passwordResetToken.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    })

    expect((await reset(user.email, devOtp)).status).toBe(400)
  })

  it('sends at most one code a minute and five an hour (SMS costs money)', async () => {
    const { user } = await createPatient()
    const count = () => prisma.passwordResetToken.count({ where: { userId: user.id } })

    await forgot(user.phone)
    const again = await forgot(user.phone)
    expect(again.status).toBe(200)
    expect(again.body.data).not.toHaveProperty('devOtp')
    expect(await count()).toBe(1)

    // Five codes already sent this hour, the last one over a minute ago.
    await prisma.passwordResetToken.updateMany({
      where: { userId: user.id },
      data: { createdAt: new Date(Date.now() - 5 * 60_000) },
    })
    for (let i = 0; i < 4; i++) {
      await prisma.passwordResetToken.create({
        data: { userId: user.id, codeHash: 'x', expiresAt: new Date(), createdAt: new Date(Date.now() - 5 * 60_000) },
      })
    }
    await forgot(user.phone)
    expect(await count()).toBe(5)
  })

  it('answers an unknown account, a missing request and an expired code the same way', async () => {
    const { user } = await createPatient()
    const noRequest = await reset(user.email, '123456')
    const unknown = await reset('nobody@test.bd', '123456')
    await forgot(user.email)
    await prisma.passwordResetToken.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    const expired = await reset(user.email, '123456')

    for (const res of [noRequest, unknown, expired]) {
      expect(res.status).toBe(400)
      expect(res.body.error).toBe(unknown.body.error)
    }
  })

  it('drops a code that could not be delivered, so the person can ask again at once', async () => {
    const { user } = await createPatient()
    const count = () => prisma.passwordResetToken.count({ where: { userId: user.id } })
    Object.assign(env, { BREVO_API_KEY: 'brevo-test-key' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"sender not valid"}', { status: 400 })))
    try {
      expect((await forgot(user.email)).status).toBe(200)
      await vi.waitFor(async () => expect(await count()).toBe(0))
    } finally {
      Object.assign(env, { BREVO_API_KEY: '' })
      vi.unstubAllGlobals()
    }

    // No one-minute wait: the phone gets a code straight away.
    await forgot(user.phone)
    expect(await count()).toBe(1)
  })

  it('issues one code even when many requests arrive at once', async () => {
    const { user } = await createPatient()

    await Promise.all(Array.from({ length: 8 }, () => forgot(user.phone)))

    expect(await prisma.passwordResetToken.count({ where: { userId: user.id } })).toBe(1)
  })

  it('caps guesses at five even when they arrive at once', async () => {
    const { user } = await createPatient()
    const { devOtp } = (await forgot(user.email)).body.data
    const wrong = devOtp === '000000' ? '111111' : '000000'

    const results = await Promise.all(Array.from({ length: 8 }, () => reset(user.email, wrong)))

    expect(results.filter((r) => r.status === 400)).toHaveLength(5)
    expect(results.filter((r) => r.status === 429)).toHaveLength(3)
    expect((await reset(user.email, devOtp)).status).toBe(429)
  })

  it('never puts the code in the response in production', async () => {
    const { user } = await createPatient()
    const nodeEnv = env.NODE_ENV
    env.NODE_ENV = 'production'
    try {
      const res = await forgot(user.email)
      expect(res.status).toBe(200)
      expect(res.body.data).not.toHaveProperty('devOtp')
    } finally {
      env.NODE_ENV = nodeEnv
    }
  })
})

describe('session tokens', () => {
  async function loginTokens() {
    const { user } = await createPatient()
    const res = await request(app)
      .post('/api/auth/login')
      .send({ identifier: user.email, password: TEST_PASSWORD })
    return { user, ...(res.body.data as { accessToken: string; refreshToken: string }) }
  }

  it('GET /me requires a token', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401)
    expect(
      (await request(app).get('/api/auth/me').set('Authorization', 'Bearer not-a-jwt')).status,
    ).toBe(401)
  })

  it('rejects a tampered, an expired, and a refresh token on protected routes', async () => {
    const { user, accessToken, refreshToken } = await loginTokens()
    const [h, p, sig] = accessToken.split('.')
    const tampered = `${h}.${p}.${(sig[0] === 'A' ? 'B' : 'A') + sig.slice(1)}`
    const expired = jwt.sign({ sub: user.id, role: 'patient' }, process.env.JWT_ACCESS_SECRET!, { expiresIn: -10 })

    for (const token of [tampered, expired, refreshToken]) {
      const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
      expect(res.status).toBe(401)
    }
  })

  it('does not accept an access token as a refresh token', async () => {
    const { accessToken } = await loginTokens()
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: accessToken })).status).toBe(401)
  })

  it('GET /me returns the logged-in profile', async () => {
    const { user, accessToken } = await loginTokens()

    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`)

    expect(res.status).toBe(200)
    expect(res.body.data.id).toBe(user.id)
  })

  it('refresh issues a new access token', async () => {
    const { refreshToken } = await loginTokens()

    const res = await request(app).post('/api/auth/refresh').send({ refreshToken })

    expect(res.status).toBe(200)
    expect(res.body.data.accessToken).toEqual(expect.any(String))
  })

  it('logout invalidates existing refresh tokens', async () => {
    const { accessToken, refreshToken } = await loginTokens()

    const out = await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${accessToken}`)
    const res = await request(app).post('/api/auth/refresh').send({ refreshToken })

    expect(out.status).toBe(200)
    expect(res.status).toBe(401)
  })
})
