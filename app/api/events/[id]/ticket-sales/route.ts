import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { resolveEventManageAccess } from '@/lib/server/eventPermissions'
import { loadEventTicketTiers } from '@/lib/ticketTiersStore'
import { summarizeTicketSales, type TicketPurchaseRow } from '@/lib/ticketSales'

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key)
}

/**
 * GET /api/events/[id]/ticket-sales
 *
 * Ticket sales for the people who run an event: what each ticket type has
 * sold, the money taken, and the list of orders.
 *
 * Orders are only readable by their buyer under RLS, so this uses the
 * service-role key and checks that the caller manages the event first.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = getAdminClient()
    if (!supabase) {
      return NextResponse.json({ error: 'Server config error' }, { status: 500 })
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

    const { id: eventId } = await params

    const { canManage } = await resolveEventManageAccess(supabase, eventId, authData.user.id)
    if (!canManage) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const { data: event, error: eventError } = await supabase
      .from('events')
      .select('id, status')
      .eq('id', eventId)
      .maybeSingle()
    if (eventError || !event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    }

    const [tiers, purchasesResult] = await Promise.all([
      loadEventTicketTiers(supabase, eventId),
      supabase.from('ticket_purchases').select('*').eq('event_id', eventId),
    ])
    if (purchasesResult.error) {
      throw new Error(purchasesResult.error.message)
    }

    const summary = summarizeTicketSales(tiers, (purchasesResult.data || []) as TicketPurchaseRow[], {
      eventCancelled: event.status === 'cancelled',
    })

    return NextResponse.json(summary)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error'
    console.error('ticket-sales error:', err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
