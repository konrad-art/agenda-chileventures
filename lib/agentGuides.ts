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
