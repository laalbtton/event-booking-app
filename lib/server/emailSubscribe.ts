import { isPlausiblePhone, normalizePhone } from '@/lib/crm'
import { isValidEmail, normalizeEmail } from '@/lib/foundingMembers'
import { sendBramptonSignupWelcomeSms } from '@/lib/server/facebookLeadMessaging'
import { upsertContact } from '@/lib/server/resendAudience'
import { getAdminClient } from '@/lib/server/supabaseAdmin'

const SMS_CONSENT =
  'Text me the Tuesday reminder for the Wednesday Brampton show. Reply STOP to opt out.'

export async function subscribeEmailUpdates(input: {
  firstName?: string
  email?: string
  phone?: string
}): Promise<{ ok: true; alreadySubscribed: boolean } | { ok: false; error: string; status: number }> {
  const supabase = getAdminClient()
  if (!supabase) {
    return { ok: false, error: 'Server configuration error', status: 500 }
  }

  const firstName = typeof input.firstName === 'string' ? input.firstName.trim().slice(0, 80) : ''
  const emailRaw = typeof input.email === 'string' ? input.email : ''

  if (!isValidEmail(emailRaw)) {
    return { ok: false, error: 'A valid email is required', status: 400 }
  }

  const email = normalizeEmail(emailRaw)
  const phoneRaw = typeof input.phone === 'string' ? input.phone : ''
  const phone = normalizePhone(phoneRaw)
  if (phoneRaw.trim() && (!phone || !isPlausiblePhone(phone))) {
    return { ok: false, error: 'Enter a valid phone number or leave it blank', status: 400 }
  }

  const { data: existing } = await supabase
    .from('founding_members')
    .select('id, first_name, email_updates_opt_in, source, phone, sms_updates_opt_in')
    .eq('email', email)
    .maybeSingle()

  const smsFields = phone
    ? {
        phone,
        sms_updates_opt_in: true,
        consent_text: SMS_CONSENT,
        consent_recorded_at: new Date().toISOString(),
      }
    : {}

  if (existing) {
    const { error } = await supabase
      .from('founding_members')
      .update({
        email_updates_opt_in: true,
        first_name: existing.first_name || firstName || existing.first_name,
        source: existing.source || 'brampton_email',
        ...smsFields,
      })
      .eq('id', existing.id)

    if (error) {
      return { ok: false, error: error.message, status: 500 }
    }
  } else {
    const { error } = await supabase.from('founding_members').insert({
      email,
      first_name: firstName || null,
      email_updates_opt_in: true,
      source: 'brampton_email',
      ...smsFields,
    })

    if (error) {
      return { ok: false, error: error.message, status: 500 }
    }
  }

  await upsertContact(email, firstName || existing?.first_name || null)

  const alreadyOnSmsList =
    Boolean(existing?.sms_updates_opt_in) && existing?.phone === phone
  if (phone && !alreadyOnSmsList) {
    const { data: suppression, error: suppressionError } = await supabase
      .from('sms_suppressions')
      .select('opted_out')
      .eq('phone', phone)
      .maybeSingle()
    if (suppressionError) {
      console.error('[brampton/subscribe] suppression check', suppressionError.message)
    } else if (!suppression?.opted_out) {
      const sms = await sendBramptonSignupWelcomeSms({
        phone,
        name: firstName || existing?.first_name || '',
      })
      if (!sms.ok) console.error('[brampton/subscribe] welcome sms', sms.error)
    }
  }

  return {
    ok: true,
    alreadySubscribed: Boolean(existing?.email_updates_opt_in),
  }
}
