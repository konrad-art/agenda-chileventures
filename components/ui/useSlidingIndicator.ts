'use client'

import { useLayoutEffect, useRef } from 'react'

// Pestañas deslizantes: mide la pestaña activa (data-active) dentro del
// contenedor y publica su posición en --ind-x / --ind-w. El CSS de
// .slide-tabs dibuja un ::before que viaja con un resorte hasta ahí.
// La primera medición se aplica sin animación (data-ready llega un frame después).
export function useSlidingIndicator<T extends HTMLElement>(activeKey: unknown) {
  const ref = useRef<T>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const active = el.querySelector<HTMLElement>(':scope > [data-active]')
      if (!active) { el.style.setProperty('--ind-o', '0'); return }
      el.style.setProperty('--ind-x', `${active.offsetLeft}px`)
      el.style.setProperty('--ind-y', `${active.offsetTop}px`)
      el.style.setProperty('--ind-w', `${active.offsetWidth}px`)
      el.style.setProperty('--ind-h', `${active.offsetHeight}px`)
      el.style.setProperty('--ind-o', '1')
    }
    measure()
    const raf = requestAnimationFrame(() => el.setAttribute('data-ready', ''))
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    el.querySelectorAll(':scope > *').forEach((c) => ro.observe(c))
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [activeKey])

  return ref
}
