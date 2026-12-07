import { parseEventbriteEventId, type EventbriteImportDraft, type EventbriteImportedTicket } from '@/lib/eventbrite'

const EVENTBRITE_API_BASE = 'https://www.eventbriteapi.com/v3'

type EBMoney = {
  value?: number
  major_value?: string
  currency?: string
}

type EBTicketClass = {
  name?: string | null
  free?: boolean
  hidden?: boolean
  donation?: boolean
  cost?: EBMoney | null
  quantity_total?: number | null
  quantity_sold?: number | null
}

type EBVenue = {
  name?: string | null
  address?: {
    localized_address_display?: string
    address_1?: string
    city?: string
    region?: string
    postal_code?: string
    country?: string
  } | null
}

type EBEvent = {
  id: string
  name?: { text?: string | null; html?: string | null }
  description?: { text?: string | null; html?: string | null } | null
  summary?: string | null
  start?: { utc?: string; local?: string }
  end?: { utc?: string; local?: string }
  url?: string
  logo?: { url?: string; original?: { url?: string } } | null
  is_free?: boolean
  venue?: EBVenue | null
  ticket_classes?: EBTicketClass[] | null
}

function stripHtml(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/p\s*>/gi, '\n\n')
    .replace(/<\s*\/div\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function moneyToCents(cost: EBMoney | null | undefined, isFree?: boolean): number {
  if (isFree) return 0
  if (cost?.major_value != null && cost.major_value !== '') {
    const parsed = Number.parseFloat(cost.major_value)
    if (Number.isFinite(parsed)) return Math.max(0, Math.round(parsed * 100))
  }
  if (typeof cost?.value === 'number' && Number.isFinite(cost.value)) {
    return Math.max(0, Math.round(cost.value))
  }
  return 0
}

function ticketQuantity(tc: EBTicketClass): { quantity: number; remaining: number | null } {
  const total = typeof tc.quantity_total === 'number' && tc.quantity_total > 0 ? tc.quantity_total : null
  const sold = typeof tc.quantity_sold === 'number' && tc.quantity_sold >= 0 ? tc.quantity_sold : 0
  if (total == null) return { quantity: 50, remaining: null }
  const remaining = Math.max(0, total - sold)
  return { quantity: remaining > 0 ? remaining : total, remaining }
}

function mapTicketClasses(classes: EBTicketClass[] | null | undefined): EventbriteImportedTicket[] {
  const visible = (classes || []).filter((tc) => !tc.hidden && !tc.donation)
  const source = visible.length > 0 ? visible : (classes || []).filter((tc) => !tc.donation)
  return source.map((tc) => {
    const qty = ticketQuantity(tc)
    return {
      name: (tc.name || 'General Admission').trim() || 'General Admission',
      priceCents: moneyToCents(tc.cost, tc.free),
      quantity: qty.quantity,
      remaining: qty.remaining,
    }
  })
}

function venueAddressText(venue: EBVenue | null | undefined): string | null {
  if (!venue) return null
  const display = venue.address?.localized_address_display?.trim()
  if (display) return display
  const parts = [
    venue.address?.address_1,
    venue.address?.city,
    venue.address?.region,
    venue.address?.postal_code,
  ].filter((part): part is string => Boolean(part && part.trim()))
  return parts.length > 0 ? parts.join(', ') : null
}

function locationText(venue: EBVenue | null | undefined): string | null {
  if (!venue) return null
  const parts = [venue.name, venue.address?.city, venue.address?.region].filter(
    (part): part is string => Boolean(part && part.trim())
  )
  return parts.length > 0 ? parts.join(', ') : null
}

function defaultTickets(isFree: boolean): EventbriteImportedTicket[] {
  return [
    {
      name: 'General Admission',
      priceCents: isFree ? 0 : 0,
      quantity: 50,
      remaining: null,
    },
  ]
}

function toDraftFromApi(event: EBEvent, tickets: EventbriteImportedTicket[]): EventbriteImportDraft {
  const title = event.name?.text?.trim() || stripHtml(event.name?.html || '') || 'Untitled event'
  const description =
    event.description?.text?.trim() ||
    stripHtml(event.description?.html || '') ||
    event.summary?.trim() ||
    ''
  const startIso = event.start?.utc || event.start?.local
  if (!startIso) {
    throw new Error('Eventbrite listing is missing a start time')
  }
  const endIso = event.end?.utc || event.end?.local || null
  const isFree = Boolean(event.is_free) || tickets.every((t) => t.priceCents === 0)
  const posterUrl = event.logo?.original?.url || event.logo?.url || null

  return {
    eventbriteId: String(event.id),
    eventbriteUrl: event.url || `https://www.eventbrite.com/e/${event.id}`,
    title,
    description,
    startIso,
    endIso,
    venueName: event.venue?.name?.trim() || null,
    venueAddress: venueAddressText(event.venue),
    locationText: locationText(event.venue),
    posterUrl,
    isFree,
    tickets: tickets.length > 0 ? tickets : defaultTickets(isFree),
    source: 'api',
  }
}

async function fetchJson(url: string, headers: HeadersInit): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetch(url, {
    headers,
    cache: 'no-store',
  })
  const data = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, data }
}

