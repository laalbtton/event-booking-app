/**
 * Ticket types ("tiers") for an event.
 *
 * An event can sell several ticket types (General Admission, VIP, Early Bird…).
 * Each one has its own price and quantity, and optionally a description, a
 * selling window, a per-order limit and a pause switch.
 *
 * Everything here is pure so the organiser form, the buyer page and the server
 * checkout all apply exactly the same rules. The optional columns come from
 * sql/ticket_tiers_migration.sql; rows without them behave as a plain,
 * always-on-sale ticket, which is how tickets worked before tiers existed.
 */

export const MAX_TICKETS_PER_ORDER = 10
export const MAX_TICKET_TIERS = 8
export const DEFAULT_TICKET_NAME = 'General Admission'
export const TICKET_TIERS_MIGRATION_FILE = 'sql/ticket_tiers_migration.sql'

export type TicketTier = {
  id: string
  event_id: string | null
  name: string
  price_cents: number
  quantity: number
  sold: number
  description: string | null
  sort_order: number
  is_active: boolean
  sales_start_at: string | null
  sales_end_at: string | null
  max_per_order: number | null
  created_at: string | null
}

export type TicketTierStatus = 'on_sale' | 'sold_out' | 'paused' | 'scheduled' | 'ended'

/** The single-ticket shape older code reads: one name, one price, one quantity. */
export type SingleTicketView = {
  name: string
  price_cents: number
  quantity: number
  sold: number
}

type RawTicketRow = Record<string, unknown>

function toInt(value: unknown, fallback = 0): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback
}

function toIsoOrNull(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  return Number.isNaN(new Date(value).getTime()) ? null : value
}

/** Reads a database row, tolerating databases that do not have the tier columns yet. */
export function normalizeTicketTier(row: RawTicketRow): TicketTier {
  const maxPerOrder = toInt(row.max_per_order, 0)
  return {
    id: String(row.id || ''),
    event_id: row.event_id ? String(row.event_id) : null,
    name: String(row.name || '').trim() || DEFAULT_TICKET_NAME,
    price_cents: Math.max(0, toInt(row.price_cents)),
    quantity: Math.max(0, toInt(row.quantity)),
    sold: Math.max(0, toInt(row.sold)),
    description: typeof row.description === 'string' && row.description.trim() ? row.description.trim() : null,
    sort_order: toInt(row.sort_order),
    // A missing column means the tier predates pausing, so it is on sale.
    is_active: row.is_active === undefined || row.is_active === null ? true : Boolean(row.is_active),
    sales_start_at: toIsoOrNull(row.sales_start_at),
    sales_end_at: toIsoOrNull(row.sales_end_at),
    max_per_order: maxPerOrder > 0 ? maxPerOrder : null,
    created_at: typeof row.created_at === 'string' ? row.created_at : null,
  }
}

export function sortTicketTiers(tiers: TicketTier[]): TicketTier[] {
  return [...tiers].sort((a, b) => {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
    const aCreated = a.created_at ? new Date(a.created_at).getTime() : 0
    const bCreated = b.created_at ? new Date(b.created_at).getTime() : 0
    if (aCreated !== bCreated) return aCreated - bCreated
    return a.id.localeCompare(b.id)
  })
}

export function normalizeTicketTiers(rows: RawTicketRow[] | null | undefined): TicketTier[] {
  return sortTicketTiers((rows || []).map(normalizeTicketTier))
}

export function groupTicketTiersByEvent(rows: RawTicketRow[] | null | undefined): Record<string, TicketTier[]> {
  const grouped: Record<string, TicketTier[]> = {}
  for (const tier of (rows || []).map(normalizeTicketTier)) {
    if (!tier.event_id) continue
    ;(grouped[tier.event_id] ||= []).push(tier)
  }
  for (const eventId of Object.keys(grouped)) grouped[eventId] = sortTicketTiers(grouped[eventId])
  return grouped
}

export function ticketTierRemaining(tier: Pick<TicketTier, 'quantity' | 'sold'>): number {
  return Math.max(0, tier.quantity - tier.sold)
}

export function getTicketTierStatus(tier: TicketTier, now: Date = new Date()): TicketTierStatus {
  if (!tier.is_active) return 'paused'
  if (tier.sales_end_at && new Date(tier.sales_end_at).getTime() <= now.getTime()) return 'ended'
  if (ticketTierRemaining(tier) <= 0) return 'sold_out'
  if (tier.sales_start_at && new Date(tier.sales_start_at).getTime() > now.getTime()) return 'scheduled'
  return 'on_sale'
}

