// lib/safeNext.test.ts
// Run: npx tsx lib/safeNext.test.ts

import { safeNextPath } from './safeNext'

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

console.log('acepta rutas relativas del mismo origen')
assert('consent con query', safeNextPath('/oauth/consent?authorization_id=abc-123'), '/oauth/consent?authorization_id=abc-123')
assert('admin', safeNextPath('/admin'), '/admin')
assert('raíz', safeNextPath('/'), '/')
assert('hash', safeNextPath('/admin#x'), '/admin#x')

console.log('rechaza destinos externos o raros')
assert('null', safeNextPath(null), null)
assert('undefined', safeNextPath(undefined), null)
assert('vacío', safeNextPath(''), null)
assert('protocol-relative', safeNextPath('//evil.com'), null)
assert('protocol-relative con path', safeNextPath('//evil.com/oauth/consent'), null)
assert('absoluta https', safeNextPath('https://evil.com'), null)
assert('absoluta javascript', safeNextPath('javascript:alert(1)'), null)
assert('relativa sin slash', safeNextPath('admin'), null)
assert('backslash', safeNextPath('/\\evil.com'), null)
assert('tab', safeNextPath('/\t/evil.com'), null)
assert('newline', safeNextPath('/admin\nx'), null)
assert('demasiado largo', safeNextPath('/' + 'a'.repeat(3000)), null)

console.log(`\n${passed} ok, ${failed} fallidos`)
process.exit(failed ? 1 : 0)
