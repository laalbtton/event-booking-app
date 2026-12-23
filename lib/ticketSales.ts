/**
 * Turns an event's ticket types and orders into the sales summary an organiser
 * sees on the event's manage page. Pure, so the numbers can be tested.
 */

import {
  getTicketTierStatus,
  ticketTierRemaining,
  type TicketTier,
  type TicketTierStatus,
} from '@/lib/ticketTiers'

/** A row of ticket_purchases, read loosely because older rows lack the newer columns. */
export type TicketPurchaseRow = Record<string, unknown>

export type TicketSalesOrder = {
  id: string
  buyerName: string | null
  buyerEmail: string | null
  /** Bought without an account, so it cannot be refunded as credits. */
  isGuest: boolean
  quantity: number
  totalCents: number
  creditsAppliedCents: number
  status: 'completed' | 'refunded' | 'other'
  /** Name of the ticket type, when known. */
  ticketName: string | null
  createdAt: string | null
}

export type TicketSalesTier = {
  id: string
  name: string
  priceCents: number
  quantity: number
  sold: number
  remaining: number
  status: TicketTierStatus
  /** Money taken for this ticket type from orders that have not been refunded. */
  revenueCents: number
}

export type TicketSalesSummary = {
  tiers: TicketSalesTier[]
  orders: TicketSalesOrder[]
  totals: {
    ticketsSold: number
    orders: number
    revenueCents: number
    /** Part of the revenue paid with app credits rather than by card. */
    creditsAppliedCents: number
    refundedOrders: number
    /**
     * Paid orders that are still not refunded although the event is cancelled
     * (guest orders, or a refund that failed). Someone has to refund these by hand.
     */
    ordersNeedingManualRefund: number
  }
}

function toInt(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : 0
}

function toText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function summarizeTicketSales(
  tiers: TicketTier[],
  purchases: TicketPurchaseRow[],
  options: { eventCancelled?: boolean; now?: Date } = {},
): TicketSalesSummary {
  const now = options.now || new Date()
  const tierById = new Map(tiers.map((tier) => [tier.id, tier]))
  const revenueByTier = new Map<string, number>()
  // Orders placed before ticket types existed carry no ticket id. With a single
  // ticket type there is no doubt which one they bought.
  const onlyTier = tiers.length === 1 ? tiers[0] : null

  const orders: TicketSalesOrder[] = purchases.map((row) => {
    const rawStatus = String(row.status || '')
    const status: TicketSalesOrder['status'] =
      rawStatus === 'completed' ? 'completed' : rawStatus === 'refunded' ? 'refunded' : 'other'
    const ticketId = toText(row.ticket_id)
    const tier = (ticketId && tierById.get(ticketId)) || onlyTier
    const totalCents = Math.max(0, toInt(row.total_cents))

    if (status === 'completed' && tier) {
      revenueByTier.set(tier.id, (revenueByTier.get(tier.id) || 0) + totalCents)
    }

    return {
      id: String(row.id || ''),
      buyerName: toText(row.buyer_name),
      buyerEmail: toText(row.buyer_email),
      isGuest: !row.user_id,
      quantity: Math.max(0, toInt(row.quantity)),
      totalCents,
      creditsAppliedCents: Math.max(0, toInt(row.credits_applied_cents)),
      status,
      ticketName: toText(row.ticket_name) || tier?.name || null,
      createdAt: toText(row.created_at),
    }
  })

  // Newest first.
  orders.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))

  const completed = orders.filter((order) => order.status === 'completed')

  return {
    tiers: tiers.map((tier) => ({
      id: tier.id,
      name: tier.name,
      priceCents: tier.price_cents,
      quantity: tier.quantity,
      sold: tier.sold,
      remaining: ticketTierRemaining(tier),
      status: getTicketTierStatus(tier, now),
      revenueCents: revenueByTier.get(tier.id) || 0,
    })),
    orders,
    totals: {
      ticketsSold: completed.reduce((sum, order) => sum + order.quantity, 0),
      orders: completed.length,
      revenueCents: completed.reduce((sum, order) => sum + order.totalCents, 0),
      creditsAppliedCents: completed.reduce((sum, order) => sum + order.creditsAppliedCents, 0),
      refundedOrders: orders.filter((order) => order.status === 'refunded').length,
      ordersNeedingManualRefund: options.eventCancelled
        ? completed.filter((order) => order.totalCents > 0).length
        : 0,
    },
  }
}
