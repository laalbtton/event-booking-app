/**
 * Server-side ticket helpers shared by checkout, the Stripe webhook and refunds.
 * All of them take the service-role client.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { isMissingTicketColumnError } from '@/lib/ticketTiersStore'

export type TicketPurchaseInsert = {
  event_id: string
  stripe_session_id: string | null
  stripe_payment_intent: string | null
  user_id: string | null
  buyer_name: string | null
  buyer_email: string | null
  quantity: number
  unit_price_cents: number
  total_cents: number
  credits_applied_cents: number
  currency: string
  status: 'completed'
}

/**
 * Records a ticket purchase, tagging it with the ticket type that was bought.
 *
 * If the database has not been migrated to ticket types yet, the purchase is
 * still recorded without the tag — a paid order must never be dropped because
 * of an optional column.
 */
export async function insertTicketPurchase(
  supabase: SupabaseClient,
  purchase: TicketPurchaseInsert,
  tier: { id: string | null; name: string | null } | null,
): Promise<{ id: string | null; error: { message: string; code?: string } | null }> {
  if (tier?.id) {
    const tagged = await supabase
      .from('ticket_purchases')
      .insert({ ...purchase, ticket_id: tier.id, ticket_name: tier.name })
      .select('id')
      .maybeSingle()
    if (!tagged.error) return { id: (tagged.data?.id as string | undefined) || null, error: null }
    // A duplicate (same Stripe session) is a real conflict — do not retry it.
    if (String(tagged.error.code || '') === '23505') {
      return { id: null, error: tagged.error }
    }
    // Anything else (columns not migrated yet, or the ticket type was deleted
    // while the buyer was paying) must not lose the order: record it untagged.
    if (!isMissingTicketColumnError(tagged.error)) {
      console.error('Tagged ticket purchase insert failed, retrying untagged:', tagged.error)
    }
  }

  const plain = await supabase.from('ticket_purchases').insert(purchase).select('id').maybeSingle()
  return { id: (plain.data?.id as string | undefined) || null, error: plain.error }
}

/** Adds (or, with a negative delta, releases) sold tickets on one ticket type. */
export async function adjustTicketTierSold(supabase: SupabaseClient, ticketId: string, delta: number): Promise<void> {
  const { data: row } = await supabase.from('event_tickets').select('sold').eq('id', ticketId).maybeSingle()
  if (!row) return
  await supabase
    .from('event_tickets')
    .update({ sold: Math.max(0, Number(row.sold || 0) + delta) })
    .eq('id', ticketId)
}

/**
 * Finds the ticket type a purchase belongs to so its tickets can be released.
 * Purchases made before ticket types existed have no tag; those events have a
 * single ticket type, so that one is used.
 */
export async function findPurchaseTicketTierId(
  supabase: SupabaseClient,
  purchase: { event_id: string; ticket_id?: string | null },
): Promise<string | null> {
  if (purchase.ticket_id) return purchase.ticket_id
  const { data } = await supabase
    .from('event_tickets')
    .select('id, created_at')
    .eq('event_id', purchase.event_id)
    .order('created_at', { ascending: true })
    .limit(1)
  return (data?.[0]?.id as string | undefined) || null
}
