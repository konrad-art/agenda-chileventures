'use client'

import { getCalendarDays, isSameDay, MONTHS_ES } from '@/lib/helpers'

export type DayState = 'off' | 'full' | 'open'

const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D']

export default function MonthCalendar({
  month, onMonthChange, dayState, onPick, isActive, hasPick,
  canPrev = true, canNext = true, showTodayButton = false, loading = false, size = 'md',
}: {
  month: Date
  onMonthChange(d: Date): void
  dayState(d: Date): DayState
  onPick(d: Date): void
  isActive?(d: Date): boolean
  hasPick?(d: Date): boolean
  canPrev?: boolean
  canNext?: boolean
  showTodayButton?: boolean
  loading?: boolean
  size?: 'md' | 'lg'
}) {
  const today = new Date()
  const y = month.getFullYear()
  const m = month.getMonth()
  const isCurrentMonth = today.getFullYear() === y && today.getMonth() === m

  return (
    <div className="ui-cal" data-size={size} aria-busy={loading || undefined}>
      <div className="ui-cal-head">
        <div className="ui-cal-title">{MONTHS_ES[m]} {y}</div>
        <div className="ui-cal-nav">
          <button className="ui-cal-btn" aria-label="Mes anterior" disabled={!canPrev}
            onClick={() => onMonthChange(new Date(y, m - 1, 1))}>‹</button>
          {showTodayButton && !isCurrentMonth && (
            <button className="ui-cal-btn ui-cal-today"
              onClick={() => onMonthChange(new Date(today.getFullYear(), today.getMonth(), 1))}>Hoy</button>
          )}
          <button className="ui-cal-btn" aria-label="Mes siguiente" disabled={!canNext}
            onClick={() => onMonthChange(new Date(y, m + 1, 1))}>›</button>
        </div>
      </div>
      <div className="ui-cal-grid">
        {DOW.map((d, i) => <div key={i} className="ui-cal-dow">{d}</div>)}
        {getCalendarDays(month).map((c, i) => {
          if (c.otherMonth) return <div key={i} aria-hidden />
          const date = new Date(y, m, c.day)
          const state = dayState(date)
          return (
            <button
              key={i}
              className="ui-cal-day"
              data-state={state}
              data-today={isSameDay(date, today) || undefined}
              data-active={isActive?.(date) || undefined}
              data-pick={hasPick?.(date) || undefined}
              disabled={state !== 'open'}
              onClick={() => onPick(date)}
              aria-label={`${c.day} de ${MONTHS_ES[m]}${state === 'full' ? ', sin horarios' : ''}`}
            >
              {c.day}
            </button>
          )
        })}
      </div>
    </div>
  )
}
