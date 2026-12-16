'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { CVLogoFull } from '@/components/CVLogo'
import { safeNextPath, NEXT_COOKIE } from '@/lib/safeNext'

export default function LoginPage() {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Clear any stale client-side session on mount to prevent loops
  useEffect(() => {
    supabase.auth.signOut()
    const params = new URLSearchParams(window.location.search)
    if (params.get('error') === 'unauthorized') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError('Este email no tiene permisos de administrador')
    }
  }, [])

  const handleGoogleLogin = async () => {
    setLoading(true)
    setError('')

    // Destino tras login (p. ej. volver a /oauth/consent). Solo rutas relativas del
    // mismo origen; se guarda en una cookie corta que lee /auth/callback, así la
    // redirect URL registrada en Supabase no cambia.
    const next = safeNextPath(new URLSearchParams(window.location.search).get('next'))
    if (next) {
      document.cookie = `${NEXT_COOKIE}=${encodeURIComponent(next)}; Path=/; Max-Age=600; SameSite=Lax${window.location.protocol === 'https:' ? '; Secure' : ''}`
    } else {
      document.cookie = `${NEXT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    })

    if (error) {
      setError('Error al iniciar sesión con Google')
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 mesh-bg">
      <div className="w-full max-w-sm animate-scale-in">
        {/* Logo */}
        <div className="flex justify-center mb-8">
          <CVLogoFull height={20} />
        </div>

        <div className="glass-card p-6 sm:p-8 rounded-[20px]" style={{ boxShadow: 'var(--shadow-lg)' }}>
          <div className="text-center mb-7">
            <div className="font-display text-xl" style={{ letterSpacing: '-0.2px' }}>Admin Login</div>
            <div className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>Panel de gestión de agenda</div>
          </div>

          {error && (
            <div className="text-sm font-medium px-4 py-3 rounded-[12px] mb-4 animate-scale-in" style={{ background: 'var(--error-light)', color: 'var(--error)', border: '1px solid var(--error-border)' }}>
              {error}
            </div>
          )}

          <button
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full flex items-center justify-center gap-3 px-4 py-3.5 rounded-[14px] text-[15px] font-semibold cursor-pointer border-2 transition-all duration-300 hover:shadow-md hover:-translate-y-0.5 active:scale-[0.98]"
            style={{
              background: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              fontFamily: 'inherit',
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
            {loading ? 'Conectando...' : 'Continuar con Google'}
          </button>

          <div className="text-center mt-5 text-xs" style={{ color: 'var(--text-tertiary)' }}>
            Solo acceso autorizado para administradores
          </div>
        </div>

        <div className="text-center mt-6 text-xs" style={{ color: 'var(--text-tertiary)' }}>
          Chile Ventures &middot; Santiago, Chile
        </div>
      </div>
    </div>
  )
}
