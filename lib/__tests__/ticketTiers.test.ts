import { describe, expect, it } from 'vitest'
import {
  MAX_TICKETS_PER_ORDER,
  MAX_TICKET_TIERS,
  defaultTicketTier,
  duplicateTicketTierDrafts,
  getTicketTierStatus,
  groupTicketTiersByEvent,
  newTicketTierDraft,
  normalizeTicketTier,
  normalizeTicketTiers,
  selectTicketTierForCheckout,
  singleTicketView,
  ticketPriceRangeLabel,
  ticketTierOrderLimit,
  ticketTierToDraft,
  totalTicketCapacity,
  validateTicketTierDrafts,
  visibleTicketTiers,
} from '@/lib/ticketTiers'
import { isMissingTicketColumnError, isSingleTicketLimitError } from '@/lib/ticketTiersStore'
import { isFreeBookedShowRsvp, isFreeTicketTier } from '@/lib/freeEventRsvp'

const NOW = new Date('2026-12-16T18:00:00.000Z')
const HOUR = 60 * 60 * 1000

function tier(overrides: Record<string, unknown> = {}) {
  return normalizeTicketTier({
    id: 'tier-1',
    event_id: 'event-1',
    name: 'General Admission',
    price_cents: 2000,
    quantity: 50,
    sold: 0,
    created_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  })
}

describe('reading ticket types', () => {
  it('treats a row from before the migration as a plain ticket that is on sale', () => {
    const legacy = normalizeTicketTier({ id: 'a', event_id: 'e', name: 'General Admission', price_cents: 1500, quantity: 30, sold: 4 })
    expect(legacy.is_active).toBe(true)
    expect(legacy.description).toBeNull()
    expect(legacy.max_per_order).toBeNull()
    expect(legacy.sales_start_at).toBeNull()
    expect(getTicketTierStatus(legacy, NOW)).toBe('on_sale')
  })

  it('orders ticket types by sort order, then by when they were added', () => {
    const tiers = normalizeTicketTiers([
      { id: 'c', name: 'C', price_cents: 0, quantity: 1, sold: 0, sort_order: 1, created_at: '2026-01-01T00:00:00Z' },
      { id: 'b', name: 'B', price_cents: 0, quantity: 1, sold: 0, sort_order: 0, created_at: '2026-01-02T00:00:00Z' },
      { id: 'a', name: 'A', price_cents: 0, quantity: 1, sold: 0, sort_order: 0, created_at: '2026-01-01T00:00:00Z' },
    ])
    expect(tiers.map((t) => t.id)).toEqual(['a', 'b', 'c'])
  })

  it('groups every ticket type under its event', () => {
    const grouped = groupTicketTiersByEvent([
      { id: 'a', event_id: 'e1', name: 'GA', price_cents: 1000, quantity: 10, sold: 0 },
      { id: 'b', event_id: 'e1', name: 'VIP', price_cents: 3000, quantity: 5, sold: 0 },
      { id: 'c', event_id: 'e2', name: 'GA', price_cents: 0, quantity: 20, sold: 0 },
    ])
    expect(grouped.e1).toHaveLength(2)
    expect(grouped.e2).toHaveLength(1)
  })
})

describe('ticket type status', () => {
  it('reports each state a buyer can run into', () => {
    expect(getTicketTierStatus(tier(), NOW)).toBe('on_sale')
    expect(getTicketTierStatus(tier({ sold: 50 }), NOW)).toBe('sold_out')
    expect(getTicketTierStatus(tier({ is_active: false }), NOW)).toBe('paused')
    expect(getTicketTierStatus(tier({ sales_start_at: new Date(NOW.getTime() + HOUR).toISOString() }), NOW)).toBe('scheduled')
    expect(getTicketTierStatus(tier({ sales_end_at: new Date(NOW.getTime() - HOUR).toISOString() }), NOW)).toBe('ended')
  })

  it('hides paused and ended ticket types from buyers but keeps upcoming and sold-out ones', () => {
    const tiers = [
      tier({ id: 'on' }),
      tier({ id: 'paused', is_active: false }),
      tier({ id: 'ended', sales_end_at: new Date(NOW.getTime() - HOUR).toISOString() }),
      tier({ id: 'soon', sales_start_at: new Date(NOW.getTime() + HOUR).toISOString() }),
      tier({ id: 'gone', sold: 50 }),
    ]
    expect(visibleTicketTiers(tiers, NOW).map((t) => t.id)).toEqual(['on', 'soon', 'gone'])
  })

  it('defaults the buyer to a ticket type they can actually buy', () => {
    const tiers = [tier({ id: 'gone', sold: 50 }), tier({ id: 'vip', price_cents: 5000 })]
    expect(defaultTicketTier(tiers, NOW)?.id).toBe('vip')
  })

  it('caps an order by the per-order limit, the platform limit and what is left', () => {
    expect(ticketTierOrderLimit(tier())).toBe(MAX_TICKETS_PER_ORDER)
    expect(ticketTierOrderLimit(tier({ max_per_order: 4 }))).toBe(4)
    expect(ticketTierOrderLimit(tier({ max_per_order: 4, sold: 48 }))).toBe(2)
    expect(ticketTierOrderLimit(tier({ sold: 50 }))).toBe(0)
  })
})

