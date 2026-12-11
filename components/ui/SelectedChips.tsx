'use client'

import { counterLabel } from '@/lib/calendarUi'

export default function SelectedChips({
  chips, max, onRemove, emptyText,
}: {
  chips: { key: string; label: string; warn?: boolean }[]
  max: number
  onRemove(key: string): void
  emptyText: string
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
      <span className="ui-chips-count">{counterLabel(chips.length, max)}</span>
    </div>
  )
}
