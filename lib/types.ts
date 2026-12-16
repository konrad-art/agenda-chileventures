export interface Config {
  id: string
  name: string
  title: string
  org: string
  timezone: string
  working_days: number[]
  start_hour: number
  end_hour: number
  buffer_minutes: number
  max_days_ahead: number
  min_advance_hours: number
  google_calendar_token?: unknown
  google_calendar_id?: string
  notification_email?: string
  office_address?: string | null
  day_schedules?: Record<string, { start: string; end: string }>
}

export interface EventType {
  id: string
  name: string
  duration: number
  color?: string
  emoji: string
  description: string
  extra_fields: ExtraField[]
  is_active?: boolean
  sort_order: number
  // Per-event-type override for the global config.min_advance_hours.
  // null/undefined = inherit the global default.
  min_advance_hours?: number | null
  // Controls whether the phone field appears on the booking form.
  phone_mode?: 'off' | 'optional' | 'required'
  // Google Calendar event templates. NULL = use hardcoded default.
  calendar_title_template?: string | null
  calendar_description_template?: string | null
}

export interface ExtraField {
  key: string
  label: string
  placeholder: string
  required: boolean
  type?: string
}

export interface Booking {
  id: string
  event_type_id: string
  datetime: string
  duration: number
  name: string
  email: string
  phone?: string | null
  notes: string
  extras: Record<string, string>
  status: string
  google_event_id: string | null
  reschedule_token?: string
  created_at: string
  forced?: boolean
  event_tag?: string | null
  event_types?: EventType
}

export interface TimeSlot {
  hour: number
  minute: number
  label: string
}