describe('single-ticket view used by existing screens', () => {
  it('is exactly the ticket when an event has one ticket type', () => {
    expect(singleTicketView([tier({ sold: 12 })], NOW)).toEqual({
      name: 'General Admission',
      price_cents: 2000,
      quantity: 50,
      sold: 12,
    })
  })

  it('returns null when an event has no ticket types, so free RSVP still applies', () => {
    expect(singleTicketView([], NOW)).toBeNull()
    expect(isFreeBookedShowRsvp({ event_type: 'booked_show', tickets_enabled: true }, singleTicketView([], NOW))).toBe(true)
  })

  it('adds up what buyers can still get across ticket types', () => {
    const view = singleTicketView(
      [tier({ id: 'ga', quantity: 40, sold: 10 }), tier({ id: 'vip', price_cents: 5000, quantity: 10, sold: 4 })],
      NOW,
    )
    expect(view).toEqual({ name: 'General Admission', price_cents: 2000, quantity: 50, sold: 14 })
  })

  it('only calls an event free when every ticket type is free', () => {
    const mixed = singleTicketView([tier({ id: 'free', price_cents: 0 }), tier({ id: 'paid', price_cents: 1500 })], NOW)
    expect(mixed?.price_cents).toBe(1500)
    expect(isFreeTicketTier(mixed)).toBe(false)

    const allFree = singleTicketView([tier({ id: 'a', price_cents: 0 }), tier({ id: 'b', price_cents: 0 })], NOW)
    expect(isFreeTicketTier(allFree)).toBe(true)
  })

  it('shows as sold out when the only remaining ticket types are paused', () => {
    const view = singleTicketView([tier({ id: 'ga', sold: 50 }), tier({ id: 'vip', is_active: false, quantity: 10 })], NOW)
    expect(view && view.quantity - view.sold).toBe(0)
  })

  it('labels the price range', () => {
    expect(ticketPriceRangeLabel([tier()], NOW)).toBe('$20.00')
    expect(ticketPriceRangeLabel([tier({ price_cents: 0 })], NOW)).toBe('Free')
    expect(ticketPriceRangeLabel([tier({ id: 'a', price_cents: 1000 }), tier({ id: 'b', price_cents: 3000 })], NOW)).toBe('From $10.00')
    expect(ticketPriceRangeLabel([tier({ id: 'a', price_cents: 0 }), tier({ id: 'b', price_cents: 3000 })], NOW)).toBe('Free – $30.00')
    expect(ticketPriceRangeLabel([], NOW)).toBeNull()
  })

  it('totals capacity across ticket types', () => {
    expect(totalTicketCapacity([tier({ quantity: 40 }), tier({ quantity: 10 })])).toBe(50)
  })
})

