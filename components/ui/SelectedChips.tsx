'use client'

import { counterLabel } from '@/lib/calendarUi'

export default function SelectedChips({
  chips, max, onRemove, emptyText, onClear,
}: {
  chips: { key: string; label: string; warn?: boolean }[]
  max: number
  onRemove(key: string): void
  emptyText: string
  onClear?(): void
}) {
  return (
    <div className="ui-chips">
      {chips.length === 0 ? (
        <span className="ui-chips-empty">{emptyText}</span>
      ) : (
        chips.map((c) => (
          <span key={c.key} className="ui-chip" data-warn={c.warn || undefined}>
            {c.label}
            <button onClick={() => onRemove(c.key)} aria-label={`Quitar ${c.label}`}>✕</button>
          </span>
        ))
      )}
      <span className="ui-chips-count">
        {onClear && chips.length > 1 && (
          <button className="ui-chips-clear" onClick={onClear}>Limpiar</button>
        )}
        {counterLabel(chips.length, max)}
      </span>
    </div>
  )
}
