// lib/mcp/slots.ts
// Normalización de horarios y armado del resultado de create_custom_link.
// Sin dependencias: usa Intl para resolver el offset de la zona horaria.

const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i
const NAIVE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/

// Offset (ms) de `tz` respecto de UTC en el instante `utcMs` (positivo al este).
function tzOffsetMs(utcMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs))
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'))
  return asUtc - Math.floor(utcMs / 1000) * 1000
}

export function normalizeSlot(input: string, tz: string): string | null {
  const s = (input ?? '').trim()
  if (!s) return null

  if (HAS_OFFSET.test(s)) {
    const d = new Date(s)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }

  const m = NAIVE.exec(s)
  if (!m) return null
  const [y, mo, d, h, mi, sec] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(Number)
  const guess = Date.UTC(y, mo - 1, d, h, mi, sec)
  const check = new Date(guess)
  // Rechaza fechas imposibles (p. ej. 31 de febrero), que Date desplazaría.
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d ||
      h > 23 || mi > 59 || sec > 59) return null

  // Se prueban los offsets vigentes un día antes y un día después. Hora ambigua (fin de
  // horario de verano): gana la primera ocurrencia. Hora inexistente (salto de septiembre,
  // p. ej. 00:30 que pasa de 00:00 a 01:00): se corre hacia adelante usando el offset previo
  // (00:30 -> 01:30 local).
  const o1 = tzOffsetMs(guess - 86400000, tz)
  const o2 = tzOffsetMs(guess + 86400000, tz)
  for (const o of o1 === o2 ? [o1] : [o1, o2]) {
    const cand = guess - o
    if (tzOffsetMs(cand, tz) === o) return new Date(cand).toISOString()
  }
  return new Date(guess - o1).toISOString()
}

export function slotLabel(isoUtc: string, tz: string): string {
  const s = new Intl.DateTimeFormat('es-CL', {
    timeZone: tz, weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(isoUtc))
  // "jue, 14 ene, 10:00" → "jue 14 ene, 10:00"
  return s.replace(/\./g, '').replace(/^(\S+?),\s*/, '$1 ').replace(/\s+/g, ' ').trim()
}

export type LinkKind = 'proposal' | 'forced' | 'window'

export function buildLinkResult(
  api: { slug: string; url: string; expires_at: string },
  kind: LinkKind,
  slots: string[],
  tz: string,
  _base?: string, // sin uso: las URLs por horario siguen la `url` que devuelve el backend
): { url: string; slug: string; expires_at: string; slot_links?: { label: string; url: string }[] } {
  const out: { url: string; slug: string; expires_at: string; slot_links?: { label: string; url: string }[] } = {
    url: api.url,
    slug: api.slug,
    expires_at: api.expires_at,
  }
  if (kind === 'proposal') {
    // El backend guarda los horarios ordenados cronológicamente; `?t=i` indexa ese arreglo.
    const sorted = [...slots].sort((x, y) => new Date(x).getTime() - new Date(y).getTime())
    out.slot_links = sorted.map((s, i) => ({ label: slotLabel(s, tz), url: `${api.url}?t=${i}` }))
  }
  return out
}
