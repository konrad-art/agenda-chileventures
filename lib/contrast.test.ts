// lib/contrast.test.ts
// Run: npx tsx lib/contrast.test.ts
// Lee los tokens de app/globals.css (claro y oscuro) y verifica contraste WCAG.

import { readFileSync } from 'fs'
import { join } from 'path'

let passed = 0
let failed = 0

function check(name: string, ok: boolean, detail: string) {
  if (ok) {
    passed++
    console.log(`  ✅ ${name}`)
  } else {
    failed++
    console.log(`  ❌ ${name} — ${detail}`)
  }
}

const css = readFileSync(join(__dirname, '..', 'app', 'globals.css'), 'utf8')

function block(re: RegExp): string {
  const m = css.match(re)
  return m ? m[1] : ''
}

function vars(src: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of src.matchAll(/--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\b/g)) out[m[1]] = m[2]
  return out
}

const light = vars(block(/:root\s*\{([\s\S]*?)\n\}/))
const darkOnly = vars(block(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([\s\S]*?)\n {2}\}/))
const dark = { ...light, ...darkOnly }

function lum(hex: string): number {
  let h = hex.replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  const lin = ch.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)))
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
}

function ratio(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const pairs: [string, string, number][] = [
  ['text', 'surface', 4.5],
  ['text-secondary', 'surface', 4.5],
  ['text-tertiary', 'surface', 4.5],
  ['text-tertiary', 'bg', 4.5],
  ['off', 'surface', 3],
  ['on-accent', 'accent', 4.5],
  ['accent-text', 'surface', 4.5],
  ['warn-text', 'warn-fill', 4.5],
  ['warn-sel-text', 'warn-sel-fill', 4.5],
  ['text', 'surface-alt', 4.5],
  ['error', 'surface', 4.5],
]

for (const [themeName, t] of [['claro', light], ['oscuro', dark]] as const) {
  console.log(themeName)
  check('bloque oscuro presente', themeName === 'claro' || Object.keys(darkOnly).length > 0, 'falta @media dark')
  for (const [fg, bg, min] of pairs) {
    const a = t[fg]
    const b = t[bg]
    if (!a || !b) {
      check(`${fg}/${bg} ≥ ${min}`, false, `falta --${!a ? fg : bg}`)
      continue
    }
    const r = ratio(a, b)
    check(`${fg}/${bg} ≥ ${min} (${r.toFixed(2)})`, r >= min, `${a} sobre ${b} = ${r.toFixed(2)}`)
  }
}

console.log(`\n${passed} ok, ${failed} fallidos`)
process.exit(failed ? 1 : 0)
