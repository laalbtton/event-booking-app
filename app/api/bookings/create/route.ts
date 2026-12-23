import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendPushToAllUsers } from '@/lib/server/push'
import { splitDeduction, hasEnoughCredits, getEffectiveCreditBalances } from '@/lib/creditLedger'
import { applyVenueCreditGrants } from '@/lib/server/venueCreditGrants'
import { notifyFollowersOfGig } from '@/lib/server/follows'
import { promptPerformerAboutOpenRoles } from '@/lib/server/performerRoleNotify'
import { getAudienceBookingCreditsRequired } from '@/lib/audienceBookingCredits'
import { isWithinSharePosterSignupWindow, notifyUserToSharePoster } from '@/lib/server/sharePosterNotify'
import { isFreeBookedShowRsvp, type FreeRsvpIntent } from '@/lib/freeEventRsvp'
import { getPerformerCreditsRequiredNow, isEarlyRegistrationFree } from '@/lib/earlyRegistrationFree'
import { sumConfirmedAudienceSpots } from '@/lib/bookingPartySize'
import { normalizeTicketTiers, singleTicketView } from '@/lib/ticketTiers'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

function getAdminClient() {
  if (!supabaseUrl || !supabaseServiceKey) return null
  return createClient(supabaseUrl, supabaseServiceKey)
}

function buildVoucherCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let token = ''
  for (let i = 0; i < 8; i += 1) {
    token += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return `LB-${token}`
}

function buildAudienceCheckinCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let token = ''
  for (let i = 0; i < 6; i += 1) {
    token += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return `AUD-${token}`
}

function isThursday(dateValue: string | null) {
  if (!dateValue) return false
  const parsed = new Date(dateValue)
  if (Number.isNaN(parsed.getTime())) return false
  return parsed.getDay() === 4
}

function isSocapName(value: string | null | undefined) {
  if (!value) return false
  return value.toLowerCase().includes('socap')
}

