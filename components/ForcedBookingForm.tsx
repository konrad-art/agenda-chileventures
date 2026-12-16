'use client'

// Formulario mínimo para la "cita forzada" one-time: el invitado solo deja su
// email. El backend (`book` con proposed_link_slug de un link mode='forced')
// valida el slot contra la propuesta y reclama el link de forma atómica.

import { useState } from 'react'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

interface Props {
  slug: string
  eventTypeId: string
  datetime: string // ISO UTC del slot elegido
  guestTz: string
  emailHint: string | null
  inPerson?: boolean // solo ajusta el texto de ayuda; el lugar lo define el backend
  onBooked: (r: { meet_link?: string | null; location_type?: 'meet' | 'in_person'; location_address?: string | null; email: string }) => void
}

export default function ForcedBookingForm({ slug, eventTypeId, datetime, guestTz, emailHint, inPerson, onBooked }: Props) {
  const [email, setEmail] = useState(emailHint || '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const valid = EMAIL_RE.test(email.trim())

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!valid || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_type_id: eventTypeId,
          datetime,
          email: email.trim(),
          proposed_link_slug: slug,
          user_timezone: guestTz,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        onBooked({
          meet_link: data?.meet_link ?? null,
          location_type: data?.location_type === 'in_person' ? 'in_person' : 'meet',
          location_address: data?.location_address ?? null,
          email: email.trim(),
        })
        return
      }
      if (res.status === 409) setError('Este link ya fue usado.')
      else if (res.status === 410) setError('Este link expiró. Pídele al organizador uno nuevo.')
      else setError(data?.error || 'No pudimos confirmar la reserva. Intenta de nuevo.')
    } catch {
      setError('Error de conexión. Intenta de nuevo.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <label className="text-sm font-semibold" htmlFor="forced-email">
        Tu email <span style={{ color: 'var(--accent)' }}>*</span>
      </label>
      <input
        id="forced-email"
        type="email"
        autoComplete="email"
        autoFocus
        className="form-input"
        placeholder="tu@empresa.com"
        value={email}
        onChange={(e) => setEmail(e.target.value.slice(0, 254))}
      />
      <div className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
        {inPerson
          ? 'Te llegará la invitación de calendario con el lugar de la reunión.'
          : 'Te llegará la invitación de calendario con el link de videollamada.'}
      </div>
      {error && (
        <div className="text-xs px-3 py-2 rounded-[8px]" style={{ background: 'var(--error-light)', color: 'var(--error)' }}>
          {error}
        </div>
      )}
      <button
        type="submit"
        disabled={!valid || submitting}
        className="btn-primary !py-3"
        style={{ opacity: !valid || submitting ? 0.6 : 1 }}
      >
        {submitting ? 'Confirmando…' : 'Confirmar reunión'}
      </button>
    </form>
  )
}
