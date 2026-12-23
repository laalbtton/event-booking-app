import { NextRequest, NextResponse } from 'next/server'
import { getUserFromAuthHeader } from '@/lib/server/supabaseAdmin'
import { importEventbriteListing } from '@/lib/server/eventbriteImport'
import type { EventbriteExistingEvent } from '@/lib/eventbrite'

export async function POST(request: NextRequest) {
  try {
    // Any signed-in user can create events, so any signed-in user can import a listing.
    const { supabase, user } = await getUserFromAuthHeader(request.headers.get('authorization'))
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const url = typeof body.url === 'string' ? body.url.trim() : ''
    if (!url) {
      return NextResponse.json({ error: 'Paste an Eventbrite event link' }, { status: 400 })
    }

    const draft = await importEventbriteListing(url)

    const { data: existing } = await supabase
      .from('events')
      .select('id, title, date')
      .eq('eventbrite_id', draft.eventbriteId)
      .maybeSingle()

    const existingEvent: EventbriteExistingEvent | null = existing
      ? { id: existing.id, title: existing.title, date: existing.date }
      : null

    return NextResponse.json({
      success: true,
      draft,
      existingEvent,
    })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to import Eventbrite event'
    const status = message.includes('does not look like') ? 400 : 422
    console.error('Eventbrite import error:', error)
    return NextResponse.json({ error: message }, { status })
  }
}
