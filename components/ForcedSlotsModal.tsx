'use client'

// ForcedSlotsModal
// Admin-only: crea una "cita forzada" one-time. A diferencia de
// ProposedSlotsModal, NO respeta disponibilidad: cualquier día futuro y
// cualquier hora 07:00–22:00 (cada 15 min) se puede elegir. Los horarios que
// chocan con algo ocupado se marcan en ámbar solo como advertencia.
// El invitado solo deja su email en /p/{slug}.

import { useState, useEffect, useMemo } from 'react'
import { Config, EventType } from '@/lib/types'
import { getCalendarDays, DAYS_ES, MONTHS_ES, isSameDay } from '@/lib/helpers'
import { wallTimeInTzToDate, formatTimeInTz, HOST_TZ_FALLBACK } from '@/lib/timezone'
import { supabase, adminAvailabilityHeaders } from '@/lib/supabase'
import { buildProposalEmail, copyProposalToClipboard } from '@/lib/proposalEmail'
import { forcedTimeGrid, slotConflicts, buildWhatsappText, BusyBlock } from '@/lib/forcedSlots'

interface SelectedSlot {
  iso: string   // canonical ISO UTC (lo que se envía)
  date: Date    // solo display
  label: string // "HH:MM"
}

interface Props {
  eventType: EventType
  config: Config
  onClose: () => void
}

const MIN_SLOTS = 1
const MAX_SLOTS = 10
const MIN_DURATION = 5
const MAX_DURATION = 480
const DEFAULT_EXPIRES_DAYS = 7
const MAX_EXPIRES_DAYS = 30
const MAX_TITLE = 120

const GRID = forcedTimeGrid()

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function formatSlotLabel(s: SelectedSlot): string {
  const day = DAYS_ES[s.date.getDay()].slice(0, 3).toLowerCase()
  const month = MONTHS_ES[s.date.getMonth()].slice(0, 3).toLowerCase()
  return `${day} ${s.date.getDate()} ${month} · ${s.label}`
}

