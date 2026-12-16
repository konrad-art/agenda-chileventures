// lib/mcp/tools.ts
// Registro de las herramientas MCP de la agenda. Descripciones en español.

import { z } from 'zod'
import { callBackend } from './backend'
import { MCP_TIMEZONE, PUBLIC_BASE_URL } from './config'
import { buildLinkResult, normalizeSlot, type LinkKind } from './slots'

const SLUG_RE = /^[A-Za-z0-9]{8}$/

type Ctx = { http?: { authInfo?: { token?: string } } }
type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean }

const ok = (data: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] })
const fail = (msg: string): ToolResult => ({ content: [{ type: 'text', text: msg }], isError: true })
const backendError = (r: { status: number; data: any }): ToolResult =>
  fail(typeof r.data?.error === 'string' ? r.data.error : `Error del servicio de agenda (HTTP ${r.status}).`)
const tokenOf = (ctx: Ctx) => ctx.http?.authInfo?.token

const LIST_DESC =
  'Lista los tipos de reunión activos de Chile Ventures con id, nombre, duración, descripción (la que ve el invitado), ' +
  'agent_guide (guía interna de cuándo usar cada tipo), url_meet y url_in_person, más la dirección de la oficina. ' +
  'Lee siempre agent_guide antes de elegir un tipo. Cuando no hay fechas concretas acordadas, prefiere entregar el link ' +
  'general (url_meet o url_in_person) en vez de crear un link a medida.'

const CREATE_DESC =
  'Antes de elegir event_type_id, lee agent_guide de cada tipo (list_meeting_types); si no hay horarios concretos acordados, ' +
  'prefiere el link general del tipo (url_meet / url_in_person) en vez de crear un link a medida.\n\n' +
  'Crea un link a medida de agendamiento para un invitado y devuelve url, slug, expires_at y, para proposal, una URL por ' +
  'horario con su etiqueta en hora de Chile, lista para pegar en un correo. Los horarios van en ISO 8601 con offset; si ' +
  'llegan sin offset se interpretan en hora de Chile (America/Santiago).\n\n' +
  'Formatos de link:\n' +
  '- proposal: ya miraste el calendario y quieres ofrecer 2–5 opciones concretas (el invitado elige una).\n' +
  '- forced: el horario ya está acordado con la persona, o es fuera de la disponibilidad normal. Va con título propio ' +
  '(requiere title y duration_minutes; 1–10 horarios).\n' +
  '- window: "agenda cuando quieras en los próximos N días", para follow-ups sin fecha fija (sin horarios; window_days 2–14).\n' +
  '- Presencial: cuando la reunión debe ser en persona (location in_person). Si no es en la oficina, indica la dirección en address.'

