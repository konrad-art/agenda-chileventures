// lib/windowLink.test.ts
// Run: npx tsx lib/windowLink.test.ts

import { isDayBeforeWindowEnd } from './windowLink'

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

console.log('isDayBeforeWindowEnd')
const windowEnd = '2026-11-25T03:00:00Z' // medianoche local (-03:00) que termina el 24
assert('día 24 (último día de la ventana) → true',
  isDayBeforeWindowEnd(new Date('2026-11-24T00:00:00-03:00'), windowEnd), true)
assert('día 25 (fuera de la ventana) → false',
  isDayBeforeWindowEnd(new Date('2026-11-25T00:00:00-03:00'), windowEnd), false)
assert('día 23 → true',
  isDayBeforeWindowEnd(new Date('2026-11-23T00:00:00-03:00'), windowEnd), true)

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