export default function ForcedSlotsModal({ eventType, config, onClose }: Props) {
  const hostTz = config.timezone || HOST_TZ_FALLBACK

  const [calMonth, setCalMonth] = useState<Date>(() => {
    const d = new Date()
    d.setDate(1)
    return d
  })
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)
  const [selectedSlots, setSelectedSlots] = useState<SelectedSlot[]>([])
  const [busyMap, setBusyMap] = useState<Record<string, BusyBlock[]>>({})

  const [title, setTitle] = useState('')
  const [duration, setDuration] = useState<number>(eventType.duration)
  const [note, setNote] = useState('')
  const [guestEmailHint, setGuestEmailHint] = useState('')
  const [expiresDays, setExpiresDays] = useState(DEFAULT_EXPIRES_DAYS)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ slug: string; url: string; expires_at: string } | null>(null)
  const [copied, setCopied] = useState<'url' | 'email' | 'wa' | null>(null)

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  // Ocupado del mes, solo para advertir (no bloquea nada). Si falla, no hay
  // advertencias — el admin igual puede elegir.
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/availability-month`,
          {
            method: 'POST',
            headers: await adminAvailabilityHeaders(),
            body: JSON.stringify({
              extended: true, // admin: sin tope de días futuros
              year: calMonth.getFullYear(),
              month: calMonth.getMonth() + 1,
              event_type_id: eventType.id,
            }),
          },
        )
        const data = await res.json()
        if (cancelled) return
        const map: Record<string, BusyBlock[]> = {}
        for (const [dateStr, busy] of Object.entries((data.days || {}) as Record<string, BusyBlock[]>)) {
          const [y, m, d] = dateStr.split('-').map(Number)
          map[`${y}-${m - 1}-${d}`] = busy
        }
        setBusyMap((prev) => ({ ...prev, ...map }))
      } catch {
        /* sin advertencias */
      }
    }
    load()
    return () => { cancelled = true }
  }, [calMonth, eventType.id])

  const calendarDays = useMemo(() => getCalendarDays(calMonth), [calMonth])
  const today = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  }, [])

  const validDuration = Number.isInteger(duration) && duration >= MIN_DURATION && duration <= MAX_DURATION

  function slotIso(date: Date, hour: number, minute: number): string {
    return wallTimeInTzToDate(date.getFullYear(), date.getMonth() + 1, date.getDate(), hour, minute, hostTz)
      .toISOString().replace(/\.\d{3}Z$/, 'Z')
  }

  function toggleSlot(date: Date, hour: number, minute: number) {
    const iso = slotIso(date, hour, minute)
    setError(null)
    setSelectedSlots((prev) => {
      if (prev.some((s) => s.iso === iso)) return prev.filter((s) => s.iso !== iso)
      if (prev.length >= MAX_SLOTS) {
        setError(`Máximo ${MAX_SLOTS} horarios`)
        return prev
      }
      const next: SelectedSlot = { iso, date: new Date(date), label: `${pad(hour)}:${pad(minute)}` }
      return [...prev, next].sort((a, b) => a.iso.localeCompare(b.iso))
    })
  }

  async function handleSubmit() {
    setError(null)
    if (selectedSlots.length < MIN_SLOTS) {
      setError('Elige al menos un horario')
      return
    }
    if (!validDuration) {
      setError(`La duración debe estar entre ${MIN_DURATION} y ${MAX_DURATION} minutos`)
      return
    }
    setSubmitting(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) {
        setError('Sesión expirada. Vuelve a iniciar sesión.')
        return
      }
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/proposed-link`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            mode: 'forced',
            event_type_id: eventType.id,
            slots: selectedSlots.map((s) => s.iso),
            duration_minutes: duration,
            title: title.trim() || undefined,
            note: note.trim() || undefined,
            guest_email_hint: guestEmailHint.trim() || undefined,
            expires_in_days: expiresDays,
          }),
        },
      )
      const data = await res.json()
      if (!res.ok) setError(data?.error || 'No se pudo crear el link')
      else setResult(data)
    } catch {
      setError('Error de red. Intenta de nuevo.')
    } finally {
      setSubmitting(false)
    }
  }

  const displayTitle = title.trim() || eventType.name

  const emailBlock = useMemo(() => {
    if (!result) return null
    return buildProposalEmail({
      url: result.url,
      slots: selectedSlots.map((s) => s.iso),
      hostTz,
      eventTypeName: displayTitle,
      duration,
      note: note.trim() || null,
      fullBookingUrl: null,
    })
  }, [result, selectedSlots, hostTz, displayTitle, duration, note])

  function flashCopied(kind: 'url' | 'email' | 'wa') {
    setCopied(kind)
    setTimeout(() => setCopied(null), 1800)
  }

  async function handleCopyUrl() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.url)
      flashCopied('url')
    } catch {
      setError('No se pudo copiar al portapapeles')
    }
  }

  async function handleCopyEmail() {
    if (!emailBlock) return
    if (await copyProposalToClipboard(emailBlock.html, emailBlock.text)) flashCopied('email')
    else setError('No se pudo copiar. Intenta de nuevo.')
  }

  async function handleCopyWhatsapp() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(buildWhatsappText({
        url: result.url,
        title: displayTitle,
        duration,
        slots: selectedSlots.map((s) => s.iso),
        hostTz,
        note: note.trim() || null,
      }))
      flashCopied('wa')
    } catch {
      setError('No se pudo copiar al portapapeles')
    }
  }

  const dayBusy = selectedDate ? busyMap[dayKey(selectedDate)] || [] : []
  const nowMs = Date.now()

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 animate-fade-in"
      style={{ background: 'rgba(15, 24, 38, 0.55)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        className="w-full max-w-[920px] max-h-[92vh] flex flex-col rounded-[20px] overflow-hidden animate-scale-in"
        style={{ background: 'var(--surface)', boxShadow: 'var(--shadow-xl, 0 24px 60px rgba(15,24,38,0.25))' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-7 py-4 border-b" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="text-xl">⚡</div>
            <div className="min-w-0">
              <div className="font-semibold text-[15px] truncate">Cita forzada · {eventType.name}</div>
              <div className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                Ignora tu disponibilidad · uso único · {hostTz}
              </div>
            </div>
          </div>
          <button onClick={onClose} aria-label="Cerrar"
            className="w-9 h-9 rounded-[10px] cursor-pointer border-none bg-transparent flex items-center justify-center hover:bg-[var(--surface-alt)]">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        {!result ? (
          <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Calendario + grilla */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <button
                  onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1))}
                  className="w-8 h-8 rounded-[8px] cursor-pointer border-none bg-transparent flex items-center justify-center hover:bg-[var(--surface-alt)]"
                  aria-label="Mes anterior"
                >‹</button>
                <div className="text-sm font-semibold">
                  {MONTHS_ES[calMonth.getMonth()]} {calMonth.getFullYear()}
                </div>
                <button
                  onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1))}
                  className="w-8 h-8 rounded-[8px] cursor-pointer border-none bg-transparent flex items-center justify-center hover:bg-[var(--surface-alt)]"
                  aria-label="Mes siguiente"
                >›</button>
              </div>

              <div className="grid grid-cols-7 gap-1 mb-1">
                {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => (
                  <div key={i} className="text-center text-[10px] font-semibold py-1" style={{ color: 'var(--text-tertiary)' }}>{d}</div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {calendarDays.map((cd, i) => {
                  const date = new Date(calMonth.getFullYear(), cd.month, cd.day)
                  const available = !cd.otherMonth && date >= today
                  const isSelected = selectedDate ? isSameDay(date, selectedDate) : false
                  const hasPick = selectedSlots.some((s) => isSameDay(s.date, date))
                  return (
                    <button
                      key={i}
                      disabled={!available}
                      onClick={() => setSelectedDate(date)}
                      className={`aspect-square text-xs rounded-[8px] cursor-pointer border ${available ? 'hover:bg-[var(--surface-alt)]' : 'cursor-not-allowed opacity-30'} ${isSelected ? 'border-[var(--accent)]' : 'border-transparent'}`}
                      style={{
                        color: cd.otherMonth ? 'var(--text-tertiary)' : 'var(--text)',
                        background: isSelected ? 'var(--accent-light)' : hasPick ? 'rgba(45,140,194,0.06)' : 'transparent',
                        fontWeight: hasPick || isSelected ? 600 : 400,
                      }}
                    >
                      {cd.day}
                      {hasPick && <div className="w-1 h-1 rounded-full mx-auto mt-[-2px]" style={{ background: 'var(--accent)' }} />}
                    </button>
                  )
                })}
              </div>

              <div className="mt-4">
                {selectedDate ? (
                  <>
                    <div className="text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                      Horarios {DAYS_ES[selectedDate.getDay()].toLowerCase()} {selectedDate.getDate()} {MONTHS_ES[selectedDate.getMonth()].toLowerCase()}
                    </div>
                    <div className="text-[11px] mb-2 flex items-center gap-1.5" style={{ color: 'var(--text-tertiary)' }}>
                      <span className="inline-block w-2.5 h-2.5 rounded-[3px]" style={{ background: '#fef3c7', border: '1px solid #f59e0b' }} />
                      Choca con algo ocupado (igual se puede elegir)
                    </div>
                    <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5 max-h-[260px] overflow-y-auto pr-1">
                      {GRID.map(({ hour, minute }) => {
                        const iso = slotIso(selectedDate, hour, minute)
                        const past = Date.parse(iso) <= nowMs
                        const conflicts = validDuration ? slotConflicts(iso, duration, dayBusy) : []
                        const warn = conflicts.length > 0
                        const picked = selectedSlots.some((s) => s.iso === iso)
                        const label = `${pad(hour)}:${pad(minute)}`
                        const tip = past
                          ? 'Ya pasó'
                          : warn
                            ? `Choca con ${conflicts.map((c) => `${formatTimeInTz(c.start, hostTz)}–${formatTimeInTz(c.end, hostTz)}`).join(', ')}`
                            : picked ? 'Quitar' : 'Agregar'
                        return (
                          <button
                            key={label}
                            disabled={past}
                            onClick={() => toggleSlot(selectedDate, hour, minute)}
                            title={tip}
                            className={`text-xs px-1.5 py-1.5 rounded-[8px] border cursor-pointer transition-all ${past ? 'cursor-not-allowed opacity-30' : ''}`}
                            style={{
                              background: picked ? 'var(--accent)' : warn ? '#fef3c7' : 'var(--surface)',
                              color: picked ? '#fff' : warn ? '#92400e' : 'var(--text)',
                              borderColor: picked ? 'var(--accent)' : warn ? '#f59e0b' : 'var(--border)',
                            }}
                          >
                            {label}
                          </button>
                        )
                      })}
                    </div>
                  </>
                ) : (
                  <div className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                    Selecciona un día en el calendario
                  </div>
                )}
              </div>
            </div>

            {/* Columna derecha: configuración */}
            <div className="flex flex-col gap-4">
              <div>
                <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Título del evento (opcional)
                </label>
                <input
                  type="text" value={title}
                  onChange={(e) => setTitle(e.target.value.slice(0, MAX_TITLE))}
                  placeholder={`Reunión con … (por defecto: ${eventType.name})`}
                  className="form-input w-full text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Duración
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number" min={MIN_DURATION} max={MAX_DURATION} step={5}
                    value={Number.isFinite(duration) ? duration : ''}
                    onChange={(e) => setDuration(parseInt(e.target.value))}
                    className="form-input !w-[90px] text-sm"
                  />
                  <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>minutos</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Seleccionados ({selectedSlots.length} / {MAX_SLOTS})
                  </div>
                  {selectedSlots.length > 0 && (
                    <button
                      onClick={() => setSelectedSlots([])}
                      className="text-xs cursor-pointer border-none bg-transparent hover:underline"
                      style={{ color: 'var(--text-tertiary)' }}
                    >Limpiar</button>
                  )}
                </div>
                {selectedSlots.length === 0 ? (
                  <div className="text-xs px-3 py-3 rounded-[10px] text-center" style={{ background: 'var(--surface-alt)', color: 'var(--text-tertiary)' }}>
                    Elige de 1 a {MAX_SLOTS} horarios
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {selectedSlots.map((s) => {
                      const warn = validDuration && slotConflicts(s.iso, duration, busyMap[dayKey(s.date)] || []).length > 0
                      return (
                        <div key={s.iso} className="flex items-center justify-between px-3 py-2 rounded-[10px]"
                          style={{ background: warn ? '#fef3c7' : 'var(--surface-alt)' }}>
                          <span className="text-xs font-medium">
                            {formatSlotLabel(s)}{warn && <span style={{ color: '#92400e' }}> · choca</span>}
                          </span>
                          <button
                            onClick={() => setSelectedSlots((prev) => prev.filter((x) => x.iso !== s.iso))}
                            aria-label="Quitar"
                            className="w-5 h-5 rounded-full cursor-pointer border-none flex items-center justify-center hover:bg-[var(--border)]"
                            style={{ background: 'transparent', color: 'var(--text-tertiary)' }}
                          >×</button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Nota (opcional)
                </label>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, 500))}
                  rows={2}
                  placeholder="Te dejo estas opciones según lo que conversamos…"
                  className="form-input w-full text-sm resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Email del invitado (opcional)
                  </label>
                  <input
                    type="email" value={guestEmailHint}
                    onChange={(e) => setGuestEmailHint(e.target.value.slice(0, 254))}
                    placeholder="Para prellenar"
                    className="form-input w-full text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                    Expira en
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number" min={1} max={MAX_EXPIRES_DAYS}
                      value={expiresDays}
                      onChange={(e) => {
                        const n = parseInt(e.target.value)
                        if (Number.isFinite(n)) setExpiresDays(Math.max(1, Math.min(MAX_EXPIRES_DAYS, n)))
                      }}
                      className="form-input !w-[70px] text-sm"
                    />
                    <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>días</span>
                  </div>
                </div>
              </div>

              {error && (
                <div className="text-xs px-3 py-2 rounded-[8px]" style={{ background: 'var(--error-light)', color: 'var(--error)' }}>
                  {error}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: 'var(--accent-light)' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              </div>
              <div>
                <div className="text-base font-semibold">Cita forzada lista</div>
                <div className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                  {displayTitle} · {duration} min · {selectedSlots.length} {selectedSlots.length === 1 ? 'horario' : 'horarios'}
                  &nbsp;·&nbsp;expira el {new Date(result.expires_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'long' })}
                </div>
              </div>
            </div>

            {emailBlock && (
              <div className="mb-4">
                <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Vista previa</div>
                <iframe
                  title="Vista previa del email"
                  srcDoc={`<!doctype html><html><body style="margin:0;padding:16px;background:#fff;">${emailBlock.html}</body></html>`}
                  sandbox=""
                  className="w-full rounded-[12px] border"
                  style={{ borderColor: 'var(--border)', background: '#fff', height: 260 }}
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">
              <button onClick={handleCopyEmail} className="btn-primary text-sm !py-3">
                {copied === 'email' ? '¡Copiado! Pega en Gmail' : 'Copiar para email'}
              </button>
              <button onClick={handleCopyWhatsapp} className="btn-sm !py-3">
                {copied === 'wa' ? '¡Copiado!' : 'Copiar para WhatsApp'}
              </button>
              <button onClick={handleCopyUrl} className="btn-sm !py-3">
                {copied === 'url' ? '¡Copiado!' : 'Copiar link'}
              </button>
            </div>
            <input
              readOnly value={result.url}
              onFocus={(e) => e.currentTarget.select()}
              className="form-input w-full text-xs font-mono"
              style={{ background: 'var(--surface-alt)' }}
            />

            {error && (
              <div className="text-xs px-3 py-2 rounded-[8px] mt-3" style={{ background: 'var(--error-light)', color: 'var(--error)' }}>
                {error}
              </div>
            )}
          </div>
        )}

        {!result && (
          <div className="px-5 sm:px-7 py-4 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--border)' }}>
            <button onClick={onClose} className="btn-sm">Cancelar</button>
            <button
              onClick={handleSubmit}
              disabled={submitting || selectedSlots.length < MIN_SLOTS || !validDuration}
              className="btn-primary text-sm !py-2.5 !px-5"
              style={{ opacity: submitting || selectedSlots.length < MIN_SLOTS || !validDuration ? 0.6 : 1 }}
            >
              {submitting ? 'Creando…' : 'Generar link'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