export function registerAgendaTools(server: { registerTool: (...args: any[]) => unknown }) {
  server.registerTool(
    'list_meeting_types',
    { title: 'Tipos de reunión', description: LIST_DESC, inputSchema: z.object({}) },
    async (_args: unknown, ctx: Ctx): Promise<ToolResult> => {
      const token = tokenOf(ctx)
      if (!token) return fail('No autenticado.')
      const r = await callBackend('agent-context', token, { method: 'GET' })
      if (!r.ok) return backendError(r)
      const types = Array.isArray(r.data?.types) ? r.data.types : []
      return ok({
        office_address: r.data?.office_address ?? null,
        types: types.map((t: any) => ({
          ...t,
          url_meet: `${PUBLIC_BASE_URL}/${t.id}`,
          url_in_person: `${PUBLIC_BASE_URL}/${t.id}-p`,
        })),
      })
    },
  )

  server.registerTool(
    'create_custom_link',
    {
      title: 'Crear link a medida',
      description: CREATE_DESC,
      inputSchema: z.object({
        event_type_id: z.string().describe('id del tipo de reunión (ver list_meeting_types)'),
        kind: z.enum(['proposal', 'forced', 'window']),
        slots: z.array(z.string()).max(10).optional()
          .describe('ISO 8601 con offset (sin offset = hora de Chile). proposal: 2–5; forced: 1–10; window: omitir.'),
        duration_minutes: z.number().int().min(5).max(480).optional().describe('Obligatorio en forced (5–480).'),
        title: z.string().optional().describe('Título propio; obligatorio en forced.'),
        window_days: z.number().int().min(2).max(14).optional().describe('Obligatorio en window (2–14).'),
        location: z.enum(['meet', 'in_person']).optional().describe('Por defecto meet.'),
        address: z.string().max(200).optional().describe('Solo in_person; vacío = oficina.'),
        note: z.string().optional(),
        guest_name: z.string().optional(),
        guest_email: z.string().optional(),
        expires_in_days: z.number().int().min(1).max(30).optional(),
        event_tag: z.string().max(80).optional(),
      }),
    },
    async (a: any, ctx: Ctx): Promise<ToolResult> => {
      const token = tokenOf(ctx)
      if (!token) return fail('No autenticado.')

      if (a.kind === 'window' && (a.slots?.length ?? 0) > 0) {
        return fail('Un link de ventana no lleva horarios; usa window_days.')
      }
      if (a.kind === 'forced' && (!a.title?.trim() || !a.duration_minutes)) {
        return fail('Un link forced requiere title y duration_minutes.')
      }
      const rawSlots: string[] = a.slots ?? []
      const normalized: string[] = []
      const bad: string[] = []
      for (const s of rawSlots) {
        const n = normalizeSlot(s, MCP_TIMEZONE)
        if (n) normalized.push(n)
        else bad.push(s)
      }
      if (bad.length) {
        return fail(`Horarios inválidos (usa ISO 8601, p. ej. 2027-01-14T10:00:00-03:00): ${bad.map((b) => JSON.stringify(b)).join(', ')}`)
      }

      normalized.sort((x, y) => new Date(x).getTime() - new Date(y).getTime())
      const mode = a.kind === 'proposal' ? 'standard' : a.kind
      const body: Record<string, unknown> = {
        event_type_id: a.event_type_id,
        mode,
        slots: normalized,
        note: a.note,
        guest_name_hint: a.guest_name,
        guest_email_hint: a.guest_email,
        expires_in_days: a.expires_in_days,
        event_tag: a.event_tag,
        duration_minutes: a.duration_minutes,
        title: a.title,
        window_days: a.window_days,
        location_type: a.location,
        location_address: a.address,
      }
      for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k]

      const r = await callBackend('proposed-link', token, { method: 'POST', body: JSON.stringify(body) })
      if (!r.ok) return backendError(r)
      return ok(buildLinkResult(r.data, a.kind as LinkKind, normalized, MCP_TIMEZONE, PUBLIC_BASE_URL))
    },
  )

  server.registerTool(
    'get_link_status',
    {
      title: 'Estado de un link',
      description: 'Consulta un link a medida por su slug: si se usó, quién agendó y para cuándo, y si expiró.',
      inputSchema: z.object({ slug: z.string().describe('Slug de 8 caracteres alfanuméricos') }),
    },
    async (a: { slug: string }, ctx: Ctx): Promise<ToolResult> => {
      const token = tokenOf(ctx)
      if (!token) return fail('No autenticado.')
      if (!SLUG_RE.test(a.slug)) return fail('Slug inválido: debe tener 8 caracteres alfanuméricos.')
      const r = await callBackend(`proposed-link?slug=${a.slug}&status=1`, token, { method: 'GET' })
      return r.ok ? ok(r.data) : backendError(r)
    },
  )

  server.registerTool(
    'revoke_link',
    {
      title: 'Revocar link',
      description: 'Revoca (expira de inmediato) un link a medida por su slug, si aún no se ha usado.',
      inputSchema: z.object({ slug: z.string().describe('Slug de 8 caracteres alfanuméricos') }),
    },
    async (a: { slug: string }, ctx: Ctx): Promise<ToolResult> => {
      const token = tokenOf(ctx)
      if (!token) return fail('No autenticado.')
      if (!SLUG_RE.test(a.slug)) return fail('Slug inválido: debe tener 8 caracteres alfanuméricos.')
      const r = await callBackend(`proposed-link?slug=${a.slug}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'revoke' }),
      })
      return r.ok ? ok(r.data) : backendError(r)
    },
  )
}