async function fetchFromApi(eventId: string, apiKey: string): Promise<EventbriteImportDraft | null> {
  const headers = { Authorization: `Bearer ${apiKey}` }
  const eventUrl = `${EVENTBRITE_API_BASE}/events/${eventId}/?expand=venue,ticket_classes`
  const eventRes = await fetchJson(eventUrl, headers)

  if (!eventRes.ok || !eventRes.data || typeof eventRes.data !== 'object') {
    return null
  }

  const event = eventRes.data as EBEvent
  let tickets = mapTicketClasses(event.ticket_classes)

  if (tickets.length === 0) {
    const ticketRes = await fetchJson(
      `${EVENTBRITE_API_BASE}/events/${eventId}/ticket_classes/`,
      headers
    )
    if (ticketRes.ok && ticketRes.data && typeof ticketRes.data === 'object') {
      const payload = ticketRes.data as { ticket_classes?: EBTicketClass[] }
      tickets = mapTicketClasses(payload.ticket_classes)
    }
  }

  return toDraftFromApi(event, tickets)
}

type JsonLdOffer = {
  '@type'?: string
  price?: string | number
  lowPrice?: string | number
  highPrice?: string | number
  priceCurrency?: string
  availability?: string
}

type JsonLdPlace = {
  name?: string
  address?: string | {
    streetAddress?: string
    addressLocality?: string
    addressRegion?: string
    postalCode?: string
    addressCountry?: string
  }
}

type JsonLdEvent = {
  '@type'?: string | string[]
  name?: string
  description?: string
  url?: string
  startDate?: string
  endDate?: string
  image?: string | string[]
  location?: JsonLdPlace | JsonLdPlace[]
  offers?: JsonLdOffer | JsonLdOffer[]
}

function isEventType(value: unknown): value is JsonLdEvent {
  if (!value || typeof value !== 'object') return false
  const type = (value as JsonLdEvent)['@type']
  if (type === 'Event') return true
  return Array.isArray(type) && type.includes('Event')
}

function flattenJsonLd(node: unknown): unknown[] {
  if (Array.isArray(node)) return node.flatMap(flattenJsonLd)
  if (node && typeof node === 'object' && Array.isArray((node as { '@graph'?: unknown[] })['@graph'])) {
    return (node as { '@graph': unknown[] })['@graph'].flatMap(flattenJsonLd)
  }
  return [node]
}

function parseJsonLdEvents(html: string): JsonLdEvent[] {
  const matches = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
  const events: JsonLdEvent[] = []
  for (const match of matches) {
    const raw = match[1]?.trim()
    if (!raw) continue
    try {
      const parsed = JSON.parse(raw) as unknown
      for (const node of flattenJsonLd(parsed)) {
        if (isEventType(node)) events.push(node)
      }
    } catch {
      // Ignore malformed JSON-LD blocks.
    }
  }
  return events
}

