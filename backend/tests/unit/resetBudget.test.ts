import { describe, expect, it } from 'vitest'
import { RESET_CODES_PER_HOUR, createResetBudget, resetLimitKey } from '../../src/modules/auth/resetBudget.ts'

function clockAt(start = 1_000_000_000) {
  const clock = { t: start }
  return { clock, now: () => clock.t }
}

describe('reset code budget', () => {
  it('counts one email or number however it is typed', () => {
    expect(resetLimitKey('You@Test.bd ')).toBe('email:you@test.bd')
    expect(resetLimitKey('+880 1711-000000')).toBe(resetLimitKey('01711000000'))
    expect(resetLimitKey('০১৭১১০০০০০০')).toBe(resetLimitKey('01711000000'))
  })

  it('stops at five codes an hour for that address, and frees up after the hour', () => {
    const { clock, now } = clockAt()
    const budget = createResetBudget(now)
    for (let i = 0; i < RESET_CODES_PER_HOUR; i++) {
      expect(budget.take('you@test.bd').kind).toBe('go')
      clock.t += 61_000
    }
    expect(budget.take('YOU@test.bd').kind).toBe('limit')
    expect(budget.take('other@test.bd').kind).toBe('go')

    clock.t += 60 * 60_000
    expect(budget.take('you@test.bd').kind).toBe('go')
  })

  it('does not count a request inside the one-minute wait (rapid taps cannot lock anyone out)', () => {
    const { clock, now } = clockAt()
    const budget = createResetBudget(now)
    expect(budget.take('you@test.bd').kind).toBe('go')
    for (let i = 0; i < 10; i++) expect(budget.take('you@test.bd').kind).toBe('wait')
    clock.t += 61_000
    expect(budget.take('you@test.bd').kind).toBe('go')
  })

  it('gives back a code that could not be delivered', () => {
    const { clock, now } = clockAt()
    const budget = createResetBudget(now)
    for (let i = 0; i < RESET_CODES_PER_HOUR; i++) {
      const turn = budget.take('01711000000')
      if (turn.kind === 'go') turn.release()
      clock.t += 1_000
    }
    expect(budget.take('01711000000').kind).toBe('go')
  })
})
