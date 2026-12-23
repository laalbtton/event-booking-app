/**
 * Reading and saving an event's ticket types.
 *
 * Works with any Supabase client: the browser client (organisers save through
 * RLS, which only lets them touch tickets for events they created) and the
 * service-role client on the server.
 *
 * The extra ticket settings (description, sales window, per-order limit, pause)
 * and having more than one ticket type per event both need
 * sql/ticket_tiers_migration.sql. Until that has been run this module falls
 * back to the original single ticket with a name, price and quantity, so the
 * existing ticket flow keeps working either way.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  DEFAULT_TICKET_NAME,
  TICKET_TIERS_MIGRATION_FILE,
  normalizeTicketTiers,
  ticketTierInputUsesExtras,
  type TicketTier,
  type TicketTierInput,
} from '@/lib/ticketTiers'

type DbError = { message?: string | null; code?: string | null } | null | undefined

const EXTRA_COLUMNS = ['description', 'sort_order', 'is_active', 'sales_start_at', 'sales_end_at', 'max_per_order']

/** The database does not have the optional ticket columns yet. */
export function isMissingTicketColumnError(error: DbError): boolean {
  if (!error) return false
  const code = String(error.code || '')
  const message = String(error.message || '')
  if (code !== 'PGRST204' && code !== '42703') return false
  return [...EXTRA_COLUMNS, 'ticket_id', 'ticket_name'].some((column) => message.includes(column))
}

/** The database still allows only one ticket type per event. */
export function isSingleTicketLimitError(error: DbError): boolean {
  if (!error) return false
  return String(error.code || '') === '23505' && String(error.message || '').includes('event_tickets_event_id_unique')
}

/**
 * Whether sql/ticket_tiers_migration.sql has been run: several ticket types per
 * event plus the optional settings. The form uses this to offer only what can
 * actually be saved. Any unexpected error counts as "yes" so a network blip
 * never hides features that do work.
 */
export async function ticketTierUpgradeAvailable(supabase: SupabaseClient): Promise<boolean> {
  const { error } = await supabase.from('event_tickets').select('is_active').limit(1)
  return !isMissingTicketColumnError(error)
}

export async function loadEventTicketTiers(supabase: SupabaseClient, eventId: string): Promise<TicketTier[]> {
  const { data, error } = await supabase.from('event_tickets').select('*').eq('event_id', eventId)
  if (error) throw new Error(error.message)
  return normalizeTicketTiers(data as Record<string, unknown>[] | null)
}

export async function loadTicketTiersForEvents(
  supabase: SupabaseClient,
  eventIds: string[],
): Promise<Record<string, unknown>[]> {
  if (eventIds.length === 0) return []
  const { data, error } = await supabase.from('event_tickets').select('*').in('event_id', eventIds)
  if (error) {
    console.error('Error loading ticket types:', error)
    return []
  }
  return (data as Record<string, unknown>[] | null) || []
}

function basePayload(input: TicketTierInput) {
  return {
    name: input.name,
    price_cents: input.price_cents,
    quantity: input.quantity,
  }
}

function extrasPayload(input: TicketTierInput) {
  return {
    description: input.description,
    sort_order: input.sort_order,
    is_active: input.is_active,
    sales_start_at: input.sales_start_at,
    sales_end_at: input.sales_end_at,
    max_per_order: input.max_per_order,
  }
}

/**
 * Saves the one ticket the admin events form knows about (price + quantity).
 *
 * That form predates ticket types. If the event has several, it must not
 * overwrite them, so nothing is saved and the caller is told to say so.
 */
export async function saveSingleTicketForEvent(
  supabase: SupabaseClient,
  eventId: string,
  values: { price_cents: number; quantity: number },
): Promise<{ skippedBecauseMultiple: boolean }> {
  const { data: rows, error: loadError } = await supabase.from('event_tickets').select('id').eq('event_id', eventId)
  if (loadError) throw new Error(loadError.message)

  const existing = rows || []
  if (existing.length > 1) return { skippedBecauseMultiple: true }

  const { error } =
    existing.length === 1
      ? await supabase.from('event_tickets').update(values).eq('id', existing[0].id as string)
      : await supabase
          .from('event_tickets')
          .insert({ event_id: eventId, name: DEFAULT_TICKET_NAME, sold: 0, ...values })
  if (error) throw new Error(error.message)

  return { skippedBecauseMultiple: false }
}

export type SaveTicketTiersResult = {
  /**
   * False when an optional setting (description, sales dates, per-order limit,
   * pause) could not be stored because the migration has not been run.
   */
  extrasSaved: boolean
}

/**
 * Makes the event's ticket types match `inputs`.
 *
 * - Existing types are updated in place; `sold` is never written, so a sale
 *   that lands while the organiser has the form open is not lost.
 * - New types are added with nothing sold.
 * - Types left out are deleted, unless they have sales — those are paused
 *   instead so buyers' tickets and the sales history stay intact.
 */
export async function saveEventTicketTiers(
  supabase: SupabaseClient,
  eventId: string,
  inputs: TicketTierInput[],
): Promise<SaveTicketTiersResult> {
  const { data: existingRows, error: loadError } = await supabase
    .from('event_tickets')
    .select('*')
    .eq('event_id', eventId)
  if (loadError) throw new Error(loadError.message)

  const existing = (existingRows as Record<string, unknown>[] | null) || []
  const existingIds = new Set(existing.map((row) => String(row.id)))
  // If a stored row has no `is_active` key the optional columns are not there yet.
  let extrasAvailable = existing.length === 0 || existing.some((row) => 'is_active' in row)
  let extrasSaved = true

  const keepIds = new Set(inputs.map((input) => input.id).filter((id): id is string => !!id && existingIds.has(id)))

  for (const row of existing) {
    const rowId = String(row.id)
    if (keepIds.has(rowId)) continue

    if (Number(row.sold || 0) > 0) {
      const { error } = await supabase.from('event_tickets').update({ is_active: false }).eq('id', rowId)
      if (error) {
        throw new Error(
          `"${String(row.name || 'This ticket type')}" already has sales, so it cannot be removed.` +
            (isMissingTicketColumnError(error) ? ` Run ${TICKET_TIERS_MIGRATION_FILE} to be able to pause it instead.` : ''),
        )
      }
      continue
    }

    const { error } = await supabase.from('event_tickets').delete().eq('id', rowId)
    if (error) throw new Error(error.message)
  }

  for (const input of inputs) {
    const isUpdate = !!input.id && existingIds.has(input.id)
    const run = (withExtras: boolean) => {
      const payload = withExtras ? { ...basePayload(input), ...extrasPayload(input) } : basePayload(input)
      return isUpdate
        ? supabase.from('event_tickets').update(payload).eq('id', input.id as string)
        : supabase.from('event_tickets').insert({ event_id: eventId, sold: 0, ...payload })
    }

    let { error } = await run(extrasAvailable)
    if (error && extrasAvailable && isMissingTicketColumnError(error)) {
      extrasAvailable = false
      ;({ error } = await run(false))
    }
    if (error) {
      if (isSingleTicketLimitError(error)) {
        throw new Error(
          `Your database still allows only one ticket type per event. Run ${TICKET_TIERS_MIGRATION_FILE} in Supabase to add more.`,
        )
      }
      throw new Error(error.message)
    }
    if (!extrasAvailable && ticketTierInputUsesExtras(input)) extrasSaved = false
  }

  return { extrasSaved }
}
