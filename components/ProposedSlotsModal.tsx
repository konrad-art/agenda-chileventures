'use client'

// ProposedSlotsModal
// Admin-only modal: assemble a 2-5 slot proposal and generate a paste-into-Gmail
// HTML block + landing URL. Slot wall-times convert to UTC via wallTimeInTzToDate
// so the proposal is timezone-correct regardless of the host's browser TZ.

import { useState, useEffect, useMemo } from 'react'
import { Config, EventType, TimeSlot } from '@/lib/types'
import { generateTimeSlots, isDateAvailable, isSameDay } from '@/lib/helpers'
import { wallTimeInTzToDate, HOST_TZ_FALLBACK } from '@/lib/timezone'
import { supabase, adminAvailabilityHeaders } from '@/lib/supabase'
import { buildProposalEmail, copyProposalToClipboard } from '@/lib/proposalEmail'
import { chipLabel, selectionHint, createLabel, dayTitle, monthBackLabel, findOpenDay } from '@/lib/calendarUi'
import ModalShell from './ui/ModalShell'
import MonthCalendar, { type DayState } from './ui/MonthCalendar'
import SlotGrid from './ui/SlotGrid'
import SelectedChips from './ui/SelectedChips'
import LocationPicker, { DEFAULT_OFFICE_ADDRESS } from './ui/LocationPicker'
import { isOffSite, type LocationType } from '@/lib/location'

interface BusySlot { start: string; end: string }

interface SelectedSlot {
  iso: string      // canonical ISO UTC (the value we POST)
  date: Date       // for display only
  slot: TimeSlot   // for display only
}

interface Props {
  eventType: EventType
  config: Config
  onClose: () => void
}

const MIN_SLOTS = 2
const MAX_SLOTS = 5
const DEFAULT_EXPIRES_DAYS = 7
const MAX_EXPIRES_DAYS = 14

