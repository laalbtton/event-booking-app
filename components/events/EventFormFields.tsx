'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Switch } from '@/components/ui/switch'
import RecurrencePicker, { type RecurrenceConfig } from '@/components/RecurrencePicker'
import { EarlyRegistrationFreeFields } from '@/components/EarlyRegistrationFreeFields'
import { TicketTiersEditor } from '@/components/events/TicketTiersEditor'
import { TICKET_TIERS_MIGRATION_FILE, newTicketTierDraft, type TicketTierDraft } from '@/lib/ticketTiers'
import {
  MAX_VARIETY_ART_TYPES,
  computeDurationMinutes,
  computeEndTime,
  eventTicketMode,
  hoursToMinutes,
  minutesToHoursString,
  type EventFormValues,
  type EventFormVenue,
  type EventTicketMode,
  type VarietyArtTypeDraft,
} from '@/lib/eventForm'

const INPUT_CLASS =
  'w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-gray-900 bg-white disabled:bg-gray-100 disabled:text-gray-500'
const LABEL_CLASS = 'block text-sm font-medium text-gray-700 mb-1.5'
const HINT_CLASS = 'text-xs text-gray-500 mt-1'
const CHECKBOX_CLASS = 'mt-0.5 h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded'

export type EventFormRecurrence = {
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  config: RecurrenceConfig
  onConfigChange: (config: RecurrenceConfig) => void
}

type Props = {
  mode: 'create' | 'edit'
  values: EventFormValues
  onChange: (patch: Partial<EventFormValues>) => void
  venues: EventFormVenue[]
  /** Called with the new venue after the organiser requests one that is not listed. */
  onVenueRequested: (venue: EventFormVenue) => void
  /** Opens the "request a venue" box pre-filled (used by the Eventbrite import). */
  venueRequestPrefill?: { name: string; address: string } | null
  varietyArtTypes: VarietyArtTypeDraft[]
  onVarietyArtTypesChange: (next: VarietyArtTypeDraft[]) => void
  languageSuggestions: string[]
  ticketTiers: TicketTierDraft[]
  onTicketTiersChange: (next: TicketTierDraft[]) => void
  /** False while the database can only hold one plain ticket per event. */
  ticketUpgradeAvailable?: boolean
  /** Show database set-up notes (platform admins only). */
  showSetupHints?: boolean
  /** Only passed when the organiser may create a repeating series. */
  recurrence?: EventFormRecurrence
  /** The event being edited belongs to a repeating series. */
  isSeriesEvent?: boolean
  /** Rendered above the form (the Eventbrite import box). */
  importSlot?: ReactNode
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-t border-gray-200 pt-5 first:border-t-0 first:pt-0">
      <div>
        <h4 className="text-base font-semibold text-gray-900">{title}</h4>
        {hint && <p className="text-sm text-gray-600 mt-0.5">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

/** A collapsed group of settings most events never need to touch. */
function Disclosure({
  label,
  summary,
  defaultOpen = false,
  children,
}: {
  label: string
  summary?: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="rounded-lg border border-gray-200">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left"
      >
        <span>
          <span className="text-sm font-semibold text-gray-900">{label}</span>
          {summary && !open && <span className="block text-xs text-gray-500 mt-0.5">{summary}</span>}
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-gray-500 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="space-y-4 border-t border-gray-200 px-3 py-4">{children}</div>}
    </div>
  )
}

type ChoiceOption<T extends string> = { value: T; label: string; description: string }

/** Large tap-friendly radio cards for the few decisions that shape the rest of the form. */
function ChoiceCards<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  columns = 2,
}: {
  label: string
  value: T
  options: ChoiceOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
  columns?: 2 | 3
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('grid grid-cols-1 gap-2', columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'rounded-lg border-2 px-3 py-2.5 text-left transition-colors',
              selected ? 'border-blue-600 bg-blue-50' : 'border-gray-200 bg-white hover:border-blue-300',
              disabled && 'cursor-not-allowed opacity-60 hover:border-gray-200',
            )}
          >
            <span className="block text-sm font-semibold text-gray-900">{option.label}</span>
            <span className="block text-xs text-gray-600 mt-0.5">{option.description}</span>
          </button>
        )
      })}
    </div>
  )
}

