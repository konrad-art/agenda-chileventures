// lib/location.ts
// Helpers de lugar de reunión (Meet / presencial) y resolución de URLs /{tipo}-p.

export type LocationType = 'meet' | 'in_person'

const RESERVED_IDS = new Set([
  'mcp', 'oauth', 'p', 'admin', 'login', 'api', 'auth', 'reschedule', 'preview-email', 'zz-preview',
])

/** IDs que no pueden usarse como id de tipo de evento: terminan en `-p` o son rutas reservadas. */
export function isReservedTypeId(id: string): boolean {
  return id.endsWith('-p') || RESERVED_IDS.has(id)
}

/** Match exacto gana; si no, sufijo `-p` cuya base es un tipo activo => presencial. */
export function resolveTypeParam(
  param: string,
  activeIds: string[],
): { typeId: string; inPerson: boolean } | null {
  if (activeIds.includes(param)) return { typeId: param, inPerson: false }
  if (param.endsWith('-p')) {
    const base = param.slice(0, -2)
    if (base && activeIds.includes(base)) return { typeId: base, inPerson: true }
  }
  return null
}

export function locationLabel(type: LocationType, address: string | null): string {
  return type === 'in_person' ? `Presencial · ${address ?? ''}` : 'Google Meet'
}

export function mapsUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
}
