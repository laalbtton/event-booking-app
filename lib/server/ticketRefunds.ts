/**
 * Refunding a ticket purchase as app credits.
 *
 * Used when a buyer cancels their own tickets and when an organiser cancels
 * the whole event, so both paths refund in exactly the same way: mark the
 * purchase refunded, put the tickets back on sale, return the full ticket
 * value as credits, log the transaction and email the buyer.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { sendEmail, getTicketRefundEmail } from '@/lib/email'
import { formatDateTimeEastern } from '@/lib/dateUtils'
import { getSiteUrl } from '@/lib/server/emailUrl'
import { adjustTicketTierSold, findPurchaseTicketTierId } from '@/lib/server/ticketTiers'

export type RefundablePurchase = {
  id: string
  user_id: string | null
  event_id: string
  quantity: number
  total_cents: number
  buyer_name?: string | null
  buyer_email?: string | null
  /** Present once the ticket tiers migration has been run. */
  ticket_id?: string | null
}

export type RefundEvent = {
  id: string
  title: string
  date: string | null
  venueName: string | null
}

export type TicketRefundResult =
  | { ok: true; creditsRefunded: number; newCreditBalance: number }
  | { ok: false; error: string }

export async function refundTicketPurchaseAsCredits(
  supabase: SupabaseClient,
  purchase: RefundablePurchase,
  event: RefundEvent,
  options: { notes: string; emailSubject: string },
): Promise<TicketRefundResult> {
  if (!purchase.user_id) {
    return { ok: false, error: 'This purchase is not linked to an account, so it cannot be refunded as credits.' }
  }

  const now = new Date()
  // Always refund the full ticket value as app credits — regardless of whether the
  // buyer originally paid by card or applied existing credits at checkout.
  const creditsToRefund = Math.round(Number(purchase.total_cents || 0) / 100)

  // Only flip purchases that are still `completed`, so a double submit cannot refund twice.
  let { data: updatedRows, error: cancelError } = await supabase
    .from('ticket_purchases')
    .update({ status: 'refunded', refunded_at: now.toISOString(), updated_at: now.toISOString() })
    .eq('id', purchase.id)
    .eq('status', 'completed')
    .select('id')

  if (cancelError && (cancelError.code === '42703' || cancelError.code === 'PGRST204' || cancelError.message?.includes('refunded_at'))) {
    // Older databases may not have `refunded_at` yet.
    ;({ data: updatedRows, error: cancelError } = await supabase
      .from('ticket_purchases')
      .update({ status: 'refunded', updated_at: now.toISOString() })
      .eq('id', purchase.id)
      .eq('status', 'completed')
      .select('id'))
  }
  if (cancelError) return { ok: false, error: cancelError.message }
  if (!updatedRows || updatedRows.length === 0) {
    return { ok: false, error: 'These tickets have already been cancelled.' }
  }

  // Release the tickets back into inventory for other buyers.
  const tierId = await findPurchaseTicketTierId(supabase, purchase)
  if (tierId) {
    await adjustTicketTierSold(supabase, tierId, -Number(purchase.quantity || 0))
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('credits, credits_purchased, email, full_name')
    .eq('id', purchase.user_id)
    .single()

  if (profileError || !profile) {
    return { ok: false, error: profileError?.message || 'Profile not found' }
  }

  const newBalance = Number(profile.credits || 0) + creditsToRefund
  const { error: creditError } = await supabase
    .from('profiles')
    .update({
      credits: newBalance,
      credits_purchased: Number(profile.credits_purchased || 0) + creditsToRefund,
      updated_at: now.toISOString(),
    })
    .eq('id', purchase.user_id)

  if (creditError) return { ok: false, error: creditError.message }

  // Logged even for free tickets (amount 0) so the cancellation shows in the buyer's history.
  await supabase.from('credit_transactions').insert({
    user_id: purchase.user_id,
    amount: creditsToRefund,
    transaction_type: 'ticket_refund',
    reference_id: purchase.id,
    notes: options.notes,
  })

  const recipientEmail = profile.email || purchase.buyer_email
  if (recipientEmail) {
    const html = getTicketRefundEmail({
      buyerName: profile.full_name || purchase.buyer_name || 'there',
      eventTitle: event.title,
      eventDate: event.date ? formatDateTimeEastern(event.date) : 'TBA',
      venueName: event.venueName,
      quantity: Number(purchase.quantity || 0),
      totalCents: Number(purchase.total_cents || 0),
      creditsRefunded: creditsToRefund,
      newCreditBalance: newBalance,
      eventUrl: `${getSiteUrl()}/events/${purchase.event_id}`,
    })
    await sendEmail({ to: recipientEmail, subject: options.emailSubject, html })
  }

  return { ok: true, creditsRefunded: creditsToRefund, newCreditBalance: newBalance }
}
