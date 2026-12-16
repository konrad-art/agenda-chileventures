// lib/proposalEmail.test.ts
// Run: npx tsx lib/proposalEmail.test.ts

import { buildProposalEmail } from './proposalEmail'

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

const base = {
  url: 'https://agenda.example.com/p/abc',
  slots: ['2026-12-21T13:00:00Z', '2026-12-22T14:00:00Z'],
  hostTz: 'America/Santiago',
  eventTypeName: 'Catchup',
  duration: 30,
}

console.log('sin location')
{
  const { html, text } = buildProposalEmail(base)
  assert('html sin Lugar', html.includes('Lugar'), false)
  assert('text sin Lugar', text.includes('Lugar'), false)
}
console.log('location meet')
{
  const { html, text } = buildProposalEmail({ ...base, location: { type: 'meet', address: null } })
  assert('meet: html sin Lugar', html.includes('Lugar'), false)
  assert('meet: text sin Lugar', text.includes('Lugar'), false)
}
console.log('location in_person')
{
  const addr = 'Los Militares 4611, piso 17, Las Condes'
  const { html, text } = buildProposalEmail({ ...base, location: { type: 'in_person', address: addr } })
  assert('html Lugar', html.includes('Lugar'), true)
  assert('html dirección', html.includes(addr), true)
  assert('html link maps', html.includes('https://www.google.com/maps/search/?api=1&amp;query='), true)
  assert('text Lugar + dirección', text.includes(`Lugar: ${addr}`), true)
}
console.log('escape')
{
  const { html } = buildProposalEmail({ ...base, location: { type: 'in_person', address: 'Calle <b>1</b>' } })
  assert('< escapado', html.includes('Calle &lt;b&gt;1&lt;/b&gt;'), true)
  assert('sin tag crudo', html.includes('<b>1</b>'), false)
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