export function ticketTierStatusLabel(status: TicketTierStatus): string {
  switch (status) {
    case 'on_sale':
      return 'On sale'
    case 'sold_out':
      return 'Sold out'
    case 'paused':
      return 'Paused'
    case 'scheduled':
      return 'Not on sale yet'
    case 'ended':
      return 'Sales ended'
  }
}

/** Why a buyer cannot buy this ticket type right now, or null when they can. */
export function ticketTierUnavailableReason(tier: TicketTier, now: Date = new Date()): string | null {
  switch (getTicketTierStatus(tier, now)) {
    case 'on_sale':
      return null
    case 'sold_out':
      return `${tier.name} tickets are sold out`
    case 'paused':
      return `${tier.name} tickets are not on sale right now`
    case 'scheduled':
      return `${tier.name} tickets are not on sale yet`
    case 'ended':
      return `Sales have ended for ${tier.name} tickets`
  }
}

/** Most tickets one order may contain for this tier right now. */
export function ticketTierOrderLimit(tier: TicketTier): number {
  const perOrder = tier.max_per_order && tier.max_per_order > 0 ? tier.max_per_order : MAX_TICKETS_PER_ORDER
  return Math.max(0, Math.min(perOrder, MAX_TICKETS_PER_ORDER, ticketTierRemaining(tier)))
}

/** Ticket types a buyer should see: everything except paused ones and ones whose sales have ended. */
export function visibleTicketTiers(tiers: TicketTier[], now: Date = new Date()): TicketTier[] {
  return tiers.filter((tier) => {
    const status = getTicketTierStatus(tier, now)
    return status !== 'paused' && status !== 'ended'
  })
}

/** First ticket type a buyer can purchase right now, used as the default selection. */
export function defaultTicketTier(tiers: TicketTier[], now: Date = new Date()): TicketTier | null {
  const visible = visibleTicketTiers(tiers, now)
  return visible.find((tier) => getTicketTierStatus(tier, now) === 'on_sale') || visible[0] || tiers[0] || null
}

/**
 * Collapses an event's ticket types into the single-ticket shape older code reads.
 *
 * - With one ticket type this is exactly that ticket, so existing events are unchanged.
 * - `price_cents` is 0 only when every ticket type is free; otherwise it is the
 *   cheapest paid price. That keeps "this is a free event" checks honest when an
 *   event mixes free and paid tickets.
 * - `quantity - sold` is what buyers can still get (paused / ended types excluded).
 */
export function singleTicketView(tiers: TicketTier[], now: Date = new Date()): SingleTicketView | null {
  if (tiers.length === 0) return null
  if (tiers.length === 1) {
    const only = tiers[0]
    const status = getTicketTierStatus(only, now)
    const remaining = status === 'paused' || status === 'ended' ? 0 : ticketTierRemaining(only)
    return { name: only.name, price_cents: only.price_cents, quantity: only.sold + remaining, sold: only.sold }
  }

  const visible = visibleTicketTiers(tiers, now)
  const priced = visible.length > 0 ? visible : tiers
  const paidPrices = priced.map((tier) => tier.price_cents).filter((price) => price > 0)
  const sold = tiers.reduce((sum, tier) => sum + tier.sold, 0)
  const remaining = visible.reduce((sum, tier) => sum + ticketTierRemaining(tier), 0)

  return {
    name: priced[0]?.name || DEFAULT_TICKET_NAME,
    price_cents: paidPrices.length > 0 ? Math.min(...paidPrices) : 0,
    quantity: sold + remaining,
    sold,
  }
}

export function formatTicketPrice(priceCents: number): string {
  return priceCents <= 0 ? 'Free' : `$${(priceCents / 100).toFixed(2)}`
}

/** "Free", "$20.00", or "From $10.00" when ticket types have different prices. */
export function ticketPriceRangeLabel(tiers: TicketTier[], now: Date = new Date()): string | null {
  if (tiers.length === 0) return null
  const visible = visibleTicketTiers(tiers, now)
  const priced = visible.length > 0 ? visible : tiers
  const prices = priced.map((tier) => tier.price_cents)
  const lowest = Math.min(...prices)
  const highest = Math.max(...prices)
  if (lowest === highest) return formatTicketPrice(lowest)
  return lowest <= 0 ? `Free – ${formatTicketPrice(highest)}` : `From ${formatTicketPrice(lowest)}`
}

/** Total seats the organiser has put on sale across every ticket type. */
export function totalTicketCapacity(tiers: Array<Pick<TicketTier, 'quantity'>>): number {
  return tiers.reduce((sum, tier) => sum + Math.max(0, tier.quantity), 0)
}

