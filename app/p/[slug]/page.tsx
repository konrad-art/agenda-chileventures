'use client'

// Landing page for proposed-slot email links.
// ---------------------------------------------------------------------------
// /p/{slug}            → selection view: lists all proposed slots, click one
// /p/{slug}?t={idx}    → booking form with that slot pre-selected (via BookingPage)
//
// mode='forced' (cita forzada one-time): mismo listado, pero ?t= muestra
// ForcedBookingForm (solo email) y la duración/título vienen del link.
//
// The slug acts as a capability token (no auth needed; whoever has the URL
// can see the proposal). The edge function GET /proposed-link?slug=... pulls
// the proposal + the event type details in one shot.

import { useEffect, useState, useMemo } from 'react'
import { useParams, useSearchParams, useRouter } from 'next/navigation'
import { EventType } from '@/lib/types'
import BookingPage, { PreselectedSlot } from '@/components/BookingPage'
import ForcedBookingForm from '@/components/ForcedBookingForm'
import { CVLogoFull } from '@/components/CVLogo'
import TimezoneSelector from '@/components/TimezoneSelector'
import { locationLabel, mapsUrl, LocationType } from '@/lib/location'
import { groupSlotsByDay } from '@/lib/calendarUi'
import {
  detectTimezone, formatTimeInTz, sameTz, HOST_TZ_FALLBACK,
} from '@/lib/timezone'

const TZ_STORAGE_KEY = 'agenda_guest_tz_v1'

interface ProposalData {
  slug: string
  event_type: EventType | null
  event_type_active: boolean
  slots: string[]           // ISO UTC
  note: string | null
  guest_name_hint: string | null
  guest_email_hint: string | null
  expires_at: string
  used_booking_id: string | null
  expired: boolean
  mode?: 'standard' | 'forced' | 'window'
  window_days?: number | null
  window_end?: string | null
  duration_minutes?: number | null
  title?: string | null
  location_type?: LocationType // ausente en deploys antiguos => 'meet'
  location_address?: string | null
}

const DAYS_ES_LONG = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const MONTHS_ES_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

// Intl.DateTimeFormat construction is one of the more expensive ops in V8 (ICU
// locale load). Cache one instance per TZ at module scope so the hot path on a
// page with 5 slots × re-renders doesn't pay it repeatedly.
const _dtfByTz = new Map<string, Intl.DateTimeFormat>()
function dtfFor(tz: string): Intl.DateTimeFormat {
  let dtf = _dtfByTz.get(tz)
  if (!dtf) {
    dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    })
    _dtfByTz.set(tz, dtf)
  }
  return dtf
}

function formatDateLabel(iso: string, tz: string): string {
  const d = new Date(iso)
  const parts: Record<string, string> = {}
  for (const p of dtfFor(tz).formatToParts(d)) parts[p.type] = p.value
  const y = Number(parts.year), m = Number(parts.month), day = Number(parts.day)
  // DOW from a noon-UTC anchor matches the wall-clock DOW regardless of host TZ
  const dow = new Date(Date.UTC(y, m - 1, day, 12)).getUTCDay()
  return `${DAYS_ES_LONG[dow]} ${day} de ${MONTHS_ES_LONG[m - 1]}`
}

