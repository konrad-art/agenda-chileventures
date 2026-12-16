'use client'

// ForcedSlotsModal
// Admin-only: crea una "cita forzada" one-time. A diferencia de
// ProposedSlotsModal, NO respeta disponibilidad: cualquier día futuro y
// cualquier hora 07:00–22:00 (cada 30 min) se puede elegir. Los horarios que
// chocan con algo ocupado se marcan en ámbar solo como advertencia.
// El invitado solo deja su email en /p/{slug}.

import { useState, useEffect, useMemo } from 'react'
import { Config, EventType } from '@/lib/types'
import { isSameDay } from '@/lib/helpers'
import { wallTimeInTzToDate, formatTimeInTz, HOST_TZ_FALLBACK } from '@/lib/timezone'
import { supabase, adminAvailabilityHeaders } from '@/lib/supabase'
import { buildProposalEmail, copyProposalToClipboard } from '@/lib/proposalEmail'
import { forcedTimeGrid, slotConflicts, buildWhatsappText, BusyBlock } from '@/lib/forcedSlots'
import { chipLabel, selectionHint, createLabel, dayTitle, monthBackLabel, findOpenDay } from '@/lib/calendarUi'
import ModalShell from './ui/ModalShell'
import MonthCalendar from './ui/MonthCalendar'
import SlotGrid, { type SlotItem } from './ui/SlotGrid'
import SelectedChips from './ui/SelectedChips'
import LocationPicker, { DEFAULT_OFFICE_ADDRESS } from './ui/LocationPicker'
import type { LocationType } from '@/lib/location'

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

  const officeAddress = config.office_address?.trim() || DEFAULT_OFFICE_ADDRESS
  const [locationType, setLocationType] = useState<LocationType>('meet')
  const [locationAddress, setLocationAddress] = useState(officeAddress)

  const [title, setTitle] = useState('')
  const [duration, setDuration] = useState<number>(eventType.duration)
  const [note, setNote] = useState('')
  const [guestEmailHint, setGuestEmailHint] = useState('')
  const [expiresDays, setExpiresDays] = useState(DEFAULT_EXPIRES_DAYS)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ slug: string; url: string; expires_at: string } | null>(null)
  const [copied, setCopied] = useState<'url' | 'email' | 'wa' | null>(null)

  const [triedSubmit, setTriedSubmit] = useState(false)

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
    setTriedSubmit(true)
    if (selectedSlots.length < MIN_SLOTS) return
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
            location_type: locationType,
            // Blank in person = oficina (igual que isOffSite y parseLocationInput del backend).
            ...(locationType === 'in_person' ? { location_address: locationAddress.trim() || officeAddress } : {}),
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
      location: { type: locationType, address: locationType === 'in_person' ? (locationAddress.trim() || officeAddress) : null },
    })
  }, [result, selectedSlots, hostTz, displayTitle, duration, note, locationType, locationAddress, officeAddress])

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

  const hint = triedSubmit ? selectionHint(selectedSlots.length, MIN_SLOTS) : null
  const isWarn = (s: SelectedSlot) =>
    validDuration && slotConflicts(s.iso, duration, busyMap[dayKey(s.date)] || []).length > 0

  const gridSlots: SlotItem[] = selectedDate ? GRID.map(({ hour, minute }) => {
    const iso = slotIso(selectedDate, hour, minute)
    const past = Date.parse(iso) <= nowMs
    const conflicts = validDuration ? slotConflicts(iso, duration, dayBusy) : []
    const warn = conflicts.length > 0
    const picked = selectedSlots.some((s) => s.iso === iso)
    const label = `${pad(hour)}:${pad(minute)}`
    return {
      key: label,
      label,
      state: past ? 'busy' : picked ? (warn ? 'conflictSelected' : 'selected') : warn ? 'conflict' : 'free',
      title: past
        ? 'Ya pasó'
        : warn
          ? `Choca con ${conflicts.map((c) => `${formatTimeInTz(c.start, hostTz)}–${formatTimeInTz(c.end, hostTz)}`).join(', ')}`
          : undefined,
    }
  }) : []

  const isOpenDay = (d: Date) => d >= today
  const prevDay = selectedDate ? findOpenDay(selectedDate, -1, isOpenDay) : null
  const nextDay = selectedDate ? findOpenDay(selectedDate, 1, isOpenDay) : null
  function goToDay(d: Date) {
    setSelectedDate(d)
    if (d.getMonth() !== calMonth.getMonth() || d.getFullYear() !== calMonth.getFullYear()) {
      setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1))
    }
  }

  const footer = !result ? (
    <>
      <button onClick={onClose} className="ui-btn-ghost">Cancelar</button>
      <span className="ui-hint" role="status" aria-live="polite" data-error={error ? '' : undefined}>
        {error ?? hint ?? ''}
      </span>
      <button onClick={handleSubmit} disabled={submitting} className="ui-cta">
        {submitting ? 'Creando…' : createLabel(selectedSlots.length)}
      </button>
    </>
  ) : undefined

  const label = (text: string) => (
    <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>{text}</label>
  )

  return (
    <ModalShell
      icon="⚡"
      title={`Cita forzada · ${eventType.name}`}
      subtitle="Ignora tu disponibilidad · uso único"
      onClose={onClose}
      footer={footer}
    >
      {!result ? (
        <>
          <LocationPicker
            type={locationType}
            address={locationAddress}
            onTypeChange={setLocationType}
            onAddressChange={setLocationAddress}
          />

          <SelectedChips
            chips={selectedSlots.map((s) => ({ key: s.iso, label: chipLabel(s.date, s.label), warn: isWarn(s) }))}
            max={MAX_SLOTS}
            onRemove={(iso) => { setSelectedSlots((prev) => prev.filter((x) => x.iso !== iso)); setError(null) }}
            emptyText={`Elige de 1 a ${MAX_SLOTS} horarios`}
            onClear={() => { setSelectedSlots([]); setError(null) }}
          />

          {!selectedDate ? (
            <MonthCalendar
              month={calMonth}
              onMonthChange={setCalMonth}
              showTodayButton
              dayState={(d) => (d >= today ? 'open' : 'off')}
              hasPick={(d) => selectedSlots.some((s) => isSameDay(s.date, d))}
              onPick={(d) => setSelectedDate(d)}
            />
          ) : (
            <SlotGrid
              title={dayTitle(selectedDate)}
              backLabel={monthBackLabel(calMonth)}
              onBack={() => setSelectedDate(null)}
              onPrevDay={prevDay ? () => goToDay(prevDay) : null}
              onNextDay={nextDay ? () => goToDay(nextDay) : null}
              legend="■ Ámbar = choca con algo (igual se puede elegir)"
              slots={gridSlots}
              onToggle={(key) => {
                const [h, m] = key.split(':').map(Number)
                toggleSlot(selectedDate, h, m)
              }}
            />
          )}

          <details className="ui-details">
            <summary>Detalles</summary>
            <div className="flex flex-col gap-3 mt-3">
              <div>
                {label('Título del evento (opcional)')}
                <input
                  type="text" value={title}
                  onChange={(e) => setTitle(e.target.value.slice(0, MAX_TITLE))}
                  placeholder={`Reunión con … (por defecto: ${eventType.name})`}
                  className="form-input w-full text-sm"
                />
              </div>
              <div>
                {label('Duración')}
                <div className="flex items-center gap-2">
                  <input
                    type="number" min={MIN_DURATION} max={MAX_DURATION} step={5}
                    value={Number.isFinite(duration) ? duration : ''}
                    onChange={(e) => setDuration(parseInt(e.target.value))}
                    className="form-input !w-[90px] text-sm"
                  />
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>minutos</span>
                </div>
              </div>
              <div>
                {label('Nota (opcional)')}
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
                  {label('Email del invitado (opcional)')}
                  <input
                    type="email" value={guestEmailHint}
                    onChange={(e) => setGuestEmailHint(e.target.value.slice(0, 254))}
                    placeholder="Para prellenar"
                    className="form-input w-full text-sm"
                  />
                </div>
                <div>
                  {label('Expira en')}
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
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>días</span>
                  </div>
                </div>
              </div>
            </div>
          </details>

        </>
      ) : (
        <>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: 'var(--accent-light)' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-text)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </div>
            <div>
              <div className="text-base font-semibold">Cita forzada lista</div>
              <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {displayTitle} · {duration} min · {selectedSlots.length} {selectedSlots.length === 1 ? 'horario' : 'horarios'}
                &nbsp;·&nbsp;expira el {new Date(result.expires_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'long' })}
              </div>
            </div>
          </div>

          {/* Vista previa del email: iframe aislado, fondo blanco a propósito. */}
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

          <div className="flex flex-col gap-2 mb-3">
            <button onClick={handleCopyEmail} className="ui-cta !ml-0 w-full !py-3">
              {copied === 'email' ? '¡Copiado! Pega en Gmail' : 'Copiar para email'}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={handleCopyWhatsapp} className="btn-sm !py-3">
                {copied === 'wa' ? '¡Copiado!' : 'Copiar para WhatsApp'}
              </button>
              <button onClick={handleCopyUrl} className="btn-sm !py-3">
                {copied === 'url' ? '¡Copiado!' : 'Copiar link'}
              </button>
            </div>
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
        </>
      )}
    </ModalShell>
  )
}
