// lib/mcp/slots.test.ts
// Run: npx tsx lib/mcp/slots.test.ts

import { normalizeSlot, slotLabel, buildLinkResult } from './slots'

let failed = 0
function assert(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failed++
  console.log(ok ? `  ✅ ${name}` : `  ❌ ${name}\n     expected: ${JSON.stringify(expected)}\n     actual:   ${JSON.stringify(actual)}`)
}

const TZ = 'America/Santiago'
console.log('normalizeSlot')
assert('verano UTC-3', normalizeSlot('2027-01-14T10:00', TZ), '2027-01-14T13:00:00.000Z')
assert('invierno UTC-4', normalizeSlot('2027-06-14T10:00', TZ), '2027-06-14T14:00:00.000Z')
assert('offset explícito', normalizeSlot('2027-01-14T10:00:00-05:00', TZ), '2027-01-14T15:00:00.000Z')
assert('Z', normalizeSlot('2027-01-14T10:00:00Z', TZ), '2027-01-14T10:00:00.000Z')
assert('inválido', normalizeSlot('mañana', TZ), null)
assert('vacío', normalizeSlot('', TZ), null)
assert('fecha imposible', normalizeSlot('2027-02-31T10:00', TZ), null)

console.log('slotLabel')
const label = slotLabel('2027-01-14T13:00:00.000Z', TZ)
assert('contiene 10:00', label.includes('10:00'), true)
assert('contiene 14', label.includes('14'), true)

console.log('buildLinkResult')
const api = { slug: 'abcd1234', url: 'https://x.test/p/abcd1234', expires_at: '2027-01-20T00:00:00Z' }
const a = '2027-01-14T13:00:00.000Z'
const b = '2027-01-15T13:00:00.000Z'
const p = buildLinkResult(api, 'proposal', [a, b], TZ, 'https://base.test')
assert('proposal 2 slot_links', p.slot_links?.length, 2)
assert('slot_links[1] termina en ?t=1', p.slot_links?.[1].url, 'https://base.test/p/abcd1234?t=1')
assert('url principal del backend', p.url, api.url)
assert('window sin slot_links', buildLinkResult(api, 'window', [], TZ, 'https://base.test').slot_links, undefined)
assert('forced sin slot_links', buildLinkResult(api, 'forced', [a], TZ, 'https://base.test').slot_links, undefined)

console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
