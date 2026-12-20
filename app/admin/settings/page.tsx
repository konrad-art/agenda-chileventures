'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { Config, EventType, ExtraField } from '@/lib/types'
import { renderTemplate, validateTemplate, TemplateContext } from '@/lib/calendarTemplate'
import ProposedSlotsModal from '@/components/ProposedSlotsModal'
import ForcedSlotsModal from '@/components/ForcedSlotsModal'
import { isReservedTypeId } from '@/lib/location'
import { diffGuides, mergeGuideDrafts, AGENT_GUIDE_MAX, OFFICE_ADDRESS_MAX } from '@/lib/agentGuides'

const RESERVED_ID_MSG = 'Ese ID está reservado (no puede terminar en -p ni ser una ruta del sistema)'

interface AgentContextType { id: string; name: string; duration: number; description: string; agent_guide: string | null }
interface AgentContext { office_address: string; types: AgentContextType[] }

const AGENT_CONTEXT_URL = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/agent-context`

async function agentContextRequest(method: 'GET' | 'PUT', body?: unknown): Promise<Record<string, unknown>> {
  const { data: { session } } = await supabase.auth.getSession()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`
  const res = await fetch(AGENT_CONTEXT_URL, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  let json: Record<string, unknown> = {}
  try { json = await res.json() } catch { /* */ }
  if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : `Error ${res.status}`)
  return json
}

type EditingEventType = Omit<EventType, 'sort_order'> & { sort_order?: number }

const EMOJI_OPTIONS = ['👋', '🔍', '🏢', '🔄', '⚡', '📅', '💡', '🎯', '🚀', '💬', '🤝', '📊', '📞', '☕', '🧑‍💻', '📝']

// 30-min time options from 06:00 to 23:30
const TIME_OPTIONS = Array.from({ length: 36 }, (_, i) => {
  const totalMin = (i + 12) * 30 // starts at 06:00
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
})

const DAYS_SHORT: Record<string, string> = {
  '1': 'Lunes', '2': 'Martes', '3': 'Miércoles', '4': 'Jueves', '5': 'Viernes',
  '6': 'Sábado', '0': 'Domingo',
}

function generateSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'new-type'
}

const BUILTIN_VARS = ['name', 'email', 'phone', 'notes', 'event_type', 'emoji', 'duration', 'date', 'time', 'reschedule_url']
const PII_VARS = ['email', 'phone']

const MOCK_CTX: TemplateContext = {
  name: 'Juan Pérez',
  email: 'juan@example.com',
  phone: '+56 9 1234 5678',
  notes: 'Nota de ejemplo',
  event_type: '',
  emoji: '',
  duration: '',
  date: '28 de mayo, 2026',
  time: '10:00',
  reschedule_url: 'https://agenda.example.com/reschedule/abc123',
  extras: {},
}