export default function ProposedSlotLandingPage() {
  const params = useParams()
  const searchParams = useSearchParams()
  const router = useRouter()
  const slug = params.slug as string
  const tIdxParam = searchParams.get('t')
  const tIdx = tIdxParam !== null ? parseInt(tIdxParam, 10) : null

  const [data, setData] = useState<ProposalData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [booked, setBooked] = useState<{ meet_link?: string | null; location_type?: LocationType; location_address?: string | null; email: string } | null>(null)

  // Guest TZ — auto-detected from localStorage on first render (client only).
  const [guestTz, setGuestTz] = useState<string>(() => {
    if (typeof window === 'undefined') return HOST_TZ_FALLBACK
    try {
      return localStorage.getItem(TZ_STORAGE_KEY) || detectTimezone()
    } catch {
      return detectTimezone()
    }
  })
  function handleTzChange(tz: string) {
    setGuestTz(tz)
    try { localStorage.setItem(TZ_STORAGE_KEY, tz) } catch { /* ignore quota */ }
  }

  // Fetch the proposal once on mount.
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/proposed-link?slug=${encodeURIComponent(slug)}`,
        )
        if (!res.ok) {
          if (cancelled) return
          if (res.status === 404) setError('Este link de horarios no existe o fue eliminado.')
          else setError('No se pudo cargar la propuesta.')
          setLoading(false)
          return
        }
        const payload = await res.json()
        if (cancelled) return
        setData(payload)
        setLoading(false)
      } catch {
        if (!cancelled) {
          setError('Error de conexión.')
          setLoading(false)
        }
      }
    }
    load()
    return () => { cancelled = true }
  }, [slug])

  const hostTz = HOST_TZ_FALLBACK  // proposed-link payload doesn't ship config; default to host TZ
  const tzDiffer = !sameTz(guestTz, hostTz)

  // Selected slot when ?t= is present and valid.
  const isForced = data?.mode === 'forced'
  const forcedIdx =
    isForced && tIdx !== null && !Number.isNaN(tIdx) && tIdx >= 0 && tIdx < (data?.slots.length ?? 0) ? tIdx : null

  const selectedPreselect: PreselectedSlot | null = useMemo(() => {
    if (!data || tIdx === null || data.mode === 'forced') return null
    if (Number.isNaN(tIdx) || tIdx < 0 || tIdx >= data.slots.length) return null
    if (!data.event_type) return null
    return {
      datetime: data.slots[tIdx],
      eventTypeId: data.event_type.id,
      proposedLinkSlug: data.slug,
      guestNameHint: data.guest_name_hint,
      guestEmailHint: data.guest_email_hint,
    }
  }, [data, tIdx])

  const isInPerson = data?.location_type === 'in_person'
  const locationInfo = data && isInPerson
    ? { type: 'in_person' as const, address: data.location_address ?? null }
    : null

  // ─── Loading ────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen mesh-bg flex items-center justify-center p-4">
        <div className="card p-6 max-w-md w-full">
          <div className="skeleton h-6 w-[60%] rounded-md mb-3" />
          <div className="skeleton h-4 w-[40%] rounded-md mb-6" />
          <div className="flex flex-col gap-2">
            {[1, 2, 3].map((i) => <div key={i} className="skeleton h-12 w-full rounded-[10px]" />)}
          </div>
        </div>
      </div>
    )
  }

  // ─── Cita forzada confirmada ────────────────────────────────────────
  if (booked && data) {
    const iso = forcedIdx !== null ? data.slots[forcedIdx] : null
    return (
      <div className="min-h-screen mesh-bg flex items-center justify-center p-4">
        <div className="card p-6 sm:p-8 max-w-md w-full text-center animate-fade-in">
          <div className="flex justify-center mb-5"><CVLogoFull height={18} /></div>
          <div className="w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-4" style={{ background: 'var(--accent-light)' }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent-text)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <div className="text-lg font-semibold mb-1">¡Reunión confirmada!</div>
          {iso && (
            <div className="text-sm capitalize mb-3" style={{ color: 'var(--text-secondary)' }}>
              {formatDateLabel(iso, guestTz)} · {formatTimeInTz(iso, guestTz)}
            </div>
          )}
          <div className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
            Te llegó la invitación a <strong>{booked.email}</strong>.
          </div>
          {booked.location_type === 'in_person' && booked.location_address && (
            <a href={mapsUrl(booked.location_address)} target="_blank" rel="noopener noreferrer" className="btn-primary inline-block !py-2.5">
              Lugar: {booked.location_address}
            </a>
          )}
          {booked.location_type !== 'in_person' && booked.meet_link && (
            <a href={booked.meet_link} target="_blank" rel="noopener noreferrer" className="btn-primary inline-block !py-2.5">
              Link de la videollamada
            </a>
          )}
        </div>
      </div>
    )
  }

  // ─── Error / expired / used / inactive ──────────────────────────────
  if (error || !data || data.expired || data.used_booking_id || !data.event_type_active || !data.event_type) {
    let title = 'Link no disponible'
    let message: string = error || 'Este link de horarios ya no está disponible.'
    if (data?.expired) {
      title = 'Link expirado'
      message = 'Este link de horarios ya expiró. Pídele al organizador que te envíe uno nuevo.'
    } else if (data?.used_booking_id) {
      title = 'Horario ya reservado'
      message = 'Alguien ya reservó un horario con este link.'
    } else if (data && !data.event_type_active) {
      title = 'Tipo de cita inactivo'
      message = 'El tipo de cita asociado a este link ya no está activo.'
    }
    const fallbackHref = data?.event_type?.id ? `/${data.event_type.id}` : '/'
    return (
      <div className="min-h-screen mesh-bg flex items-center justify-center p-4">
        <div className="card p-6 sm:p-8 max-w-md w-full text-center">
          <div className="flex justify-center mb-5"><CVLogoFull height={18} /></div>
          <div className="text-lg font-semibold mb-2">{title}</div>
          <div className="text-sm mb-5" style={{ color: 'var(--text-secondary)' }}>{message}</div>
          <a href={fallbackHref} className="btn-primary inline-block !py-2.5">
            Ver horarios disponibles
          </a>
        </div>
      </div>
    )
  }

  // ─── Booking form (slot pre-selected via ?t=N) ──────────────────────
  if (selectedPreselect) {
    return <BookingPage preselectedSlot={selectedPreselect} proposedLocation={locationInfo} />
  }

  // ─── Link QR con ventana de días: calendario normal acotado ─────────
  if (data.mode === 'window' && data.window_end) {
    return (
      <BookingPage
        filterType={data.event_type.id}
        proposedWindow={{ slug: data.slug, windowEnd: data.window_end }}
        proposedLocation={locationInfo}
      />
    )
  }

  const et = data.event_type
  const headerTitle = isForced ? (data.title || et.name) : et.name
  const headerDuration = isForced && data.duration_minutes ? data.duration_minutes : et.duration

  // ─── Cita forzada: formulario solo email (?t=N) ─────────────────────
  if (isForced && forcedIdx !== null) {
    const iso = data.slots[forcedIdx]
    return (
      <div className="min-h-screen mesh-bg">
        <div className="sticky top-0 z-50 floating-nav mx-2 sm:mx-4 mt-2 sm:mt-4 rounded-2xl px-4 sm:px-6 py-3 sm:py-3.5">
          <CVLogoFull height={16} />
        </div>
        <div className="max-w-[480px] mx-auto px-4 sm:px-6 py-8 sm:py-12 animate-fade-in">
          <button
            onClick={() => router.push(`/p/${slug}`)}
            className="text-xs mb-4 cursor-pointer border-none bg-transparent hover:underline"
            style={{ color: 'var(--text-secondary)' }}
          >‹ Elegir otro horario</button>
          <div className="card p-5 sm:p-6">
            <div className="text-xl font-display mb-1" style={{ letterSpacing: '-0.3px' }}>{headerTitle}</div>
            <div className="text-sm capitalize" style={{ color: 'var(--text-secondary)' }}>
              {formatDateLabel(iso, guestTz)} · {formatTimeInTz(iso, guestTz)} · {headerDuration} min
            </div>
            {tzDiffer && (
              <div className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
                ({formatTimeInTz(iso, hostTz)} hora de Santiago)
              </div>
            )}
            {locationInfo && (
              <div className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                {locationLabel(locationInfo.type, locationInfo.address)}
              </div>
            )}
            <div className="h-px my-5" style={{ background: 'var(--border)' }} />
            <ForcedBookingForm
              slug={data.slug}
              eventTypeId={et.id}
              datetime={iso}
              guestTz={guestTz}
              emailHint={data.guest_email_hint}
              inPerson={isInPerson}
              onBooked={setBooked}
            />
          </div>
        </div>
      </div>
    )
  }

  // ─── Selection view (no ?t=, or invalid index) ──────────────────────
  return (
    <div className="min-h-screen mesh-bg">
      <div className="sticky top-0 z-50 floating-nav mx-2 sm:mx-4 mt-2 sm:mt-4 rounded-2xl px-4 sm:px-6 py-3 sm:py-3.5">
        <CVLogoFull height={16} />
      </div>

      <div className="max-w-[680px] mx-auto px-4 sm:px-6 py-8 sm:py-12 animate-fade-in">
        {/* Header */}
        <div className="flex items-center gap-3 mb-5">
          <div className="text-3xl w-14 h-14 flex items-center justify-center rounded-[16px]" style={{ background: 'var(--surface-alt)' }}>
            {et.emoji}
          </div>
          <div className="min-w-0">
            <div className="text-2xl font-display" style={{ letterSpacing: '-0.3px' }}>{headerTitle}</div>
            <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>{headerDuration} min &middot; Elige un horario</div>
            {locationInfo && (
              <div className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {locationLabel(locationInfo.type, locationInfo.address)}
              </div>
            )}
          </div>
        </div>

        {data.note && (
          <div className="card p-4 mb-5 text-sm leading-relaxed" style={{ background: 'var(--surface-alt)', borderLeft: '3px solid var(--accent)' }}>
            {data.note}
          </div>
        )}

        {/* TZ selector */}
        <div className="flex items-center gap-2 mb-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <span>Mostrando horarios en:</span>
          <TimezoneSelector value={guestTz} onChange={handleTzChange} hostTz={hostTz} />
        </div>

        {/* Horarios agrupados por día */}
        <div className="flex flex-col gap-5">
          {groupSlotsByDay(data.slots, guestTz).map((g) => (
            <div key={g.dayLabel}>
              <div className="text-[15px] font-semibold mb-2 first-letter:uppercase">{g.dayLabel}</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {g.items.map(({ iso, idx }) => (
                  <button
                    key={iso}
                    onClick={() => router.push(`/p/${slug}?t=${idx}`)}
                    className="ui-slot !min-h-[44px] !rounded-[10px] !text-[15px]"
                    data-state="free"
                    title={tzDiffer ? `${formatTimeInTz(iso, hostTz)} hora de Santiago` : undefined}
                  >
                    <span>{formatTimeInTz(iso, guestTz)}</span>
                    {tzDiffer && (
                      <span className="ui-slot-sub">{formatTimeInTz(iso, hostTz)} hora de Santiago</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Fallback link (no aplica a citas forzadas: el calendario normal no muestra estos horarios) */}
        {!isForced && (
          <div className="text-center mt-6 text-xs" style={{ color: 'var(--text-tertiary)' }}>
            ¿No te sirve ninguna? <a href={`/${et.id}`} className="hover:underline font-semibold" style={{ color: 'var(--accent-text)' }}>Ver todos los horarios</a>
          </div>
        )}

        {/* Expiration footer */}
        <div className="text-center mt-2 text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
          Link válido hasta el {new Date(data.expires_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })}
        </div>
      </div>
    </div>
  )
}
