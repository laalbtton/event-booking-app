import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { formatDateTimeEastern } from '@/lib/dateUtils'
import { getEventCancelledEmail, sendEmail } from '@/lib/email'
import { buildEventUrl, getSiteUrl } from '@/lib/server/emailUrl'
import { refundTicketPurchaseAsCredits } from '@/lib/server/ticketRefunds'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

function getAdminClient() {
  if (!supabaseUrl || !supabaseServiceKey) {
    return null
  }
  return createClient(supabaseUrl, supabaseServiceKey)
}

type SeriesCancelScope = 'this' | 'this_and_following' | 'all'

type EventToCancel = {
  id: string
  title: string
  date: string
  status: string | null
  series_id?: string | null
}

/**
 * Refunds every paid/claimed ticket for a cancelled event as app credits.
 *
 * Guest orders (bought without an account) have nowhere to receive credits, so
 * they are left as-is and counted for the organiser to refund by hand.
 * A failure here never blocks the cancellation itself.
 */
async function refundTicketPurchasesForEvent(
  supabase: NonNullable<ReturnType<typeof getAdminClient>>,
  event: EventToCancel
): Promise<{ refunded: number; needsManualRefund: number }> {
  const { data: purchases, error } = await supabase
    .from('ticket_purchases')
    .select('*')
    .eq('event_id', event.id)
    .eq('status', 'completed')

  if (error) {
    console.error('Could not load ticket purchases for cancelled event', event.id, error)
    return { refunded: 0, needsManualRefund: 0 }
  }
  if (!purchases || purchases.length === 0) {
    return { refunded: 0, needsManualRefund: 0 }
  }

  const { data: venueRow } = await supabase
    .from('events')
    .select('venues(name)')
    .eq('id', event.id)
    .maybeSingle()
  const venueName = ((venueRow as any)?.venues?.name as string | null) ?? null

  let refunded = 0
  let needsManualRefund = 0

  for (const purchase of purchases as Record<string, any>[]) {
    if (!purchase.user_id) {
      needsManualRefund += 1
      continue
    }
    const result = await refundTicketPurchaseAsCredits(
      supabase,
      {
        id: purchase.id,
        user_id: purchase.user_id,
        event_id: purchase.event_id,
        quantity: Number(purchase.quantity || 0),
        total_cents: Number(purchase.total_cents || 0),
        buyer_name: purchase.buyer_name ?? null,
        buyer_email: purchase.buyer_email ?? null,
        ticket_id: purchase.ticket_id ?? null,
      },
      { id: event.id, title: event.title, date: event.date, venueName },
      {
        notes: `Refund for cancelled event: ${event.title}`,
        emailSubject: `Event Cancelled: ${event.title} — your tickets were refunded`,
      },
    )
    if (result.ok) {
      refunded += 1
    } else {
      console.error('Ticket refund failed for purchase', purchase.id, result.error)
      needsManualRefund += 1
    }
  }

  return { refunded, needsManualRefund }
}

