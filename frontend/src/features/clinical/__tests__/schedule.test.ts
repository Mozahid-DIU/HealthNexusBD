import { describe, expect, it } from 'vitest'
import { doseTimes, formatSchedule, slotKeys } from '../schedule'

describe('dose schedules', () => {
  it('writes the 1+0+1 notation with halves', () => {
    expect(formatSchedule([1, 0, 1])).toBe('1+0+1')
    expect(formatSchedule([0.5, 0, 1.5])).toBe('½+0+1½')
  })

  it('names the times of day for three and four slots', () => {
    expect(slotKeys(3)).toEqual(['morning', 'noon', 'night'])
    expect(slotKeys(4)).toEqual(['morning', 'noon', 'evening', 'night'])
  })

  it('lists only the doses to take', () => {
    expect(doseTimes([1, 0, 1])).toEqual([{ slot: 'morning', amount: 1 }, { slot: 'night', amount: 1 }])
    expect(doseTimes([2, 2, 2, 2])).toHaveLength(4)
    expect(doseTimes([1])).toEqual([{ slot: 'morning', amount: 1 }])
  })

  it('gives up on shapes it cannot place', () => {
    expect(doseTimes(undefined)).toBeNull()
    expect(doseTimes([])).toBeNull()
    expect(doseTimes([1, 1])).toBeNull()
    expect(doseTimes([1, 1, 1, 1, 1])).toBeNull()
    expect(doseTimes([1, -1, 1])).toBeNull()
  })
})
