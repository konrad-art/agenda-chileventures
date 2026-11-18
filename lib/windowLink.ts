// lib/windowLink.ts
// Links QR "window": el backend calcula `window_end` (instante ISO = medianoche
// local del host que cierra la ventana). El frontend solo compara contra él.

/** true si el día (su inicio, en TZ del host) cae antes del fin de la ventana. */
export function isDayBeforeWindowEnd(dayStartInHostTz: Date, windowEndIso: string): boolean {
  return dayStartInHostTz.getTime() < Date.parse(windowEndIso)
}
