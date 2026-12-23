/**
 * Sign-ups for Spoken Word at Sukoon Ghar (/laalbutton/spoken-word).
 *
 * Each sign-up is saved to spoken_word_signups, gets the welcome email, and, when
 * a phone number was given, is posted to the Pabbly flow that sends the welcome
 * text (SPOKEN_WORD_WELCOME_WEBHOOK_URL).
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { isPlausiblePhone, normalizePhone } from '@/lib/crm'
import { sendEmail } from '@/lib/email'
import { isValidEmail, normalizeEmail } from '@/lib/foundingMembers'
import { getSiteUrl } from '@/lib/server/emailUrl'
import { getAdminClient } from '@/lib/server/supabaseAdmin'
import {
  SPOKEN_WORD_PATH,
  SPOKEN_WORD_SMS_CONSENT,
  buildSpokenWordWelcomeEmail,
  buildSpokenWordWelcomeSms,
  spokenWordFirstName,
  type SpokenWordWhatsAppLinks,
} from '@/lib/spokenWord'

// ── WhatsApp groups ──────────────────────────────────────────
// Paste each group's invite link between the quotes once the group exists, e.g.
// 'https://chat.whatsapp.com/AbCdEf123'. While a link is empty, the email, the
// text and the page simply leave that group out.
const AUDIENCE_WHATSAPP_URL: string = ''
const PERFORMER_WHATSAPP_URL: string = ''

export function getSpokenWordWhatsAppLinks(): SpokenWordWhatsAppLinks {
  return {
    audience: AUDIENCE_WHATSAPP_URL.trim() || null,
    performer: PERFORMER_WHATSAPP_URL.trim() || null,
  }
}

/** Blank is fine (phone is optional). Anything typed must look like a real number. */
function parseOptionalPhone(raw: unknown): { ok: true; phone: string | null } | { ok: false; error: string } {
  const text = typeof raw === 'string' ? raw : ''
  if (!text.trim()) return { ok: true, phone: null }
  const phone = normalizePhone(text)
  if (!phone || !isPlausiblePhone(phone)) {
    return { ok: false, error: 'Enter a valid phone number or leave it blank' }
  }
  return { ok: true, phone }
}

export type SpokenWordSignupResult =
  | {
      ok: true
      alreadySignedUp: boolean
      emailSent: boolean
      textSent: boolean
      /** Given to the browser only now, after a sign-up, so the groups are not open to everyone. */
      links: SpokenWordWhatsAppLinks
    }
  | { ok: false; error: string; status: number }

type WelcomeTextOutcome = 'sent' | 'skipped_opted_out' | 'skipped_not_configured' | 'failed'

/** Hand the number to Pabbly, which sends the text. Never throws: a failed text must not fail the sign-up. */
async function sendWelcomeText(
  db: SupabaseClient,
  input: { phone: string; name: string; email: string; links: SpokenWordWhatsAppLinks; pageUrl: string },
): Promise<WelcomeTextOutcome> {
  const webhookUrl = process.env.SPOKEN_WORD_WELCOME_WEBHOOK_URL?.trim()
  if (!webhookUrl) {
    console.error('[spoken-word] SPOKEN_WORD_WELCOME_WEBHOOK_URL is not set, so the welcome text was not sent')
    return 'skipped_not_configured'
  }

  try {
    // Respect STOP replies: never text a number that opted out.
    const { data: suppression, error } = await db
      .from('sms_suppressions')
      .select('opted_out')
      .eq('phone', input.phone)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (suppression?.opted_out) return 'skipped_opted_out'

    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        event: 'spoken_word_signup',
        // The flow sends `message` to `phone`; the rest is there for later steps.
        phone: input.phone,
        message: buildSpokenWordWelcomeSms({ name: input.name, links: input.links, pageUrl: input.pageUrl }),
        name: input.name,
        first_name: spokenWordFirstName(input.name),
        email: input.email,
        audience_whatsapp_url: input.links.audience ?? '',
        performer_whatsapp_url: input.links.performer ?? '',
        page_url: input.pageUrl,
        consent_text: SPOKEN_WORD_SMS_CONSENT,
        signed_up_at: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw new Error(`Welcome-text webhook returned ${response.status}`)
    return 'sent'
  } catch (error) {
    console.error('[spoken-word] welcome text', error instanceof Error ? error.message : error)
    return 'failed'
  }
}

export async function signUpForSpokenWord(input: {
  name?: unknown
  email?: unknown
  phone?: unknown
}): Promise<SpokenWordSignupResult> {
  const db = getAdminClient()
  if (!db) return { ok: false, error: 'Server configuration error', status: 500 }

  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 120) : ''
  if (!name) return { ok: false, error: 'Please enter your name', status: 400 }

  const emailRaw = typeof input.email === 'string' ? input.email : ''
  if (!isValidEmail(emailRaw)) return { ok: false, error: 'Please enter a valid email address', status: 400 }
  const email = normalizeEmail(emailRaw)

  const parsedPhone = parseOptionalPhone(input.phone)
  if (!parsedPhone.ok) return { ok: false, error: parsedPhone.error, status: 400 }
  const phone = parsedPhone.phone

  const { data: existing, error: lookupError } = await db
    .from('spoken_word_signups')
    .select('id, phone, welcome_sms_sent_at')
    .eq('email', email)
    .maybeSingle()
  if (lookupError) {
    console.error('[spoken-word] lookup', lookupError.message)
    return { ok: false, error: 'We could not save your sign-up. Please try again.', status: 500 }
  }

  // Only the columns listed here are written, so signing up again without a
  // phone keeps the number that is already on file.
  const { data: saved, error: saveError } = await db
    .from('spoken_word_signups')
    .upsert(
      {
        name,
        email,
        ...(phone
          ? {
              phone,
              sms_consent_text: SPOKEN_WORD_SMS_CONSENT,
              sms_consent_recorded_at: new Date().toISOString(),
            }
          : {}),
      },
      { onConflict: 'email' },
    )
    .select('id')
    .single()
  if (saveError || !saved) {
    console.error('[spoken-word] save', saveError?.message)
    return { ok: false, error: 'We could not save your sign-up. Please try again.', status: 500 }
  }

  const links = getSpokenWordWhatsAppLinks()
  const pageUrl = `${getSiteUrl()}${SPOKEN_WORD_PATH}`

  // The email goes out on every sign-up (so someone who lost it can ask again).
  // The text goes out once per number: texts cost money and repeat ones annoy.
  const alreadyTexted = Boolean(phone && existing?.phone === phone && existing.welcome_sms_sent_at)
  const welcomeEmail = buildSpokenWordWelcomeEmail({ name, links, pageUrl })
  const [emailSent, textOutcome] = await Promise.all([
    sendEmail({ to: email, subject: welcomeEmail.subject, html: welcomeEmail.html }),
    phone && !alreadyTexted
      ? sendWelcomeText(db, { phone, name, email, links, pageUrl })
      : Promise.resolve<WelcomeTextOutcome | null>(null),
  ])

  const sentAt = new Date().toISOString()
  const sentFields = {
    ...(emailSent ? { welcome_email_sent_at: sentAt } : {}),
    ...(textOutcome === 'sent' ? { welcome_sms_sent_at: sentAt } : {}),
  }
  if (Object.keys(sentFields).length > 0) {
    const { error } = await db.from('spoken_word_signups').update(sentFields).eq('id', saved.id)
    if (error) console.error('[spoken-word] record welcome', error.message)
  }

  return { ok: true, alreadySignedUp: Boolean(existing), emailSent, textSent: textOutcome === 'sent', links }
}