describe('organiser form validation', () => {
  it('accepts a simple ticket and converts dollars to cents', () => {
    const result = validateTicketTierDrafts([newTicketTierDraft({ price: '12.50', quantity: '40' })])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.tiers[0]).toMatchObject({
      name: 'General Admission',
      price_cents: 1250,
      quantity: 40,
      is_active: true,
      sort_order: 0,
      description: null,
      max_per_order: null,
      sales_start_at: null,
      sales_end_at: null,
    })
  })

  it('accepts a free ticket', () => {
    const result = validateTicketTierDrafts([newTicketTierDraft({ price: '0', quantity: '25' })])
    expect(result.ok && result.tiers[0].price_cents).toBe(0)
  })

  it('needs at least one ticket type and a price and quantity on each', () => {
    expect(validateTicketTierDrafts([]).ok).toBe(false)
    expect(validateTicketTierDrafts([newTicketTierDraft({ price: '', quantity: '10' })]).ok).toBe(false)
    expect(validateTicketTierDrafts([newTicketTierDraft({ price: '-1', quantity: '10' })]).ok).toBe(false)
    expect(validateTicketTierDrafts([newTicketTierDraft({ price: '10', quantity: '' })]).ok).toBe(false)
    expect(validateTicketTierDrafts([newTicketTierDraft({ price: '10', quantity: '0' })]).ok).toBe(false)
    expect(validateTicketTierDrafts([newTicketTierDraft({ price: '10', quantity: '2.5' })]).ok).toBe(false)
  })

  it('rejects paid prices too small to charge a card', () => {
    const result = validateTicketTierDrafts([newTicketTierDraft({ price: '0.25', quantity: '10' })])
    expect(result.ok).toBe(false)
  })

  it('rejects two ticket types with the same name', () => {
    const result = validateTicketTierDrafts([
      newTicketTierDraft({ name: 'VIP', price: '10', quantity: '5' }),
      newTicketTierDraft({ name: ' vip ', price: '20', quantity: '5' }),
    ])
    expect(result.ok).toBe(false)
  })

  it('will not let quantity drop below what is already sold', () => {
    const result = validateTicketTierDrafts([newTicketTierDraft({ price: '10', quantity: '5', sold: 8 })])
    expect(result).toEqual({
      ok: false,
      error: 'The ticket already has 8 sold, so the quantity cannot go below 8.',
    })
  })

  it('checks the per-order limit and the sales window', () => {
    const base = { price: '10', quantity: '20' }
    expect(validateTicketTierDrafts([newTicketTierDraft({ ...base, maxPerOrder: '11' })]).ok).toBe(false)
    expect(validateTicketTierDrafts([newTicketTierDraft({ ...base, maxPerOrder: '0' })]).ok).toBe(false)
    expect(validateTicketTierDrafts([newTicketTierDraft({ ...base, maxPerOrder: '4' })]).ok).toBe(true)
    expect(
      validateTicketTierDrafts([
        newTicketTierDraft({ ...base, salesStart: '2026-12-20T10:00', salesEnd: '2026-12-19T10:00' }),
      ]).ok,
    ).toBe(false)
    expect(
      validateTicketTierDrafts([newTicketTierDraft({ ...base, salesStart: '2026-12-25T10:00' })], {
        eventStartIso: '2026-12-24T20:00:00.000Z',
      }).ok,
    ).toBe(false)
  })

  it('makes every ticket free when the event charges credits instead', () => {
    const result = validateTicketTierDrafts([newTicketTierDraft({ price: '', quantity: '15' })], { forceFree: true })
    expect(result.ok && result.tiers[0].price_cents).toBe(0)
  })

  it('caps the number of ticket types', () => {
    const drafts = Array.from({ length: MAX_TICKET_TIERS + 1 }, (_, i) =>
      newTicketTierDraft({ name: `Type ${i}`, price: '10', quantity: '5' }),
    )
    expect(validateTicketTierDrafts(drafts).ok).toBe(false)
  })

  it('keeps the order ticket types were listed in, and the pause switch', () => {
    const result = validateTicketTierDrafts([
      newTicketTierDraft({ name: 'Early Bird', price: '10', quantity: '5', paused: true }),
      newTicketTierDraft({ name: 'Regular', price: '20', quantity: '5' }),
    ])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.tiers.map((t) => [t.name, t.sort_order, t.is_active])).toEqual([
      ['Early Bird', 0, false],
      ['Regular', 1, true],
    ])
  })

  it('round-trips a stored ticket type through the form without changing it', () => {
    const stored = tier({
      id: 'vip',
      name: 'VIP',
      price_cents: 4550,
      quantity: 12,
      sold: 3,
      description: 'Front row',
      max_per_order: 2,
      is_active: false,
      sort_order: 0,
    })
    const draft = ticketTierToDraft(stored)
    expect(draft).toMatchObject({ id: 'vip', price: '45.50', quantity: '12', sold: 3, paused: true, maxPerOrder: '2' })

    const result = validateTicketTierDrafts([draft])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.tiers[0]).toMatchObject({
      id: 'vip',
      name: 'VIP',
      price_cents: 4550,
      quantity: 12,
      description: 'Front row',
      max_per_order: 2,
      is_active: false,
    })
  })

  it('copies ticket types to a duplicated event with nothing sold and no ids', () => {
    const drafts = duplicateTicketTierDrafts([tier({ id: 'ga', sold: 30, sales_start_at: '2026-12-10T00:00:00.000Z' })])
    expect(drafts[0].id).toBeUndefined()
    expect(drafts[0].sold).toBe(0)
    expect(drafts[0].salesStart).toBe('')
    expect(drafts[0].quantity).toBe('50')
  })
})

