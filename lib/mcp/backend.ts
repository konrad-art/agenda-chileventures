// lib/mcp/backend.ts
// Cliente de las Edge Functions con el token del usuario (admin). Nunca service role.

export async function callBackend(
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<{ ok: boolean; status: number; data: any }> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!base || !anonKey) {
    return { ok: false, status: 500, data: { error: 'Configuración de Supabase incompleta en el servidor.' } }
  }
  try {
    const res = await fetch(`${base}/functions/v1/${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers as Record<string, string> | undefined),
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
    })
    const text = await res.text()
    let data: any = null
    try { data = text ? JSON.parse(text) : null } catch { data = { error: text.slice(0, 300) } }
    return { ok: res.ok, status: res.status, data }
  } catch {
    return { ok: false, status: 502, data: { error: 'No se pudo contactar el servicio de agenda.' } }
  }
}
