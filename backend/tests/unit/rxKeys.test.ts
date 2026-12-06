import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { brandKey, genericKey } from '../../src/services/rx/keys.ts'

/** Written by ml/data/scripts/export_backend_index.py from the Python implementation. */
const parity = JSON.parse(readFileSync(resolve(__dirname, '../../data/key-parity.json'), 'utf8')) as {
  brands: Array<[string, string]>
  generics: Array<[string, string]>
}

describe('brand and generic keys', () => {
  it('match the Python keys for every sampled registry brand', () => {
    const wrong = parity.brands.filter(([name, key]) => brandKey(name) !== key)
    expect(wrong).toEqual([])
  })

  it('match the Python keys for every sampled generic', () => {
    const wrong = parity.generics.filter(([name, key]) => genericKey(name) !== key)
    expect(wrong).toEqual([])
  })

  it('treat strength and form words as the same brand but keep letters apart', () => {
    expect(brandKey('Seclo-20')).toBe(brandKey('SECLO capsule'))
    expect(brandKey('B-Cef')).not.toBe(brandKey('Cef'))
  })

  it('ignore salts and ingredient order', () => {
    expect(genericKey('Cetirizine Hydrochloride')).toBe(genericKey('Cetirizine Dihydrochloride'))
    expect(genericKey('Paracetamol + Caffeine')).toBe(genericKey('Caffeine + Paracetamol'))
    expect(genericKey('Paracetamol')).not.toBe(genericKey('Ibuprofen'))
  })
})
