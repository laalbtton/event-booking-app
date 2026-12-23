import { describe, expect, it } from 'vitest'
import { buildSpokenWordWelcomeEmail, buildSpokenWordWelcomeSms, spokenWordFirstName } from '@/lib/spokenWord'

const PAGE_URL = 'https://app.laalbutton.com/laalbutton/spoken-word'
const AUDIENCE = 'https://chat.whatsapp.com/audience123'
const PERFORMER = 'https://chat.whatsapp.com/performer456'

describe('spokenWordFirstName', () => {
  it('uses the first word of the name, or a friendly fallback', () => {
    expect(spokenWordFirstName('  Amrita  Kaur ')).toBe('Amrita')
    expect(spokenWordFirstName('   ')).toBe('there')
  })
})

describe('buildSpokenWordWelcomeSms', () => {
  it('includes both WhatsApp groups when both exist', () => {
    const text = buildSpokenWordWelcomeSms({
      name: 'Amrita Kaur',
      links: { audience: AUDIENCE, performer: PERFORMER },
      pageUrl: PAGE_URL,
    })

    expect(text).toContain('Hi Amrita!')
    expect(text).toContain(`Audience: ${AUDIENCE}`)
    expect(text).toContain(`Performers: ${PERFORMER}`)
    expect(text).not.toContain(PAGE_URL)
  })

  it('leaves out a group that has no link yet', () => {
    const text = buildSpokenWordWelcomeSms({
      name: 'Amrita',
      links: { audience: AUDIENCE, performer: null },
      pageUrl: PAGE_URL,
    })

    expect(text).toContain(`Audience: ${AUDIENCE}`)
    expect(text).not.toContain('Performers')
  })

  it('points to the event page while no group link exists', () => {
    const text = buildSpokenWordWelcomeSms({
      name: 'Amrita',
      links: { audience: null, performer: null },
      pageUrl: PAGE_URL,
    })

    expect(text).toContain(PAGE_URL)
    expect(text).not.toContain('WhatsApp')
  })

  it('leaves the opt-out line to the Pabbly flow, which adds it to every text', () => {
    const text = buildSpokenWordWelcomeSms({
      name: 'Amrita',
      links: { audience: AUDIENCE, performer: PERFORMER },
      pageUrl: PAGE_URL,
    })

    expect(text).not.toMatch(/STOP/i)
  })
})

describe('buildSpokenWordWelcomeEmail', () => {
  it('links both WhatsApp groups and the three Instagram pages', () => {
    const { subject, html } = buildSpokenWordWelcomeEmail({
      name: 'Amrita Kaur',
      links: { audience: AUDIENCE, performer: PERFORMER },
      pageUrl: PAGE_URL,
    })

    expect(subject).toContain('Spoken Word')
    expect(html).toContain('Hi Amrita,')
    expect(html).toContain(`href="${AUDIENCE}"`)
    expect(html).toContain(`href="${PERFORMER}"`)
    expect(html).toContain('https://www.instagram.com/sukoonghar.ca')
    expect(html).toContain('https://www.instagram.com/laalbutton')
    expect(html).toContain('https://www.instagram.com/raasbaag')
  })

  it('shows only the group that exists', () => {
    const { html } = buildSpokenWordWelcomeEmail({
      name: 'Amrita',
      links: { audience: null, performer: PERFORMER },
      pageUrl: PAGE_URL,
    })

    expect(html).toContain('Join the performers WhatsApp group')
    expect(html).not.toContain('Join the audience WhatsApp group')
  })

  it('falls back to the event page while no group link exists', () => {
    const { html } = buildSpokenWordWelcomeEmail({
      name: 'Amrita',
      links: { audience: null, performer: null },
      pageUrl: PAGE_URL,
    })

    expect(html).toContain('View the event page')
    expect(html).not.toContain('WhatsApp')
  })

  it('escapes the name so it cannot inject markup', () => {
    const { html } = buildSpokenWordWelcomeEmail({
      name: '<script>alert(1)</script>',
      links: { audience: null, performer: null },
      pageUrl: PAGE_URL,
    })

    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})
