// Helpers del selector libre de la "cita forzada" (one-time).
// A diferencia de los links propuestos normales, acá los horarios ocupados NO
// se bloquean: solo se marcan como advertencia.

const GRID_START_HOUR = 7
const GRID_END_HOUR = 22
const GRID_STEP_MIN = 15

export interface BusyBlock { start: string; end: string }

/** 07:00 a 22:00 (inclusive) cada 15 minutos, en hora del host. */
export function forcedTimeGrid(): { hour: number; minute: number }[] {
  const out: { hour: number; minute: number }[] = []
  for (let m = GRID_START_HOUR * 60; m <= GRID_END_HOUR * 60; m += GRID_STEP_MIN) {
    out.push({ hour: Math.floor(m / 60), minute: m % 60 })
  }
  return out
}

/** Bloques ocupados que se solapan con [start, start+duration). Tocar el borde no cuenta. */
export function slotConflicts(startIso: string, durationMin: number, busy: BusyBlock[]): BusyBlock[] {
  const s = Date.parse(startIso)
  const e = s + durationMin * 60000
  return busy.filter((b) => Date.parse(b.start) < e && Date.parse(b.end) > s)
}

const DAYS_ES = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function slotLabel(iso: string, tz: string): string {
  const parts: Record<string, string> = {}
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  for (const p of dtf.formatToParts(new Date(iso))) parts[p.type] = p.value
  const y = Number(parts.year), mo = Number(parts.month), d = Number(parts.day)
  const dow = new Date(Date.UTC(y, mo - 1, d, 12)).getUTCDay()
  return `${DAYS_ES[dow]} ${d} ${MONTHS_ES[mo - 1]} · ${parts.hour}:${parts.minute}`
}

/** Texto plano para WhatsApp / Slack / LinkedIn. */
export function buildWhatsappText(opts: {
  url: string
  title: string
  duration: number
  slots: string[]
  hostTz: string
  note?: string | null
}): string {
  const lines: string[] = []
  if (opts.note?.trim()) lines.push(opts.note.trim(), '')
  lines.push(`${opts.title} (${opts.duration} min)`)
  lines.push('Te propongo estos horarios (hora de Chile):')
  for (const s of opts.slots) lines.push(`• ${slotLabel(s, opts.hostTz)}`)
  lines.push('', `Elige el que te acomode y deja tu email acá: ${opts.url}`)
  return lines.join('\n')
}
