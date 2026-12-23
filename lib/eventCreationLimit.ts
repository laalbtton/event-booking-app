/**
 * Who can create events, and how many.
 *
 * Anyone signed in can create events. Platform event creators and admins (and
 * people who run events for a community) have no limit; everyone else can have
 * up to REGULAR_USER_EVENT_LIMIT events. Cancelled events do not count.
 *
 * The same rule is enforced in the database by
 * sql/open_event_creation_migration.sql — keep the two in sync.
 */

export const REGULAR_USER_EVENT_LIMIT = 10

/** Marker the database trigger puts in its error message when the limit is hit. */
export const EVENT_LIMIT_ERROR_MARKER = 'EVENT_LIMIT_REACHED'

const UNLIMITED_PLATFORM_ROLES = ['event_creator', 'admin']
const UNLIMITED_COMMUNITY_ROLES = ['event_creator', 'co_admin', 'admin']

export type EventCreationQuota = {
  unlimited: boolean
  /** null when unlimited */
  limit: number | null
  used: number
  /** null when unlimited */
  remaining: number | null
  canCreate: boolean
}

export function hasUnlimitedEventCreation(input: {
  platformRole?: string | null
  communityRoles?: Array<string | null | undefined> | null
}): boolean {
  if (input.platformRole && UNLIMITED_PLATFORM_ROLES.includes(input.platformRole)) return true
  return (input.communityRoles || []).some((role) => !!role && UNLIMITED_COMMUNITY_ROLES.includes(role))
}

export function countsTowardEventLimit(event: { status?: string | null }): boolean {
  return event.status !== 'cancelled'
}

export function buildEventCreationQuota(input: { unlimited: boolean; used: number }): EventCreationQuota {
  const used = Math.max(0, Math.floor(Number(input.used) || 0))
  if (input.unlimited) {
    return { unlimited: true, limit: null, used, remaining: null, canCreate: true }
  }
  const remaining = Math.max(0, REGULAR_USER_EVENT_LIMIT - used)
  return {
    unlimited: false,
    limit: REGULAR_USER_EVENT_LIMIT,
    used,
    remaining,
    canCreate: remaining > 0,
  }
}

/**
 * Turns an event insert failure into a message the creator can act on.
 * Returns null when the error has nothing to do with creation permissions.
 */
export function describeEventCreationError(
  error: { message?: string | null; code?: string | null } | null | undefined,
): string | null {
  const message = String(error?.message || '')
  const code = String(error?.code || '')
  if (message.includes(EVENT_LIMIT_ERROR_MARKER)) {
    return `You've reached the limit of ${REGULAR_USER_EVENT_LIMIT} events. Cancel one you no longer need, or apply to become an event creator for unlimited events.`
  }
  if (code === '42501' || message.toLowerCase().includes('row-level security')) {
    return 'Your account is not allowed to create events yet. An admin needs to run sql/open_event_creation_migration.sql in Supabase.'
  }
  return null
}
