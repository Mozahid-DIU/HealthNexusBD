import { words } from './retrieval.ts'

/**
 * Identity keys for brands and generics: a port of brand_key / generic_key in
 * ml/rx/retrieval.py (tests/unit/rxKeys.test.ts checks both agree on 400 registry names).
 */

/** Salt, ester and hydrate words: "Cetirizine Hydrochloride" is the same medicine as "Cetirizine Dihydrochloride". */
const SALT_WORDS = new Set([
  'hydrochloride', 'dihydrochloride', 'hcl', 'sodium', 'potassium', 'calcium', 'magnesium',
  'besilate', 'besylate', 'maleate', 'fumarate', 'tartrate', 'succinate', 'mesylate', 'mesilate',
  'acetate', 'trihydrate', 'monohydrate', 'dihydrate', 'hydrate', 'sulphate', 'sulfate',
  'phosphate', 'hyclate', 'propionate', 'dipropionate', 'valerate', 'furoate', 'medoxomil',
  'axetil', 'bitartrate', 'disodium', 'bromide', 'usp', 'bp', 'anhydrous', 'hydrobromide',
])

const FORM_TAIL =
  /(\s+(f\.?\s?c\.?|film[- ]coated|tablets?|capsules?|syrup|suspension|ointment|cream|gel|injection|drops?|inhaler|sachet))+$/i
const STRENGTH_TOKEN = /^\p{Nd}+(mg|mcg|g|gm|ml|iu|%)?$/u
const QUALIFIER = /\s*\([^)]*\)/g

/**
 * Brand identity: 'Seclo 20', 'SECLO' and 'Seclo Capsule' are one brand. Only strength
 * numbers and trailing form words are dropped; letters stay ('B-Cef' is not 'Cef').
 */
export function brandKey(name: string): string {
  const base = name.replace(FORM_TAIL, '').trim() || name
  const key = words(base).filter((w) => !STRENGTH_TOKEN.test(w)).join(' ')
  return key || words(name).join(' ')
}

function stripQualifier(name: string): string {
  const stripped = name.replace(QUALIFIER, '').replace(/\s+/g, ' ').trim()
  return stripped || name.trim()
}

function ingredientKey(name: string): string {
  const all = words(stripQualifier(name))
  const tokens = all.filter((t) => !SALT_WORDS.has(t))
  return (tokens.length ? tokens : all).join(' ')
}

/** Order- and salt-insensitive: 'Paracetamol + Caffeine' equals 'Caffeine + Paracetamol'. */
export function genericKey(generic: string): string {
  return generic
    .split(/\s*\+\s*/)
    .filter((p) => p.trim())
    .map(ingredientKey)
    .filter(Boolean)
    .sort()
    .join(' + ')
}
