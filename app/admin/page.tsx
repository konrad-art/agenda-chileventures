'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { Booking } from '@/lib/types'
import { MONTHS_ES } from '@/lib/helpers'
import { useSlidingIndicator } from '@/components/ui/useSlidingIndicator'

export default function AdminPage() {
  const [bookings, setBookings] = useState<Booking[]>([])
  const [allBookings, setAllBookings] = useState<{ id: string; datetime: string; status: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'upcoming' | 'past' | 'cancelled'>('upcoming')
  const tabsRef = useSlidingIndicator<HTMLDivElement>(`${filter}|${loading}`)
  // Per-row cancel UX: 2-step confirm + which booking is mid-cancel + error.
  // The actual cancel now deletes the GCal event and emails the guest, so a
  // misclick has user-visible consequences — confirm before firing.
  const [cancelConfirm, setCancelConfirm] = useState<string | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [cancelError, setCancelError] = useState<string | null>(null)

  const loadBookings = async () => {
    const now = new Date().toISOString()

    // Load stats (all upcoming confirmed)
    const { data: allData } = await supabase.from('bookings').select('id, datetime, status').eq('status', 'confirmed').gte('datetime', now)
    if (allData) setAllBookings(allData)

    let query = supabase.from('bookings').select('*, event_types(name, emoji, color)').order('datetime', { ascending: true })

    if (filter === 'upcoming') {
      query = query.eq('status', 'confirmed').gte('datetime', now)
    } else if (filter === 'past') {
      query = query.eq('status', 'confirmed').lt('datetime', now)
    } else {
      query = query.eq('status', 'cancelled')
    }

    const { data } = await query
    if (data) setBookings(data)
    setLoading(false)
  }

  useEffect(() => { setLoading(true); loadBookings() }, [filter])

  // Stats
  const todayCount = allBookings.filter(b => {
    const d = new Date(b.datetime)
    const today = new Date()
    return d.getDate() === today.getDate() && d.getMonth() === today.getMonth() && d.getFullYear() === today.getFullYear()
  }).length
  const weekCount = allBookings.filter(b => {
    const d = new Date(b.datetime)
    const now = new Date()
    const weekEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
    return d >= now && d <= weekEnd
  }).length
  const nextBooking = allBookings.length > 0
    ? allBookings.reduce((a, b) => new Date(a.datetime) < new Date(b.datetime) ? a : b)
    : null
  const nowMs = Date.now()
  const nextIn = nextBooking
    ? Math.max(0, Math.round((new Date(nextBooking.datetime).getTime() - nowMs) / (1000 * 60 * 60)))
    : null

  // Cancel via dedicated edge function — it deletes the GCal event
  // (sendUpdates=all so the guest gets a cancellation notice from Google),
  // marks the booking cancelled in the DB, and emails the admin.
  const handleCancel = async (id: string) => {
    setCancellingId(id)
    setCancelError(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) {
        setCancelError('Sesión expirada, vuelve a iniciar sesión.')
        setCancellingId(null)
        return
      }
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/cancel`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ booking_id: id }),
        }
      )
      const data = await res.json()
      if (!res.ok && !data?.already) {
        setCancelError(data?.error || 'No se pudo cancelar.')
        setCancellingId(null)
        return
      }
      await loadBookings()
    } catch {
      setCancelError('Error de conexión.')
    } finally {
      setCancellingId(null)
      setCancelConfirm(null)
    }
  }

  return (
    <div>
      {/* Stats Row */}
      {!loading && filter === 'upcoming' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6 stagger-children">
          <div className="stat-card">
            <div className="stat-icon" style={{ background: 'var(--accent-subtle)' }}>&#128197;</div>
            <div className="stat-value" style={{ color: 'var(--accent)' }}>{todayCount}</div>
            <div className="stat-label">Hoy</div>
          </div>
          <div className="stat-card">
            <div className="stat-icon" style={{ background: 'var(--success-light)' }}>&#128200;</div>
            <div className="stat-value">{weekCount}</div>
            <div className="stat-label">Esta semana</div>
          </div>
          <div className="stat-card hidden sm:block">
            <div className="stat-icon" style={{ background: 'var(--warn-light)' }}>&#9200;</div>
            <div className="stat-value" style={{ fontSize: nextIn !== null && nextIn > 99 ? '22px' : undefined }}>
              {nextIn !== null ? (nextIn < 1 ? '<1h' : `${nextIn}h`) : '—'}
            </div>
            <div className="stat-label">Próxima reunión</div>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <h1 className="text-xl sm:text-2xl font-display" style={{ letterSpacing: '-0.2px' }}>Reservas</h1>
          <a href={process.env.NEXT_PUBLIC_SITE_URL || 'https://agenda-chileventures.vercel.app'} target="_blank" rel="noopener noreferrer"
            className="btn-sm no-underline inline-flex items-center gap-1.5 !py-2 !px-4">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Agendar
          </a>
        </div>
        <div ref={tabsRef} className="pill-tabs slide-tabs">
          {(['upcoming', 'past', 'cancelled'] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              data-active={filter === f ? '' : undefined}
              aria-pressed={filter === f}
              className="pill-tab slide-tab">
              {f === 'upcoming' ? 'Próximas' : f === 'past' ? 'Pasadas' : 'Canceladas'}
            </button>
          ))}
        </div>
      </div>

      {cancelError && (
        <div className="mb-4 px-4 py-3 rounded-[12px] text-sm font-medium animate-scale-in"
          style={{ background: 'var(--error-light)', color: 'var(--error)', border: '1px solid var(--error-border)' }}>
          {cancelError}
        </div>
      )}

      {loading ? (
        <div className="flex flex-col gap-3 stagger-children">
          {[1, 2, 3].map(i => (
            <div key={i} className="skeleton h-[88px] w-full rounded-[16px]" />
          ))}
        </div>
      ) : bookings.length === 0 ? (
        <div className="card p-12 text-center animate-scale-in">
          <div className="empty-state-icon">
            <span>&#128237;</span>
          </div>
          <div className="font-semibold">No hay reservas {filter === 'upcoming' ? 'próximas' : filter === 'past' ? 'pasadas' : 'canceladas'}</div>
          <div className="text-sm mt-1.5" style={{ color: 'var(--text-tertiary)' }}>
            {filter === 'upcoming' ? 'Las nuevas reservas aparecerán aquí' : ''}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 stagger-children">
          {bookings.map(b => {
            const dt = new Date(b.datetime)
            const et = b.event_types as { emoji?: string; name?: string } | undefined
            return (
              <div key={b.id} className="card card-glow booking-stripe p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 transition-all duration-200 hover:shadow-md">
                <div className="flex items-center sm:block text-center min-w-[52px] gap-3 sm:gap-0">
                  <div className="text-xs font-semibold uppercase" style={{ color: 'var(--text-tertiary)' }}>
                    {MONTHS_ES[dt.getMonth()].slice(0, 3)}
                  </div>
                  <div className="text-2xl font-bold" style={{ letterSpacing: '-0.5px' }}>{dt.getDate()}</div>
                  <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    {String(dt.getHours()).padStart(2, '0')}:{String(dt.getMinutes()).padStart(2, '0')}
                  </div>
                </div>

                <div className="hidden sm:block h-12 w-px" style={{ background: 'var(--border)' }} />

                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[15px] flex items-center gap-2">
                    {b.name}
                    {b.forced && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-[6px]"
                        style={{ background: 'var(--warn-fill)', color: 'var(--warn-text)' }}
                        title="Cita forzada: se agendó ignorando tu disponibilidad">
                        ⚡ Forzada
                      </span>
                    )}
                    {b.event_tag && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-[6px]"
                        style={{ background: 'var(--warn-fill)', color: 'var(--warn-text)' }}
                        title="Evento de origen del link QR">
                        📍 {b.event_tag}
                      </span>
                    )}
                  </div>
                  <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>{b.email}</div>
                  {b.extras?.startup && (
                    <div className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>&#127970; {b.extras.startup}</div>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3">
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-[10px] text-xs font-semibold" style={{ background: 'var(--surface-alt)' }}>
                    {et?.emoji} {et?.name} &middot; {b.duration}min
                  </div>

                  {filter === 'upcoming' && (
                    cancelConfirm === b.id ? (
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => handleCancel(b.id)}
                          disabled={cancellingId === b.id}
                          className="btn-sm"
                          style={{ background: 'var(--error)', color: 'var(--surface)', borderColor: 'var(--error)', fontFamily: 'inherit', opacity: cancellingId === b.id ? 0.6 : 1 }}>
                          {cancellingId === b.id ? 'Cancelando…' : 'Confirmar cancelación'}
                        </button>
                        <button onClick={() => { setCancelConfirm(null); setCancelError(null) }}
                          disabled={cancellingId === b.id}
                          className="btn-sm">
                          No
                        </button>
                      </div>
                    ) : (
                      <button onClick={() => { setCancelConfirm(b.id); setCancelError(null) }}
                        className="btn-sm hover:!bg-[var(--error-light)]"
                        style={{ background: 'var(--error-light)', color: 'var(--error)', borderColor: 'var(--error-border)', fontFamily: 'inherit' }}>
                        Cancelar
                      </button>
                    )
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
