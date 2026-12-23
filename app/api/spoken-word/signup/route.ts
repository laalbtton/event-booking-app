import { NextResponse } from 'next/server'
import { signUpForSpokenWord } from '@/lib/server/spokenWord'

// Public form with no login: cap how often one connection can submit, so it
// cannot be used to flood inboxes or phones with welcome messages. The cap is
// generous because a whole room scanning the poster on the cafe's Wi-Fi shares
// one address.
const recentSubmissions = new Map<string, number[]>()
const WINDOW_MS = 60 * 60 * 1000
const MAX_PER_WINDOW = 100

function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || request.headers.get('x-real-ip') || 'unknown'
}

function isRateLimited(key: string): boolean {
  const now = Date.now()
  const recent = (recentSubmissions.get(key) || []).filter((time) => now - time < WINDOW_MS)
  if (recent.length >= MAX_PER_WINDOW) {
    recentSubmissions.set(key, recent)
    return true
  }
  recent.push(now)
  recentSubmissions.set(key, recent)
  return false
}

/**
 * POST /api/spoken-word/signup
 *
 * Sign-up from the Spoken Word at Sukoon Ghar page: name, email and an optional
 * phone number. Answers with the WhatsApp group links to show on the page.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}))

    // Hidden field that people never see; only bots fill it in.
    if (typeof body?.company === 'string' && body.company.trim()) {
      return NextResponse.json({
        ok: true,
        alreadySignedUp: false,
        emailSent: true,
        textSent: false,
        whatsapp: { audience: null, performer: null },
      })
    }

    if (isRateLimited(clientKey(request))) {
      return NextResponse.json(
        { error: 'Too many sign-ups from this connection. Please try again later.' },
        { status: 429 },
      )
    }

    const result = await signUpForSpokenWord({
      name: body?.name,
      email: body?.email,
      phone: body?.phone,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }

    return NextResponse.json({
      ok: true,
      alreadySignedUp: result.alreadySignedUp,
      emailSent: result.emailSent,
      textSent: result.textSent,
      whatsapp: result.links,
    })
  } catch (error: unknown) {
    console.error('[spoken-word/signup]', error)
    return NextResponse.json({ error: 'We could not save your sign-up. Please try again.' }, { status: 500 })
  }
}