async function handleFreeBookedShowRsvp(params: {
  supabase: NonNullable<ReturnType<typeof getAdminClient>>
  userId: string
  event: {
    id: string
    title: string
    audience_capacity?: number | null
  }
  rsvpIntent: FreeRsvpIntent
}) {
  const { supabase, userId, event, rsvpIntent } = params

  const { data: existingRows, error: existingError } = await supabase
    .from('bookings')
    .select('id, status, booking_scope, audience_checkin_code')
    .eq('event_id', event.id)
    .eq('user_id', userId)
    .in('status', ['confirmed', 'waitlist', 'interested'])

  if (existingError) {
    return NextResponse.json({ error: existingError.message }, { status: 500 })
  }

  const existing = (existingRows || [])[0] as
    | { id: string; status: string; booking_scope?: string | null; audience_checkin_code?: string | null }
    | undefined

  if (existing && (existing.booking_scope || 'performer') !== 'audience') {
    return NextResponse.json(
      { error: 'You already have a performer spot for this event.' },
      { status: 400 },
    )
  }

  if (existing && (existing.status === 'confirmed' || existing.status === 'waitlist')) {
    return NextResponse.json({
      bookingId: existing.id,
      bookingStatus: existing.status,
      bookingScope: 'audience',
      checkinCode: existing.audience_checkin_code,
      creditsDebited: 0,
    })
  }

  if (rsvpIntent === 'interested') {
    if (existing?.status === 'interested') {
      return NextResponse.json({
        bookingId: existing.id,
        bookingStatus: 'interested',
        bookingScope: 'audience',
        creditsDebited: 0,
      })
    }

    const { data: booking, error: insertError } = await supabase
      .from('bookings')
      .insert({
        user_id: userId,
        event_id: event.id,
        credits_used: 0,
        status: 'interested',
        attendance_status: null,
        booking_scope: 'audience',
      })
      .select('id, status, booking_scope')
      .single()

    if (insertError || !booking) {
      return NextResponse.json({ error: insertError?.message || 'Failed to save RSVP' }, { status: 500 })
    }

    return NextResponse.json({
      bookingId: booking.id,
      bookingStatus: booking.status,
      bookingScope: booking.booking_scope,
      creditsDebited: 0,
    })
  }

  const audienceCapacityRaw = Number(event.audience_capacity || 0)
  const audienceCapacity = audienceCapacityRaw > 0 ? audienceCapacityRaw : null

  const { spots: goingCount, error: goingCountError } = await sumConfirmedAudienceSpots(supabase, event.id)

  if (goingCountError) {
    return NextResponse.json({ error: goingCountError.message }, { status: 500 })
  }

  const isFull = audienceCapacity != null && goingCount >= audienceCapacity
  const bookingStatus: 'confirmed' | 'waitlist' = isFull ? 'waitlist' : 'confirmed'

  let audienceCheckinCode: string | null = null
  if (bookingStatus === 'confirmed') {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = buildAudienceCheckinCode()
      const { data: existingCode } = await supabase
        .from('bookings')
        .select('id')
        .eq('audience_checkin_code', candidate)
        .maybeSingle()
      if (!existingCode) {
        audienceCheckinCode = candidate
        break
      }
    }
  }

  if (existing?.status === 'interested') {
    const { data: updated, error: updateError } = await supabase
      .from('bookings')
      .update({
        status: bookingStatus,
        audience_checkin_code: audienceCheckinCode,
      })
      .eq('id', existing.id)
      .select('id, status, booking_scope, audience_checkin_code')
      .single()

    if (updateError || !updated) {
      return NextResponse.json({ error: updateError?.message || 'Failed to update RSVP' }, { status: 500 })
    }

    return NextResponse.json({
      bookingId: updated.id,
      bookingStatus: updated.status,
      bookingScope: updated.booking_scope,
      checkinCode: updated.audience_checkin_code,
      creditsDebited: 0,
    })
  }

  const { data: booking, error: insertError } = await supabase
    .from('bookings')
    .insert({
      user_id: userId,
      event_id: event.id,
      credits_used: 0,
      status: bookingStatus,
      attendance_status: null,
      booking_scope: 'audience',
      audience_checkin_code: audienceCheckinCode,
    })
    .select('id, status, booking_scope, audience_checkin_code')
    .single()

  if (insertError || !booking) {
    return NextResponse.json({ error: insertError?.message || 'Failed to save RSVP' }, { status: 500 })
  }

  return NextResponse.json({
    bookingId: booking.id,
    bookingStatus: booking.status,
    bookingScope: booking.booking_scope,
    checkinCode: booking.audience_checkin_code,
    creditsDebited: 0,
  })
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

    const { eventId, eventArtTypeId, rsvpIntent } = await request.json()
    if (!eventId) {
      return NextResponse.json({ error: 'Missing eventId' }, { status: 400 })
    }
    const freeRsvpIntent: FreeRsvpIntent = rsvpIntent === 'interested' ? 'interested' : 'going'

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, credits, credits_purchased, credits_complimentary, role, audience_free_passes_remaining')
      .eq('id', authData.user.id)
      .single()

    if (profileError || !profile) {
      return NextResponse.json({ error: 'User profile not found' }, { status: 404 })
    }

    const { data: event, error: eventError } = await supabase
      .from('events')
      .select(
        'id, slug, title, status, event_type, open_mic_type, variety_use_max_attendees, tickets_enabled, audience_enabled, audience_capacity, audience_deposit_credits, max_attendees, registration_opens_at, venue_id, location, credits_required, early_registration_free_enabled, early_registration_free_days, food_coupon_enabled, spot_fee_credits, food_coupon_value_cents, food_coupon_expires_hours, date, end_time, thursday_socap_75_push_sent_at, host_user_id, created_by'
      )
      .eq('id', eventId)
      .single()

    if (eventError || !event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    }

    if (event.status === 'cancelled') {
      return NextResponse.json({ error: 'Event has been cancelled' }, { status: 400 })
    }
    if (event.registration_opens_at && new Date() < new Date(event.registration_opens_at)) {
      return NextResponse.json({ error: 'Registration is not open yet' }, { status: 400 })
    }

    if (event.host_user_id === authData.user.id) {
      return NextResponse.json(
        { error: "You're hosting this event, so you don't need to book a performer slot." },
        { status: 400 }
      )
    }

    if (event.event_type === 'booked_show') {
      // An event can have several ticket types; a free RSVP is only allowed when it has none.
      const { data: ticketRows } = await supabase
        .from('event_tickets')
        .select('*')
        .eq('event_id', event.id)
      const ticketRow = singleTicketView(normalizeTicketTiers(ticketRows as Record<string, unknown>[] | null))
      const allowFreeGoing = isFreeBookedShowRsvp(event, ticketRow)
      if (allowFreeGoing || freeRsvpIntent === 'interested') {
        return handleFreeBookedShowRsvp({
          supabase,
          userId: authData.user.id,
          event,
          rsvpIntent: freeRsvpIntent,
        })
      }
      return NextResponse.json(
        { error: 'This show uses tickets. Use Get Tickets, or tap Interested to get updates.' },
        { status: 400 },
      )
    }
    if (event.tickets_enabled && event.event_type !== 'open_mic') {
      return NextResponse.json({ error: 'This event requires tickets, not booking credits' }, { status: 400 })
    }

    if (profile.role === 'audience' && !event.audience_enabled) {
      return NextResponse.json({ error: 'Audience registration is not enabled for this event' }, { status: 400 })
    }

    const { count: existingBookingCount, error: existingBookingError } = await supabase
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', event.id)
      .eq('user_id', authData.user.id)
      .in('status', ['confirmed', 'waitlist'])

    if (existingBookingError) {
      return NextResponse.json({ error: existingBookingError.message }, { status: 500 })
    }
    if ((existingBookingCount ?? 0) > 0) {
      return NextResponse.json({ error: 'You already have a booking for this event' }, { status: 400 })
    }

    const isAudienceBooking = profile.role === 'audience'
    const foodCouponEnabled = !isAudienceBooking && !!event.food_coupon_enabled
    const spotFeeCredits = Math.max(0, Number(event.spot_fee_credits || 0))
    const couponValueCents = Math.max(0, Number(event.food_coupon_value_cents || 0))
    const couponCreditsComponent = Math.ceil(couponValueCents / 100)
    const audienceDepositCredits = getAudienceBookingCreditsRequired(event)
    const totalCreditsRequired = isAudienceBooking
      ? audienceDepositCredits
      : getPerformerCreditsRequiredNow(event)

    const hasAudienceFreePass = isAudienceBooking && Number(profile.audience_free_passes_remaining || 0) > 0
    const creditsToDebitBeforeVenue = hasAudienceFreePass ? 0 : totalCreditsRequired

    let venueCreditsApplied = 0
    let creditsToDebit = creditsToDebitBeforeVenue

    if (creditsToDebitBeforeVenue > 0) {
      const venueApply = await applyVenueCreditGrants(
        supabase,
        authData.user.id,
        event.venue_id,
        creditsToDebitBeforeVenue,
      )
      venueCreditsApplied = venueApply.venueCreditsApplied
      creditsToDebit = venueApply.creditsToDebit
    }

    const { purchased, complimentary } = getEffectiveCreditBalances(profile)
    if (!hasEnoughCredits(purchased, complimentary, creditsToDebit)) {
      return NextResponse.json({ error: 'Insufficient credits' }, { status: 400 })
    }

    // Belt and braces on the column we are about to debit. getEffectiveCreditBalances
    // already caps spendable credits at `profile.credits`, but this is the invariant
    // that actually matters and it must never be reachable from any balance shape.
    if (Number(profile.credits || 0) < creditsToDebit) {
      return NextResponse.json({ error: 'Insufficient credits' }, { status: 400 })
    }

    const isVarietyOpenMic = event.event_type === 'open_mic' && (event as any).open_mic_type === 'variety_arts_open_mic'
    const requiresArtTypeSelection = !isAudienceBooking && isVarietyOpenMic
    let selectedArtTypeId: string | null = null
    let selectedArtTypeCapacity: number | null = null
    let varietyHasConfiguredSlots = false

    if (requiresArtTypeSelection) {
      const { data: configuredTypes, error: configuredTypesError } = await supabase
        .from('event_art_types')
        .select('id, slot_capacity')
        .eq('event_id', event.id)

      if (configuredTypesError) {
        return NextResponse.json({ error: configuredTypesError.message }, { status: 500 })
      }

      varietyHasConfiguredSlots = (configuredTypes || []).length > 0

      if (varietyHasConfiguredSlots) {
        if (!eventArtTypeId || typeof eventArtTypeId !== 'string') {
          return NextResponse.json({ error: 'Please select an art type before booking.' }, { status: 400 })
        }
        const artTypeRow = (configuredTypes || []).find((row) => row.id === eventArtTypeId)
        if (!artTypeRow) {
          return NextResponse.json({ error: 'Invalid art type selected for this event.' }, { status: 400 })
        }
        selectedArtTypeId = artTypeRow.id
        selectedArtTypeCapacity = Number(artTypeRow.slot_capacity || 0)
      }
    }

    const useGlobalVarietyCapacity =
      requiresArtTypeSelection && (!!(event as any).variety_use_max_attendees || !varietyHasConfiguredSlots)
    const performerCapacity = useGlobalVarietyCapacity
      ? event.max_attendees
      : (selectedArtTypeCapacity ?? event.max_attendees)
    const audienceCapacity = Math.max(0, Number((event as any).audience_capacity || 15))
    const capacityField = isAudienceBooking ? audienceCapacity : performerCapacity
    const capacityScope = isAudienceBooking ? 'audience' : 'performer'

    let confirmedCountQuery = supabase
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', event.id)
      .eq('status', 'confirmed')
      .eq('booking_scope', capacityScope)

    if (!isAudienceBooking && selectedArtTypeId && !useGlobalVarietyCapacity) {
      confirmedCountQuery = confirmedCountQuery.eq('event_art_type_id', selectedArtTypeId)
    }

    const { count: confirmedCount, error: confirmedCountError } = await confirmedCountQuery

    if (confirmedCountError) {
      return NextResponse.json({ error: confirmedCountError.message }, { status: 500 })
    }

    const isFull = capacityField !== null && (confirmedCount ?? 0) >= capacityField
    const bookingStatus: 'confirmed' | 'waitlist' = isFull ? 'waitlist' : 'confirmed'

    let audienceCheckinCode: string | null = null
    if (isAudienceBooking) {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = buildAudienceCheckinCode()
        const { data: existingCode } = await supabase
          .from('bookings')
          .select('id')
          .eq('audience_checkin_code', candidate)
          .maybeSingle()
        if (!existingCode) {
          audienceCheckinCode = candidate
          break
        }
      }
      if (!audienceCheckinCode) {
        return NextResponse.json({ error: 'Failed to create check-in code' }, { status: 500 })
      }
    }

    const creditSplit = splitDeduction(purchased, complimentary, creditsToDebit)

    const { data: booking, error: bookingError } = await supabase
      .from('bookings')
      .insert({
        user_id: authData.user.id,
        event_id: event.id,
        credits_used: creditsToDebit,
        credits_purchased_used: creditSplit.purchasedUsed,
        credits_complimentary_used: creditSplit.complimentaryUsed,
        credits_venue_used: venueCreditsApplied,
        status: bookingStatus,
        attendance_status: null,
        booking_scope: isAudienceBooking ? 'audience' : 'performer',
        event_art_type_id: isAudienceBooking ? null : selectedArtTypeId,
        audience_checkin_code: audienceCheckinCode,
      })
      .select('id, user_id, event_id, credits_used, credits_purchased_used, credits_complimentary_used, credits_venue_used, status, booking_scope, event_art_type_id, audience_checkin_code')
      .single()

    if (bookingError || !booking) {
      return NextResponse.json({ error: bookingError?.message || 'Failed to create booking' }, { status: 500 })
    }

    const profilePatch: Record<string, any> = {
      credits: Number(profile.credits || 0) - creditsToDebit,
      credits_purchased: Math.max(0, purchased - creditSplit.purchasedUsed),
      credits_complimentary: Math.max(0, complimentary - creditSplit.complimentaryUsed),
      updated_at: new Date().toISOString(),
    }
    if (hasAudienceFreePass) {
      profilePatch.audience_free_passes_remaining = Math.max(
        0,
        Number(profile.audience_free_passes_remaining || 0) - 1
      )
    }

    // Compare-and-swap on the balance we validated. Everything above is a
    // read-then-write, so without this two concurrent bookings (or a double-tap)
    // both pass the check and both debit from the same starting balance, leaving
    // the profile short by one booking's worth of credits.
    const { data: creditUpdateRows, error: creditUpdateError } = await supabase
      .from('profiles')
      .update(profilePatch)
      .eq('id', authData.user.id)
      .eq('credits', profile.credits)
      .select('id')

    if (creditUpdateError) {
      await supabase.from('bookings').delete().eq('id', booking.id)
      return NextResponse.json({ error: creditUpdateError.message }, { status: 500 })
    }

    if (!creditUpdateRows || creditUpdateRows.length === 0) {
      await supabase.from('bookings').delete().eq('id', booking.id)
      return NextResponse.json(
        { error: 'Your credit balance changed while booking. Please try again.' },
        { status: 409 },
      )
    }

    if (bookingStatus === 'waitlist') {
      await supabase.rpc('update_waitlist_positions_scoped', {
        event_uuid: event.id,
        booking_scope_filter: capacityScope,
        event_art_type_uuid: isAudienceBooking || useGlobalVarietyCapacity ? null : selectedArtTypeId,
        include_all_art_types: useGlobalVarietyCapacity,
      })
    }

    const transactions = []

    // Log venue credit spend if any were used
    if (venueCreditsApplied > 0 && event.venue_id) {
      transactions.push({
        user_id: authData.user.id,
        amount: -venueCreditsApplied,
        transaction_type: 'venue_credit_spend',
        venue_id: event.venue_id,
        reference_id: booking.id,
        notes: `Venue credit pass used: ${event.title}`,
      })
    }

    if (isAudienceBooking) {
      if (hasAudienceFreePass) {
        transactions.push({
          user_id: authData.user.id,
          amount: 0,
          transaction_type: 'audience_free_pass_used',
          reference_id: booking.id,
          notes: `Audience free pass used: ${event.title}`,
        })
      } else {
        transactions.push({
          user_id: authData.user.id,
          amount: -creditsToDebit,
          transaction_type: 'audience_deposit_hold',
          reference_id: booking.id,
          notes: `Audience deposit held: ${event.title}`,
        })
      }
    } else if (foodCouponEnabled && !isEarlyRegistrationFree(event)) {
      transactions.push({
        user_id: authData.user.id,
        amount: -spotFeeCredits,
        transaction_type: 'booking_fee',
        reference_id: booking.id,
        notes: `Spot fee for booking: ${event.title}`,
      })
      if (couponCreditsComponent > 0) {
        transactions.push({
          user_id: authData.user.id,
          amount: -couponCreditsComponent,
          transaction_type: 'food_coupon_issued',
          reference_id: booking.id,
          notes: `Food coupon issued (${couponValueCents} cents): ${event.title}`,
        })
      }
    } else {
      transactions.push({
        user_id: authData.user.id,
        amount: -creditsToDebit,
        transaction_type: 'booking',
        reference_id: booking.id,
        notes: isEarlyRegistrationFree(event)
          ? `Early registration (free): ${event.title}`
          : `Booked event: ${event.title}`,
      })
    }

    if (transactions.length > 0) {
      await supabase.from('credit_transactions').insert(transactions)
    }

    let voucher: any = null
    if (
      foodCouponEnabled &&
      bookingStatus === 'confirmed' &&
      couponValueCents > 0 &&
      !isEarlyRegistrationFree(event)
    ) {
      const expiresHours = Math.max(1, Number(event.food_coupon_expires_hours || 24))
      const eventStart = new Date(event.date)
      const fallbackEnd = new Date(eventStart.getTime() + 2 * 60 * 60 * 1000)
      const eventEnd = (event as any).end_time ? new Date((event as any).end_time) : fallbackEnd
      const expiresAt = new Date(eventEnd.getTime() + expiresHours * 60 * 60 * 1000).toISOString()
      const maxAttempts = 5
      let created = null

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const code = buildVoucherCode()
        const { data: voucherData, error: voucherError } = await supabase
          .from('booking_vouchers')
          .insert({
            booking_id: booking.id,
            event_id: booking.event_id,
            user_id: booking.user_id,
            venue_id: event.venue_id ?? null,
            code,
            value_cents: couponValueCents,
            status: 'issued',
            expires_at: expiresAt,
          })
          .select('id, code, value_cents, status, expires_at')
          .single()

        if (!voucherError && voucherData) {
          created = voucherData
          break
        }

        if (!voucherError?.message?.toLowerCase().includes('duplicate')) {
          break
        }
      }

      if (!created) {
        await supabase.from('bookings').delete().eq('id', booking.id)
        const rollbackPatch: Record<string, any> = {
          credits: profile.credits,
          updated_at: new Date().toISOString(),
        }
        if (hasAudienceFreePass) {
          rollbackPatch.audience_free_passes_remaining = Number(profile.audience_free_passes_remaining || 0)
        }
        await supabase
          .from('profiles')
          .update(rollbackPatch)
          .eq('id', authData.user.id)

        return NextResponse.json({ error: 'Failed to issue food coupon voucher' }, { status: 500 })
      }

      voucher = {
        id: created.id,
        code: created.code,
        valueCents: created.value_cents,
        status: created.status,
        expiresAt: created.expires_at,
      }
    }

    const seventyFivePushSent = Boolean(
      (event as { thursday_socap_75_push_sent_at?: string | null }).thursday_socap_75_push_sent_at
    )

    if (
      bookingStatus === 'confirmed' &&
      !isAudienceBooking &&
      Number(event.max_attendees || 0) > 0 &&
      !seventyFivePushSent &&
      isThursday(event.date)
    ) {
      let venueName: string | null = null
      if (event.venue_id) {
        const { data: venue } = await supabase
          .from('venues')
          .select('name')
          .eq('id', event.venue_id)
          .maybeSingle()
        venueName = venue?.name ?? null
      }

      if (isSocapName(venueName) || isSocapName(event.location)) {
        const maxAttendees = Number(event.max_attendees || 0)
        const beforeConfirmed = Number(confirmedCount || 0)
        const afterConfirmed = beforeConfirmed + 1
        const threshold = Math.ceil(maxAttendees * 0.75)

        if (beforeConfirmed < threshold && afterConfirmed >= threshold) {
          try {
            await sendPushToAllUsers(
              supabase,
              {
                title: 'Thursday SoCap is 75% full',
                body: `"${event.title}" is filling up fast - spots are almost gone.`,
                data: { url: `/events/${event.id}` },
              },
              'new_events'
            )

            await supabase
              .from('events')
              .update({ thursday_socap_75_push_sent_at: new Date().toISOString() })
              .eq('id', event.id)
          } catch (pushError) {
            console.warn(`Failed to send 75% full push for event ${event.id}:`, pushError)
          }
        }
      }
    }

    // Let this performer's followers know they picked up a spot.
    if (bookingStatus === 'confirmed' && !isAudienceBooking) {
      await notifyFollowersOfGig(supabase, {
        actorUserId: authData.user.id,
        eventId: event.id,
        role: 'performer',
      })
      await promptPerformerAboutOpenRoles(supabase, event.id, authData.user.id)
    }

    if (bookingStatus === 'confirmed' && isWithinSharePosterSignupWindow(event.date as string)) {
      try {
        await notifyUserToSharePoster(supabase, {
          userId: authData.user.id,
          eventId: event.id,
          eventSlug: (event as { slug?: string | null }).slug,
          eventTitle: event.title as string,
          role: 'signup',
          bookingId: booking.id,
        })
      } catch (shareErr) {
        console.warn('share poster notify after booking:', shareErr)
      }
    }

    return NextResponse.json({
      bookingId: booking.id,
      bookingStatus: booking.status,
      bookingScope: booking.booking_scope,
      checkinCode: booking.audience_checkin_code,
      creditsDebited: creditsToDebit,
      usedAudienceFreePass: hasAudienceFreePass,
      split: foodCouponEnabled
        ? {
            bookingFeeCredits: spotFeeCredits,
            couponCredits: couponCreditsComponent,
            couponValueCents,
          }
        : null,
      voucher,
    })
  } catch (error: any) {
    console.error('Error creating booking:', error)
    return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 })
  }
}

