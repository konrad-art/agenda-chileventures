// lib/forcedSlots.test.ts
// Run: npx tsx lib/forcedSlots.test.ts

import { forcedTimeGrid, slotConflicts, buildWhatsappText } from './forcedSlots'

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

console.log('forcedTimeGrid')
const grid = forcedTimeGrid()
assert('61 entradas (07:00–22:00 cada 15)', grid.length, 61)
assert('primera 07:00', grid[0], { hour: 7, minute: 0 })
assert('segunda 07:15', grid[1], { hour: 7, minute: 15 })
assert('última 22:00', grid[grid.length - 1], { hour: 22, minute: 0 })

console.log('slotConflicts')
const start = '2026-12-01T13:00:00Z' // 60 min → termina 14:00Z
assert('bloque que solo toca el borde final → sin choque',
  slotConflicts(start, 60, [{ start: '2026-12-01T14:00:00Z', end: '2026-12-01T15:00:00Z' }]), [])
assert('bloque que termina justo al inicio → sin choque',
  slotConflicts(start, 60, [{ start: '2026-12-01T12:00:00Z', end: '2026-12-01T13:00:00Z' }]), [])
const partial = { start: '2026-12-01T13:30:00Z', end: '2026-12-01T14:30:00Z' }
assert('solape parcial → 1 choque', slotConflicts(start, 60, [partial]), [partial])
assert('sin busy → sin choque', slotConflicts(start, 60, []), [])

console.log('buildWhatsappText')
const text = buildWhatsappText({
  url: 'https://agenda.example.com/p/AbCdEfGh',
  title: 'Reunión con Acme',
  duration: 60,
  slots: ['2026-12-01T13:00:00Z', '2026-12-02T15:30:00Z'],
  hostTz: 'America/Santiago',
  note: 'Nos vemos!',
})
assert('incluye la URL', text.includes('https://agenda.example.com/p/AbCdEfGh'), true)
assert('incluye el título', text.includes('Reunión con Acme'), true)
assert('incluye "60 min"', text.includes('60 min'), true)
assert('incluye la nota', text.includes('Nos vemos!'), true)
assert('una línea por slot (•)', text.split('\n').filter((l) => l.startsWith('•')).length, 2)
assert('hora en TZ host (13:00Z = 10:00 Santiago verano)', text.includes('10:00'), true)

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
