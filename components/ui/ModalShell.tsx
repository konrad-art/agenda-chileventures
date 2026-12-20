'use client'

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { lastPress } from './MotionLayer'

// Marco común de los modales de admin: overlay, cabecera, cuerpo con scroll y pie.
// < 640px ocupa la pantalla completa.
export default function ModalShell({
  icon, title, subtitle, onClose, footer, children,
}: {
  icon: ReactNode
  title: string
  subtitle?: string
  onClose(): void
  footer?: ReactNode
  children: ReactNode
}) {
  // El modal crece desde el botón que lo abrió (último punto presionado).
  const boxRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = boxRef.current
    const p = lastPress()
    if (!box || !p) return
    // Posición de layout (sin el scale de la animación): offset dentro del overlay fijo.
    const ov = box.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 }
    const left = ov.left + box.offsetLeft
    const top = ov.top + box.offsetTop
    box.style.transformOrigin = `${p.x - left}px ${p.y - top}px`
  }, [])

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div
      className="ui-modal-overlay animate-fade-in"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div ref={boxRef} className="ui-modal modal-pop">
        <div className="ui-modal-head">
          <div className="ui-modal-icon" aria-hidden>{icon}</div>
          <div className="min-w-0 flex-1">
            <div className="ui-modal-title">{title}</div>
            {subtitle && <div className="ui-modal-sub">{subtitle}</div>}
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="ui-modal-x">✕</button>
        </div>
        <div className="ui-modal-body">{children}</div>
        {footer && <div className="ui-modal-foot">{footer}</div>}
      </div>
    </div>
  )
}