function VenueRequestBox({
  prefill,
  onRequested,
}: {
  prefill?: { name: string; address: string } | null
  onRequested: (venue: EventFormVenue) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!prefill) return
    setName(prefill.name)
    setAddress(prefill.address)
    setOpen(true)
  }, [prefill])

  function close() {
    setOpen(false)
    setName('')
    setAddress('')
  }

  async function submit() {
    setSubmitting(true)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData.session?.access_token
      const userId = sessionData.session?.user?.id
      if (!accessToken || !userId) throw new Error('Not authenticated')

      // A community the organiser runs events for reviews the venue; otherwise platform admins do.
      const { data: memberships } = await supabase
        .from('community_members')
        .select('community_id')
        .eq('user_id', userId)
        .in('role', ['event_creator', 'co_admin', 'admin'])
        .limit(1)
      const communityId = (memberships || [])[0]?.community_id || null

      const res = await fetch('/api/venues/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ name: name.trim(), address: address.trim(), communityId }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Failed to submit venue')

      onRequested({ id: json.venue.id, name: json.venue.name, address: json.venue.address })
      close()
      toast.success('Venue submitted for review and selected for this event.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit venue')
    } finally {
      setSubmitting(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1.5 text-sm font-semibold text-blue-600 underline hover:text-blue-800"
      >
        My venue isn&apos;t listed &mdash; request it
      </button>
    )
  }

  return (
    <div className="mt-2 rounded-lg border-2 border-blue-200 bg-blue-50 p-3 space-y-3">
      <div>
        <p className="text-sm font-semibold text-gray-900">Request a new venue</p>
        <p className="text-xs text-gray-600 mt-0.5">
          It is selected for this event right away and stays marked as pending until an admin approves it.
        </p>
      </div>
      <input
        type="text"
        placeholder="Venue name"
        aria-label="Venue name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={INPUT_CLASS}
      />
      <input
        type="text"
        placeholder="Full address"
        aria-label="Venue address"
        value={address}
        onChange={(e) => setAddress(e.target.value)}
        className={INPUT_CLASS}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={submitting || !name.trim() || !address.trim()}
          onClick={() => void submit()}
          className="bg-blue-600 text-white px-3 py-2 rounded-lg hover:bg-blue-700 disabled:bg-gray-400 text-sm font-semibold"
        >
          {submitting ? 'Submitting…' : 'Use this venue'}
        </button>
        <button
          type="button"
          onClick={close}
          className="bg-gray-300 text-gray-700 px-3 py-2 rounded-lg hover:bg-gray-400 text-sm font-semibold"
        >
          Never mind
        </button>
      </div>
    </div>
  )
}