function parseMoneyToCents(value: string | number | undefined): number | null {
  if (value == null || value === '') return null
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value))
  if (!Number.isFinite(parsed)) return null
  return Math.max(0, Math.round(parsed * 100))
}

function offerPriceCents(offers: JsonLdOffer | JsonLdOffer[] | undefined): number | null {
  const list = Array.isArray(offers) ? offers : offers ? [offers] : []
  const priced = list
    .map((offer) => parseMoneyToCents(offer.lowPrice) ?? parseMoneyToCents(offer.price) ?? parseMoneyToCents(offer.highPrice))
    .filter((value): value is number => value != null)
  if (priced.length === 0) return null
  return Math.min(...priced)
}

function placeAddress(location: JsonLdPlace | undefined): string | null {
  if (!location) return null
  if (typeof location.address === 'string' && location.address.trim()) return location.address.trim()
  if (location.address && typeof location.address === 'object') {
    const parts = [
      location.address.streetAddress,
      location.address.addressLocality,
      location.address.addressRegion,
      location.address.postalCode,
    ].filter((part): part is string => Boolean(part && part.trim()))
    if (parts.length > 0) return parts.join(', ')
  }
  return null
}

async function fetchFromPublicPage(url: string, eventId: string): Promise<EventbriteImportDraft | null> {
  const res = await fetch(url, {
    cache: 'no-store',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (compatible; LaalButtonImporter/1.0; +https://www.laalbutton.com)',
      Accept: 'text/html,application/xhtml+xml',
    },
  })
  if (!res.ok) return null
  const html = await res.text()
  const events = parseJsonLdEvents(html)
  const event = events[0]
  if (!event?.name || !event.startDate) return null

  const location = Array.isArray(event.location) ? event.location[0] : event.location
  const image = Array.isArray(event.image) ? event.image[0] : event.image
  const priceCents = offerPriceCents(event.offers)
  const isFree = priceCents === 0

  return {
    eventbriteId: eventId,
    eventbriteUrl: event.url || url,
    title: stripHtml(event.name).slice(0, 200) || 'Untitled event',
    description: stripHtml(event.description || '').slice(0, 8000),
    startIso: new Date(event.startDate).toISOString(),
    endIso: event.endDate ? new Date(event.endDate).toISOString() : null,
    venueName: location?.name?.trim() || null,
    venueAddress: placeAddress(location),
    locationText: [location?.name, placeAddress(location)].filter(Boolean).join(' · ') || null,
    posterUrl: typeof image === 'string' && image.trim() ? image.trim() : null,
    isFree,
    tickets: [
      {
        name: 'General Admission',
        priceCents: priceCents ?? 0,
        quantity: 50,
        remaining: null,
      },
    ],
    source: 'public_page',
  }
}

export async function importEventbriteListing(inputUrl: string): Promise<EventbriteImportDraft> {
  const eventId = parseEventbriteEventId(inputUrl)
  if (!eventId) {
    throw new Error('That does not look like an Eventbrite event link')
  }

  const canonicalUrl = inputUrl.trim()
  const apiKey = process.env.EVENTBRITE_API_KEY

  if (apiKey) {
    try {
      const fromApi = await fetchFromApi(eventId, apiKey)
      if (fromApi) return fromApi
    } catch (error) {
      console.warn('Eventbrite API import failed, trying public page', error)
    }
  }

  const pageUrl = canonicalUrl.startsWith('http')
    ? canonicalUrl
    : `https://www.eventbrite.com/e/${eventId}`

  const fromPage = await fetchFromPublicPage(pageUrl, eventId)
  if (fromPage) return fromPage

  throw new Error(
    'Could not load that Eventbrite listing. Check the link is public, or try again in a minute.'
  )
}
