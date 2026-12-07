/**
 * Shared Eventbrite helpers (safe for client + server).
 * Fetching lives in lib/server/eventbriteImport.ts.
 */

export type EventbriteImportedTicket = {
  name: string
  priceCents: number
  quantity: number
  remaining: number | null
}

export type EventbriteImportDraft = {
  eventbriteId: string
  eventbriteUrl: string
  title: string
  description: string
  startIso: string
  endIso: string | null
  venueName: string | null
  venueAddress: string | null
  locationText: string | null
  posterUrl: string | null
  isFree: boolean
  tickets: EventbriteImportedTicket[]
  source: 'api' | 'public_page'
}

export type EventbriteExistingEvent = {
  id: string
  title: string
  date: string
}

/** Pull the numeric Eventbrite event id from a listing URL or a raw id. */
export function parseEventbriteEventId(input: string): string | null {
  const raw = input.trim()
  if (!raw) return null
  if (/^\d{8,}$/.test(raw)) return raw

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }

  const host = url.hostname.replace(/^www\./, '').toLowerCase()
  if (!host.startsWith('eventbrite.')) return null

  const fromQuery = url.searchParams.get('eid') || url.searchParams.get('event_id')
  if (fromQuery && /^\d{8,}$/.test(fromQuery)) return fromQuery

  const path = url.pathname
  const slugMatch = path.match(/\/e\/(?:[a-z0-9-]+-)?(\d{8,})\/?/i)
  if (slugMatch?.[1]) return slugMatch[1]

  const eventsMatch = path.match(/\/events\/(\d{8,})\/?/i)
  if (eventsMatch?.[1]) return eventsMatch[1]

  return null
}

export function isEventbriteUrl(input: string): boolean {
  return parseEventbriteEventId(input) !== null
}
