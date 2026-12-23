import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { refundTicketPurchaseAsCredits } from '@/lib/server/ticketRefunds'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

function getAdminClient() {
  if (!supabaseUrl || !supabaseServiceKey) return null
  return createClient(supabaseUrl, supabaseServiceKey)
}

export async function POST(request: NextRequest) {
  try {
    const supabase = getAdminClient()
    if (!supabase) {
      return NextResponse.json({ error: 'Missing Supabase environment variables' }, { status: 500 })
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

    // Accept purchaseId from the JSON body (primary) or a query param (fallback) so a
    // missing/empty body — e.g. a dev-server hot-reload hiccup — doesn't hard-fail the request.
    let purchaseId: string | null = null
    try {
      const body = await request.json()
      purchaseId = body?.purchaseId || null
    } catch {
      purchaseId = null
    }
    if (!purchaseId) {
      const url = new URL(request.url)
      purchaseId = url.searchParams.get('purchaseId')
    }
    if (!purchaseId) {
      return NextResponse.json({ error: 'Missing purchaseId' }, { status: 400 })
    }

    const { data: purchase, error: purchaseError } = await supabase
      .from('ticket_purchases')
      // `*` so the ticket type tag is included once that column exists, without failing before it does.
      .select('*')
      .eq('id', purchaseId)
      .single()

    if (purchaseError || !purchase) {
      return NextResponse.json({ error: 'Ticket purchase not found' }, { status: 404 })
    }
    if (purchase.user_id !== authData.user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (purchase.status !== 'completed') {
      return NextResponse.json({ error: 'These tickets are not eligible for cancellation' }, { status: 400 })
    }

    const { data: event, error: eventError } = await supabase
      .from('events')
      .select('id, title, date, status, cancellation_hours, venue_id, venues(name)')
      .eq('id', purchase.event_id)
      .single()

    if (eventError || !event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    }

    const now = new Date()
    const eventDate = new Date(event.date)
    const hoursUntilEvent = (eventDate.getTime() - now.getTime()) / (1000 * 60 * 60)
    const cancellationWindow = Number(event.cancellation_hours || 0)
    const eventCancelled = event.status === 'cancelled'
    const refundEligible = eventCancelled || hoursUntilEvent >= cancellationWindow

    if (!refundEligible) {
      return NextResponse.json(
        { error: `Too close to showtime to cancel. Cancellations must be made at least ${cancellationWindow}h before the show.` },
        { status: 400 }
      )
    }

    // Refund the full ticket value as app credits, release the tickets back to
    // the ticket type they came from, and email the buyer.
    const refund = await refundTicketPurchaseAsCredits(
      supabase,
      {
        id: purchase.id as string,
        user_id: purchase.user_id as string,
        event_id: purchase.event_id as string,
        quantity: Number(purchase.quantity || 0),
        total_cents: Number(purchase.total_cents || 0),
        buyer_name: (purchase.buyer_name as string | null) ?? null,
        buyer_email: (purchase.buyer_email as string | null) ?? null,
        ticket_id: ((purchase as Record<string, unknown>).ticket_id as string | null | undefined) ?? null,
      },
      {
        id: event.id as string,
        title: event.title as string,
        date: (event.date as string | null) ?? null,
        venueName: ((event.venues as any)?.name as string | null) ?? null,
      },
      {
        notes: `Refund for cancelled tickets: ${event.title}`,
        emailSubject: `Your tickets for ${event.title} were cancelled`,
      },
    )

    if (!refund.ok) {
      return NextResponse.json({ error: refund.error }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      creditsRefunded: refund.creditsRefunded,
      newCreditBalance: refund.newCreditBalance,
    })
  } catch (error: any) {
    console.error('Error cancelling ticket purchase:', error)
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 })
  }
}