function TemplateEditor({
  editingType,
  updateEditingField,
  titleTemplateRef,
  descTemplateRef,
  activeTemplateField,
  setActiveTemplateField,
}: {
  editingType: EditingEventType
  updateEditingField: (key: keyof EditingEventType, value: unknown) => void
  titleTemplateRef: React.RefObject<HTMLTextAreaElement | null>
  descTemplateRef: React.RefObject<HTMLTextAreaElement | null>
  activeTemplateField: 'title' | 'desc'
  setActiveTemplateField: (v: 'title' | 'desc') => void
}) {
  const [showPreview, setShowPreview] = useState(false)

  const extrasVars = useMemo(() =>
    editingType.extra_fields.filter(f => f.key).map(f => `extras.${f.key}`),
    [editingType.extra_fields]
  )
  const allVars = useMemo(() => [...BUILTIN_VARS, ...extrasVars], [extrasVars])

  const titleTemplate = editingType.calendar_title_template || ''
  const descTemplate = editingType.calendar_description_template || ''
  const hasTemplates = !!(titleTemplate || descTemplate)

  const titleValidation = useMemo(() =>
    titleTemplate ? validateTemplate(titleTemplate, allVars) : { valid: true, errors: [] },
    [titleTemplate, allVars]
  )
  const descValidation = useMemo(() =>
    descTemplate ? validateTemplate(descTemplate, allVars) : { valid: true, errors: [] },
    [descTemplate, allVars]
  )

  const titleHasPII = PII_VARS.some(v => titleTemplate.includes(`{${v}}`))

  const mockCtx: TemplateContext = useMemo(() => ({
    ...MOCK_CTX,
    event_type: editingType.name || 'Reunión',
    emoji: editingType.emoji || '📅',
    duration: String(editingType.duration || 30),
    extras: Object.fromEntries(editingType.extra_fields.filter(f => f.key).map(f => [f.key, f.placeholder || `Ejemplo ${f.label}`])),
  }), [editingType.name, editingType.emoji, editingType.duration, editingType.extra_fields])

  const previewTitle = useMemo(() => {
    if (!titleTemplate) {
      const startup = mockCtx.extras?.startup ? ` — ${mockCtx.extras.startup}` : ''
      return `${mockCtx.emoji} ${mockCtx.event_type}: ${mockCtx.name}${startup}`
    }
    return renderTemplate(titleTemplate, mockCtx)
  }, [titleTemplate, mockCtx])

  const previewDesc = useMemo(() => {
    if (!descTemplate) {
      const lines = [`Reunión con: ${mockCtx.name}`]
      if (mockCtx.extras?.startup) lines.push(`Startup: ${mockCtx.extras.startup}`)
      lines.push('', '---', `Reagendar: ${mockCtx.reschedule_url}`)
      return lines.join('\n')
    }
    return renderTemplate(descTemplate, mockCtx)
  }, [descTemplate, mockCtx])

  const insertVar = (varName: string) => {
    const ref = activeTemplateField === 'title' ? titleTemplateRef.current : descTemplateRef.current
    const field = activeTemplateField === 'title' ? 'calendar_title_template' : 'calendar_description_template'
    const current = activeTemplateField === 'title' ? titleTemplate : descTemplate

    if (ref) {
      const start = ref.selectionStart ?? current.length
      const end = ref.selectionEnd ?? current.length
      const inserted = `{${varName}}`
      const newValue = current.slice(0, start) + inserted + current.slice(end)
      updateEditingField(field, newValue)
      requestAnimationFrame(() => {
        ref.focus()
        const pos = start + inserted.length
        ref.setSelectionRange(pos, pos)
      })
    } else {
      updateEditingField(field, current + `{${varName}}`)
    }
  }

  const resetDefaults = () => {
    updateEditingField('calendar_title_template', null)
    updateEditingField('calendar_description_template', null)
  }

  const descLength = descTemplate.length

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
          Plantilla de Google Calendar
        </label>
        {hasTemplates && (
          <button onClick={resetDefaults}
            className="px-3 py-1.5 rounded-[8px] text-xs font-semibold cursor-pointer border-2 transition-all bg-transparent"
            style={{ borderColor: 'var(--border)', color: 'var(--text-tertiary)', fontFamily: 'inherit' }}>
            Restaurar default
          </button>
        )}
      </div>

      <div className="text-xs mb-4" style={{ color: 'var(--text-tertiary)' }}>
        Personaliza cómo se ve el evento en Google Calendar. Deja vacío para usar el formato default.
        Usa <code style={{ background: 'var(--surface-alt)', padding: '1px 4px', borderRadius: '4px' }}>{'{variable}'}</code> para insertar datos
        y <code style={{ background: 'var(--surface-alt)', padding: '1px 4px', borderRadius: '4px' }}>{'{#if variable}...{/if}'}</code> para contenido condicional.
      </div>

      {/* Title template */}
      <div className="mb-4">
        <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>Título del evento</label>
        <textarea
          ref={titleTemplateRef}
          className="form-input !min-h-[44px] !resize-y font-mono text-sm"
          rows={1}
          value={titleTemplate}
          onFocus={() => setActiveTemplateField('title')}
          onChange={e => updateEditingField('calendar_title_template', e.target.value)}
          placeholder={`${editingType.emoji || '📅'} ${editingType.name || 'Tipo'}: {name}{#if extras.startup} — {extras.startup}{/if}`}
        />
        {!titleValidation.valid && (
          <div className="text-xs mt-1 flex items-center gap-1" style={{ color: 'var(--error)' }}>
            {titleValidation.errors.map((e, i) => <span key={i}>{e}</span>)}
          </div>
        )}
        {titleHasPII && (
          <div className="text-xs mt-1 flex items-center gap-1.5 px-3 py-2 rounded-[8px]" style={{ background: 'var(--warn-fill)', color: 'var(--warn-text)' }}>
            <span>&#9888;</span> El email o teléfono aparecerá en el título visible del calendario
          </div>
        )}
      </div>

      {/* Description template */}
      <div className="mb-4">
        <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>Descripción</label>
        <textarea
          ref={descTemplateRef}
          className="form-input !min-h-[120px] !resize-y font-mono text-sm"
          rows={5}
          value={descTemplate}
          onFocus={() => setActiveTemplateField('desc')}
          onChange={e => updateEditingField('calendar_description_template', e.target.value)}
          placeholder={`Reunión con: {name}\n{#if extras.startup}Startup: {extras.startup}\n{/if}{#if phone}Teléfono: {phone}\n{/if}\n---\nReagendar: {reschedule_url}`}
        />
        <div className="flex items-center justify-between mt-1">
          {!descValidation.valid ? (
            <div className="text-xs flex items-center gap-1" style={{ color: 'var(--error)' }}>
              {descValidation.errors.map((e, i) => <span key={i}>{e}</span>)}
            </div>
          ) : <div />}
          {descLength > 0 && (
            <span className="text-xs" style={{ color: descLength > 3500 ? 'var(--error)' : 'var(--text-tertiary)' }}>
              {descLength}/4000
            </span>
          )}
        </div>
      </div>

      {/* Variable chips */}
      <div className="mb-4 p-3 rounded-[12px] border" style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}>
        <div className="text-xs font-medium mb-2" style={{ color: 'var(--text-tertiary)' }}>
          Click para insertar en {activeTemplateField === 'title' ? 'título' : 'descripción'}:
        </div>
        <div className="flex flex-wrap gap-1.5">
          {allVars.map(v => (
            <button key={v} onClick={() => insertVar(v)}
              className="px-2.5 py-1 rounded-[6px] text-xs font-mono cursor-pointer border transition-all hover:border-[var(--accent)] hover:text-[var(--accent)]"
              style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)', fontFamily: 'inherit' }}>
              {`{${v}}`}
            </button>
          ))}
          <button onClick={() => {
            const ref = activeTemplateField === 'title' ? titleTemplateRef.current : descTemplateRef.current
            const field = activeTemplateField === 'title' ? 'calendar_title_template' : 'calendar_description_template'
            const current = activeTemplateField === 'title' ? titleTemplate : descTemplate
            const block = '{#if }{/if}'
            if (ref) {
              const start = ref.selectionStart ?? current.length
              const newValue = current.slice(0, start) + block + current.slice(ref.selectionEnd ?? current.length)
              updateEditingField(field, newValue)
              requestAnimationFrame(() => {
                ref.focus()
                ref.setSelectionRange(start + 5, start + 5)
              })
            } else {
              updateEditingField(field, current + block)
            }
          }}
            className="px-2.5 py-1 rounded-[6px] text-xs font-mono cursor-pointer border transition-all hover:border-[var(--accent)] hover:text-[var(--accent)]"
            style={{ background: 'var(--surface)', borderColor: 'var(--accent-light, var(--border))', color: 'var(--accent)', fontFamily: 'inherit' }}>
            {'{#if ...}{/if}'}
          </button>
        </div>
      </div>

      {/* Preview toggle */}
      <button onClick={() => setShowPreview(!showPreview)}
        className="text-xs font-semibold cursor-pointer bg-transparent border-none mb-3 flex items-center gap-1.5"
        style={{ color: 'var(--accent)', fontFamily: 'inherit' }}>
        <span style={{ display: 'inline-block', transform: showPreview ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}>&#9654;</span>
        Vista previa con datos de ejemplo
      </button>

      {showPreview && (
        <div className="rounded-[12px] border p-4" style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}>
          <div className="mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>Título:</span>
            <div className="text-sm font-medium mt-1">{previewTitle}</div>
          </div>
          <div className="border-t pt-3" style={{ borderColor: 'var(--border)' }}>
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>Descripción:</span>
            <pre className="text-sm mt-1 whitespace-pre-wrap font-sans" style={{ color: 'var(--text-primary)' }}>{previewDesc}</pre>
          </div>
        </div>
      )}
    </div>
  )
}

