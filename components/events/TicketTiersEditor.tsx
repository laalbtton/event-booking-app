'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import {
  MAX_TICKETS_PER_ORDER,
  MAX_TICKET_TIERS,
  newTicketTierDraft,
  type TicketTierDraft,
} from '@/lib/ticketTiers'

const INPUT_CLASS =
  'w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-gray-900 bg-white text-sm disabled:bg-gray-100 disabled:text-gray-500'
const LABEL_CLASS = 'block text-xs font-medium text-gray-700 mb-1'

type Props = {
  tiers: TicketTierDraft[]
  onChange: (next: TicketTierDraft[]) => void
  /** Tickets cost nothing (the event takes a credit deposit instead), so the price box is locked. */
  forceFree?: boolean
  /**
   * False while the database can only hold one plain ticket per event
   * (sql/ticket_tiers_migration.sql not run yet). Hides what could not be saved.
   */
  upgradeAvailable?: boolean
}

function hasExtraSettings(tier: TicketTierDraft): boolean {
  return !!tier.description || !!tier.maxPerOrder || !!tier.salesStart || !!tier.salesEnd || tier.paused
}

/** Suggests a name that is not taken yet, so a second ticket type never starts as a duplicate. */
function nextTierName(tiers: TicketTierDraft[]): string {
  const taken = new Set(tiers.map((tier) => tier.name.trim().toLowerCase()))
  for (const candidate of ['General Admission', 'VIP', 'Early Bird', 'Student', 'Group']) {
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  return `Ticket ${tiers.length + 1}`
}

export function TicketTiersEditor({ tiers, onChange, forceFree = false, upgradeAvailable = true }: Props) {
  // Ticket types that already use an extra setting start expanded so nothing is hidden.
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(tiers.filter(hasExtraSettings).map((tier) => [tier.key, true])),
  )

  function updateTier(key: string, patch: Partial<TicketTierDraft>) {
    onChange(tiers.map((tier) => (tier.key === key ? { ...tier, ...patch } : tier)))
  }

  function moveTier(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= tiers.length) return
    const next = [...tiers]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }

  function addTier() {
    if (tiers.length >= MAX_TICKET_TIERS) return
    onChange([...tiers, newTicketTierDraft({ name: nextTierName(tiers), price: forceFree ? '0' : '' })])
  }

  const totalQuantity = tiers.reduce((sum, tier) => sum + (Number.parseInt(tier.quantity, 10) || 0), 0)
  const totalSold = tiers.reduce((sum, tier) => sum + tier.sold, 0)

  return (
    <div className="space-y-3">
      {tiers.map((tier, index) => {
        const isOpen = upgradeAvailable && !!expanded[tier.key]
        const hasSales = tier.sold > 0
        const canRemove = tiers.length > 1 && !hasSales
        return (
          <div
            key={tier.key}
            className={cn(
              'rounded-lg border-2 bg-white p-3 space-y-3',
              tier.paused ? 'border-gray-200 bg-gray-50' : 'border-gray-200',
            )}
          >
            <div className="grid grid-cols-2 sm:grid-cols-[1fr_7rem_7rem] gap-3">
              <div className="col-span-2 sm:col-span-1">
                <label className={LABEL_CLASS} htmlFor={`${tier.key}-name`}>
                  Ticket name
                </label>
                <input
                  id={`${tier.key}-name`}
                  type="text"
                  value={tier.name}
                  onChange={(e) => updateTier(tier.key, { name: e.target.value })}
                  placeholder="General Admission"
                  maxLength={80}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor={`${tier.key}-price`}>
                  Price (CAD)
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">$</span>
                  <input
                    id={`${tier.key}-price`}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={forceFree ? '0' : tier.price}
                    onChange={(e) => updateTier(tier.key, { price: e.target.value })}
                    placeholder="0 = free"
                    disabled={forceFree}
                    className={cn(INPUT_CLASS, 'pl-6')}
                  />
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor={`${tier.key}-quantity`}>
                  How many
                </label>
                <input
                  id={`${tier.key}-quantity`}
                  type="number"
                  inputMode="numeric"
                  min={Math.max(1, tier.sold)}
                  step="1"
                  value={tier.quantity}
                  onChange={(e) => updateTier(tier.key, { quantity: e.target.value })}
                  placeholder="50"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {hasSales && (
                  <span className="rounded-full bg-green-100 px-2 py-0.5 font-semibold text-green-800">
                    {tier.sold} sold
                  </span>
                )}
                {tier.paused && (
                  <span className="rounded-full bg-yellow-50 border border-yellow-200 px-2 py-0.5 font-semibold text-yellow-800">
                    Paused
                  </span>
                )}
                {upgradeAvailable && (
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => ({ ...prev, [tier.key]: !isOpen }))}
                    aria-expanded={isOpen}
                    className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-800"
                  >
                    <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', isOpen && 'rotate-180')} />
                    {isOpen ? 'Fewer options' : 'More options'}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1">
                {tiers.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => moveTier(index, -1)}
                      disabled={index === 0}
                      aria-label={`Move ${tier.name || 'ticket'} up`}
                      className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-30 disabled:hover:bg-transparent"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveTier(index, 1)}
                      disabled={index === tiers.length - 1}
                      aria-label={`Move ${tier.name || 'ticket'} down`}
                      className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-30 disabled:hover:bg-transparent"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChange(tiers.filter((candidate) => candidate.key !== tier.key))}
                      disabled={!canRemove}
                      aria-label={`Remove ${tier.name || 'ticket'}`}
                      title={hasSales ? 'This ticket type has sales. Pause it instead of removing it.' : undefined}
                      className="rounded-md p-1.5 text-red-600 hover:bg-red-50 disabled:text-gray-300 disabled:hover:bg-transparent"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {isOpen && (
              <div className="space-y-3 border-t border-gray-200 pt-3">
                <div>
                  <label className={LABEL_CLASS} htmlFor={`${tier.key}-description`}>
                    Description (optional)
                  </label>
                  <input
                    id={`${tier.key}-description`}
                    type="text"
                    value={tier.description}
                    onChange={(e) => updateTier(tier.key, { description: e.target.value })}
                    placeholder="e.g. Front-row seating and a drink"
                    maxLength={200}
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={LABEL_CLASS} htmlFor={`${tier.key}-max`}>
                      Max per order
                    </label>
                    <input
                      id={`${tier.key}-max`}
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max={MAX_TICKETS_PER_ORDER}
                      step="1"
                      value={tier.maxPerOrder}
                      onChange={(e) => updateTier(tier.key, { maxPerOrder: e.target.value })}
                      placeholder={String(MAX_TICKETS_PER_ORDER)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS} htmlFor={`${tier.key}-start`}>
                      Sales start
                    </label>
                    <input
                      id={`${tier.key}-start`}
                      type="datetime-local"
                      value={tier.salesStart}
                      onChange={(e) => updateTier(tier.key, { salesStart: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS} htmlFor={`${tier.key}-end`}>
                      Sales end
                    </label>
                    <input
                      id={`${tier.key}-end`}
                      type="datetime-local"
                      value={tier.salesEnd}
                      onChange={(e) => updateTier(tier.key, { salesEnd: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                <p className="text-xs text-gray-500">
                  Leave the dates blank to sell from now until the event starts.
                </p>
                <label className="flex items-center justify-between gap-3 text-sm text-gray-700">
                  <span>
                    <span className="font-medium text-gray-900">Pause sales</span>
                    <span className="block text-xs text-gray-500">
                      Hides this ticket type from buyers. Tickets already sold stay valid.
                    </span>
                  </span>
                  <Switch
                    checked={tier.paused}
                    onCheckedChange={(checked) => updateTier(tier.key, { paused: checked })}
                    aria-label={`Pause sales for ${tier.name || 'this ticket'}`}
                  />
                </label>
              </div>
            )}
          </div>
        )
      })}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {upgradeAvailable ? (
          <button
            type="button"
            onClick={addTier}
            disabled={tiers.length >= MAX_TICKET_TIERS}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 px-3 py-2 text-sm font-semibold text-blue-600 hover:bg-blue-50 disabled:border-gray-300 disabled:text-gray-400 disabled:hover:bg-transparent"
          >
            <Plus className="h-4 w-4" />
            Add another ticket type
          </button>
        ) : (
          <span />
        )}
        {totalQuantity > 0 && (
          <p className="text-sm text-gray-600">
            {totalQuantity} ticket{totalQuantity === 1 ? '' : 's'} in total
            {totalSold > 0 ? ` · ${totalSold} sold` : ''}
          </p>
        )}
      </div>
    </div>
  )
}