function isSlotBusy(
  busy: BusySlot[], date: Date, slot: TimeSlot, duration: number, hostTz: string,
): boolean {
  const slotStart = wallTimeInTzToDate(
    date.getFullYear(), date.getMonth() + 1, date.getDate(),
    slot.hour, slot.minute, hostTz,
  )
  const slotEnd = new Date(slotStart.getTime() + duration * 60000)
  return busy.some((b) => {
    const bStart = new Date(b.start)
    const bEnd = new Date(b.end)
    return slotStart < bEnd && slotEnd > bStart
  })
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

export default function ProposedSlotsModal({ eventType, config, onClose }: Props) {
  const hostTz = config.timezone || HOST_TZ_FALLBACK

  const [calMonth, setCalMonth] = useState<Date>(() => {
    const d = new Date()
    d.setDate(1)
    return d
  })
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)
  const [selectedSlots, setSelectedSlots] = useState<SelectedSlot[]>([])
  const [monthBusyMap, setMonthBusyMap] = useState<Record<string, BusySlot[]>>({})
  // Days where every generated slot overlaps a busy block — disabled in the
  // calendar so the host can't waste a click on them.
  const [fullyBusyDates, setFullyBusyDates] = useState<Set<string>>(new Set())
  const [loadingDay, setLoadingDay] = useState(false)

  const officeAddress = config.office_address?.trim() || DEFAULT_OFFICE_ADDRESS
  const [locationType, setLocationType] = useState<LocationType>('meet')
  const [locationAddress, setLocationAddress] = useState(officeAddress)
  // Dirección con debounce: solo esta dispara refetch de disponibilidad.
  const [debouncedAddress, setDebouncedAddress] = useState(officeAddress)
  useEffect(() => {
    const t = setTimeout(() => setDebouncedAddress(locationAddress), 500)
    return () => clearTimeout(t)
  }, [locationAddress])
  const offSite = isOffSite(locationType, debouncedAddress, officeAddress)

  const [note, setNote] = useState('')
  const [expiresDays, setExpiresDays] = useState(DEFAULT_EXPIRES_DAYS)
  const [guestNameHint, setGuestNameHint] = useState('')
  const [guestEmailHint, setGuestEmailHint] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ slug: string; url: string; expires_at: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [copiedRich, setCopiedRich] = useState(false)

  const [triedSubmit, setTriedSubmit] = useState(false)

  // Al cambiar off-site, la disponibilidad cacheada deja de valer: se descarta
  // (declarado antes de los efectos de carga para que corra primero).
  useEffect(() => {
    setMonthBusyMap({})
    setFullyBusyDates(new Set())
  }, [offSite])

  // Load month availability whenever the visible month changes.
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
              ...(offSite ? { off_site: true } : {}),
              year: calMonth.getFullYear(),
              month: calMonth.getMonth() + 1,
              event_type_id: eventType.id,
            }),
          },
        )
        const data = await res.json()
        if (cancelled) return
        const map: Record<string, BusySlot[]> = {}
        const fullyBusy = new Set<string>()
        const daysData: Record<string, BusySlot[]> = data.days || {}
        for (const [dateStr, busy] of Object.entries(daysData)) {
          const [y, m, d] = dateStr.split('-').map(Number)
          const key = `${y}-${m - 1}-${d}`
          map[key] = busy
          // Mark the day as fully busy if every generated slot collides with
          // a busy block. Days outside working_days have zero slots → also
          // fully busy by definition (and isDateAvailable already rejects them).
          const date = new Date(y, m - 1, d)
          const daySlots = generateTimeSlots(config, date, eventType.duration)
          if (daySlots.length > 0 && daySlots.every((s) => isSlotBusy(busy, date, s, eventType.duration, hostTz))) {
            fullyBusy.add(key)
          }
        }
        setMonthBusyMap((prev) => ({ ...prev, ...map }))
        setFullyBusyDates((prev) => {
          const next = new Set(prev)
          for (const k of fullyBusy) next.add(k)
          return next
        })
      } catch {
        /* ignore — host will see empty slots until retry */
      }
    }
    load()
    return () => { cancelled = true }
  }, [calMonth, eventType.id, eventType.duration, config, hostTz, offSite])

  // Refresh per-day data if it wasn't in the cached month payload (e.g. clicked
  // a day right after switching months and the month query hadn't returned yet).
  useEffect(() => {
    if (!selectedDate) return
    const key = dayKey(selectedDate)
    if (monthBusyMap[key]) return
    let cancelled = false
    async function load() {
      setLoadingDay(true)
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/availability`,
          {
            method: 'POST',
            headers: await adminAvailabilityHeaders(),
            body: JSON.stringify({
              extended: true, // admin: sin tope de días futuros
              ...(offSite ? { off_site: true } : {}),
              date: selectedDate!.toISOString(),
              event_type_id: eventType.id,
            }),
          },
        )
        const data = await res.json()
        if (cancelled) return
        setMonthBusyMap((prev) => ({ ...prev, [key]: data.busy || [] }))
      } catch {
        /* ignore */
      } finally {
        if (!cancelled) setLoadingDay(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [selectedDate, eventType.id, monthBusyMap, offSite])

  const daySlots = useMemo<TimeSlot[]>(() => {
    if (!selectedDate) return []
    return generateTimeSlots(config, selectedDate, eventType.duration)
  }, [selectedDate, config, eventType.duration])

  function toggleSlot(slot: TimeSlot) {
    if (!selectedDate) return
    const iso = wallTimeInTzToDate(
      selectedDate.getFullYear(), selectedDate.getMonth() + 1, selectedDate.getDate(),
      slot.hour, slot.minute, hostTz,
    ).toISOString().replace(/\.\d{3}Z$/, 'Z')

    setError(null)
    setSelectedSlots((prev) => {
      const existing = prev.findIndex((s) => s.iso === iso)
      if (existing >= 0) {
        return prev.filter((_, i) => i !== existing)
      }
      if (prev.length >= MAX_SLOTS) {
        setError(`Máximo ${MAX_SLOTS} horarios`)
        return prev
      }
      const next: SelectedSlot = { iso, date: new Date(selectedDate!), slot }
      return [...prev, next].sort((a, b) => a.iso.localeCompare(b.iso))
    })
  }

  function removeSlot(iso: string) {
    setSelectedSlots((prev) => prev.filter((s) => s.iso !== iso))
    setError(null)
  }

  function isPickedIso(iso: string): boolean {
    return selectedSlots.some((s) => s.iso === iso)
  }

  function slotIso(date: Date, slot: TimeSlot): string {
    return wallTimeInTzToDate(
      date.getFullYear(), date.getMonth() + 1, date.getDate(),
      slot.hour, slot.minute, hostTz,
    ).toISOString().replace(/\.\d{3}Z$/, 'Z')
  }

  async function handleSubmit() {
    setError(null)
    setTriedSubmit(true)
    if (selectedSlots.length < MIN_SLOTS) return
    setSubmitting(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) {
        setError('Sesión expirada. Vuelve a iniciar sesión.')
        setSubmitting(false)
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
            event_type_id: eventType.id,
            slots: selectedSlots.map((s) => s.iso),
            note: note.trim() || undefined,
            guest_name_hint: guestNameHint.trim() || undefined,
            guest_email_hint: guestEmailHint.trim() || undefined,
            expires_in_days: expiresDays,
            location_type: locationType,
            // Blank in person = oficina (igual que isOffSite y parseLocationInput del backend).
            ...(locationType === 'in_person' ? { location_address: locationAddress.trim() || officeAddress } : {}),
          }),
        },
      )
      const data = await res.json()
      if (!res.ok) {
        setError(data?.error || 'No se pudo crear el link')
      } else {
        setResult(data)
      }
    } catch {
      setError('Error de red. Intenta de nuevo.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCopyUrl() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('No se pudo copiar al portapapeles')
    }
  }

  // Build the HTML/plain-text email pair once `result` is ready. Memoized so
  // the iframe preview doesn't rebuild on every render.
  const emailBlock = useMemo(() => {
    if (!result) return null
    const fullBookingUrl =
      typeof window !== 'undefined' ? `${window.location.origin}/${eventType.id}` : null
    return buildProposalEmail({
      url: result.url,
      slots: selectedSlots.map((s) => s.iso),
      hostTz,
      eventTypeName: eventType.name,
      duration: eventType.duration,
      note: note.trim() || null,
      fullBookingUrl,
      location: { type: locationType, address: locationType === 'in_person' ? (locationAddress.trim() || officeAddress) : null },
    })
  }, [result, selectedSlots, hostTz, eventType.id, eventType.name, eventType.duration, note, locationType, locationAddress, officeAddress])

  async function handleCopyEmail() {
    if (!emailBlock) return
    const ok = await copyProposalToClipboard(emailBlock.html, emailBlock.text)
    if (ok) {
      setCopiedRich(true)
      setTimeout(() => setCopiedRich(false), 2000)
    } else {
      setError('No se pudo copiar. Intenta de nuevo.')
    }
  }

  const city = hostTz.split('/').pop()!.replace(/_/g, ' ')
  const hint = triedSubmit ? selectionHint(selectedSlots.length, MIN_SLOTS) : null
  const dayBusy = selectedDate ? monthBusyMap[dayKey(selectedDate)] : undefined
  const dayLoading = !!selectedDate && loadingDay && !dayBusy

  const todayStart = new Date(new Date().setHours(0, 0, 0, 0))
  const dayState = (d: Date): DayState => {
    if (!isDateAvailable(config, d, { unlimited: true })) return 'off'
    if (fullyBusyDates.has(dayKey(d))) return 'full'
    return 'open'
  }
  const isOpenDay = (d: Date) => d >= todayStart && dayState(d) === 'open'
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

  return (
    <ModalShell
      icon={eventType.emoji}
      title={`Propuesta · ${eventType.name}`}
      subtitle={`${eventType.duration} min · ${city}`}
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
            chips={selectedSlots.map((s) => ({ key: s.iso, label: chipLabel(s.date, s.slot.label) }))}
            max={MAX_SLOTS}
            onRemove={removeSlot}
            emptyText={`Elige entre ${MIN_SLOTS} y ${MAX_SLOTS} horarios`}
            onClear={() => { setSelectedSlots([]); setError(null) }}
          />

          {!selectedDate ? (
            <MonthCalendar
              month={calMonth}
              onMonthChange={setCalMonth}
              showTodayButton
              dayState={dayState}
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
              emptyText={dayLoading ? 'Cargando…' : undefined}
              slots={dayLoading ? [] : daySlots.map((slot) => {
                const iso = slotIso(selectedDate, slot)
                const busy = isSlotBusy(dayBusy || [], selectedDate, slot, eventType.duration, hostTz)
                return {
                  key: slot.label,
                  label: slot.label,
                  state: isPickedIso(iso) ? 'selected' : busy ? 'busy' : 'free',
                }
              })}
              onToggle={(key) => {
                const slot = daySlots.find((s) => s.label === key)
                if (slot) toggleSlot(slot)
              }}
            />
          )}

          <details className="ui-details">
            <summary>Detalles</summary>
            <div className="flex flex-col gap-3 mt-3">
              <div>
                <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                  Nota (opcional)
                </label>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, 500))}
                  rows={3}
                  placeholder="Te dejo unas opciones, dime si alguna te acomoda…"
                  className="form-input w-full text-sm resize-none"
                />
                <div className="text-[11px] mt-1 text-right" style={{ color: 'var(--text-tertiary)' }}>
                  {note.length}/500
                </div>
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
                    className="form-input !w-[80px] text-sm"
                  />
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    días (máx {MAX_EXPIRES_DAYS})
                  </span>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Nombre del invitado (opcional)
                </label>
                <input
                  type="text" value={guestNameHint}
                  onChange={(e) => setGuestNameHint(e.target.value.slice(0, 100))}
                  placeholder="Para prellenar el formulario"
                  className="form-input w-full text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Email del invitado (opcional)
                </label>
                <input
                  type="email" value={guestEmailHint}
                  onChange={(e) => setGuestEmailHint(e.target.value.slice(0, 254))}
                  placeholder="Para prellenar el formulario"
                  className="form-input w-full text-sm"
                />
              </div>
            </div>
          </details>

        </>
      ) : (
        <>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
              style={{ background: 'var(--accent-light)' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-text)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </div>
            <div>
              <div className="text-base font-semibold">Propuesta lista</div>
              <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Expira el {new Date(result.expires_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'long' })}
                &nbsp;·&nbsp;{selectedSlots.length} horarios
              </div>
            </div>
          </div>

          {/* Vista previa del email: iframe aislado, fondo blanco a propósito (así lo verá Gmail). */}
          {emailBlock && (
            <div className="mb-4">
              <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Vista previa
              </div>
              <iframe
                title="Vista previa del email"
                srcDoc={`<!doctype html><html><body style="margin:0;padding:16px;background:#fff;">${emailBlock.html}</body></html>`}
                sandbox=""
                className="w-full rounded-[12px] border"
                style={{ borderColor: 'var(--border)', background: '#fff', height: 280 }}
              />
            </div>
          )}

          <button
            onClick={handleCopyEmail}
            className="w-full ui-cta !py-3 mb-2 inline-flex items-center justify-center gap-2"
          >
            {copiedRich ? '¡Copiado! Ahora pega en Gmail (Cmd+V)' : 'Copiar para Gmail'}
          </button>

          <details className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            <summary className="cursor-pointer select-none py-1">Solo necesito el link</summary>
            <div className="flex items-stretch gap-2 mt-2">
              <input
                readOnly value={result.url}
                onFocus={(e) => e.currentTarget.select()}
                className="form-input flex-1 text-xs font-mono"
                style={{ background: 'var(--surface-alt)' }}
              />
              <button onClick={handleCopyUrl} className="btn-sm">
                {copied ? '¡Copiado!' : 'Copiar'}
              </button>
            </div>
            {typeof window !== 'undefined' && window.location.hostname === 'localhost' && (
              <div className="mt-2 text-[11px] px-2 py-1.5 rounded-[6px]" style={{ background: 'var(--surface-alt)', color: 'var(--text-secondary)' }}>
                En local: el link apunta a producción (para que los destinatarios puedan abrirlo).
                Para probar en este navegador, cambia el dominio a <code>localhost:3000</code>.
              </div>
            )}
          </details>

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
