'use client'

import { useEffect } from 'react'

// Capa global de microinteracciones, con un solo juego de listeners delegados:
//  · Botones magnéticos: el botón se desplaza unos px hacia el cursor (solo
//    con mouse/trackpad; nunca en táctil ni con "reducir movimiento").
//  · Relleno líquido: al presionar, guarda en --fx/--fy el punto exacto del
//    toque para que el relleno CSS nazca desde ahí.
//  · Origen de menús/modales: recuerda el último punto presionado para que
//    lo que se abra crezca desde el botón que lo abrió (ver lastPress()).

const MAGNETIC = '[data-magnetic], .btn-primary, .btn-secondary, .btn-sm, .btn-meet, .btn-icon, .ui-cta'
const PRESSABLE = 'button, a, [role="button"], [role="switch"]'
const LIQUID = '.btn-primary, .btn-secondary, .btn-sm, .btn-icon, .ui-cta'
const STRENGTH = 0.3
const MAX_PX = 6

let last: { x: number; y: number; t: number } | null = null
const fillTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>()

/** Reinicia la animación de relleno líquido del botón. */
function pour(el: HTMLElement) {
  if (!el.matches(LIQUID) || (el as HTMLButtonElement).disabled) return
  el.removeAttribute('data-fill')
  void el.offsetWidth // fuerza reflow para reiniciar la animación
  el.setAttribute('data-fill', '')
  clearTimeout(fillTimers.get(el))
  fillTimers.set(el, setTimeout(() => el.removeAttribute('data-fill'), 700))
}

/** Último punto presionado (coordenadas de viewport) si fue hace < 1,5 s. */
export function lastPress(): { x: number; y: number } | null {
  if (!last || performance.now() - last.t > 1500) return null
  return { x: last.x, y: last.y }
}

export default function MotionLayer() {
  useEffect(() => {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    let current: HTMLElement | null = null
    let raf = 0

    const release = (el: HTMLElement) => {
      el.style.setProperty('--mx', '0px')
      el.style.setProperty('--my', '0px')
      el.removeAttribute('data-mag-active')
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !fine.matches || reduce.matches) return
      const target = (e.target as Element | null)?.closest<HTMLElement>(MAGNETIC) ?? null
      const el = target && !(target as HTMLButtonElement).disabled ? target : null
      if (current && current !== el) release(current)
      current = el
      if (!el) return
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect()
        const clamp = (v: number) => Math.max(-MAX_PX, Math.min(MAX_PX, v))
        el.setAttribute('data-mag-active', '')
        el.style.setProperty('--mx', `${clamp((e.clientX - (r.left + r.width / 2)) * STRENGTH)}px`)
        el.style.setProperty('--my', `${clamp((e.clientY - (r.top + r.height / 2)) * STRENGTH)}px`)
      })
    }

    const onLeaveWindow = () => { if (current) { release(current); current = null } }

    const onDown = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY, t: performance.now() }
      const el = (e.target as Element | null)?.closest<HTMLElement>(PRESSABLE)
      if (!el) return
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) return
      el.style.setProperty('--fx', `${((e.clientX - r.left) / r.width) * 100}%`)
      el.style.setProperty('--fy', `${((e.clientY - r.top) / r.height) * 100}%`)
      pour(el)
    }

    // Teclado: el relleno nace desde el centro.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      const el = (e.target as Element | null)?.closest<HTMLElement>(PRESSABLE)
      if (!el) return
      const r = el.getBoundingClientRect()
      last = { x: r.left + r.width / 2, y: r.top + r.height / 2, t: performance.now() }
      el.style.setProperty('--fx', '50%')
      el.style.setProperty('--fy', '50%')
      pour(el)
    }

    document.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('pointerdown', onDown, { passive: true, capture: true })
    document.addEventListener('keydown', onKey, { capture: true })
    document.documentElement.addEventListener('pointerleave', onLeaveWindow)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerdown', onDown, { capture: true })
      document.removeEventListener('keydown', onKey, { capture: true })
      document.documentElement.removeEventListener('pointerleave', onLeaveWindow)
    }
  }, [])

  return null
}
