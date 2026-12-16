// lib/safeNext.ts
// Validates the `next` destination used after login (e.g. returning to the
// OAuth consent page). Only same-origin relative paths are allowed, to avoid
// open redirects: rejects absolute URLs, protocol-relative `//host`, backslash
// tricks (`/\host`) and control characters.

export const NEXT_COOKIE = 'cv_login_next'

export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  if (raw.length > 2048) return null
  if (!raw.startsWith('/')) return null
  if (raw.startsWith('//')) return null
  if (raw.includes('\\')) return null
  if (/[\u0000-\u001F\u007F]/.test(raw)) return null

  const base = 'https://same-origin.invalid'
  let url: URL
  try {
    url = new URL(raw, base)
  } catch {
    return null
  }
  if (url.origin !== base) return null
  const out = url.pathname + url.search + url.hash
  // Dot segments collapse during normalization (`/.//evil.com` -> `//evil.com`),
  // so validate the normalized output again.
  if (!out.startsWith('/') || out.startsWith('//') || out.includes('\\')) return null
  return out
}

// authorization_id from Supabase's OAuth server. auth-js interpolates it raw into
// `/auth/v1/oauth/authorizations/${id}`, so only accept a conservative charset.
export function isValidAuthorizationId(raw: string | null | undefined): raw is string {
  return typeof raw === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(raw)
}
