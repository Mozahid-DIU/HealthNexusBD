import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.ts'

const app = createApp()

describe('request body errors', () => {
  it('answers 413, not 500, for a JSON body over the size limit', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ identifier: 'a@b.cd', password: 'x'.repeat(2 * 1024 * 1024) }))

    expect(res.status).toBe(413)
    expect(res.body.success).toBe(false)
  })

  it('answers 400 for a body that is not valid JSON', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"identifier":')

    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/not valid JSON/)
  })
})
