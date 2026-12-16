// lib/agentGuides.test.ts
// Run: npx tsx lib/agentGuides.test.ts

import { diffGuides, mergeGuideDrafts } from './agentGuides'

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

console.log('diffGuides')
assert('sin cambios', diffGuides({ a: 'x' }, { a: 'x' }), [])
assert('null original y borrador vacío = sin cambio', diffGuides({ a: null }, { a: '' }), [])
assert('undefined original y borrador vacío = sin cambio', diffGuides({}, { a: '  ' }), [])
assert('nueva guía', diffGuides({ a: null }, { a: ' hola ' }), [{ event_type_id: 'a', agent_guide: 'hola' }])
assert('borrar guía', diffGuides({ a: 'x' }, { a: '' }), [{ event_type_id: 'a', agent_guide: '' }])
assert('solo cambiados', diffGuides({ a: 'x', b: 'y' }, { a: 'x', b: 'z' }), [{ event_type_id: 'b', agent_guide: 'z' }])
assert('espacios finales no cuentan', diffGuides({ a: 'x' }, { a: 'x  ' }), [])

console.log('mergeGuideDrafts')
assert('conserva borrador sucio', mergeGuideDrafts({ a: 'x' }, { a: 'editado' }, { a: 'x' }), { a: 'editado' })
assert('borrador limpio toma valor del servidor', mergeGuideDrafts({ a: 'x' }, { a: 'x' }, { a: 'nuevo' }), { a: 'nuevo' })
assert('tipo que desaparece se va', mergeGuideDrafts({ a: 'x', b: 'y' }, { a: 'x', b: 'z' }, { a: 'x' }), { a: 'x' })
assert('tipo nuevo entra con su guía', mergeGuideDrafts({ a: 'x' }, { a: 'x' }, { a: 'x', b: 'g' }), { a: 'x', b: 'g' })
assert('tipo nuevo sin guía = vacío', mergeGuideDrafts({}, {}, { b: null }), { b: '' })
assert('borrar guía sin guardar se conserva', mergeGuideDrafts({ a: 'x' }, { a: '' }, { a: 'x' }), { a: '' })

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
