// lib/calendarUi.test.ts
// Run: npx tsx lib/calendarUi.test.ts

import {
  chipLabel, selectionHint, createLabel, counterLabel, dayTitle, monthBackLabel, groupSlotsByDay, findOpenDay,
} from './calendarUi'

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

const d15 = new Date(2026, 11, 15)

console.log('etiquetas')
assert('chipLabel', chipLabel(d15, '10:30'), 'mar 15 dic · 10:30')
assert('selectionHint falta 1', selectionHint(1, 2), 'Elige 1 horario más')
assert('selectionHint faltan 2', selectionHint(0, 2), 'Elige 2 horarios más')
assert('selectionHint completo', selectionHint(2, 2), null)
assert('createLabel 0', createLabel(0), 'Crear link')
assert('createLabel 3', createLabel(3), 'Crear link (3)')
assert('counterLabel', counterLabel(2, 5), '2 de 5')
assert('dayTitle', dayTitle(d15), 'Martes 15')
assert('monthBackLabel', monthBackLabel(d15), '‹ Diciembre')

console.log('groupSlotsByDay')
const isos = ['2026-12-15T13:30:00Z', '2026-12-15T18:00:00Z', '2026-12-17T19:00:00Z']
const g = groupSlotsByDay(isos, 'America/Santiago')
assert('2 grupos', g.length, 2)
assert('idx grupo 1', g[0].items.map((i) => i.idx), [0, 1])
assert('idx grupo 2', g[1].items.map((i) => i.idx), [2])
assert('dayLabel contiene 15 de diciembre', g[0].dayLabel.includes('15 de diciembre'), true)

const madrid = groupSlotsByDay(['2026-12-15T13:30:00Z', '2026-12-15T23:30:00Z'], 'Europe/Madrid')
assert('Madrid: 23:30Z cae en otro día', madrid.length, 2)
assert('Madrid: segundo grupo es el 16', madrid[1].dayLabel.includes('16 de diciembre'), true)
assert('Madrid: conserva idx', madrid[1].items[0].idx, 1)

console.log('findOpenDay')
const weekday = (d: Date) => d.getDay() !== 0 && d.getDay() !== 6
assert('viernes 18 → siguiente es lunes 21', findOpenDay(new Date(2026, 11, 18), 1, weekday)?.getDate(), 21)
assert('lunes 21 → anterior es viernes 18', findOpenDay(new Date(2026, 11, 21), -1, weekday)?.getDate(), 18)
assert('cruza de mes', findOpenDay(new Date(2026, 11, 31), 1, weekday)?.getMonth(), 0)
assert('sin días abiertos → null', findOpenDay(new Date(2026, 11, 15), 1, () => false), null)
const prevLimit = new Date(2026, 11, 15)
assert('respeta límite (no antes de hoy)', findOpenDay(new Date(2026, 11, 15), -1, (d) => d >= prevLimit), null)

console.log(`\n${passed} ok, ${failed} fallidos`)
process.exit(failed ? 1 : 0)