export default function SettingsPage() {
  const [config, setConfig] = useState<Config | null>(null)
  const [eventTypes, setEventTypes] = useState<EventType[]>([])
  const [loading, setLoading] = useState(true)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [gcalConnected, setGcalConnected] = useState(false)

  // Event type editing
  const [editingType, setEditingType] = useState<EditingEventType | null>(null)
  const [isNewType, setIsNewType] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)
  const [typeSaving, setTypeSaving] = useState(false)
  const [typeIdError, setTypeIdError] = useState<string | null>(null)

  // Dirección de oficina + guías para Claude (edge function agent-context)
  const [agentCtx, setAgentCtx] = useState<AgentContext | null>(null)
  const [agentCtxError, setAgentCtxError] = useState<string | null>(null)
  const [addressDraft, setAddressDraft] = useState('')
  const [guideDrafts, setGuideDrafts] = useState<Record<string, string>>({})
  const agentCtxRef = useRef<AgentContext | null>(null)
  const [agentSaving, setAgentSaving] = useState(false)
  const [agentSaveMsg, setAgentSaveMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // Template editor refs
  const titleTemplateRef = useRef<HTMLTextAreaElement>(null)
  const descTemplateRef = useRef<HTMLTextAreaElement>(null)
  const [activeTemplateField, setActiveTemplateField] = useState<'title' | 'desc'>('title')

  // Which event type is currently the target of the "Link Email" modal (null = closed)
  const [linkEmailFor, setLinkEmailFor] = useState<EventType | null>(null)
  const [forcedFor, setForcedFor] = useState<EventType | null>(null)

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://agenda-chileventures.vercel.app'

  useEffect(() => {
    loadData() // eslint-disable-line react-hooks/immutability
  }, [])

  async function loadData() {
    const [configRes, typesRes] = await Promise.all([
      supabase.from('config').select('id, name, title, org, timezone, working_days, start_hour, end_hour, buffer_minutes, max_days_ahead, min_advance_hours, google_calendar_id, notification_email, day_schedules, office_address').single(),
      supabase.from('event_types').select('*').order('sort_order'),
    ])
    if (configRes.data) {
      setConfig(configRes.data)
    }
    if (typesRes.data) setEventTypes(typesRes.data)

    // Check Google Calendar connection via edge function (does not expose token)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/google-auth?action=status`,
        { headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {} }
      )
      if (res.ok) {
        const data = await res.json()
        setGcalConnected(!!data.connected)
      }
    } catch { /* */ }

    await loadAgentContext()
    setLoading(false)
  }

  // preserve=true: conserva borradores sin guardar (recargas por guardar/activar/borrar tipos).
  // Devuelve false si falla; si ya había datos cargados, se conservan.
  async function loadAgentContext(preserve = true): Promise<boolean> {
    try {
      const data = (await agentContextRequest('GET')) as unknown as AgentContext
      const prev = agentCtxRef.current
      agentCtxRef.current = data
      setAgentCtx(data)
      setAgentCtxError(null)
      const nextGuides = Object.fromEntries(data.types.map(t => [t.id, t.agent_guide]))
      if (preserve && prev) {
        const prevGuides = Object.fromEntries(prev.types.map(t => [t.id, t.agent_guide]))
        const prevAddress = (prev.office_address ?? '').trim()
        setAddressDraft(d => (d.trim() !== prevAddress ? d : data.office_address ?? ''))
        setGuideDrafts(d => mergeGuideDrafts(prevGuides, d, nextGuides))
      } else {
        setAddressDraft(data.office_address ?? '')
        setGuideDrafts(mergeGuideDrafts({}, {}, nextGuides))
      }
      return true
    } catch (e) {
      if (!agentCtxRef.current) setAgentCtxError(e instanceof Error ? e.message : 'No se pudo cargar')
      return false
    }
  }

  const guideChanges = agentCtx
    ? diffGuides(Object.fromEntries(agentCtx.types.map(t => [t.id, t.agent_guide])), guideDrafts)
    : []
  const addressChanged = !!agentCtx && addressDraft.trim() !== (agentCtx.office_address ?? '').trim()

  const saveAgentContext = async () => {
    if (!agentCtx) return
    const body: { office_address?: string; guides?: typeof guideChanges } = {}
    if (addressChanged) body.office_address = addressDraft.trim()
    if (guideChanges.length) body.guides = guideChanges
    if (!addressChanged && !guideChanges.length) return
    setAgentSaving(true)
    setAgentSaveMsg(null)
    try {
      await agentContextRequest('PUT', body)
      // Reflejar lo guardado localmente; si la recarga falla, el formulario sigue intacto.
      const saved: AgentContext = {
        office_address: addressChanged ? addressDraft.trim() : agentCtx.office_address,
        types: agentCtx.types.map(t => {
          const c = guideChanges.find(g => g.event_type_id === t.id)
          return c ? { ...t, agent_guide: c.agent_guide || null } : t
        }),
      }
      agentCtxRef.current = saved
      setAgentCtx(saved)
      setAgentSaveMsg({ ok: true, text: 'Guardado' })
      await loadAgentContext(false)
    } catch (e) {
      setAgentSaveMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo guardar' })
    }
    setAgentSaving(false)
  }

  // Kicks off the Google OAuth flow. Used to connect the first time AND to
  // reconnect for a scope upgrade (the edge function forces prompt=consent, so
  // reconnecting re-asks consent and stores a token with the current scopes,
  // e.g. contacts). Same call in both cases.
  const connectGoogle = async () => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) return
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/google-auth?action=connect`,
      { method: 'GET', headers: { Authorization: `Bearer ${session.access_token}` } }
    )
    if (res.ok) {
      const data = await res.json()
      if (data.url) window.location.href = data.url
    }
  }

  const saveConfig = async (updates: Partial<Config>) => {
    if (!config) return
    const updated = { ...config, ...updates }
    setConfig(updated)
    await supabase.from('config').update(updates).eq('id', config.id)
  }

  const copyLink = (path: string, id: string) => {
    navigator.clipboard?.writeText(`${siteUrl}${path}`)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  // --- Event Type CRUD ---

  const startEditing = (et: EventType) => {
    setEditingType({ ...et, extra_fields: [...et.extra_fields.map(f => ({ ...f }))] })
    setIsNewType(false)
  }

  const startCreating = () => {
    const maxOrder = eventTypes.length > 0 ? Math.max(...eventTypes.map(t => t.sort_order)) : 0
    setEditingType({
      id: '',
      name: '',
      duration: 30,
      color: '#C25B3F',
      emoji: '📅',
      description: '',
      extra_fields: [],
      is_active: true,
      sort_order: maxOrder + 1,
      min_advance_hours: null,
    })
    setIsNewType(true)
  }

  const cancelEditing = () => {
    setTypeIdError(null)
    setEditingType(null)
    setIsNewType(false)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateEditingField = (key: keyof EditingEventType, value: any) => {
    if (!editingType) return
    const updated = { ...editingType, [key]: value }
    // Auto-generate slug from name for new types
    if (key === 'name' && isNewType) {
      updated.id = generateSlug(value)
    }
    if (key === 'name' || key === 'id') setTypeIdError(null)
    setEditingType(updated)
  }

  const addExtraField = () => {
    if (!editingType) return
    setEditingType({
      ...editingType,
      extra_fields: [...editingType.extra_fields, { key: '', label: '', placeholder: '', required: false, type: 'text' }]
    })
  }

  const updateExtraField = (index: number, field: Partial<ExtraField>) => {
    if (!editingType) return
    const fields = [...editingType.extra_fields]
    fields[index] = { ...fields[index], ...field }
    // Auto-generate key from label
    if (field.label !== undefined) {
      fields[index].key = field.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
    }
    setEditingType({ ...editingType, extra_fields: fields })
  }

  const removeExtraField = (index: number) => {
    if (!editingType) return
    setEditingType({
      ...editingType,
      extra_fields: editingType.extra_fields.filter((_, i) => i !== index)
    })
  }

  const saveEventType = async () => {
    if (!editingType || !editingType.name.trim()) return
    if (isNewType && isReservedTypeId(editingType.id || generateSlug(editingType.name))) {
      setTypeIdError(RESERVED_ID_MSG)
      return
    }
    setTypeSaving(true)

    const data = {
      id: editingType.id || generateSlug(editingType.name),
      name: editingType.name.trim(),
      duration: editingType.duration,
      color: editingType.color || '#C25B3F',
      emoji: editingType.emoji,
      description: editingType.description?.trim() || '',
      extra_fields: editingType.extra_fields.filter(f => f.label.trim()),
      is_active: editingType.is_active ?? true,
      sort_order: editingType.sort_order ?? eventTypes.length,
      // null = inherit the global config.min_advance_hours default
      min_advance_hours: editingType.min_advance_hours ?? null,
      phone_mode: editingType.phone_mode || 'off',
      calendar_title_template: editingType.calendar_title_template || null,
      calendar_description_template: editingType.calendar_description_template || null,
    }

    if (isNewType) {
      await supabase.from('event_types').insert(data)
    } else {
      const { id: _id, ...updateData } = data
      await supabase.from('event_types').update(updateData).eq('id', editingType.id)
    }

    await loadData()
    setEditingType(null)
    setIsNewType(false)
    setTypeSaving(false)
  }

  const deleteEventType = async (id: string) => {
    await supabase.from('event_types').delete().eq('id', id)
    setDeleteConfirm(null)
    await loadData()
  }

  const toggleActive = async (et: EventType) => {
    await supabase.from('event_types').update({ is_active: !et.is_active }).eq('id', et.id)
    await loadData()
  }

  if (loading || !config) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 stagger-children">
        {[1, 2].map(i => <div key={i} className="skeleton h-[220px] rounded-[20px]" />)}
        <div className="skeleton h-[80px] rounded-[20px] md:col-span-2" />
        <div className="skeleton h-[200px] rounded-[20px] md:col-span-2" />
      </div>
    )
  }

  // --- Event Type Editor Modal ---
  if (editingType) {
    return (
      <div className="animate-slide-left">
        <button onClick={cancelEditing} className="flex items-center gap-2 text-sm font-semibold mb-6 cursor-pointer bg-transparent border-none group" style={{ color: 'var(--text-secondary)', fontFamily: 'inherit' }}>
          <span className="inline-block transition-transform duration-200 group-hover:-translate-x-1">&larr;</span> Volver a configuración
        </button>

        <div className="rounded-[20px] border p-5 sm:p-7" style={{ background: 'var(--surface)', borderColor: 'var(--border)', boxShadow: 'var(--shadow-sm)' }}>
          <h2 className="text-xl font-semibold mb-6">
            {isNewType ? 'Crear tipo de reunión' : `Editar: ${editingType.name}`}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-6">
            {/* Name */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>Nombre *</label>
              <input className="form-input" value={editingType.name} onChange={e => updateEditingField('name', e.target.value)} placeholder="Ej: Intro Call" />
            </div>

            {/* Duration */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>Duración (minutos) *</label>
              <input className="form-input" type="number" min={5} max={480} value={editingType.duration} onChange={e => updateEditingField('duration', parseInt(e.target.value) || 30)} />
            </div>

            {/* Slug / ID */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Link (slug) {!isNewType && <span className="normal-case font-normal">— no editable</span>}
              </label>
              <div className="flex items-center gap-2">
                <span className="text-sm" style={{ color: 'var(--text-tertiary)' }}>{siteUrl}/</span>
                <input className="form-input flex-1" value={editingType.id} disabled={!isNewType}
                  onChange={e => isNewType && updateEditingField('id', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                  style={!isNewType ? { opacity: 0.6 } : {}} />
              </div>
              {isNewType && (typeIdError || isReservedTypeId(editingType.id)) && (
                <div className="text-xs mt-1" style={{ color: 'var(--error)' }}>{RESERVED_ID_MSG}</div>
              )}
            </div>

            {/* Emoji */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>Emoji</label>
              <div className="flex flex-wrap gap-1.5">
                {EMOJI_OPTIONS.map(e => (
                  <button key={e} onClick={() => updateEditingField('emoji', e)}
                    className={`w-10 h-10 rounded-[8px] text-lg border-2 cursor-pointer flex items-center justify-center transition-all ${editingType.emoji === e ? 'border-[var(--accent)] bg-[var(--accent-light)]' : 'border-[var(--border)] bg-[var(--surface)]'}`}>
                    {e}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Description */}
          <div className="mb-6">
            <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>Descripción</label>
            <input className="form-input" value={editingType.description || ''} onChange={e => updateEditingField('description', e.target.value)}
              placeholder="Ej: Primera conversación para conocer tu startup" />
          </div>

          {/* Min advance hours — per-event-type override of the global default */}
          <div className="mb-6">
            <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Anticipación mínima
            </label>
            <div className="flex items-center gap-3 flex-wrap">
              <select
                className="form-input !w-[180px]"
                value={editingType.min_advance_hours ?? ''}
                onChange={e => updateEditingField('min_advance_hours', e.target.value === '' ? null : parseInt(e.target.value))}
              >
                <option value="">Usar global ({config.min_advance_hours ?? 2}h)</option>
                <option value="0">Sin mínimo</option>
                <option value="1">1 hora</option>
                <option value="2">2 horas</option>
                <option value="4">4 horas</option>
                <option value="6">6 horas</option>
                <option value="12">12 horas</option>
                <option value="24">24 horas</option>
                <option value="48">48 horas</option>
                <option value="72">72 horas</option>
              </select>
              <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                Cuánto antes debe agendarse este tipo de cita
              </span>
            </div>
          </div>

          {/* Phone field mode */}
          <div className="mb-6">
            <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Pedir teléfono
            </label>
            <div className="flex items-center gap-3 flex-wrap">
              <select
                className="form-input !w-[180px]"
                value={editingType.phone_mode || 'off'}
                onChange={e => updateEditingField('phone_mode', e.target.value)}
              >
                <option value="off">No pedir</option>
                <option value="optional">Opcional</option>
                <option value="required">Obligatorio</option>
              </select>
              <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                Muestra un campo de teléfono en el formulario de reserva
              </span>
            </div>
          </div>

          {/* Calendar Template Editor */}
          <TemplateEditor
            editingType={editingType}
            updateEditingField={updateEditingField}
            titleTemplateRef={titleTemplateRef}
            descTemplateRef={descTemplateRef}
            activeTemplateField={activeTemplateField}
            setActiveTemplateField={setActiveTemplateField}
          />

          {/* Active toggle */}
          <div className="flex items-center gap-3 mb-8 px-4 py-3 rounded-[12px]" style={{ background: 'var(--surface-alt)' }}>
            <button type="button" role="switch" aria-checked={!!editingType.is_active} aria-label="Tipo activo"
              onClick={() => updateEditingField('is_active', !editingType.is_active)}
              className="toggle-switch shrink-0" data-on={editingType.is_active ? '' : undefined}>
              <span className="toggle-dot" />
            </button>
            <span className="text-sm font-medium">{editingType.is_active ? 'Activo — visible para agendar' : 'Inactivo — oculto'}</span>
          </div>

          {/* Extra Fields */}
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>Campos del formulario</label>
              <button onClick={addExtraField}
                className="px-3 py-1.5 rounded-[8px] text-xs font-semibold cursor-pointer border-2 transition-all bg-transparent"
                style={{ borderColor: 'var(--accent)', color: 'var(--accent)', fontFamily: 'inherit' }}>
                + Agregar campo
              </button>
            </div>

            <div className="text-xs mb-3" style={{ color: 'var(--text-tertiary)' }}>
              Nombre y email se piden siempre. Agrega campos extra como nombre del startup, link al deck, etc.
            </div>

            {editingType.extra_fields.length === 0 ? (
              <div className="text-center py-6 rounded-[12px] border-2 border-dashed" style={{ borderColor: 'var(--border)', color: 'var(--text-tertiary)' }}>
                <div className="text-sm">Sin campos extra — solo se pedirá nombre, email y notas</div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {editingType.extra_fields.map((field, i) => (
                  <div key={i} className="rounded-[12px] border p-4" style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
                      <div>
                        <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-tertiary)' }}>Etiqueta</label>
                        <input className="form-input" value={field.label} onChange={e => updateExtraField(i, { label: e.target.value })} placeholder="Ej: Nombre del startup" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-tertiary)' }}>Placeholder</label>
                        <input className="form-input" value={field.placeholder} onChange={e => updateExtraField(i, { placeholder: e.target.value })} placeholder="Ej: TuStartup.com" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-tertiary)' }}>Tipo</label>
                        <select className="form-input" value={field.type || 'text'} onChange={e => updateExtraField(i, { type: e.target.value })}>
                          <option value="text">Texto corto</option>
                          <option value="textarea">Texto largo</option>
                          <option value="url">URL / Link</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 cursor-pointer text-sm" style={{ color: 'var(--text-secondary)' }}>
                        <input type="checkbox" checked={field.required} onChange={e => updateExtraField(i, { required: e.target.checked })} />
                        Obligatorio
                      </label>
                      <button onClick={() => removeExtraField(i)}
                        className="text-xs font-semibold cursor-pointer bg-transparent border-none"
                        style={{ color: 'var(--error)', fontFamily: 'inherit' }}>
                        Eliminar campo
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Save / Cancel */}
          <div className="flex items-center gap-3 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
            <button onClick={saveEventType} disabled={typeSaving || !editingType.name.trim() || (isNewType && isReservedTypeId(editingType.id))} className="btn-primary">
              {typeSaving ? 'Guardando...' : isNewType ? 'Crear tipo de reunión' : 'Guardar cambios'}
            </button>
            <button onClick={cancelEditing} className="btn-secondary">Cancelar</button>
          </div>
        </div>
      </div>
    )
  }

  // --- Main Settings View ---
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 items-start">
      {/* Profile */}
      <div className="card p-5 sm:p-7 md:order-2">
        <h2 className="text-lg font-semibold mb-5 flex items-center gap-2">&#128100; Perfil</h2>
        <div className="mb-4">
          <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>Nombre</label>
          <input className="form-input" value={config.name} onChange={e => saveConfig({ name: e.target.value })} />
        </div>
        <div className="mb-4">
          <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>Cargo</label>
          <input className="form-input" value={config.title} onChange={e => saveConfig({ title: e.target.value })} />
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>Organización</label>
          <input className="form-input" value={config.org} onChange={e => saveConfig({ org: e.target.value })} />
        </div>
      </div>

      {/* Schedule & Working Days — unified per-day view */}
      <div className="card p-5 sm:p-7 md:order-3">
        <h2 className="text-lg font-semibold mb-5 flex items-center gap-2">&#9200; Horario semanal</h2>
        <div className="flex flex-col gap-2">
          {['1', '2', '3', '4', '5', '6', '0'].map(dayKey => {
            const dayNum = parseInt(dayKey)
            const isActive = config.working_days.includes(dayNum)
            const schedule = config.day_schedules?.[dayKey] || { start: `${String(config.start_hour).padStart(2, '0')}:00`, end: `${String(config.end_hour).padStart(2, '0')}:00` }

            return (
              <div key={dayKey} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 px-3 rounded-[12px] transition-all duration-200" style={{ background: isActive ? 'transparent' : 'var(--surface-alt)', opacity: isActive ? 1 : 0.5 }}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isActive}
                  aria-label={`${DAYS_SHORT[dayKey]} disponible`}
                  className="toggle-switch shrink-0"
                  data-on={isActive ? '' : undefined}
                  onClick={() => {
                    const wd = isActive
                      ? config.working_days.filter(x => x !== dayNum)
                      : [...config.working_days, dayNum].sort()
                    const updates: Partial<Config> = { working_days: wd }
                    if (!isActive && !config.day_schedules?.[dayKey]) {
                      updates.day_schedules = { ...(config.day_schedules || {}), [dayKey]: { start: `${String(config.start_hour).padStart(2, '0')}:00`, end: `${String(config.end_hour).padStart(2, '0')}:00` } } as Record<string, { start: string; end: string }>
                    }
                    saveConfig(updates)
                  }}
                >
                  <span className="toggle-dot" />
                </button>
                <span className="text-sm font-semibold w-[90px] shrink-0">{DAYS_SHORT[dayKey]}</span>
                {isActive ? (
                  <div className="flex items-center gap-2 text-sm w-full pl-[56px] sm:w-auto sm:pl-0">
                    <select
                      className="form-input flex-1 min-w-0 sm:flex-none sm:!w-[100px] !py-2 !text-sm"
                      value={schedule.start}
                      onChange={e => {
                        const newStart = e.target.value
                        if (newStart >= schedule.end) return
                        const updated = { ...(config.day_schedules || {}), [dayKey]: { ...schedule, start: newStart } }
                        saveConfig({ day_schedules: updated as Record<string, { start: string; end: string }> })
                      }}
                    >
                      {TIME_OPTIONS.filter(t => t < schedule.end).map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <span style={{ color: 'var(--text-tertiary)' }}>—</span>
                    <select
                      className="form-input flex-1 min-w-0 sm:flex-none sm:!w-[100px] !py-2 !text-sm"
                      value={schedule.end}
                      onChange={e => {
                        const newEnd = e.target.value
                        if (newEnd <= schedule.start) return
                        const updated = { ...(config.day_schedules || {}), [dayKey]: { ...schedule, end: newEnd } }
                        saveConfig({ day_schedules: updated as Record<string, { start: string; end: string }> })
                      }}
                    >
                      {TIME_OPTIONS.filter(t => t > schedule.start).map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                ) : (
                  <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>No disponible</span>
                )}
              </div>
            )
          })}
        </div>

        <div className="gradient-divider my-5" />

        <div className="flex flex-col gap-4">
          {[
            { label: 'Buffer', value: config.buffer_minutes, key: 'buffer_minutes', options: [0, 5, 10, 15, 20, 30, 45, 60].map(m => ({ v: m, l: `${m} min` })), hint: 'entre reuniones' },
            { label: 'Anticipación', value: config.min_advance_hours ?? 2, key: 'min_advance_hours', options: [0, 1, 2, 4, 6, 12, 24, 48, 72].map(h => ({ v: h, l: h === 0 ? 'Sin mínimo' : h === 1 ? '1 hora' : `${h} horas` })), hint: 'default — overridable por tipo' },
            { label: 'Ventana', value: config.max_days_ahead, key: 'max_days_ahead', options: [7, 14, 21, 30, 45, 60, 90].map(d => ({ v: d, l: `${d} días` })), hint: 'hacia adelante' },
          ].map(row => (
            <div key={row.key} className="flex items-center gap-3">
              <span className="text-sm font-medium w-[90px] shrink-0" style={{ color: 'var(--text-secondary)' }}>{row.label}</span>
              <select className="form-input !w-[110px] shrink-0" value={row.value} onChange={e => saveConfig({ [row.key]: parseInt(e.target.value) } as Partial<Config>)}>
                {row.options.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
              </select>
              {row.hint && <span className="text-xs hidden sm:inline" style={{ color: 'var(--text-tertiary)' }}>{row.hint}</span>}
            </div>
          ))}
        </div>
      </div>

      {/* Event Types CRUD */}
      <div className="card p-5 sm:p-7 md:col-span-2 md:order-1">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold flex items-center gap-2">&#128203; Tipos de reunión</h2>
          <button onClick={startCreating} className="btn-primary text-sm !py-2.5 !px-5">
            + Nuevo tipo
          </button>
        </div>

        <div className="flex flex-col gap-3">
          {eventTypes.map(et => (
            <div key={et.id} className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 p-4 sm:p-5 rounded-[16px] border transition-all duration-200 hover:shadow-md"
              style={{ borderColor: 'var(--border)', background: !et.is_active ? 'var(--surface-alt)' : 'var(--surface)' }}>

              <div className="flex items-center gap-3 flex-1 min-w-0">
                <div className="w-11 h-11 rounded-[12px] flex items-center justify-center text-xl shrink-0" style={{ background: 'var(--surface-alt)' }}>
                  {et.emoji}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-[15px]">{et.name}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: 'var(--surface-alt)', color: 'var(--text-secondary)' }}>
                      {et.duration} min
                    </span>
                    {!et.is_active && (
                      <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: 'var(--error-light)', color: 'var(--error)' }}>
                        Inactivo
                      </span>
                    )}
                  </div>
                  <div className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-tertiary)' }}>
                    /{et.id} &middot; {et.extra_fields.length} campo{et.extra_fields.length !== 1 ? 's' : ''} extra
                    {typeof et.min_advance_hours === 'number' && (
                      <> &middot; {et.min_advance_hours === 0 ? 'sin anticipación' : `${et.min_advance_hours}h anticipación`}</>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {/* Visit link */}
                <a href={`${siteUrl}/${et.id}`} target="_blank" rel="noopener noreferrer"
                  className="btn-sm no-underline inline-flex items-center gap-1"
                  title="Abrir para agendar">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                  Abrir
                </a>
                {/* Copy link */}
                <button onClick={() => copyLink(`/${et.id}`, et.id)}
                  className="btn-sm inline-flex items-center gap-1"
                  title="Copiar link">
                  {copiedId === et.id ? (
                    <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--success)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Copiado</>
                  ) : (
                    <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copiar</>
                  )}
                </button>
                {/* Link Email — open proposed-slots modal */}
                <button onClick={() => setLinkEmailFor(et)}
                  className="btn-sm inline-flex items-center gap-1"
                  title="Crear propuesta de horarios para pegar en Gmail">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                  Link email
                </button>
                {/* Cita forzada — one-time, ignora disponibilidad */}
                <button onClick={() => setForcedFor(et)}
                  className="btn-sm inline-flex items-center gap-1"
                  title="Cita one-time que ignora tu disponibilidad (solo pide email)">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                  Cita forzada
                </button>
                <div className="w-px h-6 mx-1 hidden sm:block" style={{ background: 'var(--border)' }} />
                <button onClick={() => toggleActive(et)} className="btn-sm">
                  {et.is_active ? 'Desactivar' : 'Activar'}
                </button>
                <button onClick={() => startEditing(et)}
                  className="btn-sm" style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}>
                  Editar
                </button>
                {deleteConfirm === et.id ? (
                  <div className="flex items-center gap-1">
                    <button onClick={() => deleteEventType(et.id)}
                      className="btn-sm !bg-[var(--error)] !text-[var(--surface)] !border-[var(--error)]">
                      Confirmar
                    </button>
                    <button onClick={() => setDeleteConfirm(null)} className="btn-sm">No</button>
                  </div>
                ) : (
                  <button onClick={() => setDeleteConfirm(et.id)}
                    className="btn-sm" style={{ borderColor: 'var(--error-border)', color: 'var(--error)' }}>
                    Eliminar
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Oficina y guías para Claude */}
      <div className="card p-5 sm:p-7 md:col-span-2 md:order-5">
        <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">&#127970; Oficina y guías para Claude</h2>
        {agentCtxError && (
          <div className="text-sm mb-3 px-3 py-2 rounded-[8px]" style={{ background: 'var(--warn-fill)', color: 'var(--warn-text)' }}>
            No se pudo cargar la dirección y las guías ({agentCtxError}).{' '}
            <button onClick={() => loadAgentContext()} className="underline cursor-pointer bg-transparent border-none" style={{ color: 'inherit', fontFamily: 'inherit' }}>Reintentar</button>
          </div>
        )}
        {agentCtx && (
          <>
            <div className="mb-5">
              <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>Dirección de la oficina</label>
              <input className="form-input" maxLength={OFFICE_ADDRESS_MAX} value={addressDraft}
                onChange={e => { setAddressDraft(e.target.value); setAgentSaveMsg(null) }}
                placeholder="Av. Ejemplo 123, Of. 45, Santiago" />
              <div className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>
                Se usa en las reuniones presenciales (links terminados en -p).
              </div>
            </div>
            <div className="space-y-4 mb-5">
              {agentCtx.types.map(t => (
                <div key={t.id}>
                  <label className="block text-xs font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                    {t.name} — Cuándo usarlo (guía para Claude)
                  </label>
                  <textarea className="form-input !min-h-[72px] !resize-y" rows={2} maxLength={AGENT_GUIDE_MAX}
                    value={guideDrafts[t.id] ?? ''}
                    onChange={e => { setGuideDrafts({ ...guideDrafts, [t.id]: e.target.value }); setAgentSaveMsg(null) }}
                    placeholder="Ej: Primera llamada con fundadores que aún no conocemos." />
                  <div className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>Solo la ven tú y Claude; los invitados no.</div>
                </div>
              ))}
              {eventTypes.some(t => !t.is_active) && (
                <div className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                  Los tipos inactivos no tienen guía editable; actívalos para configurarla.
                </div>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button onClick={saveAgentContext} disabled={agentSaving || (!addressChanged && guideChanges.length === 0)} className="btn-primary">
                {agentSaving ? 'Guardando...' : 'Guardar'}
              </button>
              {agentSaveMsg && (
                <span className="text-sm" style={{ color: agentSaveMsg.ok ? 'var(--success)' : 'var(--error)' }}>{agentSaveMsg.text}</span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Google Calendar */}
      <div className="card p-5 sm:p-7 md:col-span-2 md:order-4">
        <h2 className="text-lg font-semibold mb-3 flex items-center gap-2">&#128197; Google Calendar</h2>
        {gcalConnected ? (
          <div className="flex items-center gap-3 flex-wrap">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-[10px] text-sm font-semibold" style={{ background: 'var(--success-light)', color: 'var(--success)' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              Conectado
            </div>
            <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Tu calendario y contactos se usan para verificar disponibilidad, crear eventos y sincronizar contactos</span>
            <button
              type="button"
              onClick={connectGoogle}
              className="text-sm font-semibold underline underline-offset-2"
              style={{ color: 'var(--text-secondary)' }}
              title="Vuelve a autorizar Google para actualizar los permisos (p. ej. contactos)">
              Reconectar
            </button>
          </div>
        ) : (
          <div>
            <p className="text-sm mb-3" style={{ color: 'var(--text-secondary)' }}>Conecta tu Google Calendar para verificar disponibilidad real y crear eventos automáticamente.</p>
            <button
              type="button"
              onClick={connectGoogle}
              className="btn-primary inline-block">
              Conectar Google Calendar
            </button>
          </div>
        )}
      </div>

      {/* Link-Email proposal modal (admin) */}
      {linkEmailFor && config && (
        <ProposedSlotsModal
          eventType={linkEmailFor}
          config={config}
          onClose={() => setLinkEmailFor(null)}
        />
      )}

      {/* Cita forzada modal (admin) */}
      {forcedFor && config && (
        <ForcedSlotsModal
          eventType={forcedFor}
          config={config}
          onClose={() => setForcedFor(null)}
        />
      )}
    </div>
  )
}
