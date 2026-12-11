'use client'

import { useEffect, type ReactNode } from 'react'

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
      <div className="ui-modal animate-scale-in">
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
