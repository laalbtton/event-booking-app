import { describe, expect, it } from 'vitest'
import { summarizeTicketSales } from '@/lib/ticketSales'
import { normalizeTicketTiers } from '@/lib/ticketTiers'

const NOW = new Date('2026-06-01T12:00:00Z')

const tiers = normalizeTicketTiers([
  { id: 'ga', event_id: 'e1', name: 'General Admission', price_cents: 2000, quantity: 50, sold: 3, sort_order: 0 },
  { id: 'vip', event_id: 'e1', name: 'VIP', price_cents: 5000, quantity: 10, sold: 10, sort_order: 1 },
])

describe('summarizeTicketSales', () => {
  it('adds up tickets, orders and revenue from completed orders only', () => {
    const summary = summarizeTicketSales(
      tiers,
      [
        { id: 'p1', user_id: 'u1', ticket_id: 'ga', quantity: 2, total_cents: 4000, credits_applied_cents: 1000, status: 'completed' },
        { id: 'p2', user_id: 'u2', ticket_id: 'vip', quantity: 1, total_cents: 5000, status: 'completed' },
        { id: 'p3', user_id: 'u3', ticket_id: 'ga', quantity: 4, total_cents: 8000, status: 'refunded' },
      ],
      { now: NOW },
    )

    expect(summary.totals).toEqual({
      ticketsSold: 3,
      orders: 2,
      revenueCents: 9000,
      creditsAppliedCents: 1000,
      refundedOrders: 1,
      ordersNeedingManualRefund: 0,
    })
    expect(summary.tiers.map((tier) => [tier.id, tier.revenueCents, tier.remaining, tier.status])).toEqual([
      ['ga', 4000, 47, 'on_sale'],
      ['vip', 5000, 0, 'sold_out'],
    ])
  })

  it('credits orders without a ticket id to the only ticket type', () => {
    const single = normalizeTicketTiers([{ id: 'only', name: 'General Admission', price_cents: 1500, quantity: 20, sold: 2 }])
    const summary = summarizeTicketSales(
      single,
      [{ id: 'p1', user_id: 'u1', quantity: 2, total_cents: 3000, status: 'completed' }],
      { now: NOW },
    )

    expect(summary.tiers[0].revenueCents).toBe(3000)
    expect(summary.orders[0].ticketName).toBe('General Admission')
  })

  it('leaves an order without a ticket id unassigned when there are several ticket types', () => {
    const summary = summarizeTicketSales(
      tiers,
      [{ id: 'p1', user_id: 'u1', quantity: 1, total_cents: 2000, status: 'completed' }],
      { now: NOW },
    )

    expect(summary.tiers.every((tier) => tier.revenueCents === 0)).toBe(true)
    expect(summary.orders[0].ticketName).toBeNull()
    expect(summary.totals.revenueCents).toBe(2000)
  })

  it('prefers the ticket name stored on the order, so renamed or removed types still read correctly', () => {
    const summary = summarizeTicketSales(
      tiers,
      [{ id: 'p1', user_id: 'u1', ticket_id: 'gone', ticket_name: 'Early Bird', quantity: 1, total_cents: 1000, status: 'completed' }],
      { now: NOW },
    )

    expect(summary.orders[0].ticketName).toBe('Early Bird')
  })

  it('flags paid orders that are still not refunded on a cancelled event', () => {
    const purchases = [
      { id: 'guest', user_id: null, ticket_id: 'ga', quantity: 1, total_cents: 2000, status: 'completed' },
      { id: 'free', user_id: 'u1', ticket_id: 'ga', quantity: 1, total_cents: 0, status: 'completed' },
      { id: 'done', user_id: 'u2', ticket_id: 'ga', quantity: 1, total_cents: 2000, status: 'refunded' },
    ]

    expect(summarizeTicketSales(tiers, purchases, { now: NOW }).totals.ordersNeedingManualRefund).toBe(0)
    expect(
      summarizeTicketSales(tiers, purchases, { now: NOW, eventCancelled: true }).totals.ordersNeedingManualRefund,
    ).toBe(1)
  })

  it('lists the newest order first and marks guest orders', () => {
    const summary = summarizeTicketSales(
      tiers,
      [
        { id: 'old', user_id: 'u1', ticket_id: 'ga', quantity: 1, total_cents: 2000, status: 'completed', created_at: '2026-05-01T10:00:00Z' },
        { id: 'new', user_id: null, ticket_id: 'ga', quantity: 1, total_cents: 2000, status: 'completed', created_at: '2026-05-20T10:00:00Z' },
      ],
      { now: NOW },
    )

    expect(summary.orders.map((order) => order.id)).toEqual(['new', 'old'])
    expect(summary.orders[0].isGuest).toBe(true)
    expect(summary.orders[1].isGuest).toBe(false)
  })

  it('handles an event with no ticket types or orders', () => {
    const summary = summarizeTicketSales([], [], { now: NOW })
    expect(summary.tiers).toEqual([])
    expect(summary.orders).toEqual([])
    expect(summary.totals.ticketsSold).toBe(0)
  })
})
