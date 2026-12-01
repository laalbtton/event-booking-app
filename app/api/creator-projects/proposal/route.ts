import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sendEmail } from '@/lib/email'

const PROPOSAL_TO = 'events@laalbutton.com'

const FORMATS = [
  'Public performance / showcase',
  'Arts education',
  'Comedy / open mic',
  'Festival / multi-artist event',
  'Cultural / multilingual work',
] as const

const PURPOSES = [
  'Advance education in performing arts',
  'Advance public appreciation of the arts',
  'Related activities incidental to those purposes',
] as const

const optionalText = z.string().trim().max(4000).optional().default('')

const proposalSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your name').max(200),
  email: z
    .string()
    .trim()
    .max(200)
    .refine((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'Enter a valid email address'),
  phone: z.string().trim().max(40).optional().default(''),
  background: z.string().trim().min(10, 'Add a short note about your artistic background').max(4000),
  projectTitle: z.string().trim().min(2, 'Enter a project title').max(200),
  format: z.enum(FORMATS),
  description: z.string().trim().min(20, 'Describe the project in a bit more detail').max(6000),
  charitablePurpose: z.enum(PURPOSES),
  audience: z.string().trim().min(10, 'Tell us who the project is for and how people can take part').max(4000),
  performanceDetails: optionalText,
  educationDetails: optionalText,
  timeline: z.string().trim().min(2, 'Add a timeline').max(2000),
  venue: z.string().trim().max(500).optional().default(''),
  productionPlan: optionalText,
  risks: optionalText,
  budget: z.string().trim().min(2, 'Add a budget, even if it is a rough estimate').max(4000),
  fundraisingRole: optionalText,
  company: z.string().optional().default(''),
})

const recentSubmissions = new Map<string, number[]>()
const WINDOW_MS = 60 * 60 * 1000
const MAX_PER_WINDOW = 5

function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || request.headers.get('x-real-ip') || 'unknown'
}

function recentFor(key: string): number[] {
  const now = Date.now()
  return (recentSubmissions.get(key) || []).filter((time) => now - time < WINDOW_MS)
}

function isRateLimited(key: string): boolean {
  const recent = recentFor(key)
  recentSubmissions.set(key, recent)
  return recent.length >= MAX_PER_WINDOW
}

function recordSubmission(key: string) {
  const recent = recentFor(key)
  recent.push(Date.now())
  recentSubmissions.set(key, recent)
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function textBlock(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return '<p style="margin:0;color:#78716c;">Not provided</p>'
  return `<p style="margin:0;white-space:pre-wrap;">${escapeHtml(trimmed)}</p>`
}

function row(label: string, value: string): string {
  return `
    <tr>
      <td style="padding:12px 0;border-top:1px solid #e7e5e4;vertical-align:top;width:220px;">
        <strong style="color:#44403c;">${escapeHtml(label)}</strong>
      </td>
      <td style="padding:12px 0 12px 16px;border-top:1px solid #e7e5e4;color:#1c1917;">
        ${textBlock(value)}
      </td>
    </tr>
  `
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null)
    const parsed = proposalSchema.safeParse(body)
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message || 'Check the form and try again.'
      return NextResponse.json({ error: message }, { status: 400 })
    }

    const sender = clientKey(request)
    if (isRateLimited(sender)) {
      return NextResponse.json(
        { error: 'Too many proposals from this connection. Please try again later.' },
        { status: 429 },
      )
    }

    const proposal = parsed.data
    recordSubmission(sender)
    if (proposal.company.trim()) {
      return NextResponse.json({ ok: true })
    }

    const subject = `Creator Projects proposal: ${proposal.projectTitle} — ${proposal.fullName}`
    const html = `
      <div style="font-family:Arial,sans-serif;line-height:1.5;color:#1c1917;max-width:680px;">
        <h1 style="font-size:20px;margin:0 0 8px;">Creator Projects proposal</h1>
        <p style="margin:0 0 20px;color:#57534e;">Submitted from the Laal Button website.</p>
        <table style="width:100%;border-collapse:collapse;">
          ${row('Name', proposal.fullName)}
          ${row('Email', proposal.email)}
          ${row('Phone', proposal.phone)}
          ${row('Artistic background and experience', proposal.background)}
          ${row('Project title', proposal.projectTitle)}
          ${row('Format', proposal.format)}
          ${row('Description', proposal.description)}
          ${row('Charitable purpose', proposal.charitablePurpose)}
          ${row('Who it serves and public access', proposal.audience)}
          ${row('Performance details', proposal.performanceDetails)}
          ${row('Education details', proposal.educationDetails)}
          ${row('Timeline', proposal.timeline)}
          ${row('Venue', proposal.venue)}
          ${row('Production plan', proposal.productionPlan)}
          ${row('Risks, accessibility and safety', proposal.risks)}
          ${row('Budget, fees and fundraising target', proposal.budget)}
          ${row('Fundraising role and networks', proposal.fundraisingRole)}
        </table>
      </div>
    `

    const sent = await sendEmail({
      to: PROPOSAL_TO,
      subject,
      html,
      replyTo: proposal.email,
    })

    if (!sent) {
      return NextResponse.json(
        { error: 'We could not send your proposal. Please email events@laalbutton.com directly.' },
        { status: 502 },
      )
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('[creator-projects/proposal]', error)
    return NextResponse.json({ error: 'We could not send your proposal.' }, { status: 500 })
  }
}