async function cancelSingleEvent(
  supabase: NonNullable<ReturnType<typeof getAdminClient>>,
  event: EventToCancel
): Promise<{
  alreadyCancelled: boolean
  cancelledCount: number
  refundedTicketOrders: number
  ticketOrdersNeedingManualRefund: number
}> {
  if (event.status === 'cancelled') {
    return { alreadyCancelled: true, cancelledCount: 0, refundedTicketOrders: 0, ticketOrdersNeedingManualRefund: 0 }
  }

  const { error: updateEventError } = await supabase
    .from('events')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', event.id)

  if (updateEventError) {
    throw new Error(updateEventError.message)
  }

  const { data: bookings, error: bookingsError } = await supabase
    .from('bookings')
    .select(`
      id,
      user_id,
      credits_used,
      credits_purchased_used,
      credits_complimentary_used,
      booking_scope,
      status,
      profiles (
        email,
        full_name,
        credits,
        credits_purchased,
        credits_complimentary,
        audience_free_passes_remaining
      )
    `)
    .eq('event_id', event.id)
    .in('status', ['confirmed', 'waitlist'])

  if (bookingsError) {
    throw new Error(bookingsError.message)
  }

  const nowIso = new Date().toISOString()
  const transactions: any[] = []

  for (const booking of bookings || []) {
    const profileData = (booking as any).profiles
    const currentCredits = profileData?.credits || 0
    const currentAudiencePasses = profileData?.audience_free_passes_remaining || 0
    const isAudienceBooking = booking.booking_scope === 'audience'

    if (isAudienceBooking && booking.credits_used === 0) {
      const { error: passRestoreError } = await supabase
        .from('profiles')
        .update({ audience_free_passes_remaining: currentAudiencePasses + 1 })
        .eq('id', booking.user_id)

      if (passRestoreError) {
        throw new Error(passRestoreError.message)
      }

      transactions.push({
        user_id: booking.user_id,
        amount: 0,
        transaction_type: 'audience_free_pass_restored',
        reference_id: booking.id,
        notes: `Audience free pass restored for cancelled event: ${event.title}`,
      })
    } else if (booking.credits_used > 0) {
      const purchasedUsed = booking.credits_purchased_used ?? 0
      const complimentaryUsed = booking.credits_complimentary_used ?? 0
      const hasLedgerSplit = purchasedUsed > 0 || complimentaryUsed > 0

      const profilePatch: Record<string, unknown> = {
        credits: currentCredits + booking.credits_used,
      }
      if (hasLedgerSplit) {
        profilePatch.credits_purchased = (profileData?.credits_purchased ?? 0) + purchasedUsed
        profilePatch.credits_complimentary = (profileData?.credits_complimentary ?? 0) + complimentaryUsed
      } else {
        profilePatch.credits_complimentary = (profileData?.credits_complimentary ?? 0) + booking.credits_used
      }

      const { error: creditError } = await supabase
        .from('profiles')
        .update(profilePatch)
        .eq('id', booking.user_id)

      if (creditError) {
        throw new Error(creditError.message)
      }

      transactions.push({
        user_id: booking.user_id,
        amount: booking.credits_used,
        transaction_type: isAudienceBooking ? 'audience_deposit_return' : 'refund',
        reference_id: booking.id,
        notes: `Refund for cancelled event: ${event.title}`,
      })
    }

    const { error: bookingUpdateError } = await supabase
      .from('bookings')
      .update({ status: 'cancelled', cancellation_date: nowIso })
      .eq('id', booking.id)

    if (bookingUpdateError) {
      throw new Error(bookingUpdateError.message)
    }

    await supabase.rpc('create_notification', {
      p_user_id: booking.user_id,
      p_type: 'general',
      p_title: 'Event cancelled',
      p_message: `"${event.title}" was cancelled. A full refund has been issued.`,
      p_related_booking_id: booking.id,
      p_related_event_id: event.id,
    })

    if (profileData?.email) {
      const html = getEventCancelledEmail({
        userName: profileData.full_name || 'there',
        eventTitle: event.title,
        eventDate: formatDateTimeEastern(event.date),
        creditsRefunded: booking.credits_used,
        eventUrl: buildEventUrl(event.id) ?? `${getSiteUrl()}/events/${event.id}`,
      })

      await sendEmail({
        to: profileData.email,
        subject: `Event Cancelled: ${event.title}`,
        html,
      })
    }
  }

  if (transactions.length > 0) {
    await supabase.from('credit_transactions').insert(transactions)
  }

  // Ticket buyers are refunded too — previously they had to cancel their own tickets.
  const ticketRefunds = await refundTicketPurchasesForEvent(supabase, event)

  return {
    alreadyCancelled: false,
    cancelledCount: bookings?.length || 0,
    refundedTicketOrders: ticketRefunds.refunded,
    ticketOrdersNeedingManualRefund: ticketRefunds.needsManualRefund,
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = getAdminClient()
    if (!supabase) {
      return NextResponse.json(
        { error: 'Missing Supabase environment variables' },
        { status: 500 }
      )
    }

    const authHeader = request.headers.get('authorization') || ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null
    if (!token) {
      return NextResponse.json({ error: 'Missing auth token' }, { status: 401 })
    }

    const { data: authData, error: authError } = await supabase.auth.getUser(token)
    if (authError || !authData.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const eventId = body?.eventId as string | undefined
    const seriesScope = (body?.seriesScope || 'this') as SeriesCancelScope
    if (!eventId) {
      return NextResponse.json({ error: 'Missing eventId' }, { status: 400 })
    }
    if (!['this', 'this_and_following', 'all'].includes(seriesScope)) {
      return NextResponse.json({ error: 'Invalid seriesScope' }, { status: 400 })
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, role')
      .eq('id', authData.user.id)
      .single()

    if (profileError || !profile) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { data: event, error: eventError } = await supabase
      .from('events')
      .select('id, title, created_by, status, date, series_id')
      .eq('id', eventId)
      .single()

    if (eventError || !event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    }

    const canCancel =
      profile.role === 'admin' ||
      event.created_by === authData.user.id

    if (!canCancel) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const eventsToCancel: EventToCancel[] = [
      {
        id: event.id,
        title: event.title,
        date: event.date,
        status: event.status,
        series_id: event.series_id,
      },
    ]

    if (event.series_id && seriesScope !== 'this') {
      let siblingsQuery = supabase
        .from('events')
        .select('id, title, status, date, series_id')
        .eq('series_id', event.series_id)
        .neq('id', event.id)
        .neq('status', 'cancelled')

      if (seriesScope === 'this_and_following') {
        siblingsQuery = siblingsQuery.gte('date', event.date)
      } else {
        siblingsQuery = siblingsQuery.gte('date', new Date().toISOString())
      }

      const { data: siblings, error: siblingsError } = await siblingsQuery
      if (siblingsError) {
        return NextResponse.json({ error: siblingsError.message }, { status: 500 })
      }
      for (const sibling of siblings || []) {
        eventsToCancel.push(sibling)
      }
    }

    let cancelledEvents = 0
    let refundedBookings = 0
    let refundedTicketOrders = 0
    let ticketOrdersNeedingManualRefund = 0
    let alreadyCancelled = true

    for (const row of eventsToCancel) {
      const result = await cancelSingleEvent(supabase, row)
      if (!result.alreadyCancelled) {
        alreadyCancelled = false
        cancelledEvents += 1
        refundedBookings += result.cancelledCount
        refundedTicketOrders += result.refundedTicketOrders
        ticketOrdersNeedingManualRefund += result.ticketOrdersNeedingManualRefund
      }
    }

    if (
      event.series_id &&
      (seriesScope === 'this_and_following' || seriesScope === 'all')
    ) {
      await supabase
        .from('event_series')
        .update({ status: 'ended', updated_at: new Date().toISOString() })
        .eq('id', event.series_id)
    }

    if (alreadyCancelled) {
      return NextResponse.json({ success: true, alreadyCancelled: true })
    }

    return NextResponse.json({
      success: true,
      cancelledCount: refundedBookings,
      cancelledEvents,
      refundedTicketOrders,
      ticketOrdersNeedingManualRefund,
    })
  } catch (error: any) {
    console.error('Error cancelling event:', error)
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    )
  }
}
