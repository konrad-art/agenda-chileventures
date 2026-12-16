// lib/mcp/auth.ts
// Verifica el bearer token de un cliente MCP (emitido por el OAuth 2.1 Server de
// Supabase Auth) y exige que el usuario esté en la tabla `admins`.
// Solo usa la anon key + el token del usuario (RLS), nunca la service role.

import { createClient } from '@supabase/supabase-js'
import type { AuthInfo } from '@modelcontextprotocol/server'

function jwtClaims(token: string): Record<string, unknown> {
  try {
    const payload = token.split('.')[1]
    if (!payload) return {}
    const json = Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    const parsed = JSON.parse(json)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export async function verifyMcpToken(_req: Request, bearer?: string): Promise<AuthInfo | undefined> {
  if (!bearer) return undefined
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return undefined

  try {
    const authClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const { data: { user }, error } = await authClient.auth.getUser(bearer)
    const email = user?.email
    if (error || !email) return undefined

    // Mismo chequeo que middleware.ts: RLS de `admins` solo devuelve la fila propia.
    const userClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${bearer}` } },
    })
    const { data: admin, error: adminError } = await userClient
      .from('admins')
      .select('email')
      .eq('email', email)
      .maybeSingle()
    if (adminError || !admin) return undefined

    // getUser ya validó el token; los claims solo se leen para metadatos.
    const claims = jwtClaims(bearer)
    const clientId = typeof claims.client_id === 'string' ? claims.client_id : 'supabase'
    const expiresAt = typeof claims.exp === 'number' ? claims.exp : undefined

    return { token: bearer, clientId, scopes: [], expiresAt, extra: { email } }
  } catch {
    return undefined
  }
}
