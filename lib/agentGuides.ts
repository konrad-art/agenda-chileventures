// lib/agentGuides.ts
// Helpers para la sección "guías para Claude" de Configuración.

export const AGENT_GUIDE_MAX = 1000
export const OFFICE_ADDRESS_MAX = 200

export interface GuideChange {
  event_type_id: string
  agent_guide: string
}

/**
 * Compara las guías guardadas con los borradores y devuelve solo las que cambiaron.
 * Una guía vacía (tras trim) se envía como '' (el backend la borra).
 * Ids sin borrador se ignoran.
 */
export function diffGuides(
  original: Record<string, string | null | undefined>,
  drafts: Record<string, string>,
): GuideChange[] {
  const changes: GuideChange[] = []
  for (const [id, draft] of Object.entries(drafts)) {
    const next = draft.trim()
    const prev = (original[id] ?? '').trim()
    if (next !== prev) changes.push({ event_type_id: id, agent_guide: next })
  }
  return changes
}

/**
 * Tras recargar desde el servidor: conserva los borradores sucios (distintos de lo
 * guardado antes) de los tipos que siguen presentes; el resto toma el valor del servidor.
 * Tipos que ya no vienen del servidor desaparecen; tipos nuevos entran con su guía.
 */
export function mergeGuideDrafts(
  prevOriginal: Record<string, string | null | undefined>,
  prevDrafts: Record<string, string>,
  nextOriginal: Record<string, string | null | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const id of Object.keys(nextOriginal)) {
    const draft = prevDrafts[id]
    const dirty = draft !== undefined && draft.trim() !== (prevOriginal[id] ?? '').trim()
    out[id] = dirty ? draft : (nextOriginal[id] ?? '')
  }
  return out
}