// ─── Organiser form ──────────────────────────────────────────────────────────

/** A ticket type as it is typed into the event form (everything is a string until saved). */
export type TicketTierDraft = {
  /** Stable key for React; not stored. */
  key: string
  /** Present when editing a ticket type that already exists. */
  id?: string
  name: string
  /** Dollars, e.g. "20" or "12.50". "0" means free. */
  price: string
  quantity: string
  description: string
  /** Blank = platform default. */
  maxPerOrder: string
  /** datetime-local value, blank = on sale now. */
  salesStart: string
  /** datetime-local value, blank = on sale until the event. */
  salesEnd: string
  paused: boolean
  /** Tickets already sold for this type (read-only in the form). */
  sold: number
}

/** A validated ticket type, ready to write to the database. */
export type TicketTierInput = {
  id?: string
  name: string
  price_cents: number
  quantity: number
  description: string | null
  sort_order: number
  is_active: boolean
  sales_start_at: string | null
  sales_end_at: string | null
  max_per_order: number | null
}

let draftKeyCounter = 0
function nextDraftKey(): string {
  draftKeyCounter += 1
  return `tier-${Date.now().toString(36)}-${draftKeyCounter}`
}

export function newTicketTierDraft(overrides: Partial<TicketTierDraft> = {}): TicketTierDraft {
  return {
    key: nextDraftKey(),
    name: DEFAULT_TICKET_NAME,
    price: '',
    quantity: '',
    description: '',
    maxPerOrder: '',
    salesStart: '',
    salesEnd: '',
    paused: false,
    sold: 0,
    ...overrides,
  }
}

/** ISO timestamp → value for an <input type="datetime-local"> in the viewer's time zone. */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

/** Value from an <input type="datetime-local"> → ISO timestamp, or null when blank / invalid. */
export function localInputToIso(value: string | null | undefined): string | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function ticketTierToDraft(tier: TicketTier): TicketTierDraft {
  return {
    key: tier.id || nextDraftKey(),
    id: tier.id || undefined,
    name: tier.name,
    price: (tier.price_cents / 100).toFixed(2),
    quantity: String(tier.quantity),
    description: tier.description || '',
    maxPerOrder: tier.max_per_order ? String(tier.max_per_order) : '',
    salesStart: isoToLocalInput(tier.sales_start_at),
    salesEnd: isoToLocalInput(tier.sales_end_at),
    paused: !tier.is_active,
    sold: tier.sold,
  }
}

/** Copies ticket types onto a new event: same setup, nothing sold, no dates carried over. */
export function duplicateTicketTierDrafts(tiers: TicketTier[]): TicketTierDraft[] {
  return tiers.map((tier) => ({
    ...ticketTierToDraft(tier),
    key: nextDraftKey(),
    id: undefined,
    sold: 0,
    salesStart: '',
    salesEnd: '',
  }))
}

/** True when a draft uses a setting that only exists after the ticket tiers migration. */
export function ticketTierInputUsesExtras(input: TicketTierInput): boolean {
  return (
    !!input.description ||
    !input.is_active ||
    !!input.sales_start_at ||
    !!input.sales_end_at ||
    input.max_per_order !== null ||
    input.sort_order > 0
  )
}

export type TicketTierValidation =
  | { ok: true; tiers: TicketTierInput[] }
  | { ok: false; error: string }

/**
 * Checks the ticket types typed into the event form.
 * `forceFree` is used when the event charges redeemable credits instead of money.
 */
