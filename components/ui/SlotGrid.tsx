'use client'

import type { ReactNode } from 'react'

export type SlotState = 'free' | 'busy' | 'conflict' | 'selected' | 'conflictSelected'

export interface SlotItem { key: string; label: string; sublabel?: string; state: SlotState; title?: string }

export default function SlotGrid({
  slots, onToggle, title, backLabel, onBack, legend, emptyText, columns = 4,
}: {
  slots: SlotItem[]
  onToggle(key: string): void
  title?: string
  backLabel?: string
  onBack?(): void
  legend?: ReactNode
  emptyText?: string
  columns?: 3 | 4
}) {
  return (
    <div className="ui-slots">
      {onBack && (
        <button className="ui-back" onClick={onBack}>{backLabel ?? '‹ Volver'}</button>
      )}
      {title && <div className="ui-slots-title">{title}</div>}
      {legend && <div className="ui-slots-legend">{legend}</div>}
      {slots.length === 0 ? (
        <div className="ui-slots-empty">{emptyText ?? 'Sin horarios libres. Prueba otro día.'}</div>
      ) : (
        <div className="ui-slots-grid" data-cols={columns}>
          {slots.map((s) => (
            <button
              key={s.key}
              className="ui-slot"
              data-state={s.state}
              disabled={s.state === 'busy'}
              title={s.title}
              aria-pressed={s.state === 'selected' || s.state === 'conflictSelected'}
              onClick={() => onToggle(s.key)}
            >
              <span>{s.label}</span>
              {s.sublabel && <span className="ui-slot-sub">{s.sublabel}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
