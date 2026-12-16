import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { safeNextPath, NEXT_COOKIE } from '@/lib/safeNext'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')

  if (code) {
    // Destino opcional guardado por /login (cookie corta); solo rutas relativas.
    const rawNext = (request.headers.get('cookie') || '')
      .split(';')
      .map(c => c.trim())
      .find(c => c.startsWith(`${NEXT_COOKIE}=`))
      ?.slice(NEXT_COOKIE.length + 1)
    let next: string | null = null
    try {
      next = safeNextPath(rawNext ? decodeURIComponent(rawNext) : null)
    } catch {
      next = null
    }

    const response = NextResponse.redirect(`${origin}${next ?? '/admin'}`)
    response.cookies.set(NEXT_COOKIE, '', { path: '/', maxAge: 0 })

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            const cookieHeader = request.headers.get('cookie') || ''
            return cookieHeader.split(';').filter(Boolean).map(c => {
              const [name, ...rest] = c.trim().split('=')
              return { name, value: rest.join('=') }
            })
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => {
              response.cookies.set(name, value, options)
            })
          },
        },
      }
    )

    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error) {
      return response
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth`)
}
