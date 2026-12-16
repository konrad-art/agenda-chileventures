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
  return url.pathname + url.search + url.hash
}