export function validateTicketTierDrafts(
  drafts: TicketTierDraft[],
  options: { forceFree?: boolean; eventStartIso?: string | null } = {},
): TicketTierValidation {
  if (drafts.length === 0) {
    return { ok: false, error: 'Add at least one ticket type, or switch tickets off.' }
  }
  if (drafts.length > MAX_TICKET_TIERS) {
    return { ok: false, error: `You can add up to ${MAX_TICKET_TIERS} ticket types.` }
  }

  const seenNames = new Set<string>()
  const tiers: TicketTierInput[] = []

  for (let index = 0; index < drafts.length; index += 1) {
    const draft = drafts[index]
    const name = draft.name.trim().replace(/\s+/g, ' ') || DEFAULT_TICKET_NAME
    const label = drafts.length > 1 ? `"${name}"` : 'The ticket'

    const nameKey = name.toLowerCase()
    if (seenNames.has(nameKey)) {
      return { ok: false, error: `Two ticket types are both called "${name}". Give each one a different name.` }
    }
    seenNames.add(nameKey)

    let priceCents = 0
    if (!options.forceFree) {
      const price = draft.price.trim() === '' ? NaN : Number(draft.price)
      if (!Number.isFinite(price) || price < 0) {
        return { ok: false, error: `${label} needs a price. Enter 0 for a free ticket.` }
      }
      priceCents = Math.round(price * 100)
      // Card payments under $0.50 are rejected by the payment processor.
      if (priceCents > 0 && priceCents < 50) {
        return { ok: false, error: `${label} must be free or cost at least $0.50.` }
      }
    }

    const quantity = draft.quantity.trim() === '' ? NaN : Number(draft.quantity)
    if (!Number.isInteger(quantity) || quantity < 1) {
      return { ok: false, error: `${label} needs a quantity of at least 1.` }
    }
    if (quantity < draft.sold) {
      return {
        ok: false,
        error: `${label} already has ${draft.sold} sold, so the quantity cannot go below ${draft.sold}.`,
      }
    }

    let maxPerOrder: number | null = null
    if (draft.maxPerOrder.trim() !== '') {
      const parsed = Number(draft.maxPerOrder)
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_TICKETS_PER_ORDER) {
        return { ok: false, error: `${label}: the per-order limit must be between 1 and ${MAX_TICKETS_PER_ORDER}.` }
      }
      maxPerOrder = parsed
    }

    const salesStart = localInputToIso(draft.salesStart)
    const salesEnd = localInputToIso(draft.salesEnd)
    if (draft.salesStart && !salesStart) return { ok: false, error: `${label}: the sales start time is not valid.` }
    if (draft.salesEnd && !salesEnd) return { ok: false, error: `${label}: the sales end time is not valid.` }
    if (salesStart && salesEnd && new Date(salesEnd).getTime() <= new Date(salesStart).getTime()) {
      return { ok: false, error: `${label}: sales must end after they start.` }
    }
    if (salesStart && options.eventStartIso && new Date(salesStart).getTime() >= new Date(options.eventStartIso).getTime()) {
      return { ok: false, error: `${label}: sales must start before the event does.` }
    }

    tiers.push({
      id: draft.id,
      name,
      price_cents: priceCents,
      quantity,
      description: draft.description.trim() || null,
      sort_order: index,
      is_active: !draft.paused,
      sales_start_at: salesStart,
      sales_end_at: salesEnd,
      max_per_order: maxPerOrder,
    })
  }

  return { ok: true, tiers }
}

// ─── Buyer checkout ──────────────────────────────────────────────────────────

export type TicketTierSelection =
  | { ok: true; tier: TicketTier }
  | { ok: false; error: string; status: number }

/**
 * Picks the ticket type for a checkout request and confirms it can be bought.
 * `ticketId` is optional so buyers on an older copy of the page (which never
 * sent one) still check out against the event's only / first available type.
 */
export function selectTicketTierForCheckout(
  tiers: TicketTier[],
  ticketId: string | null | undefined,
  quantity: number,
  now: Date = new Date(),
): TicketTierSelection {
  if (tiers.length === 0) {
    return { ok: false, error: 'Ticket information not found for this event', status: 404 }
  }

  let tier: TicketTier | null
  if (ticketId) {
    tier = tiers.find((candidate) => candidate.id === ticketId) || null
    if (!tier) return { ok: false, error: 'That ticket type is no longer available', status: 404 }
  } else {
    tier = defaultTicketTier(tiers, now)
    if (!tier) return { ok: false, error: 'Ticket information not found for this event', status: 404 }
  }

  const unavailable = ticketTierUnavailableReason(tier, now)
  if (unavailable) {
    // Keep the wording older clients already show for the single-ticket case.
    const error = tiers.length === 1 && getTicketTierStatus(tier, now) === 'sold_out' ? 'Tickets are sold out' : unavailable
    return { ok: false, error, status: 400 }
  }

  const remaining = ticketTierRemaining(tier)
  if (quantity > remaining) {
    return { ok: false, error: `Only ${remaining} ticket${remaining !== 1 ? 's' : ''} remaining`, status: 400 }
  }

  const perOrder = tier.max_per_order && tier.max_per_order > 0 ? Math.min(tier.max_per_order, MAX_TICKETS_PER_ORDER) : MAX_TICKETS_PER_ORDER
  if (quantity > perOrder) {
    return { ok: false, error: `You can buy up to ${perOrder} ${tier.name} ticket${perOrder !== 1 ? 's' : ''} per order`, status: 400 }
  }

  return { ok: true, tier }
}
