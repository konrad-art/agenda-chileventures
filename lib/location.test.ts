// lib/location.test.ts
// Run: npx tsx lib/location.test.ts

import { resolveTypeParam, isReservedTypeId, locationLabel, mapsUrl, normalizeAddress, isOffSite } from './location'

let passed = 0
let failed = 0

function assert(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) {
    passed++
    console.log(`  ✅ ${name}`)
  } else {
    failed++
    console.log(`  ❌ ${name}\n     expected: ${JSON.stringify(expected)}\n     actual:   ${JSON.stringify(actual)}`)
  }
}

console.log('resolveTypeParam')
assert('exacto gana', resolveTypeParam('short-intro-call', ['short-intro-call', 'intro']), { typeId: 'short-intro-call', inPerson: false })
assert('sufijo -p', resolveTypeParam('intro-p', ['intro']), { typeId: 'intro', inPerson: true })
assert('-p sin tipos', resolveTypeParam('intro-p', []), null)
assert('inexistente', resolveTypeParam('nope', ['intro']), null)
assert('exacto antes que -p', resolveTypeParam('intro-p', ['intro-p', 'intro']), { typeId: 'intro-p', inPerson: false })

console.log('isReservedTypeId')
assert('deep-p', isReservedTypeId('deep-p'), true)
assert('mcp', isReservedTypeId('mcp'), true)
assert('oauth', isReservedTypeId('oauth'), true)
assert('deep', isReservedTypeId('deep'), false)

console.log('location')
assert('label presencial', locationLabel('in_person', 'X'), 'Presencial · X')
assert('label meet', locationLabel('meet', null), 'Google Meet')
assert('mapsUrl', mapsUrl('Av. A 1, Santiago'), 'https://www.google.com/maps/search/?api=1&query=Av.%20A%201%2C%20Santiago')

console.log('normalizeAddress / isOffSite')
const OFFICE = 'Los Militares 4611, piso 17, Las Condes'
assert('normaliza', normalizeAddress('  Los  MILITARES\t4611 '), 'los militares 4611')
assert('meet nunca off-site', isOffSite('meet', 'Otra 1', OFFICE), false)
assert('presencial en oficina', isOffSite('in_person', '  los militares 4611,  PISO 17, las condes ', OFFICE), false)
assert('presencial otra dirección', isOffSite('in_person', 'Av. Apoquindo 3000', OFFICE), true)
assert('presencial vacía = oficina', isOffSite('in_person', '   ', OFFICE), false)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
