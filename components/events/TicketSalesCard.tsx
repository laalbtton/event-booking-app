'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { formatDateTime } from '@/lib/dateUtils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { formatTicketPrice, ticketTierStatusLabel } from '@/lib/ticketTiers'
import type { TicketSalesSummary } from '@/lib/ticketSales'

type Props = {
  eventId: string
  /** Shows the "Edit tickets" shortcut (upcoming events that are not cancelled). */
  canEdit: boolean
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

/** Ticket sales for an event's organiser: totals, each ticket type, and the orders. */
export function TicketSalesCard({ eventId, canEdit }: Props) {
  const [summary, setSummary] = useState<TicketSalesSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showOrders, setShowOrders] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const accessToken = sessionData.session?.access_token
        if (!accessToken) throw new Error('Not authenticated')
        const res = await fetch(`/api/events/${eventId}/ticket-sales`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error || 'Could not load ticket sales')
        if (!cancelled) setSummary(json as TicketSalesSummary)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load ticket sales')
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [eventId])

  return (
    <Card className="mb-6">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-lg">Tickets</CardTitle>
            <CardDescription>What has sold so far and who bought.</CardDescription>
          </div>
          {canEdit && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/events/manage?edit=${eventId}`}>Edit tickets</Link>
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {error ? (
          <p className="text-destructive">{error}</p>
        ) : !summary ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <>
            {summary.totals.ordersNeedingManualRefund > 0 && (
              <div className="rounded border-2 border-yellow-200 bg-yellow-50 px-4 py-3 text-yellow-800">
                <p className="font-semibold">
                  {summary.totals.ordersNeedingManualRefund} paid order
                  {summary.totals.ordersNeedingManualRefund === 1 ? '' : 's'} still need a refund
                </p>
                <p className="mt-0.5">
                  This event is cancelled. The orders marked &ldquo;Needs refund&rdquo; below could not be refunded
                  automatically (for example, tickets bought without an account).
                </p>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Tickets sold</p>
                <p className="text-xl font-bold text-foreground">{summary.totals.ticketsSold}</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Orders</p>
                <p className="text-xl font-bold text-foreground">{summary.totals.orders}</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Sales</p>
                <p className="text-xl font-bold text-foreground">{money(summary.totals.revenueCents)}</p>
              </div>
            </div>
            {summary.totals.creditsAppliedCents > 0 && (
              <p className="text-xs text-muted-foreground">
                {money(summary.totals.creditsAppliedCents)} of sales was paid with credits.
              </p>
            )}

            {summary.tiers.length === 0 ? (
              <p className="text-muted-foreground">No ticket types are set up for this event yet.</p>
            ) : (
              <ul className="space-y-3">
                {summary.tiers.map((tier) => {
                  const percent = tier.quantity > 0 ? Math.min(100, Math.round((tier.sold / tier.quantity) * 100)) : 0
                  return (
                    <li key={tier.id}>
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <span className="font-medium text-foreground">
                          {tier.name} · {formatTicketPrice(tier.priceCents)}
                        </span>
                        <span className="flex items-center gap-2 text-muted-foreground">
                          {tier.status !== 'on_sale' && (
                            <Badge variant={tier.status === 'sold_out' ? 'destructive' : 'secondary'} className="text-[10px]">
                              {ticketTierStatusLabel(tier.status)}
                            </Badge>
                          )}
                          {tier.sold} of {tier.quantity} sold
                        </span>
                      </div>
                      <div
                        className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"
                        role="progressbar"
                        aria-valuenow={percent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${tier.name}: ${percent}% sold`}
                      >
                        <div className="h-full rounded-full bg-green-600" style={{ width: `${percent}%` }} />
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}

            {summary.orders.length > 0 && (
              <div className="border-t pt-3">
                <button
                  type="button"
                  onClick={() => setShowOrders((prev) => !prev)}
                  aria-expanded={showOrders}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  {showOrders ? 'Hide orders' : `Show orders (${summary.orders.length})`}
                </button>
                {showOrders && (
                  <ul className="mt-3 divide-y">
                    {summary.orders.map((order) => {
                      const needsRefund =
                        summary.totals.ordersNeedingManualRefund > 0 &&
                        order.status === 'completed' &&
                        order.totalCents > 0
                      return (
                        <li key={order.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2">
                          <div className="min-w-0">
                            <p className="font-medium text-foreground">
                              {order.buyerName || order.buyerEmail || 'Guest'}
                              {order.isGuest && (
                                <span className="ml-2 text-xs font-normal text-muted-foreground">Guest checkout</span>
                              )}
                            </p>
                            {order.buyerName && order.buyerEmail && (
                              <p className="truncate text-xs text-muted-foreground">{order.buyerEmail}</p>
                            )}
                            <p className="text-xs text-muted-foreground">
                              {order.quantity} × {order.ticketName || 'Ticket'}
                              {order.createdAt ? ` · ${formatDateTime(order.createdAt)}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {order.status === 'refunded' && (
                              <Badge variant="secondary" className="text-[10px]">
                                Refunded
                              </Badge>
                            )}
                            {needsRefund && (
                              <Badge variant="destructive" className="text-[10px]">
                                Needs refund
                              </Badge>
                            )}
                            <span
                              className={
                                order.status === 'refunded'
                                  ? 'text-muted-foreground line-through'
                                  : 'font-medium text-foreground'
                              }
                            >
                              {order.totalCents > 0 ? money(order.totalCents) : 'Free'}
                            </span>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
