'use client'

// Pantalla de consentimiento del OAuth 2.1 Server de Supabase Auth.
// Supabase redirige aquí con ?authorization_id=… cuando un cliente MCP (Claude)
// pide acceso. Solo los admins (tabla `admins`, vía RLS) pueden autorizar.

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { CVLogoFull } from '@/components/CVLogo'
import { isValidAuthorizationId } from '@/lib/safeNext'

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'no-access'; email: string; redirectUrl: string | null }
  | { kind: 'consent'; clientName: string; email: string }
  | { kind: 'redirecting' }

function ConsentInner() {
  const params = useSearchParams()
  // auth-js interpola el id tal cual en la URL de la API: solo se acepta un charset seguro.
  const rawAuthorizationId = params.get('authorization_id')
  const authorizationId = isValidAuthorizationId(rawAuthorizationId) ? rawAuthorizationId : null
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null)

  useEffect(() => {
    let cancelled = false
    const set = (s: State) => { if (!cancelled) setState(s) }

    async function load() {
      if (!authorizationId) {
        set({ kind: 'error', message: 'Falta el identificador de autorización o no es válido.' })
        return
      }

      const { data: { session } } = await supabase.auth.getSession()
      const email = session?.user?.email
      if (!session || !email) {
        const next = `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`
        window.location.replace(`/login?next=${encodeURIComponent(next)}`)
        return
      }

      const { data: admin, error: adminError } = await supabase
        .from('admins')
        .select('email')
        .eq('email', email)
        .maybeSingle()

      if (adminError) {
        // Un error transitorio no debe rechazar para siempre a un admin real.
        set({ kind: 'error', message: 'No se pudo verificar tu acceso. Recarga la página para intentarlo de nuevo.' })
        return
      }

      if (!admin) {
        const { data } = await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true })
        set({ kind: 'no-access', email, redirectUrl: data?.redirect_url ?? null })
        return
      }

      const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId)
      if (error || !data) {
        set({ kind: 'error', message: 'No se pudo cargar la solicitud. Puede haber expirado; vuelve a intentarlo desde Claude.' })
        return
      }
      if (!('authorization_id' in data)) {
        // Ya autorizado antes: Supabase devuelve directamente la redirección.
        set({ kind: 'redirecting' })
        window.location.assign(data.redirect_url)
        return
      }
      set({ kind: 'consent', clientName: data.client?.name || 'Aplicación externa', email })
    }

    load().catch(() => set({ kind: 'error', message: 'Ocurrió un error inesperado. Inténtalo de nuevo.' }))
    return () => { cancelled = true }
  }, [authorizationId])

  async function decide(action: 'approve' | 'deny') {
    if (!authorizationId || busy) return
    setBusy(action)
    const fn = action === 'approve'
      ? supabase.auth.oauth.approveAuthorization
      : supabase.auth.oauth.denyAuthorization
    const { data, error } = await fn(authorizationId, { skipBrowserRedirect: true })
    if (error || !data?.redirect_url) {
      setBusy(null)
      setState({ kind: 'error', message: 'No se pudo completar la solicitud. Puede haber expirado; vuelve a intentarlo desde Claude.' })
      return
    }
    setState({ kind: 'redirecting' })
    window.location.assign(data.redirect_url)
  }

  return (
    <div className="glass-card p-6 sm:p-8 rounded-[20px]" style={{ boxShadow: 'var(--shadow-lg)' }}>
      {state.kind === 'loading' && (
        <div className="text-center text-sm py-6" style={{ color: 'var(--text-secondary)' }}>Cargando solicitud…</div>
      )}

      {state.kind === 'redirecting' && (
        <div className="text-center text-sm py-6" style={{ color: 'var(--text-secondary)' }}>Redirigiendo…</div>
      )}

      {state.kind === 'error' && (
        <div className="text-sm font-medium px-4 py-3 rounded-[12px] animate-scale-in" style={{ background: 'var(--error-light)', color: 'var(--error)', border: '1px solid var(--error-border)' }}>
          {state.message}
        </div>
      )}

      {state.kind === 'no-access' && (
        <div className="animate-scale-in">
          <div className="text-center mb-5">
            <div className="font-display text-xl" style={{ letterSpacing: '-0.2px' }}>Esta cuenta no tiene acceso</div>
            <div className="text-sm mt-2" style={{ color: 'var(--text-secondary)' }}>
              {state.email} no es administrador de la agenda. La solicitud fue rechazada.
            </div>
          </div>
          <div className="flex flex-col gap-2">
            {state.redirectUrl && (
              <a href={state.redirectUrl} className="btn-secondary block w-full text-center">Volver a la aplicación</a>
            )}
            <a
              href={`/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${encodeURIComponent(authorizationId ?? '')}`)}`}
              className="text-center text-xs mt-2"
              style={{ color: 'var(--accent-text)' }}
            >
              Usar otra cuenta
            </a>
          </div>
        </div>
      )}

      {state.kind === 'consent' && (
        <div className="animate-scale-in">
          <div className="text-center mb-6">
            <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--text-tertiary)' }}>Solicitud de acceso</div>
            <div className="font-display text-xl" style={{ letterSpacing: '-0.2px' }}>{state.clientName}</div>
            <div className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>quiere acceder a tu agenda</div>
          </div>

          <div className="text-sm px-4 py-3 rounded-[12px] mb-6" style={{ background: 'var(--accent-light)', color: 'var(--text)', border: '1px solid var(--border)' }}>
            Podrá ver tus tipos de reunión y crear, consultar y revocar links de agenda.
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => decide('approve')}
              disabled={busy !== null}
              className="btn-primary w-full"
            >
              {busy === 'approve' ? 'Autorizando…' : 'Autorizar'}
            </button>
            <button
              type="button"
              onClick={() => decide('deny')}
              disabled={busy !== null}
              className="btn-secondary w-full"
            >
              {busy === 'deny' ? 'Rechazando…' : 'Rechazar'}
            </button>
          </div>

          <div className="text-center mt-5 text-xs" style={{ color: 'var(--text-tertiary)' }}>
            Conectado como {state.email}
          </div>
        </div>
      )}
    </div>
  )
}

export default function ConsentPage() {
  return (
    <div className="min-h-screen flex items-center justify-center px-4 mesh-bg">
      <div className="w-full max-w-sm animate-scale-in">
        <div className="flex justify-center mb-8">
          <CVLogoFull height={20} />
        </div>
        <Suspense
          fallback={
            <div className="glass-card p-6 sm:p-8 rounded-[20px] text-center text-sm" style={{ boxShadow: 'var(--shadow-lg)', color: 'var(--text-secondary)' }}>
              Cargando solicitud…
            </div>
          }
        >
          <ConsentInner />
        </Suspense>
        <div className="text-center mt-6 text-xs" style={{ color: 'var(--text-tertiary)' }}>
          Chile Ventures &middot; Santiago, Chile
        </div>
      </div>
    </div>
  )
}
