import { timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'
import { getAdminClient } from '@/lib/server/supabaseAdmin'

export const dynamic = 'force-dynamic'

function authorized(request: Request): boolean {
  const received = request.headers.get('x-lead-webhook-secret')
  if (!received) return false
  const receivedBuffer = Buffer.from(received)
  const acceptedSecrets = [
    process.env.FACEBOOK_LEADS_WEBHOOK_SECRET,
    process.env.HISTORICAL_LEADS_WEBHOOK_SECRET,
  ].filter((secret): secret is string => Boolean(secret))

  return acceptedSecrets.some((secret) => {
    const expectedBuffer = Buffer.from(secret)
    return (
      expectedBuffer.length === receivedBuffer.length &&
      timingSafeEqual(expectedBuffer, receivedBuffer)
    )
  })
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = getAdminClient()
  if (!db) {
    return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })
  }

  const { data, error } = await db
    .from('founding_members')
    .select('first_name, phone')
    .eq('sms_updates_opt_in', true)
    .not('phone', 'is', null)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const phones = Array.from(
    new Set((data || []).map((row) => row.phone).filter((phone): phone is string => Boolean(phone))),
  )
  const { data: suppressed, error: suppressionError } = phones.length
    ? await db.from('sms_suppressions').select('phone').in('phone', phones).eq('opted_out', true)
    : { data: [], error: null }

  if (suppressionError) {
    return NextResponse.json({ error: suppressionError.message }, { status: 500 })
  }

  const blocked = new Set((suppressed || []).map((row) => row.phone))
  const seen = new Set<string>()
  const contacts = []
  for (const row of data || []) {
    if (!row.phone || blocked.has(row.phone) || seen.has(row.phone)) continue
    seen.add(row.phone)
    contacts.push({
      name: row.first_name?.trim() || 'there',
      phone: row.phone,
    })
  }

  return NextResponse.json({ contacts })
}
