'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import type { Event } from '@/lib/supabase'
import { formatDateTime } from '@/lib/dateUtils'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { useConfirmDialog } from '@/components/providers/confirm-dialog-provider'
import { QrCode, Link as LinkIcon, Image as ImageIcon, Trash2, MoreVertical, Copy, Edit, X, Users, CalendarDays, LayoutList, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { appendSlugSuffix, buildEventSlugBase } from '@/lib/seo/slug'
import { MAX_CAPTION_CHARS } from '@/lib/posterCaption'
import { savePosterUpdate, uploadPosterImage, validatePosterFile } from '@/lib/posterUpload'
import { toast } from 'sonner'
import type { RecurrenceConfig } from '@/components/RecurrencePicker'
import { EventsMonthCalendar } from '@/components/EventsMonthCalendar'
import { CancelEventDialog, type SeriesCancelScope } from '@/components/CancelEventDialog'
import { EventFormDialog } from '@/components/events/EventFormDialog'
import { EventFormFields } from '@/components/events/EventFormFields'
import {
  describeEarlyRegistrationSaveError,
  earlyRegistrationFreeFormValues,
  earlyRegistrationFreePayload,
} from '@/lib/earlyRegistrationFree'
import type { EventbriteExistingEvent, EventbriteImportDraft } from '@/lib/eventbrite'
import {
  computeDurationMinutes,
  computeEndTime,
  emptyEventFormValues,
  eventTicketMode,
  hoursToMinutes,
  minutesToHoursString,
  toLocalDateTimeString,
  type EventFormValues,
  type EventFormVenue,
  type VarietyArtTypeDraft,
} from '@/lib/eventForm'
import {
  buildEventCreationQuota,
  describeEventCreationError,
  hasUnlimitedEventCreation,
  type EventCreationQuota,
} from '@/lib/eventCreationLimit'
import {
  MAX_TICKET_TIERS,
  duplicateTicketTierDrafts,
  newTicketTierDraft,
  ticketTierToDraft,
  totalTicketCapacity,
  validateTicketTierDrafts,
  type TicketTier,
  type TicketTierDraft,
  type TicketTierInput,
} from '@/lib/ticketTiers'
import { loadEventTicketTiers, saveEventTicketTiers, ticketTierUpgradeAvailable } from '@/lib/ticketTiersStore'

type Venue = EventFormVenue

function matchesManageListTab(event: Event, tab: 'upcoming' | 'past') {
  const cancelled = event.status === 'cancelled'
  const isFuture = new Date(event.date) >= new Date()
  if (tab === 'upcoming') return isFuture && !cancelled
  return !isFuture || cancelled
}

export default function EventManagementPage() {
  const { confirm } = useConfirmDialog()
  const [events, setEvents] = useState<Event[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [showEditForm, setShowEditForm] = useState(false)
  const [editingEvent, setEditingEvent] = useState<Event | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [userRole, setUserRole] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'upcoming' | 'past'>('upcoming')
  const [eventsView, setEventsView] = useState<'list' | 'calendar'>('list')
  const [cancelTarget, setCancelTarget] = useState<Event | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [venues, setVenues] = useState<Venue[]>([])
  const [posterUploadingId, setPosterUploadingId] = useState<string | null>(null)
  const [posterCaptionDraft, setPosterCaptionDraft] = useState<{
    eventId: string
    file: File
    previewUrl: string
    caption: string
  } | null>(null)
  const [posterCaptionLoadingId, setPosterCaptionLoadingId] = useState<string | null>(null)
  const [posterJobSummary, setPosterJobSummary] = useState<Record<string, { posted: number; failed: number; pending: number; skipped: number }>>({})
  const [posterPublishMeta, setPosterPublishMeta] = useState<Record<string, { count: number; lastPublishedAt: string | null }>>({})
  const router = useRouter()
  const [languageSuggestions, setLanguageSuggestions] = useState<string[]>([])
  const [varietyArtTypes, setVarietyArtTypes] = useState<VarietyArtTypeDraft[]>([])
  /** Ticket types being edited in the open form (only used when tickets are sold in the app). */
  const [ticketTiers, setTicketTiers] = useState<TicketTierDraft[]>([])
  /** How many events this person may create. null until their role has loaded. */
  const [quota, setQuota] = useState<EventCreationQuota | null>(null)
  /** False until sql/ticket_tiers_migration.sql has been run: one plain ticket type per event. */
  const [ticketUpgradeAvailable, setTicketUpgradeAvailable] = useState(true)

  const processedManageQueryRef = useRef<{ edit?: string; duplicate?: string; create?: boolean }>({})
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const posterInputRefs = useRef<Record<string, HTMLInputElement | null>>({})

  /** Set by the Eventbrite import to open "request a venue" with the imported venue filled in. */
  const [venueRequestPrefill, setVenueRequestPrefill] = useState<{ name: string; address: string } | null>(null)
  const [communitySubmissionEnabled, setCommunitySubmissionEnabled] = useState(false)
  const [eventbriteOpen, setEventbriteOpen] = useState(false)
  const [eventbriteUrlInput, setEventbriteUrlInput] = useState('')
  const [eventbriteImporting, setEventbriteImporting] = useState(false)
  const [eventbriteImportNote, setEventbriteImportNote] = useState<string | null>(null)
  const [eventbriteExisting, setEventbriteExisting] = useState<EventbriteExistingEvent | null>(null)

  // Recurring series state
  const [isRecurring, setIsRecurring] = useState(false)
  const [seriesEditScope, setSeriesEditScope] = useState<'this' | 'this_and_following' | 'all'>('this')
  const [recurrenceConfig, setRecurrenceConfig] = useState<RecurrenceConfig>({
    recurrence_type: 'weekly',
    day_of_week: 4, // Thursday default
    week_of_month: 1,
    start_time_local: '20:00',
    horizon_weeks: 12,
  })

  const [formData, setFormData] = useState<EventFormValues>(emptyEventFormValues)

  function sanitizeLanguage(input: string): string {
    const trimmed = input.trim()
    if (!trimmed) return ''
    return trimmed.replace(/\s+/g, ' ')
  }

  async function getUniqueEventSlug(baseSlug: string, currentEventId?: string): Promise<string> {
    const base = baseSlug || 'event'
    let candidate = base
    let attempt = 0
    while (attempt < 25) {
      let query = supabase.from('events').select('id').eq('slug', candidate).limit(1)
      if (currentEventId) query = query.neq('id', currentEventId)
      const { data } = await query
      if (!data || data.length === 0) return candidate
      attempt += 1
      candidate = appendSlugSuffix(base, String(attempt))
    }
    return appendSlugSuffix(base, String(Date.now()))
  }

  function normalizeLanguages(): string[] {
    const deduped = formData.languages
      .map((lang) => sanitizeLanguage(lang))
      .filter(Boolean)
      .filter((lang, idx, arr) => arr.findIndex((l) => l.toLowerCase() === lang.toLowerCase()) === idx)

    if (!deduped.some((lang) => lang.toLowerCase() === 'english')) {
      deduped.unshift('English')
    }
    return deduped
  }

  function validateVarietyTypes(): { ok: boolean; error?: string } {
    const normalized = varietyArtTypes
      .map((item) => ({
        name: item.art_type_name.trim(),
        slots: Number(item.slot_capacity || 0),
      }))
      .filter((item) => item.name.length > 0)

    if (normalized.length === 0) {
      return { ok: true }
    }
    if (normalized.length > 5) {
      return { ok: false, error: 'You can configure up to 5 art performance types.' }
    }
    const totalSlots = normalized.reduce((sum, item) => sum + item.slots, 0)
    if (
      !formData.variety_use_max_attendees &&
      (totalSlots <= 0 || normalized.some((item) => !Number.isFinite(item.slots) || item.slots < 1))
    ) {
      return { ok: false, error: 'Each art type must have at least 1 performance slot.' }
    }
    const names = normalized.map((item) => item.name.toLowerCase())
    if (new Set(names).size !== names.length) {
      return { ok: false, error: 'Art type names must be unique.' }
    }
    return { ok: true }
  }

  async function saveEventArtTypes(eventId: string): Promise<Error | null> {
    const isVarietyOpenMic =
      formData.event_type === 'open_mic' && formData.open_mic_type === 'variety_arts_open_mic'

    if (!isVarietyOpenMic) {
      const { error } = await supabase.from('event_art_types').delete().eq('event_id', eventId)
      return error ? new Error(error.message) : null
    }

    const maxAttendeesForVariety = Math.max(1, Number(formData.max_attendees || 1))
    const cleaned = varietyArtTypes
      .map((item) => ({
        id: item.id,
        art_type_name: item.art_type_name.trim(),
        slot_capacity: formData.variety_use_max_attendees
          ? maxAttendeesForVariety
          : Math.max(1, Number(item.slot_capacity || 1)),
      }))
      .filter((item) => item.art_type_name.length > 0)
      .slice(0, 5)

    if (cleaned.length === 0) {
      cleaned.push({
        id: undefined,
        art_type_name: 'Open',
        slot_capacity: maxAttendeesForVariety,
      })
    }

    const { error: deleteError } = await supabase.from('event_art_types').delete().eq('event_id', eventId)
    if (deleteError) return new Error(deleteError.message)
    if (cleaned.length > 0) {
      const { error: insertError } = await supabase.from('event_art_types').insert(
        cleaned.map((item) => ({
          event_id: eventId,
          art_type_name: item.art_type_name,
          slot_capacity: item.slot_capacity,
        }))
      )
      if (insertError) return new Error(insertError.message)
    }
    return null
  }

  useEffect(() => {
    checkAccess()
    loadVenues()
    void ticketTierUpgradeAvailable(supabase).then(setTicketUpgradeAvailable)
  }, [])

  async function checkAccess() {
    const { data: { user } } = await supabase.auth.getUser()
    
    if (!user) {
      router.push('/login')
      return
    }

    // Check user role
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (error || !profile) {
      router.push('/dashboard')
      return
    }

    // Anyone signed in can create events. Event creators, admins and community
    // organisers have no limit; everyone else gets a fixed number (see lib/eventCreationLimit).
    setUserRole(profile.role)
    await Promise.all([loadCommunitySubmissionFlag(), refreshQuota(user.id, profile.role)])
    loadEvents()
  }

  async function refreshQuota(userId: string, platformRole: string | null) {
    const [membershipsResult, countResult] = await Promise.all([
      supabase.from('community_members').select('role').eq('user_id', userId),
      supabase
        .from('events')
        .select('id', { count: 'exact', head: true })
        .eq('created_by', userId)
        .or('status.is.null,status.neq.cancelled'),
    ])
    const communityRoles = ((membershipsResult.data || []) as { role: string | null }[]).map((row) => row.role)
    setQuota(
      buildEventCreationQuota({
        unlimited: hasUnlimitedEventCreation({ platformRole, communityRoles }),
        used: countResult.count || 0,
      }),
    )
  }

  /** Re-counts the person's events after one is created or cancelled, and tells the nav bar. */
  async function refreshOwnEventCount() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    await refreshQuota(user.id, userRole)
    // `Event` in this file is the app's event type, so the DOM class is reached through `window`.
    window.dispatchEvent(new window.Event('own-events-changed'))
  }

  function openCreateForm() {
    if (quota && !quota.canCreate) {
      toast.error(
        `You've used all ${quota.limit} of your events. Cancel one you no longer need, or apply to become an event creator for unlimited events.`,
      )
      return
    }
    resetFormData()
    setShowCreateForm(true)
  }

  async function loadCommunitySubmissionFlag() {
    // Default OFF unless explicitly enabled by a super admin.
    setCommunitySubmissionEnabled(false)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData.session?.access_token
      if (!accessToken) return

      const response = await fetch('/api/admin/debug/event-submission', {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!response.ok) return
      const result = await response.json().catch(() => ({}))
      setCommunitySubmissionEnabled(Boolean(result.enabled))
    } catch {
      // Keep default OFF if debug flag cannot be read.
      setCommunitySubmissionEnabled(false)
    }
  }

  async function loadEvents() {
    setLoading(true)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    let data: any[] | null = null
    let error: any = null

    if (userRole === 'admin') {
      // Platform admins see all events.
      const result = await supabase
        .from('events')
        .select('*, venue_id')
        .order('date', { ascending: true })
      data = result.data
      error = result.error
    } else {
      // For event_creator (and co-admins who have that profile role):
      // show own events + events from communities where they are co_admin/admin.
      const ownEventsResult = await supabase
        .from('events')
        .select('*, venue_id')
        .eq('created_by', user.id)
        .order('date', { ascending: true })

      const ownEvents: any[] = ownEventsResult.data ?? []

      // Find communities where this user is co_admin or admin.
      const { data: adminMemberships } = await supabase
        .from('community_members')
        .select('community_id')
        .eq('user_id', user.id)
        .in('role', ['admin', 'co_admin'])

      const adminCommunityIds = (adminMemberships ?? []).map((m: any) => m.community_id as string)

      let communityEvents: any[] = []
      if (adminCommunityIds.length > 0) {
        const { data: links } = await supabase
          .from('event_communities')
          .select('event_id')
          .in('community_id', adminCommunityIds)
          .in('status', ['approved', 'pending'])

        const communityEventIds = [...new Set((links ?? []).map((l: any) => l.event_id as string))]

        // Remove IDs already in ownEvents to avoid duplicates.
        const ownIds = new Set(ownEvents.map((e: any) => e.id as string))
        const extraIds = communityEventIds.filter((eid) => !ownIds.has(eid))

        if (extraIds.length > 0) {
          const { data: extraEvents } = await supabase
            .from('events')
            .select('*, venue_id')
            .in('id', extraIds)
            .order('date', { ascending: true })
          communityEvents = extraEvents ?? []
        }
      }

      // Merge and sort by date.
      const merged = [...ownEvents, ...communityEvents].sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
      )
      data = merged
      error = ownEventsResult.error
    }

    if (!error && data) {
      setEvents(data)
      await loadPosterJobSummary((data || []).map((item: any) => item.id))
      await loadPosterPublishMeta((data || []).map((item: any) => item.id))

      // Compute top-2 non-English language suggestions from creator's past multilingual events
      const langFreq: Record<string, number> = {}
      for (const ev of data as any[]) {
        if (ev.is_multilingual && Array.isArray(ev.languages)) {
          for (const lang of ev.languages as string[]) {
            if (lang.toLowerCase() !== 'english') {
              langFreq[lang] = (langFreq[lang] ?? 0) + 1
            }
          }
        }
      }
      const top2 = Object.entries(langFreq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([lang]) => lang)
      setLanguageSuggestions(top2)
    }
    setLoading(false)
  }

  async function loadPosterJobSummary(eventIds: string[]) {
    if (eventIds.length === 0) {
      setPosterJobSummary({})
      return
    }
    const { data } = await supabase
      .from('social_post_jobs')
      .select('event_id, status')
      .in('event_id', eventIds)
      .order('created_at', { ascending: false })

    const summary: Record<string, { posted: number; failed: number; pending: number; skipped: number }> = {}
    for (const id of eventIds) {
      summary[id] = { posted: 0, failed: 0, pending: 0, skipped: 0 }
    }
    for (const row of data || []) {
      if (!summary[row.event_id]) continue
      if (row.status === 'posted') summary[row.event_id].posted += 1
      if (row.status === 'failed') summary[row.event_id].failed += 1
      if (row.status === 'pending' || row.status === 'processing') summary[row.event_id].pending += 1
      if (row.status === 'skipped') summary[row.event_id].skipped += 1
    }
    setPosterJobSummary(summary)
  }

  async function loadPosterPublishMeta(eventIds: string[]) {
    if (eventIds.length === 0) {
      setPosterPublishMeta({})
      return
    }

    const { data } = await supabase
      .from('poster_publish_history')
      .select('event_id, published_at')
      .in('event_id', eventIds)
      .order('published_at', { ascending: false })

    const meta: Record<string, { count: number; lastPublishedAt: string | null }> = {}
    for (const id of eventIds) {
      meta[id] = { count: 0, lastPublishedAt: null }
    }
    for (const row of data || []) {
      if (!meta[row.event_id]) continue
      meta[row.event_id].count += 1
      if (!meta[row.event_id].lastPublishedAt) {
        meta[row.event_id].lastPublishedAt = row.published_at
      }
    }
    setPosterPublishMeta(meta)
  }

  async function loadVenues() {
    try {
      const { data: venuesData, error: venuesError } = await supabase
        .from('venues')
        .select('id, name, address, status')
        .in('status', ['approved', 'pending'])
        .order('name', { ascending: true })

      if (venuesError) throw venuesError
      setVenues((venuesData || []).map((v: any) => ({
        id: v.id,
        name: v.status === 'pending' ? `${v.name} (pending approval)` : v.name,
        address: v.address,
      })))
    } catch (error: any) {
      console.error('Error loading venues:', error)
    }
  }

  function patchFormData(patch: Partial<EventFormValues>) {
    setFormData((prev) => ({ ...prev, ...patch }))
  }

  function resetFormData() {
    setFormData(emptyEventFormValues())
    setVarietyArtTypes([])
    setTicketTiers([])
    setIsRecurring(false)
    setVenueRequestPrefill(null)
    setEventbriteOpen(false)
    setEventbriteUrlInput('')
    setEventbriteImporting(false)
    setEventbriteImportNote(null)
    setEventbriteExisting(null)
  }

  /** A venue the organiser just requested: add it to the list and select it. */
  function handleVenueRequested(venue: Venue) {
    setVenues((prev) => [...prev, venue])
    patchFormData({ venue_id: venue.id })
  }

  function closeCreateForm() {
    setShowCreateForm(false)
    resetFormData()
  }

  function closeEditForm() {
    setShowEditForm(false)
    setEditingEvent(null)
    resetFormData()
  }

  function normalizeVenueName(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  }

  function matchVenueFromImport(name: string | null, address: string | null): Venue | null {
    const needle = normalizeVenueName(name || '')
    if (!needle) return null
    const exact = venues.find((venue) => normalizeVenueName(venue.name) === needle)
    if (exact) return exact
    const partial = venues.find((venue) => {
      const haystack = normalizeVenueName(`${venue.name} ${venue.address}`)
      return haystack.includes(needle) || needle.includes(normalizeVenueName(venue.name))
    })
    if (partial) return partial
    if (!address) return null
    const addressNeedle = normalizeVenueName(address)
    return venues.find((venue) => normalizeVenueName(venue.address) === addressNeedle) || null
  }

  function applyEventbriteDraft(draft: EventbriteImportDraft) {
    const start = new Date(draft.startIso)
    const localStart = toLocalDateTimeString(start)
    const localEnd = draft.endIso ? toLocalDateTimeString(new Date(draft.endIso)) : computeEndTime(localStart, 120)
    const durationMinutes = computeDurationMinutes(localStart, localEnd) || 120
    const primaryTicket = draft.tickets[0]
    const matchedVenue = matchVenueFromImport(draft.venueName, draft.venueAddress)

    // Bring over every Eventbrite ticket type when the database can store several;
    // otherwise just the first, which is all a single-ticket event can hold.
    const importableTickets = ticketUpgradeAvailable ? draft.tickets.slice(0, MAX_TICKET_TIERS) : draft.tickets.slice(0, 1)
    const usedNames = new Set<string>()
    const importedTiers = importableTickets.map((ticket, index) => {
      // Ticket type names must be unique in the app; Eventbrite does not require that.
      let name = (ticket.name || '').trim() || 'General Admission'
      if (usedNames.has(name.toLowerCase())) name = `${name} (${index + 1})`
      usedNames.add(name.toLowerCase())
      return newTicketTierDraft({
        name,
        price: (ticket.priceCents / 100).toFixed(2),
        quantity: String(ticket.quantity || 50),
      })
    })
    const tiers = importedTiers.length > 0 ? importedTiers : [newTicketTierDraft({ price: '0.00', quantity: '50' })]
    setTicketTiers(tiers)

    setFormData((prev) => ({
      ...prev,
      title: draft.title,
      description: draft.description || draft.title,
      event_type: 'booked_show',
      cancellation_hours: '24',
      tickets_enabled: true,
      external_event: false,
      external_ticket_url: draft.eventbriteUrl,
      credits_required: '0',
      date: localStart,
      end_time: localEnd,
      duration_hours: minutesToHoursString(durationMinutes),
      venue_id: matchedVenue?.id || '',
      eventbrite_id: draft.eventbriteId,
      eventbrite_url: draft.eventbriteUrl,
      poster_url: draft.posterUrl || '',
    }))

    const notes: string[] = []
    if (draft.source === 'public_page') {
      notes.push('Details came from the public Eventbrite page. Double-check times and ticket price.')
    }
    if (draft.tickets.length > tiers.length) {
      notes.push(
        tiers.length === 1
          ? `Eventbrite has ${draft.tickets.length} ticket types. We loaded ${primaryTicket?.name || 'General Admission'} — check the price and quantity before creating.`
          : `Eventbrite has ${draft.tickets.length} ticket types. We loaded the first ${tiers.length} — check them before creating.`
      )
    } else if (tiers.length > 1) {
      notes.push(`Loaded ${tiers.length} ticket types from Eventbrite. Check the prices and quantities before creating.`)
    } else {
      notes.push('Tickets are set to sell in the app. You can change the price and quantity, or choose "Sold elsewhere" to sell on Eventbrite instead.')
    }
    if (matchedVenue) {
      notes.push(`Matched venue: ${matchedVenue.name}.`)
    } else if (draft.venueName) {
      notes.push(`Eventbrite venue: ${draft.venueName}${draft.venueAddress ? ` — ${draft.venueAddress}` : ''}. Pick a matching venue or request it.`)
      setVenueRequestPrefill({ name: draft.venueName, address: draft.venueAddress || '' })
    } else {
      notes.push('No venue was found on Eventbrite. Pick one below.')
    }
    setEventbriteImportNote(notes.join(' '))
  }

  async function handleImportEventbrite() {
    const url = eventbriteUrlInput.trim()
    if (!url) {
      toast.error('Paste an Eventbrite event link first')
      return
    }
    setEventbriteImporting(true)
    setEventbriteExisting(null)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData.session?.access_token
      if (!accessToken) throw new Error('Not authenticated')

      const response = await fetch('/api/events/import-eventbrite', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ url }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(payload.error || 'Could not import that Eventbrite listing')
      }

      const draft = payload.draft as EventbriteImportDraft | undefined
      const existing = (payload.existingEvent as EventbriteExistingEvent | null) || null
      if (existing) {
        setEventbriteExisting(existing)
        toast.info(`This Eventbrite listing is already in the app as "${existing.title}".`)
        return
      }
      if (!draft) throw new Error('Eventbrite did not return event details')
      applyEventbriteDraft(draft)
      toast.success('Eventbrite details loaded. Review them, then create the event.')
    } catch (error) {
      console.error('Eventbrite import failed:', error)
      toast.error(error instanceof Error ? error.message : 'Could not import that Eventbrite listing')
    } finally {
      setEventbriteImporting(false)
    }
  }

  /** "Venue name, address" for the selected venue — stored on the event as its location text. */
  function selectedVenueLocation(): string {
    const selectedVenue = venues.find((v) => v.id === formData.venue_id)
    return selectedVenue ? `${selectedVenue.name}, ${selectedVenue.address}` : ''
  }

  function varietyArtTypesPayload() {
    return varietyArtTypes
      .map((item) => ({
        art_type_name: item.art_type_name.trim(),
        slot_capacity: formData.variety_use_max_attendees
          ? Math.max(1, Number(formData.max_attendees || 1))
          : Math.max(1, Number(item.slot_capacity || 1)),
      }))
      .filter((item) => item.art_type_name.length > 0)
      .slice(0, 5)
  }

  /**
   * Checks what the browser's own field validation cannot. Returns the ticket
   * types to save (null when tickets are not sold in the app) or the problem to show.
   */
  function validateEventForm(
    options: { skipTickets?: boolean } = {},
  ): { ok: true; ticketInputs: TicketTierInput[] | null } | { ok: false; error: string } {
    if (!formData.venue_id) return { ok: false, error: 'Please select a venue' }

    const ticketMode = options.skipTickets ? 'none' : eventTicketMode(formData)
    if (ticketMode === 'external' && !formData.external_ticket_url.trim()) {
      return { ok: false, error: 'Please provide an external ticket link' }
    }

    let ticketInputs: TicketTierInput[] | null = null
    if (ticketMode === 'in_app') {
      const startDate = formData.date ? new Date(formData.date) : null
      const result = validateTicketTierDrafts(ticketTiers, {
        forceFree: formData.tickets_redeemable_credits_enabled,
        eventStartIso: startDate && !Number.isNaN(startDate.getTime()) ? startDate.toISOString() : null,
      })
      if (!result.ok) return result
      ticketInputs = result.tiers
    }

    if (formData.is_multilingual && normalizeLanguages().length < 2) {
      return { ok: false, error: 'Add at least one additional language for multilingual events.' }
    }

    const isVarietyOpenMic =
      formData.event_type === 'open_mic' && formData.open_mic_type === 'variety_arts_open_mic'
    if (isVarietyOpenMic) {
      const validity = validateVarietyTypes()
      if (!validity.ok) return { ok: false, error: validity.error || 'Please fix variety slot configuration' }
    }

    return { ok: true, ticketInputs }
  }

  /** Event columns that are written the same way when creating and when updating. */
  function buildEventFields(location: string, ticketInputs: TicketTierInput[] | null) {
    const isBookedShow = formData.event_type === 'booked_show'
    const ticketMode = eventTicketMode(formData)
    const isTicketed = ticketMode !== 'none'
    const endTimeValue = formData.end_time || computeEndTime(formData.date, hoursToMinutes(formData.duration_hours))

    // Tickets sold in the app: the audience capacity is the number of tickets on
    // offer, so organisers set one number instead of two that can disagree.
    let audienceCapacity = 0
    if (ticketMode === 'in_app' && ticketInputs) audienceCapacity = totalTicketCapacity(ticketInputs)
    else if (ticketMode === 'external') audienceCapacity = parseInt(formData.audience_capacity || '15')

    return {
      title: formData.title,
      description: formData.description,
      theme: formData.theme || null,
      rating: formData.rating || '18+',
      event_type: formData.event_type || 'open_mic',
      open_mic_type: formData.event_type === 'open_mic' ? (formData.open_mic_type || 'comedy_open_mic') : null,
      variety_use_max_attendees:
        formData.event_type === 'open_mic' && formData.open_mic_type === 'variety_arts_open_mic'
          ? !!formData.variety_use_max_attendees
          : false,
      is_multilingual: !!formData.is_multilingual,
      languages: normalizeLanguages(),
      tickets_enabled: !!formData.tickets_enabled,
      external_event: !!formData.external_event,
      external_ticket_url: formData.tickets_enabled && formData.external_event
        ? formData.external_ticket_url || null
        : null,
      date: new Date(formData.date).toISOString(),
      end_time: endTimeValue ? new Date(endTimeValue).toISOString() : null,
      venue_id: formData.venue_id || null,
      location,
      credits_required: isBookedShow ? 0 : parseInt(formData.credits_required),
      ...earlyRegistrationFreePayload({
        eventType: formData.event_type,
        enabled: formData.early_registration_free_enabled,
        days: formData.early_registration_free_days,
      }),
      audience_capacity: audienceCapacity,
      audience_deposit_credits: isTicketed && formData.tickets_redeemable_credits_enabled
        ? parseInt(formData.tickets_redeemable_credits_amount || '5')
        : 0,
      food_coupon_enabled: !isBookedShow && !!formData.food_coupon_enabled,
      spot_fee_credits: !isBookedShow && formData.food_coupon_enabled ? parseInt(formData.spot_fee_credits || '0') : 0,
      food_coupon_value_cents: !isBookedShow && formData.food_coupon_enabled ? parseInt(formData.food_coupon_value_cents || '0') : 0,
      food_coupon_expires_hours: !isBookedShow && formData.food_coupon_enabled ? parseInt(formData.food_coupon_expires_hours || '24') : 24,
      max_attendees: formData.max_attendees ? parseInt(formData.max_attendees) : null,
      // Open mics: spot cancellation policy. Booked shows: ticket cancellation policy (defaults to 24h).
      cancellation_hours: parseInt(formData.cancellation_hours) || (isBookedShow ? 24 : 4),
      registration_opens_at: formData.open_registration_now
        ? null
        : formData.registration_opens_at
          ? new Date(formData.registration_opens_at).toISOString()
          : null,
    }
  }

  /** Saves the event's ticket types and says so if an optional setting could not be stored. */
  async function saveTicketTypes(eventId: string, ticketInputs: TicketTierInput[] | null) {
    if (!ticketInputs) return
    const { extrasSaved } = await saveEventTicketTiers(supabase, eventId, ticketInputs)
    if (!extrasSaved) {
      toast.warning(
        'Ticket names, prices and quantities were saved. Descriptions, sales dates, per-order limits and pausing were not — the ticket upgrade has not been set up yet.',
        { duration: 8000 },
      )
    }
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault()
    if (quota && !quota.canCreate) {
      toast.error(
        `You've used all ${quota.limit} of your events. Cancel one you no longer need, or apply to become an event creator for unlimited events.`,
      )
      return
    }
    setSubmitting(true)

    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not authenticated')

      // A series is created without tickets; they are added per date afterwards.
      const validation = validateEventForm({ skipTickets: isRecurring })
      if (!validation.ok) {
        toast.error(validation.error)
        return
      }

      const location = selectedVenueLocation()
      const isVarietyOpenMic =
        formData.event_type === 'open_mic' && formData.open_mic_type === 'variety_arts_open_mic'

      // ── Recurring series path ───────────────────────────────────────────────
      if (isRecurring) {
        if (!recurrenceConfig.start_time_local) {
          toast.error('Please set a start time for the recurring series')
          return
        }
        const { data: sessionData } = await supabase.auth.getSession()
        const accessToken = sessionData.session?.access_token
        if (!accessToken) throw new Error('Not authenticated')

        const res = await fetch('/api/event-series', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({
            ...recurrenceConfig,
            title: formData.title,
            description: formData.description || null,
            venue_id: formData.venue_id || null,
            location,
            credits_required: parseInt(formData.credits_required) || 0,
            ...earlyRegistrationFreePayload({
              eventType: formData.event_type,
              enabled: formData.early_registration_free_enabled,
              days: formData.early_registration_free_days,
            }),
            max_attendees: formData.max_attendees ? parseInt(formData.max_attendees) : null,
            cancellation_hours: parseInt(formData.cancellation_hours) || 24,
            event_type: formData.event_type || 'open_mic',
            open_mic_type: formData.event_type === 'open_mic' ? (formData.open_mic_type || 'comedy_open_mic') : null,
            rating: formData.rating || '18+',
            theme: formData.theme || null,
            duration_minutes: hoursToMinutes(formData.duration_hours),
            start_from: new Date(formData.date).toISOString(),
            art_types: isVarietyOpenMic ? varietyArtTypesPayload() : [],
            variety_use_max_attendees: isVarietyOpenMic ? !!formData.variety_use_max_attendees : false,
          }),
        })

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}))
          throw new Error(errBody.error || 'Failed to create recurring series')
        }

        const { eventIds } = await res.json()
        toast.success(`Recurring series created with ${eventIds?.length ?? 0} upcoming occurrences!`)
        closeCreateForm()
        loadEvents()
        void refreshOwnEventCount()
        return
      }
      // ── End recurring series path ───────────────────────────────────────────

      const slugBase = buildEventSlugBase(formData.title, location, new Date(formData.date).toISOString())
      const slug = await getUniqueEventSlug(slugBase)
      const eventData = {
        slug,
        ...buildEventFields(location, validation.ticketInputs),
        eventbrite_id: formData.eventbrite_id || null,
        eventbrite_url: formData.eventbrite_url || null,
        poster_url: formData.poster_url || null,
        created_by: user.id,
        host_user_id: user.id,
        // Community approval flow is controlled by a super-admin debug toggle.
        status: userRole === 'admin' || !communitySubmissionEnabled ? 'active' : 'pending_approval',
      }

      const { data, error } = await supabase
        .from('events')
        .insert(eventData)
        .select()
        .single()

      if (error) {
        console.error('Error creating event:', error)
        if (String(error.code) === '23505' && String(error.message || '').includes('eventbrite')) {
          throw new Error('This Eventbrite event is already in the app.')
        }
        const creationError = describeEventCreationError(error)
        if (creationError) throw new Error(creationError)
        throw error
      }

      const artTypeError = await saveEventArtTypes(data.id)
      if (artTypeError) {
        console.error('Error saving variety art types:', artTypeError)
        throw artTypeError
      }

      // The event exists from here on. If its tickets fail to save, say so and
      // carry on rather than leaving the form open, where a retry would create a
      // second copy of the event.
      let ticketSaveError: string | null = null
      try {
        await saveTicketTypes(data.id, validation.ticketInputs)
      } catch (ticketError) {
        console.error('Error saving ticket types:', ticketError)
        ticketSaveError = ticketError instanceof Error ? ticketError.message : 'Unknown error'
      }

      if (communitySubmissionEnabled && userRole !== 'admin') {
        // Primary community = first event_creator membership by join date, then co_admin, then admin.
        // Only the primary community is linked on create; additional communities are added later from the event.
        let primaryCommunityId: string | null = null
        try {
          const { data: creatorMemberships } = await supabase
            .from('community_members')
            .select('community_id, role, joined_at')
            .eq('user_id', user.id)
            .in('role', ['event_creator', 'co_admin', 'admin'])

          if (creatorMemberships && creatorMemberships.length > 0) {
            const roleRank = (r: string) =>
              r === 'event_creator' ? 0 : r === 'co_admin' ? 1 : r === 'admin' ? 2 : 3
            const sorted = [...creatorMemberships].sort((a, b) => {
              const dr = roleRank(a.role) - roleRank(b.role)
              if (dr !== 0) return dr
              const ta = a.joined_at ? new Date(a.joined_at).getTime() : 0
              const tb = b.joined_at ? new Date(b.joined_at).getTime() : 0
              return ta - tb
            })
            primaryCommunityId = sorted[0].community_id
            const commSession = await supabase.auth.getSession()
            const accessToken = commSession.data.session?.access_token
            if (accessToken && sorted[0]) {
              const res = await fetch(`/api/communities/${sorted[0].community_id}/submit-event`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
                body: JSON.stringify({ eventId: data.id, isPrimary: true }),
              }).catch((err) => {
                console.warn('submit-event fetch error:', err)
                return null
              })
              if (res && !res.ok) {
                const errBody = await res.json().catch(() => ({}))
                console.warn(`submit-event failed for primary community ${sorted[0].community_id}:`, errBody)
              }
            }
          }
        } catch (communityErr) {
          console.warn('Failed to link event to communities:', communityErr)
        }

        // Notify community admins in the background (does not block create confirmation).
        const submittedTitle = formData.title
        void (async () => {
          try {
            if (primaryCommunityId) {
              const { data: communityAdmins } = await supabase
                .from('community_members')
                .select('user_id')
                .eq('community_id', primaryCommunityId)
                .in('role', ['admin', 'co_admin'])
              for (const admin of (communityAdmins || []) as { user_id: string }[]) {
                await supabase.rpc('create_notification', {
                  p_user_id: admin.user_id,
                  p_type: 'event_pending_approval',
                  p_title: 'New Event Awaiting Approval',
                  p_message: `"${submittedTitle}" has been submitted and is waiting for your review.`,
                  p_related_booking_id: null,
                  p_related_event_id: data.id,
                }).then(null, () => null)
              }
            }
          } catch { /* non-blocking */ }
        })()
      }

      const isLiveNow = userRole === 'admin' || !communitySubmissionEnabled
      if (ticketSaveError) {
        toast.error(
          `Event created, but its tickets could not be saved: ${ticketSaveError} Open the event and choose Edit details to add them.`,
          { duration: 10000 },
        )
      } else if (isLiveNow) {
        toast.success('Event created successfully!')
      } else {
        toast.success('Event submitted for review! You\'ll be notified within 24 hours once approved.')
      }
      closeCreateForm()
      void loadEvents()
      void refreshOwnEventCount()

      // Link remaining communities and send member push when auto-approved (server-side).
      void (async () => {
        try {
          const commSession = await supabase.auth.getSession()
          const accessToken = commSession.data.session?.access_token
          if (!accessToken) return
          const ens = await fetch(`/api/events/${data.id}/ensure-community-links`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}` },
          })
          const j = await ens.json().catch(() => ({}))
          if (!ens.ok) {
            console.warn('ensure-community-links:', j)
          } else if (j.communitiesTargeted === 0) {
            toast.info(
              'You are not in any community yet — join a community so this event can appear on performer dashboards.',
              { duration: 6000 }
            )
          }
        } catch (e) {
          console.warn('ensure-community-links failed', e)
        }
      })()
    } catch (error: any) {
      console.error('Full error:', error)
      toast.error('Error: ' + error.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleEditEvent(event: Event) {
    const { data: freshEvent, error: freshError } = await supabase
      .from('events')
      .select('*')
      .eq('id', event.id)
      .single()
    if (freshError) {
      const migrationError = describeEarlyRegistrationSaveError(freshError)
      if (migrationError) toast.error(migrationError)
    }
    const source = (freshEvent || event) as Event
    if (freshEvent && !('early_registration_free_enabled' in freshEvent)) {
      toast.error(
        'Early-registration fields are missing in the database. Run sql/early_registration_free_migration.sql in Supabase.'
      )
    }

    const eventDate = new Date(source.date)
    const localDateTime = toLocalDateTimeString(eventDate)
    
    const regOpensAt = source.registration_opens_at
      ? toLocalDateTimeString(new Date(source.registration_opens_at))
      : ''

    const endTimeValue = (source as any).end_time
      ? toLocalDateTimeString(new Date((source as any).end_time))
      : computeEndTime(localDateTime, 120)
    const durationMinutes = computeDurationMinutes(localDateTime, endTimeValue) || 120

    let tiers: TicketTier[] = []
    try {
      tiers = await loadEventTicketTiers(supabase, source.id)
    } catch (tierError) {
      // Do not open the form without the real tickets: saving it would replace them.
      console.error('Error loading ticket types:', tierError)
      toast.error('Could not load this event\'s tickets. Please try again.')
      return
    }

    const { data: artTypeData } = await supabase
      .from('event_art_types')
      .select('id, art_type_name, slot_capacity')
      .eq('event_id', source.id)
      .order('created_at', { ascending: true })

    const ticketsEnabled = !!(source as any).tickets_enabled
    const externalEvent = !!(source as any).external_event
    const audienceCapacity = Number((source as any).audience_capacity ?? 15) || 0

    let tierDrafts = tiers.map(ticketTierToDraft)
    if (ticketsEnabled && !externalEvent) {
      if (tierDrafts.length === 1 && tiers[0].price_cents === 0 && audienceCapacity > 0) {
        // A single free ticket is reserved through RSVPs, which are capped by the
        // event's audience capacity rather than the ticket quantity. Show that
        // number so saving keeps the cap the event has actually had.
        tierDrafts[0].quantity = String(Math.max(tiers[0].sold, audienceCapacity))
      }
      if (tierDrafts.length === 0) {
        // Tickets were switched on without a ticket row: that has behaved as a free RSVP.
        tierDrafts = [newTicketTierDraft({ price: '0', quantity: String(audienceCapacity > 0 ? audienceCapacity : 50) })]
      }
    }

    const earlyRegistration = earlyRegistrationFreeFormValues(source)

    setEditingEvent(source)
    setFormData({
      title: source.title,
      description: source.description || '',
      theme: source.theme || '',
      rating: (source as any).rating || '18+',
      event_type: (source as any).event_type || 'open_mic',
      open_mic_type: (source as any).open_mic_type || 'comedy_open_mic',
      variety_use_max_attendees: !!(source as any).variety_use_max_attendees,
      is_multilingual: !!(source as any).is_multilingual,
      languages: Array.isArray((source as any).languages) && (source as any).languages.length > 0
        ? (source as any).languages
        : ['English'],
      tickets_enabled: ticketsEnabled,
      external_event: externalEvent,
      external_ticket_url: (source as any).external_ticket_url || '',
      eventbrite_id: source.eventbrite_id || '',
      eventbrite_url: source.eventbrite_url || '',
      poster_url: source.poster_url || '',
      date: localDateTime,
      end_time: endTimeValue,
      duration_hours: minutesToHoursString(durationMinutes),
      venue_id: (source as any).venue_id || '',
      credits_required: source.credits_required.toString(),
      ...earlyRegistration,
      audience_capacity: ((source as any).audience_capacity ?? 15).toString(),
      tickets_redeemable_credits_enabled: Number((source as any).audience_deposit_credits || 0) > 0,
      tickets_redeemable_credits_amount: (((source as any).audience_deposit_credits ?? 5) || 5).toString(),
      food_coupon_enabled: !!(source as any).food_coupon_enabled,
      spot_fee_credits: ((source as any).spot_fee_credits ?? 5).toString(),
      food_coupon_value_cents: ((source as any).food_coupon_value_cents ?? 500).toString(),
      food_coupon_expires_hours: ((source as any).food_coupon_expires_hours ?? 24).toString(),
      max_attendees: source.max_attendees ? source.max_attendees.toString() : '',
      cancellation_hours: source.cancellation_hours.toString(),
      open_registration_now: !source.registration_opens_at,
      registration_opens_at: regOpensAt
    })
    setVarietyArtTypes(
      (artTypeData || []).map((item: any) => ({
        id: item.id,
        art_type_name: item.art_type_name,
        slot_capacity: String(item.slot_capacity),
      }))
    )
    setTicketTiers(tierDrafts)
    setVenueRequestPrefill(null)
    setSeriesEditScope('this')
    setShowEditForm(true)
  }

  async function handleUpdateEvent(e: React.FormEvent) {
    e.preventDefault()
    if (!editingEvent) return

    setSubmitting(true)

    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not authenticated')

      // Check if user can edit this event (must be creator or admin)
      if (userRole === 'event_creator' && editingEvent.created_by !== user.id) {
        throw new Error('You can only edit events you created')
      }

      const validation = validateEventForm()
      if (!validation.ok) {
        toast.error(validation.error)
        return
      }

      const locationValue = selectedVenueLocation()
      const isVarietyOpenMic =
        formData.event_type === 'open_mic' && formData.open_mic_type === 'variety_arts_open_mic'

      const previousMax = editingEvent.max_attendees ?? null
      const nextMax = formData.max_attendees ? parseInt(formData.max_attendees) : null
      const slugBase = buildEventSlugBase(formData.title, locationValue, new Date(formData.date).toISOString())
      const slug = await getUniqueEventSlug(slugBase, editingEvent.id)
      const earlyRegistration = earlyRegistrationFreePayload({
        eventType: formData.event_type,
        enabled: formData.early_registration_free_enabled,
        days: formData.early_registration_free_days,
      })

      const eventData = {
        slug,
        ...buildEventFields(locationValue, validation.ticketInputs),
        updated_at: new Date().toISOString()
      }

      // If this event belongs to a series, use the scoped API
      const seriesId = (editingEvent as any).series_id as string | null
      const occNum = (editingEvent as any).series_occurrence_number as number | null

      if (seriesId && occNum != null) {
        const { data: sessionData } = await supabase.auth.getSession()
        const accessToken = sessionData.session?.access_token
        if (!accessToken) throw new Error('Not authenticated')

        const res = await fetch(`/api/event-series/${seriesId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({
            eventId: editingEvent.id,
            occurrenceNumber: occNum,
            scope: seriesEditScope,
            patch: eventData,
            artTypes: isVarietyOpenMic ? varietyArtTypesPayload() : undefined,
          }),
        })
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}))
          throw new Error(
            describeEarlyRegistrationSaveError(errBody) || errBody.error || 'Failed to update series'
          )
        }

        const { error: earlyError } = await supabase
          .from('events')
          .update(earlyRegistration)
          .eq('id', editingEvent.id)
        if (earlyError) {
          throw new Error(describeEarlyRegistrationSaveError(earlyError) || earlyError.message)
        }

        // Ticket types belong to one date, so they are saved for the date being edited.
        await saveTicketTypes(editingEvent.id, validation.ticketInputs)

        toast.success(
          seriesEditScope === 'this'
            ? 'This occurrence updated.'
            : seriesEditScope === 'this_and_following'
            ? 'This and all following occurrences updated.'
            : 'All occurrences updated.'
        )
        closeEditForm()
        loadEvents()
        return
      }

      const { error } = await supabase
        .from('events')
        .update(eventData)
        .eq('id', editingEvent.id)

      if (error) {
        console.error('Error updating event:', error)
        throw new Error(describeEarlyRegistrationSaveError(error) || error.message)
      }

      const { error: earlyError } = await supabase
        .from('events')
        .update(earlyRegistration)
        .eq('id', editingEvent.id)
      if (earlyError) {
        throw new Error(describeEarlyRegistrationSaveError(earlyError) || earlyError.message)
      }

      const artTypeError = await saveEventArtTypes(editingEvent.id)
      if (artTypeError) {
        console.error('Error saving variety art types:', artTypeError)
        throw artTypeError
      }

      await saveTicketTypes(editingEvent.id, validation.ticketInputs)

      const isVarietyForPromotions =
        formData.event_type === 'open_mic' && formData.open_mic_type === 'variety_arts_open_mic'
      const canPromoteByMaxIncrease =
        !isVarietyForPromotions || (isVarietyForPromotions && formData.variety_use_max_attendees)
      if (canPromoteByMaxIncrease && previousMax !== null && nextMax !== null && nextMax > previousMax) {
        const promotionsNeeded = nextMax - previousMax
        for (let i = 0; i < promotionsNeeded; i += 1) {
          const { data: promoteResult } = await supabase.rpc('promote_waitlist_and_update_positions_scoped', {
            event_uuid: editingEvent.id,
            booking_scope_filter: 'performer',
            event_art_type_uuid: null,
            capacity_limit: nextMax,
            include_all_art_types: isVarietyForPromotions && formData.variety_use_max_attendees,
          })
          if (!promoteResult || !promoteResult.promoted) {
            break
          }
        }
      }

      toast.success('Event updated successfully!')
      closeEditForm()
      loadEvents()

      // Invalidate public page caches so the events listing reflects the change
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      if (token) {
        fetch(`/api/events/${editingEvent.id}/revalidate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ slug: (editingEvent as any).slug }),
        }).catch(() => null)
      }
    } catch (error: any) {
      console.error('Full error:', error)
      toast.error('Error: ' + (describeEarlyRegistrationSaveError(error) || error.message))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCancelEvent(event: Event) {
    setOpenMenuId(null)
    setCancelTarget(event)
  }

  async function submitCancelEvent(scope: SeriesCancelScope) {
    if (!cancelTarget) return

    setCancelling(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('Not authenticated')

      const response = await fetch('/api/cancel-event', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          eventId: cancelTarget.id,
          seriesScope: cancelTarget.series_id ? scope : 'this',
        }),
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error || 'Failed to cancel event')
      }

      const data = await response.json()
      if (data.alreadyCancelled) {
        toast.info('This event is already cancelled.')
        setCancelTarget(null)
        return
      }

      const cancelledEvents = Number(data.cancelledEvents || 1)
      toast.success(
        cancelledEvents > 1
          ? `${cancelledEvents} events cancelled and refunds processed.`
          : 'Event cancelled and refunds processed.'
      )
      const manualRefunds = Number(data.ticketOrdersNeedingManualRefund || 0)
      if (manualRefunds > 0) {
        // Guest orders have no account to receive credits, so someone has to refund them.
        toast.warning(
          `${manualRefunds} ticket order${manualRefunds === 1 ? ' was' : 's were'} not refunded automatically and need a manual refund. Open the event to see which.`,
          { duration: 12000 },
        )
      }
      setCancelTarget(null)
      loadEvents()
      // A cancelled event no longer counts toward the creation limit.
      void refreshOwnEventCount()
    } catch (error: any) {
      console.error('Error cancelling event:', error)
      toast.error('Error: ' + error.message)
    } finally {
      setCancelling(false)
    }
  }

  async function handleDuplicateEvent(event: Event) {
    setOpenMenuId(null)
    if (quota && !quota.canCreate) {
      toast.error(
        `You've used all ${quota.limit} of your events. Cancel one you no longer need, or apply to become an event creator for unlimited events.`,
      )
      return
    }

    const eventDate = new Date(event.date)
    const localDateTime = toLocalDateTimeString(eventDate)
    const endTimeValue = (event as any).end_time
      ? toLocalDateTimeString(new Date((event as any).end_time))
      : computeEndTime(localDateTime, 120)
    const durationMinutes = computeDurationMinutes(localDateTime, endTimeValue) || 120

    let tiers: TicketTier[] = []
    try {
      tiers = await loadEventTicketTiers(supabase, event.id)
    } catch (tierError) {
      console.error('Error loading ticket types:', tierError)
    }

    const { data: artTypeData } = await supabase
      .from('event_art_types')
      .select('art_type_name, slot_capacity')
      .eq('event_id', event.id)
      .order('created_at', { ascending: true })

    resetFormData()
    setFormData({
      title: `${event.title} (Copy)`,
      description: event.description || '',
      theme: event.theme || '',
      rating: (event as any).rating || '18+',
      event_type: (event as any).event_type || 'open_mic',
      open_mic_type: (event as any).open_mic_type || 'comedy_open_mic',
      variety_use_max_attendees: !!(event as any).variety_use_max_attendees,
      is_multilingual: !!(event as any).is_multilingual,
      languages: Array.isArray((event as any).languages) && (event as any).languages.length > 0
        ? (event as any).languages
        : ['English'],
      tickets_enabled: !!(event as any).tickets_enabled,
      external_event: !!(event as any).external_event,
      external_ticket_url: (event as any).external_ticket_url || '',
      eventbrite_id: '',
      eventbrite_url: '',
      poster_url: event.poster_url || '',
      // Clear the date — the user must pick a new one
      date: '',
      end_time: '',
      duration_hours: minutesToHoursString(durationMinutes),
      venue_id: (event as any).venue_id || '',
      credits_required: event.credits_required.toString(),
      ...earlyRegistrationFreeFormValues(event),
      audience_capacity: ((event as any).audience_capacity ?? 15).toString(),
      tickets_redeemable_credits_enabled: Number((event as any).audience_deposit_credits || 0) > 0,
      tickets_redeemable_credits_amount: (((event as any).audience_deposit_credits ?? 5) || 5).toString(),
      food_coupon_enabled: !!(event as any).food_coupon_enabled,
      spot_fee_credits: ((event as any).spot_fee_credits ?? 5).toString(),
      food_coupon_value_cents: ((event as any).food_coupon_value_cents ?? 500).toString(),
      food_coupon_expires_hours: ((event as any).food_coupon_expires_hours ?? 24).toString(),
      max_attendees: event.max_attendees ? event.max_attendees.toString() : '',
      cancellation_hours: event.cancellation_hours.toString(),
      open_registration_now: true,
      registration_opens_at: '',
    })
    setVarietyArtTypes(
      (artTypeData || []).map((item: any) => ({
        art_type_name: item.art_type_name,
        slot_capacity: String(item.slot_capacity),
      }))
    )
    // Same ticket types as the original, with nothing sold and no sales dates.
    const copiedTiers = duplicateTicketTierDrafts(tiers)
    setTicketTiers(ticketUpgradeAvailable ? copiedTiers : copiedTiers.slice(0, 1))
    setShowCreateForm(true)
    toast.info('Fill in a new date and submit to create the duplicate event.')
  }


  useEffect(() => {
    if (!showEditForm) processedManageQueryRef.current.edit = undefined
  }, [showEditForm])

  useEffect(() => {
    if (!showCreateForm) processedManageQueryRef.current.duplicate = undefined
  }, [showCreateForm])

  useEffect(() => {
    if (loading) return
    const params = new URLSearchParams(window.location.search)

    // /events/manage?create=1 (from the dashboard and the nav) opens the create form straight away.
    if (params.get('create') === '1' && !processedManageQueryRef.current.create && quota) {
      processedManageQueryRef.current.create = true
      router.replace('/events/manage', { scroll: false })
      if (!showCreateForm && !showEditForm) openCreateForm()
    }

    if (events.length === 0) return
    const editId = params.get('edit')
    const dupId = params.get('duplicate')

    if (editId && processedManageQueryRef.current.edit !== editId && !showEditForm) {
      const ev = events.find((e) => e.id === editId)
      if (ev) {
        processedManageQueryRef.current.edit = editId
        void handleEditEvent(ev)
        router.replace('/events/manage', { scroll: false })
      }
    }

    if (dupId && processedManageQueryRef.current.duplicate !== dupId && !showCreateForm) {
      const ev = events.find((e) => e.id === dupId)
      if (ev) {
        processedManageQueryRef.current.duplicate = dupId
        handleDuplicateEvent(ev)
        router.replace('/events/manage', { scroll: false })
      }
    }
  }, [loading, events, showEditForm, showCreateForm, router, quota])

  useEffect(() => {
    if (!openMenuId) return
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [openMenuId])

  function closePosterCaptionModal() {
    setPosterCaptionDraft((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl)
      return null
    })
  }

  async function handlePosterUpload(eventId: string, file: File) {
    const validationError = validatePosterFile(file)
    if (validationError) {
      toast.error(validationError)
      return
    }

    const previewUrl = URL.createObjectURL(file)
    setPosterCaptionLoadingId(eventId)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData.session?.access_token
      if (!accessToken) throw new Error('Not authenticated')

      let suggestedCaption = ''
      try {
        const suggestionResponse = await fetch('/api/posters/suggest-caption', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ eventId }),
        })
        const suggestionJson = await suggestionResponse.json().catch(() => ({}))
        if (suggestionResponse.ok && typeof suggestionJson.caption === 'string') {
          suggestedCaption = suggestionJson.caption.slice(0, MAX_CAPTION_CHARS)
        }
      } catch {
        // Keep flow resilient if suggestion fails — user can still edit manually.
      }

      setPosterCaptionDraft({
        eventId,
        file,
        previewUrl,
        caption: suggestedCaption,
      })
    } catch (error: any) {
      URL.revokeObjectURL(previewUrl)
      toast.error(error.message || 'Failed to prepare poster upload')
    } finally {
      setPosterCaptionLoadingId(null)
    }
  }

  async function confirmPosterCaption() {
    const draft = posterCaptionDraft
    if (!draft) return

    setPosterUploadingId(draft.eventId)
    try {
      const publicUrl = await uploadPosterImage(draft.eventId, draft.file)

      const trimmed = draft.caption.trim()
      const result = await savePosterUpdate({
        eventId: draft.eventId,
        action: 'set',
        posterUrl: publicUrl,
        posterCaption: trimmed.length > 0 ? trimmed : null,
      })

      URL.revokeObjectURL(draft.previewUrl)
      setPosterCaptionDraft(null)
      toast.success(`Poster saved. Queued ${result.jobs?.jobsQueued || 0} auto-post job(s).`)
      await loadEvents()
    } catch (error: any) {
      toast.error(error.message || 'Failed to upload poster')
    } finally {
      setPosterUploadingId(null)
    }
  }

  async function handlePosterRemove(eventId: string) {
    const shouldProceed = await confirm({
      title: 'Remove poster?',
      message: 'Remove this event poster?',
      confirmText: 'Remove',
      cancelText: 'Keep',
      variant: 'destructive',
    })
    if (!shouldProceed) return
    setPosterUploadingId(eventId)
    try {
      await savePosterUpdate({ eventId, action: 'remove' })
      await loadEvents()
    } catch (error: any) {
      toast.error(error.message || 'Failed to remove poster')
    } finally {
      setPosterUploadingId(null)
    }
  }

  const calendarItems = useMemo(
    () =>
      events
        .filter((event) => event.status !== 'cancelled')
        .map((event) => {
        const vid = event.venue_id
        const venueName = vid ? venues.find((v) => v.id === vid)?.name : null
        const venueLine =
          venueName ||
          (event.location || '').split(',')[0]?.trim() ||
          event.location ||
          'Venue'
        const badge =
          event.status === 'cancelled'
            ? 'Cancelled'
            : event.status === 'pending_approval'
              ? 'Pending'
              : undefined
        return {
          id: event.id,
          title: event.title,
          startDate: event.date,
          href: `/events/manage/${event.id}`,
          subtitle: venueLine,
          badge,
        }
      }),
    [events, venues]
  )

  if (loading) {
    return (
      <div className="min-h-screen bg-background pb-20">
<div className="max-w-7xl mx-auto px-4 py-6 sm:py-8 sm:px-6 lg:px-8">
          <div className="space-y-4">
            <Skeleton className="h-10 w-48" />
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <Skeleton className="h-64 w-full" />
              <Skeleton className="h-64 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background pb-20">
      {/* Navigation Tabs */}
<div className="max-w-7xl mx-auto px-4 py-6 sm:py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
          <CardTitle className="text-2xl sm:text-3xl font-bold tracking-tight">My Events</CardTitle>
          <Button onClick={openCreateForm} disabled={!!quota && !quota.canCreate}>
            + Create Event
          </Button>
        </div>

        {/* Regular accounts get a fixed number of events; creators and admins never see this. */}
        {quota && !quota.unlimited && (
          <div
            className={cn(
              'mb-6 rounded-lg border-2 px-4 py-3 text-sm',
              quota.canCreate
                ? 'border-blue-200 bg-blue-50 text-blue-800'
                : 'border-yellow-200 bg-yellow-50 text-yellow-800',
            )}
          >
            <p className="font-semibold">
              {quota.canCreate
                ? `${quota.used} of ${quota.limit} events used`
                : `You've used all ${quota.limit} of your events`}
            </p>
            <p className="mt-0.5">
              {quota.canCreate
                ? `You can create ${quota.remaining} more. Cancelled events don't count.`
                : 'Cancel an event you no longer need to free up a spot.'}{' '}
              <Link href="/apply-event-creator" className="font-semibold underline">
                Apply to become an event creator
              </Link>{' '}
              for unlimited events.
            </p>
          </div>
        )}

        {/* Tabs + list/calendar toggle */}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'upcoming' | 'past')} className="mb-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {eventsView === 'list' ? (
              <TabsList>
                <TabsTrigger value="upcoming">Upcoming Events</TabsTrigger>
                <TabsTrigger value="past">Past Events</TabsTrigger>
              </TabsList>
            ) : (
              <p className="text-sm text-muted-foreground">Past and upcoming events on one calendar</p>
            )}
            <div
              className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 shrink-0 self-start"
              role="tablist"
              aria-label="Events view"
            >
              <button
                type="button"
                role="tab"
                aria-selected={eventsView === 'list'}
                onClick={() => setEventsView('list')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 h-9 text-sm font-medium transition-colors',
                  eventsView === 'list'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <LayoutList className="h-4 w-4" />
                List
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={eventsView === 'calendar'}
                onClick={() => setEventsView('calendar')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 h-9 text-sm font-medium transition-colors',
                  eventsView === 'calendar'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <CalendarDays className="h-4 w-4" />
                Calendar
              </button>
            </div>
          </div>

          {eventsView === 'calendar' ? (
            <div className="mt-6">
              <EventsMonthCalendar events={calendarItems} />
            </div>
          ) : (
          <TabsContent value={activeTab} className="mt-6">
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {events
                .filter((event) => matchesManageListTab(event, activeTab))
                .sort((a, b) => {
                  const dateA = new Date(a.date).getTime()
                  const dateB = new Date(b.date).getTime()
                  return activeTab === 'upcoming' ? dateA - dateB : dateB - dateA
                })
                .map((event) => {
                  const vid = (event as any).venue_id as string | undefined
                  const venueName = vid ? venues.find((v) => v.id === vid)?.name : null
                  const venueLine =
                    venueName ||
                    (event.location || '').split(',')[0]?.trim() ||
                    event.location ||
                    'Venue'

                  return (
                    <Card key={event.id} className="h-full border shadow-sm transition-colors hover:border-primary/40">
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        ref={(el) => {
                          posterInputRefs.current[event.id] = el
                        }}
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) handlePosterUpload(event.id, file)
                          e.currentTarget.value = ''
                        }}
                      />
                      <CardContent className="flex gap-2 p-0 sm:gap-3">
                        <Link
                          href={`/events/manage/${event.id}`}
                          className="flex min-w-0 flex-1 items-start gap-3 rounded-l-lg p-3 transition-colors hover:bg-muted/30 sm:p-4"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="text-sm font-semibold leading-snug sm:text-base">{event.title}</div>
                            <p className="text-xs text-muted-foreground">{formatDateTime(event.date)}</p>
                            <p className="truncate text-xs text-muted-foreground">📍 {venueLine}</p>
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {event.status === 'cancelled' && (
                                <Badge variant="destructive" className="text-[10px]">
                                  Cancelled
                                </Badge>
                              )}
                              {event.status === 'pending_approval' && (
                                <Badge variant="secondary" className="text-[10px]">
                                  Pending
                                </Badge>
                              )}
                            </div>
                          </div>
                          {event.poster_url ? (
                            <ImageIcon
                              className="mt-0.5 h-5 w-5 shrink-0 text-sky-600"
                              aria-label="Poster added"
                            />
                          ) : null}
                        </Link>
                        <div
                          className="relative flex shrink-0 flex-col items-end border-l border-border/60 py-2 pr-2 pl-1"
                          ref={openMenuId === event.id ? menuRef : undefined}
                        >
                          <button
                            type="button"
                            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            onClick={(e) => {
                              e.preventDefault()
                              e.stopPropagation()
                              setOpenMenuId(openMenuId === event.id ? null : event.id)
                            }}
                            aria-label="Event actions"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                          {openMenuId === event.id && (
                            <div className="absolute right-0 top-9 z-50 w-52 rounded-lg border border-border bg-popover py-1 text-sm shadow-lg">
                              {activeTab === 'upcoming' && event.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted"
                                  onClick={() => {
                                    setOpenMenuId(null)
                                    void handleEditEvent(event)
                                  }}
                                >
                                  <Edit className="h-4 w-4 text-muted-foreground" />
                                  Edit details
                                </button>
                              )}
                              <Link
                                href={`/events/${event.id}/attendance`}
                                className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted"
                                onClick={() => setOpenMenuId(null)}
                              >
                                <Users className="h-4 w-4 text-muted-foreground" />
                                {activeTab === 'upcoming' ? 'Manage attendance' : 'View attendance'}
                              </Link>
                              <button
                                type="button"
                                className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted"
                                onClick={() => {
                                  setOpenMenuId(null)
                                  const publicUrl = `${window.location.origin}/events/${event.slug || event.id}`
                                  navigator.clipboard.writeText(publicUrl)
                                  toast.success('Public link copied!')
                                }}
                              >
                                <LinkIcon className="h-4 w-4 text-muted-foreground" />
                                Copy public link
                              </button>
                              {activeTab === 'upcoming' && (
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted disabled:opacity-50"
                                  disabled={
                                    posterUploadingId === event.id ||
                                    posterCaptionLoadingId === event.id ||
                                    !!posterCaptionDraft
                                  }
                                  onClick={() => {
                                    setOpenMenuId(null)
                                    posterInputRefs.current[event.id]?.click()
                                  }}
                                >
                                  <ImageIcon className="h-4 w-4 text-muted-foreground" />
                                  {posterCaptionLoadingId === event.id
                                    ? 'Preparing…'
                                    : posterUploadingId === event.id
                                      ? 'Saving…'
                                      : event.poster_url
                                        ? 'Update poster'
                                        : 'Add poster'}
                                </button>
                              )}
                              {activeTab === 'upcoming' && event.poster_url && (
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-rose-600 hover:bg-muted disabled:opacity-50"
                                  disabled={
                                    posterUploadingId === event.id ||
                                    posterCaptionLoadingId === event.id ||
                                    !!posterCaptionDraft
                                  }
                                  onClick={() => {
                                    setOpenMenuId(null)
                                    void handlePosterRemove(event.id)
                                  }}
                                >
                                  <Trash2 className="h-4 w-4" />
                                  Remove poster
                                </button>
                              )}
                              {activeTab === 'upcoming' && (
                                <Link
                                  href={`/events/${event.id}/qr`}
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted"
                                  onClick={() => setOpenMenuId(null)}
                                >
                                  <QrCode className="h-4 w-4 text-muted-foreground" />
                                  Generate QR code
                                </Link>
                              )}
                              <button
                                type="button"
                                className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted"
                                onClick={() => handleDuplicateEvent(event)}
                              >
                                <Copy className="h-4 w-4 text-muted-foreground" />
                                Duplicate event
                              </button>
                              {activeTab === 'upcoming' && event.status !== 'cancelled' && (
                                <>
                                  <div className="my-1 border-t border-border" />
                                  <button
                                    type="button"
                                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-destructive hover:bg-muted"
                                    onClick={() => {
                                      setOpenMenuId(null)
                                      void handleCancelEvent(event)
                                    }}
                                  >
                                    <X className="h-4 w-4" />
                                    Cancel event
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  )
                })}
            </div>

            {events.filter((event) => matchesManageListTab(event, activeTab)).length === 0 && (
              <Card className="shadow-sm">
                <CardContent className="p-8 text-center">
                  <p className="text-lg font-medium text-muted-foreground">
                    {activeTab === 'upcoming' 
                      ? 'No upcoming events. Create your first event!'
                      : 'No past events yet.'}
                  </p>
                </CardContent>
              </Card>
            )}
          </TabsContent>
          )}
        </Tabs>

        <CancelEventDialog
          open={!!cancelTarget}
          eventTitle={cancelTarget?.title || ''}
          isSeries={!!cancelTarget?.series_id}
          submitting={cancelling}
          onOpenChange={(open) => {
            if (!open && !cancelling) setCancelTarget(null)
          }}
          onConfirm={(scope) => void submitCancelEvent(scope)}
        />

        {/* Create and edit share one form (components/events/EventFormFields). */}
        {showCreateForm && (
          <EventFormDialog
            title="Create an event"
            subtitle="Only the fields marked * are required. You can change everything later."
            submitLabel={isRecurring ? 'Create series' : 'Create event'}
            submittingLabel="Creating..."
            submitting={submitting}
            onSubmit={handleCreateEvent}
            onClose={closeCreateForm}
          >
            <EventFormFields
              mode="create"
              values={formData}
              onChange={patchFormData}
              venues={venues}
              onVenueRequested={handleVenueRequested}
              venueRequestPrefill={venueRequestPrefill}
              varietyArtTypes={varietyArtTypes}
              onVarietyArtTypesChange={setVarietyArtTypes}
              languageSuggestions={languageSuggestions}
              ticketTiers={ticketTiers}
              onTicketTiersChange={setTicketTiers}
              ticketUpgradeAvailable={ticketUpgradeAvailable}
              showSetupHints={userRole === 'admin'}
              // A series creates many events at once, so it is for accounts without an event limit.
              recurrence={
                quota?.unlimited
                  ? {
                      enabled: isRecurring,
                      onEnabledChange: setIsRecurring,
                      config: recurrenceConfig,
                      onConfigChange: setRecurrenceConfig,
                    }
                  : undefined
              }
              importSlot={
                <div className="rounded-lg border border-orange-200 bg-orange-50">
                  <button
                    type="button"
                    onClick={() => setEventbriteOpen((prev) => !prev)}
                    aria-expanded={eventbriteOpen}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                  >
                    <span>
                      <span className="text-sm font-semibold text-gray-900">Already on Eventbrite?</span>
                      <span className="block text-xs text-gray-600 mt-0.5">
                        Import the listing to fill in the name, time, venue, poster and tickets.
                      </span>
                    </span>
                    <ChevronDown
                      className={cn('h-4 w-4 shrink-0 text-gray-500 transition-transform', eventbriteOpen && 'rotate-180')}
                    />
                  </button>
                  {eventbriteOpen && (
                    <div className="space-y-3 border-t border-orange-200 px-4 py-3">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="url"
                          value={eventbriteUrlInput}
                          onChange={(e) => setEventbriteUrlInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              void handleImportEventbrite()
                            }
                          }}
                          placeholder="https://www.eventbrite.com/e/your-event-123456789"
                          aria-label="Eventbrite event link"
                          className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm text-gray-900 bg-white"
                        />
                        <Button
                          type="button"
                          onClick={() => void handleImportEventbrite()}
                          disabled={eventbriteImporting}
                        >
                          {eventbriteImporting ? 'Importing...' : 'Import'}
                        </Button>
                      </div>
                      {eventbriteExisting && (
                        <div className="text-sm text-amber-900 bg-white/70 rounded-md p-3">
                          This Eventbrite listing is already in the app as <span className="font-semibold">{eventbriteExisting.title}</span>.
                          <Link href={`/events/${eventbriteExisting.id}`} className="ml-2 font-semibold underline">
                            Open event
                          </Link>
                        </div>
                      )}
                      {formData.eventbrite_id && eventbriteImportNote && (
                        <div className="flex gap-3 items-start text-sm text-gray-800 bg-white/70 rounded-md p-3">
                          {formData.poster_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={formData.poster_url}
                              alt=""
                              className="h-16 w-12 rounded object-cover flex-shrink-0 border"
                            />
                          ) : null}
                          <p>{eventbriteImportNote}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              }
            />
          </EventFormDialog>
        )}

        {showEditForm && editingEvent && (
          <EventFormDialog
            title="Edit event"
            submitLabel="Save changes"
            submittingLabel="Saving..."
            submitting={submitting}
            onSubmit={handleUpdateEvent}
            onClose={closeEditForm}
          >
            {/* Series edit scope selector */}
            {(editingEvent as any).series_id && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 mb-5 space-y-2">
                <p className="text-sm font-medium text-amber-900">This is a recurring event. Apply changes to:</p>
                <div className="flex flex-col gap-1.5">
                  {(['this', 'this_and_following', 'all'] as const).map((scope) => (
                    <label key={scope} className="flex items-center gap-2 text-sm text-amber-800 cursor-pointer">
                      <input
                        type="radio"
                        name="series-edit-scope"
                        value={scope}
                        checked={seriesEditScope === scope}
                        onChange={() => setSeriesEditScope(scope)}
                        className="h-4 w-4"
                      />
                      {scope === 'this' && 'This occurrence only'}
                      {scope === 'this_and_following' && 'This and all following occurrences'}
                      {scope === 'all' && 'All occurrences in the series'}
                    </label>
                  ))}
                </div>
              </div>
            )}

            <EventFormFields
              mode="edit"
              values={formData}
              onChange={patchFormData}
              venues={venues}
              onVenueRequested={handleVenueRequested}
              varietyArtTypes={varietyArtTypes}
              onVarietyArtTypesChange={setVarietyArtTypes}
              languageSuggestions={languageSuggestions}
              ticketTiers={ticketTiers}
              onTicketTiersChange={setTicketTiers}
              ticketUpgradeAvailable={ticketUpgradeAvailable}
              showSetupHints={userRole === 'admin'}
              isSeriesEvent={!!(editingEvent as any).series_id}
            />
          </EventFormDialog>
        )}
      </div>

      <Dialog
        open={!!posterCaptionDraft}
        onOpenChange={(open) => {
          if (!open) closePosterCaptionModal()
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Poster caption</DialogTitle>
            <DialogDescription>
              Preview your poster and edit the caption for sharing and auto-post. Caption is built from your event
              details—only include what you have confirmed. Hashtags and length are normalized when you save.
            </DialogDescription>
          </DialogHeader>
          {posterCaptionDraft && (
            <div className="space-y-4">
              <div className="rounded-lg border bg-muted/30 p-2 flex justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={posterCaptionDraft.previewUrl}
                  alt="Poster preview"
                  className="max-h-[220px] w-auto max-w-full object-contain rounded-md"
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="poster-caption-textarea">Caption</Label>
                  <span
                    className={cn(
                      'text-xs tabular-nums',
                      posterCaptionDraft.caption.length > MAX_CAPTION_CHARS * 0.95
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-muted-foreground'
                    )}
                  >
                    {posterCaptionDraft.caption.length} / {MAX_CAPTION_CHARS}
                  </span>
                </div>
                <Textarea
                  id="poster-caption-textarea"
                  value={posterCaptionDraft.caption}
                  onChange={(e) =>
                    setPosterCaptionDraft((d) =>
                      d ? { ...d, caption: e.target.value.slice(0, MAX_CAPTION_CHARS) } : null
                    )
                  }
                  rows={10}
                  placeholder="Write or edit your Instagram-style caption…"
                  className="min-h-[160px] resize-y font-sans text-sm"
                />
                <p className="text-xs text-muted-foreground">
                  Leave blank to use the server default. Avoid adding unverified times, prices, or links.
                </p>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => closePosterCaptionModal()}
              disabled={posterCaptionDraft ? posterUploadingId === posterCaptionDraft.eventId : false}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void confirmPosterCaption()}
              disabled={posterCaptionDraft ? posterUploadingId === posterCaptionDraft.eventId : true}
            >
              {posterCaptionDraft && posterUploadingId === posterCaptionDraft.eventId ? 'Saving…' : 'Save poster'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