export function EventFormFields({
  mode,
  values,
  onChange,
  venues,
  onVenueRequested,
  venueRequestPrefill,
  varietyArtTypes,
  onVarietyArtTypesChange,
  languageSuggestions,
  ticketTiers,
  onTicketTiersChange,
  ticketUpgradeAvailable = true,
  showSetupHints = false,
  recurrence,
  isSeriesEvent = false,
  importSlot,
}: Props) {
  const [languageInput, setLanguageInput] = useState('')

  const isOpenMic = values.event_type === 'open_mic'
  const isShow = values.event_type === 'booked_show'
  const isVariety = isOpenMic && values.open_mic_type === 'variety_arts_open_mic'
  const ticketMode = eventTicketMode(values)
  const repeats = !!recurrence?.enabled
  const idPrefix = `event-${mode}`

  function setEventType(nextType: string) {
    onChange({
      event_type: nextType,
      open_mic_type: nextType === 'open_mic' ? values.open_mic_type || 'comedy_open_mic' : null,
      variety_use_max_attendees: nextType === 'open_mic' ? values.variety_use_max_attendees : false,
      credits_required: nextType === 'booked_show' ? '0' : values.credits_required || '5',
      cancellation_hours: nextType === 'booked_show' ? '24' : values.cancellation_hours || '4',
    })
  }

  function setTicketMode(nextMode: EventTicketMode) {
    if (nextMode === 'none') {
      onChange({ tickets_enabled: false, external_event: false, external_ticket_url: '' })
      return
    }
    if (nextMode === 'external') {
      onChange({
        tickets_enabled: true,
        external_event: true,
        external_ticket_url: values.external_ticket_url || values.eventbrite_url || '',
      })
      return
    }
    onChange({ tickets_enabled: true, external_event: false })
    if (ticketTiers.length === 0) {
      // Start with one ready-to-go ticket so the common case needs no extra clicks.
      onTicketTiersChange([newTicketTierDraft({ price: isOpenMic ? '5' : '0', quantity: '50' })])
    }
  }

  function addLanguage(raw: string) {
    const next = raw.trim().replace(/\s+/g, ' ')
    setLanguageInput('')
    if (!next) return
    if (values.languages.some((lang) => lang.toLowerCase() === next.toLowerCase())) return
    onChange({ languages: [...values.languages, next] })
  }

  function updateArtType(index: number, patch: Partial<VarietyArtTypeDraft>) {
    onVarietyArtTypesChange(varietyArtTypes.map((item, idx) => (idx === index ? { ...item, ...patch } : item)))
  }

  const spotOptionsInUse =
    values.early_registration_free_enabled ||
    values.food_coupon_enabled ||
    !values.open_registration_now ||
    values.cancellation_hours !== '4'
  const moreOptionsInUse =
    !!values.theme || values.rating !== '18+' || values.is_multilingual || (isShow && !!values.max_attendees)

  return (
    <div className="space-y-5">
      {importSlot}

      <Section title="The basics">
        <div>
          <label className={LABEL_CLASS} htmlFor={`${idPrefix}-title`}>
            Event name *
          </label>
          <input
            id={`${idPrefix}-title`}
            type="text"
            value={values.title}
            onChange={(e) => onChange({ title: e.target.value })}
            placeholder="e.g. Thursday Night Comedy"
            className={INPUT_CLASS}
            required
          />
        </div>

        <div>
          <label className={LABEL_CLASS} htmlFor={`${idPrefix}-description`}>
            Description *
          </label>
          <textarea
            id={`${idPrefix}-description`}
            value={values.description}
            onChange={(e) => onChange({ description: e.target.value })}
            placeholder="What should people expect?"
            className={INPUT_CLASS}
            rows={3}
            required
          />
        </div>

        <div>
          <p className={LABEL_CLASS}>What kind of event is it?</p>
          <ChoiceCards
            label="Event type"
            value={isShow ? 'booked_show' : 'open_mic'}
            onChange={setEventType}
            options={[
              { value: 'open_mic', label: 'Open mic', description: 'Performers sign up for a spot.' },
              { value: 'booked_show', label: 'Show', description: 'You book the lineup. The audience comes to watch.' },
            ]}
          />
        </div>

        {isOpenMic && (
          <div>
            <p className={LABEL_CLASS}>Open mic style</p>
            <ChoiceCards
              label="Open mic style"
              value={isVariety ? 'variety_arts_open_mic' : 'comedy_open_mic'}
              onChange={(next) =>
                onChange({
                  open_mic_type: next,
                  variety_use_max_attendees:
                    next === 'variety_arts_open_mic' ? values.variety_use_max_attendees : false,
                })
              }
              options={[
                { value: 'comedy_open_mic', label: 'Comedy', description: 'One list of comedy spots.' },
                {
                  value: 'variety_arts_open_mic',
                  label: 'Variety arts',
                  description: 'Music, poetry, comedy and more, each with its own spots.',
                },
              ]}
            />
          </div>
        )}
      </Section>

      <Section title="When and where">
        <div>
          <label className={LABEL_CLASS} htmlFor={`${idPrefix}-date`}>
            Starts *
          </label>
          <input
            id={`${idPrefix}-date`}
            type="datetime-local"
            value={values.date}
            onChange={(e) => {
              const nextDate = e.target.value
              onChange({ date: nextDate, end_time: computeEndTime(nextDate, hoursToMinutes(values.duration_hours)) })
            }}
            className={INPUT_CLASS}
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLASS} htmlFor={`${idPrefix}-duration`}>
              How long
            </label>
            <select
              id={`${idPrefix}-duration`}
              value={values.duration_hours}
              onChange={(e) => {
                const nextDuration = e.target.value
                onChange({
                  duration_hours: nextDuration,
                  end_time: computeEndTime(values.date, hoursToMinutes(nextDuration)),
                })
              }}
              className={INPUT_CLASS}
            >
              {[0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6].map((hours) => (
                <option key={hours} value={hours.toString()}>
                  {hours} {hours === 1 ? 'hour' : 'hours'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor={`${idPrefix}-end`}>
              Ends
            </label>
            <input
              id={`${idPrefix}-end`}
              type="datetime-local"
              value={values.end_time}
              onChange={(e) => {
                const nextEnd = e.target.value
                const nextDuration = computeDurationMinutes(values.date, nextEnd)
                onChange({
                  end_time: nextEnd,
                  duration_hours: nextDuration ? minutesToHoursString(nextDuration) : values.duration_hours,
                })
              }}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        {recurrence && (
          <div className="space-y-3">
            <label className="flex items-center justify-between gap-3">
              <span>
                <span className="text-sm font-medium text-gray-900">Repeats</span>
                <span className="block text-xs text-gray-500">Create a weekly or monthly series in one go.</span>
              </span>
              <Switch
                checked={recurrence.enabled}
                onCheckedChange={(checked) => {
                  recurrence.onEnabledChange(checked)
                  // Start the series on the weekday of the date already picked.
                  if (checked && values.date) {
                    recurrence.onConfigChange({ ...recurrence.config, day_of_week: new Date(values.date).getDay() })
                  }
                }}
                aria-label="Repeats"
              />
            </label>
            {recurrence.enabled && (
              <RecurrencePicker
                value={recurrence.config}
                onChange={recurrence.onConfigChange}
                prefillDayOfWeek={values.date ? new Date(values.date).getDay() : undefined}
              />
            )}
          </div>
        )}

        <div>
          <label className={LABEL_CLASS} htmlFor={`${idPrefix}-venue`}>
            Venue *
          </label>
          <select
            id={`${idPrefix}-venue`}
            value={values.venue_id}
            onChange={(e) => onChange({ venue_id: e.target.value })}
            className={INPUT_CLASS}
            required
          >
            <option value="">Select a venue</option>
            {venues.map((venue) => (
              <option key={venue.id} value={venue.id}>
                {venue.name} - {venue.address}
              </option>
            ))}
          </select>
          <VenueRequestBox prefill={venueRequestPrefill} onRequested={onVenueRequested} />
        </div>
      </Section>

      {isOpenMic && (
        <Section title="Performer spots" hint="How many performers can sign up, and what a spot costs.">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLASS} htmlFor={`${idPrefix}-max`}>
                Number of spots
              </label>
              <input
                id={`${idPrefix}-max`}
                type="number"
                inputMode="numeric"
                value={values.max_attendees}
                onChange={(e) => onChange({ max_attendees: e.target.value })}
                min="1"
                placeholder="Unlimited"
                className={INPUT_CLASS}
              />
              <p className={HINT_CLASS}>Extra sign-ups go on a waitlist.</p>
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor={`${idPrefix}-credits`}>
                Cost per spot (credits) *
              </label>
              <input
                id={`${idPrefix}-credits`}
                type="number"
                inputMode="numeric"
                value={values.credits_required}
                onChange={(e) => onChange({ credits_required: e.target.value })}
                min="0"
                className={INPUT_CLASS}
                required
              />
              <p className={HINT_CLASS}>1 credit = $1. Enter 0 for a free spot.</p>
            </div>
          </div>

          {isVariety && (
            <div className="rounded-lg border border-gray-200 p-3 space-y-3">
              <div>
                <p className="text-sm font-semibold text-gray-900">Performance types</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  Up to {MAX_VARIETY_ART_TYPES} types (e.g. Music, Spoken Word), each with its own number of spots.
                </p>
              </div>
              <label className="flex items-start gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={values.variety_use_max_attendees}
                  onChange={(e) => onChange({ variety_use_max_attendees: e.target.checked })}
                  className={CHECKBOX_CLASS}
                />
                Share the total number of spots across all types
              </label>
              {varietyArtTypes.map((item, index) => (
                <div key={`${item.id || 'new'}-${index}`} className="grid grid-cols-[1fr_5.5rem_auto] gap-2">
                  <input
                    type="text"
                    value={item.art_type_name}
                    onChange={(e) => updateArtType(index, { art_type_name: e.target.value })}
                    placeholder="Type (e.g. Spoken Word)"
                    aria-label={`Performance type ${index + 1}`}
                    className={cn(INPUT_CLASS, 'px-3 text-sm')}
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    value={item.slot_capacity}
                    onChange={(e) => updateArtType(index, { slot_capacity: e.target.value })}
                    disabled={values.variety_use_max_attendees}
                    aria-label={`Spots for performance type ${index + 1}`}
                    className={cn(INPUT_CLASS, 'px-3 text-sm')}
                  />
                  <button
                    type="button"
                    onClick={() => onVarietyArtTypesChange(varietyArtTypes.filter((_, idx) => idx !== index))}
                    className="rounded-lg px-2 text-sm font-semibold text-red-600 hover:bg-red-50"
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  onVarietyArtTypesChange([...varietyArtTypes, { art_type_name: '', slot_capacity: '1' }])
                }
                disabled={varietyArtTypes.length >= MAX_VARIETY_ART_TYPES}
                className="text-sm font-semibold text-blue-600 hover:text-blue-800 disabled:text-gray-400"
              >
                + Add a performance type
              </button>
            </div>
          )}

          <Disclosure
            label="More spot options"
            summary="Cancellation window, early sign-up deal, food coupon, sign-up opening time"
            defaultOpen={spotOptionsInUse}
          >
            <div className="max-w-[16rem]">
              <label className={LABEL_CLASS} htmlFor={`${idPrefix}-cancel-hours`}>
                Free cancellation until (hours before) *
              </label>
              <input
                id={`${idPrefix}-cancel-hours`}
                type="number"
                inputMode="numeric"
                value={values.cancellation_hours}
                onChange={(e) => onChange({ cancellation_hours: e.target.value })}
                min="0"
                className={INPUT_CLASS}
                required
              />
              <p className={HINT_CLASS}>
                Cancelling before this gets credits back. It applies to performer spots and to tickets.
              </p>
            </div>

            <EarlyRegistrationFreeFields
              visible
              enabled={values.early_registration_free_enabled}
              days={values.early_registration_free_days}
              onChange={({ enabled, days }) =>
                onChange({ early_registration_free_enabled: enabled, early_registration_free_days: days })
              }
            />

            <div className="space-y-3">
              <label className="flex items-start gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={values.food_coupon_enabled}
                  onChange={(e) => onChange({ food_coupon_enabled: e.target.checked })}
                  className={CHECKBOX_CLASS}
                />
                <span>
                  Include a venue food coupon
                  <span className="block text-xs text-gray-500 mt-0.5">
                    Part of the spot cost comes back to the performer as a coupon to spend at the venue.
                  </span>
                </span>
              </label>
              {values.food_coupon_enabled && (
                <div className="ml-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={LABEL_CLASS} htmlFor={`${idPrefix}-spot-fee`}>
                      Spot fee (credits)
                    </label>
                    <input
                      id={`${idPrefix}-spot-fee`}
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={values.spot_fee_credits}
                      onChange={(e) => onChange({ spot_fee_credits: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS} htmlFor={`${idPrefix}-coupon-value`}>
                      Coupon value (cents)
                    </label>
                    <input
                      id={`${idPrefix}-coupon-value`}
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={values.food_coupon_value_cents}
                      onChange={(e) => onChange({ food_coupon_value_cents: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS} htmlFor={`${idPrefix}-coupon-expiry`}>
                      Coupon expires (hours)
                    </label>
                    <input
                      id={`${idPrefix}-coupon-expiry`}
                      type="number"
                      inputMode="numeric"
                      min="1"
                      value={values.food_coupon_expires_hours}
                      onChange={(e) => onChange({ food_coupon_expires_hours: e.target.value })}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <label className="flex items-start gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={values.open_registration_now}
                  onChange={(e) => onChange({ open_registration_now: e.target.checked })}
                  className={CHECKBOX_CLASS}
                />
                <span>
                  Open sign-ups right away
                  <span className="block text-xs text-gray-500 mt-0.5">
                    Untick to pick the date and time sign-ups open.
                  </span>
                </span>
              </label>
              {!values.open_registration_now && (
                <div className="ml-6 max-w-[16rem]">
                  <label className={LABEL_CLASS} htmlFor={`${idPrefix}-reg-opens`}>
                    Sign-ups open at *
                  </label>
                  <input
                    id={`${idPrefix}-reg-opens`}
                    type="datetime-local"
                    value={values.registration_opens_at}
                    onChange={(e) => onChange({ registration_opens_at: e.target.value })}
                    className={INPUT_CLASS}
                    required
                  />
                </div>
              )}
            </div>
          </Disclosure>
        </Section>
      )}

      <Section
        title="Audience tickets"
        hint={isOpenMic ? 'For people who come to watch. Performers use the spots above.' : 'How the audience gets in.'}
      >
        {repeats ? (
          <div className="bg-blue-50 border-2 border-blue-200 text-blue-800 px-4 py-3 rounded text-sm">
            Tickets are set up per date. Create the series first, then open each date and choose Edit details to add
            tickets.
          </div>
        ) : (
          <>
            <ChoiceCards
              label="Audience tickets"
              columns={3}
              value={ticketMode}
              onChange={setTicketMode}
              options={[
                { value: 'none', label: 'No tickets', description: 'Nothing to buy or reserve.' },
                { value: 'in_app', label: 'Tickets here', description: 'Free or paid tickets through Laal Button.' },
                { value: 'external', label: 'Sold elsewhere', description: 'Link to Eventbrite or another site.' },
              ]}
            />

            {ticketMode === 'in_app' && (
              <div className="space-y-4">
                <TicketTiersEditor
                  tiers={ticketTiers}
                  onChange={onTicketTiersChange}
                  forceFree={values.tickets_redeemable_credits_enabled}
                  upgradeAvailable={ticketUpgradeAvailable}
                />
                {!ticketUpgradeAvailable && showSetupHints && (
                  <p className="bg-yellow-50 border-2 border-yellow-200 text-yellow-800 px-3 py-2 rounded text-xs">
                    Admin note: run {TICKET_TIERS_MIGRATION_FILE} in Supabase to unlock several ticket types per
                    event, sales dates, per-order limits and pausing.
                  </p>
                )}

                {isSeriesEvent && (
                  <p className="text-xs text-gray-500">
                    Ticket types are saved for this date only, even when other changes apply to the whole series.
                  </p>
                )}
                {values.eventbrite_url && (
                  <p className="text-xs text-gray-500">
                    This event came from Eventbrite. Choose &ldquo;Sold elsewhere&rdquo; if buyers should check out
                    there instead.
                  </p>
                )}

                {isShow && (
                  <div className="max-w-[16rem]">
                    <label className={LABEL_CLASS} htmlFor={`${idPrefix}-ticket-cancel-hours`}>
                      Refunds until (hours before) *
                    </label>
                    <input
                      id={`${idPrefix}-ticket-cancel-hours`}
                      type="number"
                      inputMode="numeric"
                      value={values.cancellation_hours}
                      onChange={(e) => onChange({ cancellation_hours: e.target.value })}
                      min="0"
                      className={INPUT_CLASS}
                      required
                    />
                    <p className={HINT_CLASS}>Buyers who cancel before this get the full amount back as credits.</p>
                  </div>
                )}

                <Disclosure
                  label="Credit deposit instead of a price"
                  summary="Tickets are free and guests hold their seat with credits"
                  defaultOpen={values.tickets_redeemable_credits_enabled}
                >
                  <label className="flex items-start gap-2 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={values.tickets_redeemable_credits_enabled}
                      onChange={(e) =>
                        onChange({
                          tickets_redeemable_credits_enabled: e.target.checked,
                          tickets_redeemable_credits_amount: e.target.checked
                            ? values.tickets_redeemable_credits_amount || '5'
                            : '5',
                        })
                      }
                      className={CHECKBOX_CLASS}
                    />
                    <span>
                      Use redeemable credits
                      <span className="block text-xs text-gray-500 mt-0.5">
                        Every ticket type becomes free, and members reserve with the credits below.
                      </span>
                    </span>
                  </label>
                  {values.tickets_redeemable_credits_enabled && (
                    <div className="ml-6 max-w-[12rem]">
                      <label className={LABEL_CLASS} htmlFor={`${idPrefix}-redeemable`}>
                        Credits per reservation
                      </label>
                      <input
                        id={`${idPrefix}-redeemable`}
                        type="number"
                        inputMode="numeric"
                        min="0"
                        value={values.tickets_redeemable_credits_amount}
                        onChange={(e) => onChange({ tickets_redeemable_credits_amount: e.target.value })}
                        className={INPUT_CLASS}
                      />
                    </div>
                  )}
                </Disclosure>
              </div>
            )}

            {ticketMode === 'external' && (
              <div className="space-y-4">
                <div>
                  <label className={LABEL_CLASS} htmlFor={`${idPrefix}-external-url`}>
                    Ticket link *
                  </label>
                  <input
                    id={`${idPrefix}-external-url`}
                    type="url"
                    value={values.external_ticket_url}
                    onChange={(e) => onChange({ external_ticket_url: e.target.value })}
                    placeholder="https://www.eventbrite.com/e/..."
                    className={INPUT_CLASS}
                    required
                  />
                  <p className={HINT_CLASS}>The Get Tickets button on your event page opens this link.</p>
                </div>
                <div className="max-w-[16rem]">
                  <label className={LABEL_CLASS} htmlFor={`${idPrefix}-audience-capacity`}>
                    Audience capacity
                  </label>
                  <input
                    id={`${idPrefix}-audience-capacity`}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    value={values.audience_capacity}
                    onChange={(e) => onChange({ audience_capacity: e.target.value })}
                    className={INPUT_CLASS}
                  />
                  <p className={HINT_CLASS}>How many people can say they are going in the app.</p>
                </div>
              </div>
            )}
          </>
        )}
      </Section>

      <section className="border-t border-gray-200 pt-5">
        <Disclosure
          label="More options"
          summary={isShow ? 'Theme, age rating, languages, lineup size' : 'Theme, age rating, languages'}
          defaultOpen={moreOptionsInUse}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={LABEL_CLASS} htmlFor={`${idPrefix}-theme`}>
                Theme
              </label>
              <input
                id={`${idPrefix}-theme`}
                type="text"
                value={values.theme}
                onChange={(e) => onChange({ theme: e.target.value })}
                placeholder="e.g. Networking, Workshop, Social"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className={LABEL_CLASS} htmlFor={`${idPrefix}-rating`}>
                Age rating
              </label>
              <select
                id={`${idPrefix}-rating`}
                value={values.rating}
                onChange={(e) => onChange({ rating: e.target.value })}
                className={INPUT_CLASS}
              >
                <option value="18+">18+</option>
                <option value="All Ages">All Ages</option>
                <option value="16+">16+</option>
                <option value="13+">13+</option>
              </select>
            </div>
          </div>

          {isShow && (
            <div className="max-w-[16rem]">
              <label className={LABEL_CLASS} htmlFor={`${idPrefix}-lineup`}>
                Lineup size
              </label>
              <input
                id={`${idPrefix}-lineup`}
                type="number"
                inputMode="numeric"
                value={values.max_attendees}
                onChange={(e) => onChange({ max_attendees: e.target.value })}
                min="1"
                placeholder="Unlimited"
                className={INPUT_CLASS}
              />
              <p className={HINT_CLASS}>The most performers you can invite to this show.</p>
            </div>
          )}

          <div className="space-y-3">
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={values.is_multilingual}
                onChange={(e) =>
                  onChange({
                    is_multilingual: e.target.checked,
                    languages: e.target.checked ? values.languages : ['English'],
                  })
                }
                className={CHECKBOX_CLASS}
              />
              <span>
                More than one language
                <span className="block text-xs text-gray-500 mt-0.5">English is included by default.</span>
              </span>
            </label>
            {values.is_multilingual && (
              <div className="ml-6 space-y-2">
                {languageSuggestions.some(
                  (s) => !values.languages.some((l) => l.toLowerCase() === s.toLowerCase()),
                ) && (
                  <div className="flex flex-wrap gap-2">
                    {languageSuggestions
                      .filter((s) => !values.languages.some((l) => l.toLowerCase() === s.toLowerCase()))
                      .map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => addLanguage(suggestion)}
                          className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs text-blue-700 hover:bg-blue-100 transition-colors"
                        >
                          + {suggestion}
                        </button>
                      ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={languageInput}
                    onChange={(e) => setLanguageInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        addLanguage(languageInput)
                      }
                    }}
                    placeholder="Add a language"
                    aria-label="Add a language"
                    className={cn(INPUT_CLASS, 'flex-1 text-sm')}
                  />
                  <button
                    type="button"
                    onClick={() => addLanguage(languageInput)}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100"
                  >
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {values.languages.map((lang) => (
                    <span
                      key={lang}
                      className="inline-flex items-center gap-2 rounded-full border border-gray-300 px-2.5 py-1 text-xs text-gray-800"
                    >
                      {lang}
                      {lang.toLowerCase() !== 'english' && (
                        <button
                          type="button"
                          onClick={() => onChange({ languages: values.languages.filter((l) => l !== lang) })}
                          aria-label={`Remove ${lang}`}
                          className="text-gray-500 hover:text-gray-900"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Disclosure>
      </section>
    </div>
  )
}
