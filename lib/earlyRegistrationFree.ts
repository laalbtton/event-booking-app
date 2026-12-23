import { formatDateTime } from '@/lib/dateUtils'

export type EarlyRegistrationFreeEvent = {
  event_type?: string | null
  date: string
  credits_required?: number | null
  food_coupon_enabled?: boolean | null
  spot_fee_credits?: number | null
  food_coupon_value_cents?: number | null
  early_registration_free_enabled?: boolean | null
  early_registration_free_days?: number | null
}

export function getBasePerformerCredits(event: EarlyRegistrationFreeEvent): number {
  if (event.food_coupon_enabled) {
    const spotFee = Math.max(0, Number(event.spot_fee_credits || 0))
    const couponCredits = Math.ceil(Math.max(0, Number(event.food_coupon_value_cents || 0)) / 100)
    return spotFee + couponCredits
  }
  return Math.max(0, Number(event.credits_required ?? 0))
}

export function getEarlyRegistrationFreeCutoff(event: EarlyRegistrationFreeEvent): Date | null {
  if (event.event_type && event.event_type !== 'open_mic') return null
  if (!event.early_registration_free_enabled) return null
  const days = Number(event.early_registration_free_days || 0)
  if (!Number.isFinite(days) || days < 1) return null
  const start = new Date(event.date)
  if (Number.isNaN(start.getTime())) return null
  return new Date(start.getTime() - days * 24 * 60 * 60 * 1000)
}

export function isEarlyRegistrationFree(
  event: EarlyRegistrationFreeEvent,
  now: Date = new Date()
): boolean {
  if (getBasePerformerCredits(event) <= 0) return false
  const cutoff = getEarlyRegistrationFreeCutoff(event)
  if (!cutoff) return false
  return now.getTime() < cutoff.getTime()
}

/** Credits a performer actually pays right now (0 during the early-registration window). */
export function getPerformerCreditsRequiredNow(
  event: EarlyRegistrationFreeEvent,
  now: Date = new Date()
): number {
  const base = getBasePerformerCredits(event)
  if (base <= 0) return 0
  if (isEarlyRegistrationFree(event, now)) return 0
  return base
}

export function formatEarlyRegistrationFreeUntil(event: EarlyRegistrationFreeEvent): string | null {
  const cutoff = getEarlyRegistrationFreeCutoff(event)
  if (!cutoff) return null
  return formatDateTime(cutoff)
}

export function earlyRegistrationFreePayload(input: {
  eventType: string
  enabled: boolean
  days: string
}): { early_registration_free_enabled: boolean; early_registration_free_days: number | null } {
  const enabled = input.eventType === 'open_mic' && input.enabled
  const parsed = parseInt(input.days, 10)
  const days = enabled ? Math.max(1, Number.isFinite(parsed) ? parsed : 4) : null
  return {
    early_registration_free_enabled: enabled,
    early_registration_free_days: days,
  }
}

export function earlyRegistrationFreeFormValues(event: {
  event_type?: string | null
  early_registration_free_enabled?: boolean | null
  early_registration_free_days?: number | null
}): { early_registration_free_enabled: boolean; early_registration_free_days: string } {
  const enabled =
    event.event_type !== 'booked_show' && Boolean(event.early_registration_free_enabled)
  const parsed = Number(event.early_registration_free_days)
  return {
    early_registration_free_enabled: enabled,
    early_registration_free_days: Number.isFinite(parsed) && parsed >= 1 ? String(parsed) : '4',
  }
}

export function describeEarlyRegistrationSaveError(error: { message?: string; code?: string } | null | undefined): string | null {
  const message = String(error?.message || '')
  const code = String(error?.code || '')
  if (
    message.includes('early_registration_free') ||
    (code === 'PGRST204' && message.includes('early_registration'))
  ) {
    return 'Early-registration fields are missing in the database. Run sql/early_registration_free_migration.sql in Supabase, then try again.'
  }
  return null
}
