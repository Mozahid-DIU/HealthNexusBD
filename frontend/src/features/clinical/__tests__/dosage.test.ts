import { describe, expect, it } from 'vitest'
import { plainFrequency } from '../dosage'

describe('plainFrequency', () => {
  it.each([
    ['PRN', 'when needed', 'প্রয়োজনে'],
    ['SOS', 'when needed', 'প্রয়োজনে'],
    ['OD', 'once a day', 'দিনে ১ বার'],
    ['BD', 'twice a day', 'দিনে ২ বার'],
    ['TDS', '3 times a day', 'দিনে ৩ বার'],
    ['QID', '4 times a day', 'দিনে ৪ বার'],
    ['HS', 'at bedtime', 'ঘুমানোর আগে'],
    ['Weekly', 'once a week', 'সপ্তাহে ১ বার'],
    ['1+0+1', 'morning and night', 'সকাল ও রাতে'],
    ['1+1+1', '3 times a day', 'দিনে ৩ বার'],
    ['1+1+1+1', '4 times a day', 'দিনে ৪ বার'],
    ['0+0+1', 'at night', 'রাতে'],
    ['1+0+0', 'in the morning', 'সকালে'],
    ['1+1+0', 'morning and noon', 'সকাল ও দুপুরে'],
    ['1+0+1+1', 'morning, evening and night', 'সকাল, সন্ধ্যা ও রাতে'],
  ])('reads %s as plain words in English and Bangla', (code, en, bn) => {
    expect(plainFrequency(code, 'en')).toBe(en)
    expect(plainFrequency(code, 'bn')).toBe(bn)
  })

  it('ignores case, dots and spacing', () => {
    expect(plainFrequency(' b.d. ', 'en')).toBe('twice a day')
    expect(plainFrequency('tds', 'en')).toBe('3 times a day')
  })

  it('says how many when a dose is not one tablet', () => {
    expect(plainFrequency('½+0+½', 'en')).toBe('morning ½, night ½')
    expect(plainFrequency('2+0+2', 'bn')).toBe('সকাল ২, রাত ২')
  })

  it('combines a schedule with food timing and as-needed', () => {
    expect(plainFrequency('1+0+1 pc', 'en')).toBe('morning and night, after food')
    expect(plainFrequency('1+0+1 AC', 'bn')).toBe('সকাল ও রাতে, খাবারের আগে')
    expect(plainFrequency('½+0+½ SOS', 'en')).toBe('morning ½, night ½, when needed')
  })

  it('reads an hourly interval', () => {
    expect(plainFrequency('Q8H', 'en')).toBe('every 8 hours')
    expect(plainFrequency('q8h', 'bn')).toBe('প্রতি ৮ ঘণ্টা পর পর')
  })

  it('returns null for anything it does not fully understand, so it is shown unchanged', () => {
    expect(plainFrequency('twice daily after meals', 'en')).toBeNull()
    expect(plainFrequency('BD for pain', 'en')).toBeNull()
    expect(plainFrequency('0+0+0', 'en')).toBeNull()
    expect(plainFrequency('1+0+1+1+1', 'en')).toBeNull()
    expect(plainFrequency('', 'en')).toBeNull()
    expect(plainFrequency(undefined, 'en')).toBeNull()
  })
})
