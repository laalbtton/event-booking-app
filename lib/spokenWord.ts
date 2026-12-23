/**
 * Spoken Word at Sukoon Ghar: shared constants and the welcome messages sent
 * after someone signs up on /laalbutton/spoken-word (the poster QR code page).
 *
 * Everything here is safe for the browser. The WhatsApp group links are not:
 * they live in lib/server/spokenWord.ts and are only handed out after sign-up.
 */

export const SPOKEN_WORD_PATH = '/laalbutton/spoken-word'
export const SPOKEN_WORD_EVENT_NAME = 'Spoken Word at Sukoon Ghar'

export type SpokenWordPartner = {
  /** How they are involved, shown above the name. */
  role: string
  name: string
  /** Instagram handle without the @. */
  handle: string
  url: string
}

export const SPOKEN_WORD_PARTNERS: SpokenWordPartner[] = [
  {
    role: 'Venue',
    name: 'Sukoon Ghar',
    handle: 'sukoonghar.ca',
    url: 'https://www.instagram.com/sukoonghar.ca',
  },
  {
    role: 'Presented by',
    name: 'Laal Button',
    handle: 'laalbutton',
    url: 'https://www.instagram.com/laalbutton',
  },
  {
    role: 'Event partner',
    name: 'Raasbaag',
    handle: 'raasbaag',
    url: 'https://www.instagram.com/raasbaag',
  },
]

/** Shown under the phone field, word for word, and stored with the number as the consent record. */
export const SPOKEN_WORD_SMS_CONSENT =
  "Add your number and we'll text you the WhatsApp group links and updates about Spoken Word at Sukoon Ghar. Reply STOP to opt out."

/** A missing link (null) means that group has not been set up yet. */
export type SpokenWordWhatsAppLinks = {
  audience: string | null
  performer: string | null
}

export function spokenWordFirstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'there'
}

/**
 * The welcome text. It carries no "Reply STOP" line: the Pabbly flow that sends
 * it adds that line to every message, so it can never be left off.
 */
export function buildSpokenWordWelcomeSms(input: {
  name: string
  links: SpokenWordWhatsAppLinks
  pageUrl: string
}): string {
  const intro = `Hi ${spokenWordFirstName(input.name)}! You're on the list for ${SPOKEN_WORD_EVENT_NAME} with Laal Button.`
  const { audience, performer } = input.links

  if (!audience && !performer) {
    return `${intro} We'll send event updates to this number. Details: ${input.pageUrl}`
  }

  const lines = [`${intro} Join the WhatsApp group for updates:`]
  if (audience) lines.push(`Audience: ${audience}`)
  if (performer) lines.push(`Performers: ${performer}`)
  return lines.join('\n')
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function emailButton(href: string, label: string, background: string): string {
  return `<p style="margin:0 0 12px">
            <a href="${escapeHtml(href)}" style="display:inline-block;background:${background};color:#09090b;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700">
              ${escapeHtml(label)}
            </a>
          </p>`
}

/** The welcome email: the two WhatsApp groups (when they exist) and who to follow. */
export function buildSpokenWordWelcomeEmail(input: {
  name: string
  links: SpokenWordWhatsAppLinks
  pageUrl: string
}): { subject: string; html: string } {
  const firstName = escapeHtml(spokenWordFirstName(input.name))
  const { audience, performer } = input.links

  const groups =
    audience || performer
      ? `<p style="font-size:16px;line-height:1.7;color:#d6d3d1">
            Join the WhatsApp group that fits you. Event details and updates are shared there.
          </p>
          <div style="margin:24px 0 16px">
            ${audience ? emailButton(audience, 'Join the audience WhatsApp group', '#25D366') : ''}
            ${performer ? emailButton(performer, 'Join the performers WhatsApp group', '#fbbf24') : ''}
          </div>`
      : `<p style="font-size:16px;line-height:1.7;color:#d6d3d1">
            We'll be in touch with the event details soon.
          </p>
          <div style="margin:24px 0 16px">
            ${emailButton(input.pageUrl, 'View the event page', '#fbbf24')}
          </div>`

  const follow = SPOKEN_WORD_PARTNERS.map(
    (partner) =>
      `<li style="margin:0 0 6px">${escapeHtml(partner.role)}: <a href="${escapeHtml(partner.url)}" style="color:#fbbf24;text-decoration:underline">${escapeHtml(partner.name)} (@${escapeHtml(partner.handle)})</a></li>`,
  ).join('')

  const html = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="margin:0;background:#09090b;font-family:Arial,sans-serif;color:#f5f5f4">
    <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
        <tr><td>
          <h1 style="font-size:28px;margin:0 0 20px;color:#fbbf24">You're on the list</h1>
          <p style="font-size:16px;line-height:1.7">Hi ${firstName},</p>
          <p style="font-size:16px;line-height:1.7;color:#d6d3d1">
            Thanks for signing up for ${escapeHtml(SPOKEN_WORD_EVENT_NAME)}, presented by Laal Button.
          </p>
          ${groups}
          <p style="font-size:16px;line-height:1.7;margin:24px 0 8px">Follow along on Instagram:</p>
          <ul style="font-size:15px;line-height:1.6;color:#d6d3d1;margin:0 0 28px;padding-left:20px">${follow}</ul>
          <p style="font-size:12px;color:#78716c;line-height:1.6">
            You got this email because you signed up at
            <a href="${escapeHtml(input.pageUrl)}" style="color:#78716c">${escapeHtml(input.pageUrl)}</a>.
          </p>
        </td></tr>
      </table>
    </td></tr></table>
  </body>
</html>`

  return { subject: `You're on the list: ${SPOKEN_WORD_EVENT_NAME}`, html }
}
