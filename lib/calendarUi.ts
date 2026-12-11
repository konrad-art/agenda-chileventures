// lib/calendarUi.ts
// Etiquetas y agrupaciones puras para calendario, fichas y /p/{slug}.

import { DAYS_ES, MONTHS_ES } from './helpers'

const abbr = (s: string) => s.slice(0, 3).toLowerCase()

/** "mar 15 dic · 10:30" */
export function chipLabel(date: Date, hhmm: string): string {
  return `${abbr(DAYS_ES[date.getDay()])} ${date.getDate()} ${abbr(MONTHS_ES[date.getMonth()])} · ${hhmm}`
}

/** null si ya alcanza el mínimo; si no, "Elige N horario(s) más". */
export function selectionHint(count: number, min: number): string | null {
  const missing = min - count
  if (missing <= 0) return null
  return missing === 1 ? 'Elige 1 horario más' : `Elige ${missing} horarios más`
}

export function createLabel(count: number): string {
  return count === 0 ? 'Crear link' : `Crear link (${count})`
}

export function counterLabel(count: number, max: number): string {
  return `${count} de ${max}`
}

/** "Martes 15" */
export function dayTitle(date: Date): string {
  return `${DAYS_ES[date.getDay()]} ${date.getDate()}`
}

/** "‹ Diciembre" */
export function monthBackLabel(date: Date): string {
  return `‹ ${MONTHS_ES[date.getMonth()]}`
}

/** Agrupa ISOs por día local en `tz`, en orden de entrada, conservando el índice original. */
export function groupSlotsByDay(
  isos: string[],
  tz: string,
): { dayLabel: string; items: { iso: string; idx: number }[] }[] {
  const keyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
  const labelFmt = new Intl.DateTimeFormat('es-CL', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' })
  const groups: { key: string; dayLabel: string; items: { iso: string; idx: number }[] }[] = []
  isos.forEach((iso, idx) => {
    const d = new Date(iso)
    const key = keyFmt.format(d)
    let g = groups.find((x) => x.key === key)
    if (!g) {
      g = { key, dayLabel: labelFmt.format(d), items: [] }
      groups.push(g)
    }
    g.items.push({ iso, idx })
  })
  return groups.map(({ dayLabel, items }) => ({ dayLabel, items }))
}

/** Próximo (dir=1) o anterior (dir=-1) día que cumple `isOpen`, buscando hasta `maxDays`. */
export function findOpenDay(
  from: Date,
  dir: 1 | -1,
  isOpen: (d: Date) => boolean,
  maxDays = 90,
): Date | null {
  for (let i = 1; i <= maxDays; i++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + dir * i)
    if (isOpen(d)) return d
  }
  return null
}