describe('checkout ticket selection', () => {
  it('uses the only ticket type when the buyer page sends no ticket id', () => {
    const result = selectTicketTierForCheckout([tier()], null, 2, NOW)
    expect(result.ok && result.tier.id).toBe('tier-1')
  })

  it('keeps the original sold-out wording for a single ticket type', () => {
    expect(selectTicketTierForCheckout([tier({ sold: 50 })], null, 1, NOW)).toEqual({
      ok: false,
      error: 'Tickets are sold out',
      status: 400,
    })
  })

  it('checks stock on the ticket type that was picked, not the event total', () => {
    const tiers = [tier({ id: 'ga', quantity: 40 }), tier({ id: 'vip', price_cents: 5000, quantity: 3, sold: 2 })]
    expect(selectTicketTierForCheckout(tiers, 'vip', 2, NOW)).toEqual({
      ok: false,
      error: 'Only 1 ticket remaining',
      status: 400,
    })
    expect(selectTicketTierForCheckout(tiers, 'vip', 1, NOW).ok).toBe(true)
    expect(selectTicketTierForCheckout(tiers, 'ga', 5, NOW).ok).toBe(true)
  })

  it('refuses ticket types that are paused, not on sale yet, ended or unknown', () => {
    const tiers = [
      tier({ id: 'paused', is_active: false }),
      tier({ id: 'soon', sales_start_at: new Date(NOW.getTime() + HOUR).toISOString() }),
      tier({ id: 'ended', sales_end_at: new Date(NOW.getTime() - HOUR).toISOString() }),
    ]
    expect(selectTicketTierForCheckout(tiers, 'paused', 1, NOW).ok).toBe(false)
    expect(selectTicketTierForCheckout(tiers, 'soon', 1, NOW).ok).toBe(false)
    expect(selectTicketTierForCheckout(tiers, 'ended', 1, NOW).ok).toBe(false)
    expect(selectTicketTierForCheckout(tiers, 'missing', 1, NOW)).toMatchObject({ ok: false, status: 404 })
    expect(selectTicketTierForCheckout([], null, 1, NOW)).toMatchObject({ ok: false, status: 404 })
  })

  it('enforces the per-order limit', () => {
    const result = selectTicketTierForCheckout([tier({ max_per_order: 2 })], 'tier-1', 3, NOW)
    expect(result).toEqual({
      ok: false,
      error: 'You can buy up to 2 General Admission tickets per order',
      status: 400,
    })
  })

  it('skips sold-out ticket types when the buyer page sends no ticket id', () => {
    const tiers = [tier({ id: 'gone', sold: 50 }), tier({ id: 'vip', price_cents: 5000 })]
    const result = selectTicketTierForCheckout(tiers, undefined, 1, NOW)
    expect(result.ok && result.tier.id).toBe('vip')
  })
})

describe('database fallbacks', () => {
  it('recognises a database that has not been migrated', () => {
    expect(
      isMissingTicketColumnError({ code: 'PGRST204', message: "Could not find the 'description' column of 'event_tickets'" }),
    ).toBe(true)
    expect(isMissingTicketColumnError({ code: '42703', message: 'column "ticket_id" does not exist' })).toBe(true)
    expect(isMissingTicketColumnError({ code: '23505', message: 'duplicate key' })).toBe(false)
    expect(isMissingTicketColumnError(null)).toBe(false)
  })

  it('recognises the old one-ticket-per-event rule', () => {
    expect(
      isSingleTicketLimitError({
        code: '23505',
        message: 'duplicate key value violates unique constraint "event_tickets_event_id_unique"',
      }),
    ).toBe(true)
    expect(isSingleTicketLimitError({ code: '23505', message: 'duplicate key value violates "events_slug"' })).toBe(false)
  })
})
