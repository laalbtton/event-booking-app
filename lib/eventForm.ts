/**
 * The values behind the create / edit event form on /events/manage.
 *
 * Both dialogs render the same form (components/events/EventFormFields), so the
 * shape and its defaults live here in one place.
 */

export type EventFormValues = {
  title: string
  description: string
  theme: string
  rating: string
  event_type: string
  open_mic_type: string | null
  variety_use_max_attendees: boolean
  is_multilingual: boolean
  languages: string[]
  tickets_enabled: boolean
  external_event: boolean
  external_ticket_url: string
  eventbrite_id: string
  eventbrite_url: string
  poster_url: string
  /** datetime-local values */
  date: string
  end_time: string
  duration_hours: string
  venue_id: string
  credits_required: string
  early_registration_free_enabled: boolean
  early_registration_free_days: string
  audience_capacity: string
  tickets_redeemable_credits_enabled: boolean
  tickets_redeemable_credits_amount: string
  food_coupon_enabled: boolean
  spot_fee_credits: string
  food_coupon_value_cents: string
  food_coupon_expires_hours: string
  max_attendees: string
  cancellation_hours: string
  open_registration_now: boolean
  registration_opens_at: string
}

export function emptyEventFormValues(): EventFormValues {
  return {
    title: '',
    description: '',
    theme: '',
    rating: '18+',
    event_type: 'open_mic',
    open_mic_type: 'comedy_open_mic',
    variety_use_max_attendees: false,
    is_multilingual: false,
    languages: ['English'],
    tickets_enabled: false,
    external_event: false,
    external_ticket_url: '',
    eventbrite_id: '',
    eventbrite_url: '',
    poster_url: '',
    date: '',
    end_time: '',
    duration_hours: '2',
    venue_id: '',
    credits_required: '5',
    early_registration_free_enabled: false,
    early_registration_free_days: '4',
    audience_capacity: '15',
    tickets_redeemable_credits_enabled: false,
    tickets_redeemable_credits_amount: '5',
    food_coupon_enabled: false,
    spot_fee_credits: '5',
    food_coupon_value_cents: '500',
    food_coupon_expires_hours: '24',
    max_attendees: '',
    cancellation_hours: '4',
    open_registration_now: true,
    registration_opens_at: '',
  }
}

// ─── Start / duration / end ──────────────────────────────────────────────────

/** Date → value for an <input type="datetime-local"> in the viewer's time zone. */
export function toLocalDateTimeString(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function computeEndTime(startValue: string, durationMinutes: number): string {
  if (!startValue) return ''
  const start = new Date(startValue)
  if (Number.isNaN(start.getTime())) return ''
  return toLocalDateTimeString(new Date(start.getTime() + durationMinutes * 60000))
}

/** Minutes between start and end, rounded to the nearest half hour; null when end is not after start. */
export function computeDurationMinutes(startValue: string, endValue: string): number | null {
  if (!startValue || !endValue) return null
  const start = new Date(startValue)
  const end = new Date(endValue)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null
  const diffMinutes = Math.round((end.getTime() - start.getTime()) / 60000)
  if (diffMinutes <= 0) return null
  return Math.round(diffMinutes / 30) * 30
}

export function minutesToHoursString(minutes: number): string {
  return (minutes / 60).toString()
}

export function hoursToMinutes(hoursValue: string): number {
  const hours = parseFloat(hoursValue)
  if (Number.isNaN(hours) || hours <= 0) return 120
  return Math.round(hours * 60)
}

/** How the audience gets in: no tickets, tickets sold in the app, or tickets sold on another site. */
export type EventTicketMode = 'none' | 'in_app' | 'external'

export function eventTicketMode(values: Pick<EventFormValues, 'tickets_enabled' | 'external_event'>): EventTicketMode {
  if (!values.tickets_enabled) return 'none'
  return values.external_event ? 'external' : 'in_app'
}

export type VarietyArtTypeDraft = { id?: string; art_type_name: string; slot_capacity: string }

export const MAX_VARIETY_ART_TYPES = 5

export type EventFormVenue = { id: string; name: string; address: string }
