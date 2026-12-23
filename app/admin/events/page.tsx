'use client'

import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { Event } from '@/lib/supabase'
import { formatDateTime } from '@/lib/dateUtils'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useConfirmDialog } from '@/components/providers/confirm-dialog-provider'
import { QrCode, Link as LinkIcon, Edit, Users, Image as ImageIcon, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MAX_CAPTION_CHARS } from '@/lib/posterCaption'
import { savePosterUpdate, uploadPosterImage, validatePosterFile } from '@/lib/posterUpload'
import { toast } from 'sonner'
import RecurrencePicker, { type RecurrenceConfig } from '@/components/RecurrencePicker'
import { EarlyRegistrationFreeFields } from '@/components/EarlyRegistrationFreeFields'
import {
  describeEarlyRegistrationSaveError,
  earlyRegistrationFreeFormValues,
  earlyRegistrationFreePayload,
} from '@/lib/earlyRegistrationFree'
import { normalizeTicketTiers } from '@/lib/ticketTiers'
import { saveSingleTicketForEvent } from '@/lib/ticketTiersStore'

type Venue = {
  id: string
  name: string
  address: string
}

export default function AdminEventsPage() {
  const { confirm } = useConfirmDialog()
  const [events, setEvents] = useState<Event[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [showEditForm, setShowEditForm] = useState(false)
  const [editingEvent, setEditingEvent] = useState<Event | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [venues, setVenues] = useState<Venue[]>([])
  const [createStep, setCreateStep] = useState<'details' | 'tickets' | 'variety'>('details')
  const [editVarietyOpen, setEditVarietyOpen] = useState(false)
  const [languageInput, setLanguageInput] = useState('')
  const [varietyArtTypes, setVarietyArtTypes] = useState<Array<{ id?: string; art_type_name: string; slot_capacity: string }>>([])
  const [posterUploadingId, setPosterUploadingId] = useState<string | null>(null)
  const [posterCaptionDraft, setPosterCaptionDraft] = useState<{
    eventId: string
    file: File
    previewUrl: string
    caption: string
  } | null>(null)
  const [posterCaptionLoadingId, setPosterCaptionLoadingId] = useState<string | null>(null)
  const posterInputRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const [posterJobSummary, setPosterJobSummary] = useState<Record<string, { posted: number; failed: number; pending: number; skipped: number }>>({})
  const [posterPublishMeta, setPosterPublishMeta] = useState<Record<string, { count: number; lastPublishedAt: string | null }>>({})

  // Recurring series state
  const [isRecurring, setIsRecurring] = useState(false)
  const [recurrenceConfig, setRecurrenceConfig] = useState<RecurrenceConfig>({
    recurrence_type: 'weekly',
    day_of_week: 4,
    week_of_month: 1,
    start_time_local: '20:00',
    horizon_weeks: 12,
  })

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    theme: '',
    rating: '18+',
    event_type: 'open_mic',
    open_mic_type: 'comedy_open_mic',
    variety_use_max_attendees: false,
    is_multilingual: false,
    languages: ['English'] as string[],
    tickets_enabled: false,
    external_event: false,
    external_ticket_url: '',
    ticket_price: '',
    ticket_quantity: '',
    date: '',
    end_time: '',
    duration_hours: '2',
    venue_id: '',
    credits_required: '5',
    early_registration_free_enabled: false,
    early_registration_free_days: '4',
    audience_capacity: '15',
    tickets_redeemable_credits_enabled: false,
    tickets_redeemable_credits_amount: '5',
    food_coupon_enabled: false,
    spot_fee_credits: '5',
    food_coupon_value_cents: '500',
    food_coupon_expires_hours: '24',
    max_attendees: '',
    cancellation_hours: '4',
    open_registration_now: true,
    registration_opens_at: ''
  })

  function toLocalDateTimeString(date: Date): string {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16)
  }

  function computeEndTime(startValue: string, durationMinutes: number): string {
    if (!startValue) return ''
    const start = new Date(startValue)
    if (Number.isNaN(start.getTime())) return ''
    return toLocalDateTimeString(new Date(start.getTime() + durationMinutes * 60000))
  }

  function computeDurationMinutes(startValue: string, endValue: string): number | null {
    if (!startValue || !endValue) return null
    const start = new Date(startValue)
    const end = new Date(endValue)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null
    const diffMinutes = Math.round((end.getTime() - start.getTime()) / 60000)
    if (diffMinutes <= 0) return null
    return Math.round(diffMinutes / 30) * 30
  }

  function minutesToHoursString(minutes: number): string {
    return (minutes / 60).toString()
  }

  function hoursToMinutes(hoursValue: string): number {
    const hours = parseFloat(hoursValue)
    if (Number.isNaN(hours) || hours <= 0) return 120
    return Math.round(hours * 60)
  }

  function sanitizeLanguage(input: string): string {
    const trimmed = input.trim()
    if (!trimmed) return ''
    return trimmed.replace(/\s+/g, ' ')
  }

  function addLanguageTag() {
    const next = sanitizeLanguage(languageInput)
    if (!next) return
    const exists = formData.languages.some((lang) => lang.toLowerCase() === next.toLowerCase())
    if (exists) {
      setLanguageInput('')
      return
    }
    setFormData((prev) => ({ ...prev, languages: [...prev.languages, next] }))
    setLanguageInput('')
  }

  function removeLanguageTag(tag: string) {
    if (tag.toLowerCase() === 'english') return
    setFormData((prev) => ({ ...prev, languages: prev.languages.filter((lang) => lang !== tag) }))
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

  function addVarietyArtType() {
    if (varietyArtTypes.length >= 5) return
    setVarietyArtTypes((prev) => [...prev, { art_type_name: '', slot_capacity: '1' }])
  }

  function updateVarietyArtType(index: number, patch: Partial<{ art_type_name: string; slot_capacity: string }>) {
    setVarietyArtTypes((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    )
  }

  function removeVarietyArtType(index: number) {
    setVarietyArtTypes((prev) => prev.filter((_, idx) => idx !== index))
  }

  function validateVarietyTypes(): { ok: boolean; error?: string } {
    const normalized = varietyArtTypes
      .map((item) => ({
        name: item.art_type_name.trim(),
        slots: Number(item.slot_capacity || 0),
      }))
      .filter((item) => item.name.length > 0)
    if (normalized.length === 0) return { ok: true }
    if (normalized.length > 5) return { ok: false, error: 'You can add up to 5 art types.' }
    if (!formData.variety_use_max_attendees && normalized.some((item) => !Number.isFinite(item.slots) || item.slots < 1)) {
      return { ok: false, error: 'Each art type needs at least 1 slot.' }
    }
    const names = normalized.map((item) => item.name.toLowerCase())
    if (new Set(names).size !== names.length) return { ok: false, error: 'Art type names must be unique.' }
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
        art_type_name: item.art_type_name.trim(),
        slot_capacity: formData.variety_use_max_attendees
          ? maxAttendeesForVariety
          : Math.max(1, Number(item.slot_capacity || 1)),
      }))
      .filter((item) => item.art_type_name.length > 0)
      .slice(0, 5)
    if (cleaned.length === 0) {
      cleaned.push({ art_type_name: 'Open', slot_capacity: maxAttendeesForVariety })
    }
    const { error: deleteError } = await supabase.from('event_art_types').delete().eq('event_id', eventId)
    if (deleteError) return new Error(deleteError.message)
    if (cleaned.length > 0) {
      const { error: insertError } = await supabase.from('event_art_types').insert(
        cleaned.map((item) => ({ event_id: eventId, ...item }))
      )
      if (insertError) return new Error(insertError.message)
    }
    return null
  }

  useEffect(() => {
    loadEvents()
    loadVenues()
  }, [])

  async function loadVenues() {
    try {
      const { data: venuesData, error: venuesError } = await supabase
        .from('venues')
        .select('id, name, address')
        .order('name', { ascending: true })

      if (venuesError) throw venuesError
      setVenues(venuesData || [])
    } catch (error: any) {
      console.error('Error loading venues:', error)
    }
  }

  async function loadEvents() {
    setLoading(true)
    const { data, error } = await supabase
      .from('events')
      .select('*, venue_id')
      .order('date', { ascending: true })

    if (!error && data) {
      setEvents(data)
      const eventIds = (data || []).map((item: any) => item.id)
      await Promise.all([
        loadPosterJobSummary(eventIds),
        loadPosterPublishMeta(eventIds),
      ])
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

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)

    try {
      // Get venue address if venue is selected
      let location = ''
      if (formData.venue_id) {
        const selectedVenue = venues.find(v => v.id === formData.venue_id)
        if (selectedVenue) {
          location = `${selectedVenue.name}, ${selectedVenue.address}`
        }
      }

      if (!formData.venue_id) {
        toast.error('Please select a venue')
        setSubmitting(false)
        return
      }

      if (formData.tickets_enabled && formData.external_event && !formData.external_ticket_url) {
        toast.error('Please provide an external ticket link')
        setSubmitting(false)
        return
      }

      if (formData.tickets_enabled && !formData.external_event) {
        const priceValue = parseFloat(formData.ticket_price)
        const quantityValue = parseInt(formData.ticket_quantity)
        const minAllowedPrice = 0
        if (!Number.isFinite(priceValue) || priceValue < minAllowedPrice || !Number.isFinite(quantityValue) || quantityValue <= 0) {
          toast.error('Please provide a valid ticket price and quantity. Use 0 for free tickets.')
          setSubmitting(false)
          return
        }
      }

      if (formData.is_multilingual && normalizeLanguages().length < 2) {
        toast.error('Add at least one additional language for multilingual events.')
        setSubmitting(false)
        return
      }

      const isVarietyOpenMic =
        formData.event_type === 'open_mic' && formData.open_mic_type === 'variety_arts_open_mic'
      if (isVarietyOpenMic) {
        const validity = validateVarietyTypes()
        if (!validity.ok) {
          toast.error(validity.error || 'Please fix variety slot configuration')
          setSubmitting(false)
          return
        }
      }

      const durationMinutes = hoursToMinutes(formData.duration_hours)
      const endTimeValue = formData.end_time || computeEndTime(formData.date, durationMinutes)
      const endTimeIso = endTimeValue ? new Date(endTimeValue).toISOString() : null

      const {
        data: { session: createSession },
      } = await supabase.auth.getSession()
      const creatorId = createSession?.user?.id ?? null

      // ── Recurring series path ────────────────────────────────────────────────
      if (isRecurring) {
        if (!recurrenceConfig.start_time_local) {
          toast.error('Please set a start time for the recurring series')
          setSubmitting(false)
          return
        }
        const accessToken = createSession?.access_token
        if (!accessToken) throw new Error('Not authenticated')

        const res = await fetch('/api/event-series', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({
            ...recurrenceConfig,
            title: formData.title,
            description: formData.description || null,
            venue_id: formData.venue_id || null,
            location: formData.venue_id
              ? (() => { const v = venues.find(x => x.id === formData.venue_id); return v ? `${v.name}, ${v.address}` : '' })()
              : '',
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
            duration_minutes: durationMinutes,
            start_from: new Date(formData.date).toISOString(),
          }),
        })

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}))
          throw new Error(errBody.error || 'Failed to create recurring series')
        }

        const { eventIds } = await res.json()
        toast.success(`Recurring series created with ${eventIds?.length ?? 0} upcoming occurrences!`)
        setShowCreateForm(false)
        setCreateStep('details')
        setIsRecurring(false)
        loadEvents()
        return
      }
      // ── End recurring series path ─────────────────────────────────────────────

      const isBookedShow = formData.event_type === 'booked_show'
      const isTicketed = formData.tickets_enabled
      const normalizedLanguages = normalizeLanguages()
      const eventData = {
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
        languages: normalizedLanguages,
        tickets_enabled: !!formData.tickets_enabled,
        external_event: !!formData.external_event,
        external_ticket_url: formData.tickets_enabled && formData.external_event
          ? formData.external_ticket_url || null
          : null,
        date: new Date(formData.date).toISOString(),
        end_time: endTimeIso,
        venue_id: formData.venue_id || null,
        location: location,
        credits_required: isBookedShow ? 0 : parseInt(formData.credits_required),
        ...earlyRegistrationFreePayload({
          eventType: formData.event_type,
          enabled: formData.early_registration_free_enabled,
          days: formData.early_registration_free_days,
        }),
        audience_capacity: isTicketed ? parseInt(formData.audience_capacity || '15') : 0,
        audience_deposit_credits: isTicketed && formData.tickets_redeemable_credits_enabled
          ? parseInt(formData.tickets_redeemable_credits_amount || '5')
          : 0,
        food_coupon_enabled: !isBookedShow && !isTicketed && !!formData.food_coupon_enabled,
        spot_fee_credits: !isBookedShow && !isTicketed && formData.food_coupon_enabled ? parseInt(formData.spot_fee_credits || '0') : 0,
        food_coupon_value_cents: !isBookedShow && !isTicketed && formData.food_coupon_enabled ? parseInt(formData.food_coupon_value_cents || '0') : 0,
        food_coupon_expires_hours: !isBookedShow && !isTicketed && formData.food_coupon_enabled ? parseInt(formData.food_coupon_expires_hours || '24') : 24,
        max_attendees: formData.max_attendees ? parseInt(formData.max_attendees) : null,
        // Open mics: spot cancellation policy. Booked shows: ticket cancellation policy (defaults to 24h).
        cancellation_hours: parseInt(formData.cancellation_hours) || (isBookedShow ? 24 : 4),
        registration_opens_at: formData.open_registration_now 
          ? null 
          : formData.registration_opens_at 
            ? new Date(formData.registration_opens_at).toISOString() 
            : null,
        created_by: creatorId,
        host_user_id: creatorId,
      }

      const { data, error } = await supabase
        .from('events')
        .insert(eventData)
        .select()
        .single()

      if (error) {
        console.error('Error creating event:', error)
        throw error
      }

      const artTypeError = await saveEventArtTypes(data.id)
      if (artTypeError) {
        throw artTypeError
      }

      if (formData.tickets_enabled && !formData.external_event) {
        const ticketPrice = Math.round(parseFloat(formData.ticket_price) * 100)
        const ticketQuantity = parseInt(formData.ticket_quantity)
        const { error: ticketError } = await supabase.from('event_tickets').insert({
          event_id: data.id,
          name: 'General Admission',
          price_cents: ticketPrice,
          quantity: ticketQuantity,
          sold: 0,
        })
        if (ticketError) {
          console.error('Error saving ticket price:', ticketError)
          throw ticketError
        }
      }

      toast.success('Event created successfully!')
      setShowCreateForm(false)
      setCreateStep('details')
      resetFormData()
      void loadEvents()

      void (async () => {
        try {
          const { data: sessionData } = await supabase.auth.getSession()
          const accessToken = sessionData.session?.access_token
          if (!accessToken) return
          await fetch(`/api/events/${data.id}/ensure-community-links`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}` },
          }).catch((err) => console.warn('ensure-community-links:', err))
        } catch (err) {
          console.warn('ensure-community-links failed:', err)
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

    setEditingEvent(source)
    // Convert ISO date to datetime-local format
    const eventDate = new Date(source.date)
    const localDateTime = toLocalDateTimeString(eventDate)
    
    const regOpensAt = source.registration_opens_at
      ? toLocalDateTimeString(new Date(source.registration_opens_at))
      : ''

    const endTimeValue = (source as any).end_time
      ? toLocalDateTimeString(new Date((source as any).end_time))
      : computeEndTime(localDateTime, 120)
    const durationMinutes = computeDurationMinutes(localDateTime, endTimeValue) || 120

    // Load venue_id if it exists
    let venueId = ''
    if ((source as any).venue_id) {
      venueId = (source as any).venue_id
    }

    // Events can have several ticket types; this form shows the first one.
    const { data: ticketRows } = await supabase
      .from('event_tickets')
      .select('*')
      .eq('event_id', source.id)
    const ticketData = normalizeTicketTiers(ticketRows as Record<string, unknown>[] | null)[0] || null

    const { data: artTypeData } = await supabase
      .from('event_art_types')
      .select('id, art_type_name, slot_capacity')
      .eq('event_id', source.id)
      .order('created_at', { ascending: true })

    const earlyRegistration = earlyRegistrationFreeFormValues(source)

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
      tickets_enabled: !!(source as any).tickets_enabled,
      external_event: !!(source as any).external_event,
      external_ticket_url: (source as any).external_ticket_url || '',
      ticket_price: ticketData ? (ticketData.price_cents / 100).toFixed(2) : '',
      ticket_quantity: ticketData ? ticketData.quantity.toString() : '',
      date: localDateTime,
      end_time: endTimeValue,
      duration_hours: minutesToHoursString(durationMinutes),
      venue_id: venueId,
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
    setEditVarietyOpen(false)
    setShowEditForm(true)
  }

  async function handleUpdateEvent(e: React.FormEvent) {
    e.preventDefault()
    if (!editingEvent) return

    setSubmitting(true)

    try {
      // Get venue address for selected venue
      let locationValue = ''
      if (formData.venue_id) {
        const selectedVenue = venues.find(v => v.id === formData.venue_id)
        if (selectedVenue) {
          locationValue = `${selectedVenue.name}, ${selectedVenue.address}`
        }
      }

      if (!formData.venue_id) {
        toast.error('Please select a venue')
        setSubmitting(false)
        return
      }

      if (formData.is_multilingual && normalizeLanguages().length < 2) {
        toast.error('Add at least one additional language for multilingual events.')
        setSubmitting(false)
        return
      }

      const isVarietyOpenMic =
        formData.event_type === 'open_mic' && formData.open_mic_type === 'variety_arts_open_mic'
      if (isVarietyOpenMic) {
        const validity = validateVarietyTypes()
        if (!validity.ok) {
          toast.error(validity.error || 'Please fix variety slot configuration')
          setSubmitting(false)
          return
        }
      }

      const previousMax = editingEvent.max_attendees ?? null
      const nextMax = formData.max_attendees ? parseInt(formData.max_attendees) : null

      const durationMinutes = hoursToMinutes(formData.duration_hours)
      const endTimeValue = formData.end_time || computeEndTime(formData.date, durationMinutes)
      const endTimeIso = endTimeValue ? new Date(endTimeValue).toISOString() : null

      const isBookedShow = formData.event_type === 'booked_show'
      const isTicketed = formData.tickets_enabled
      const normalizedLanguages = normalizeLanguages()
      const earlyRegistration = earlyRegistrationFreePayload({
        eventType: formData.event_type,
        enabled: formData.early_registration_free_enabled,
        days: formData.early_registration_free_days,
      })
      const eventData = {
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
        languages: normalizedLanguages,
        tickets_enabled: !!formData.tickets_enabled,
        external_event: !!formData.external_event,
        external_ticket_url: formData.tickets_enabled && formData.external_event
          ? formData.external_ticket_url || null
          : null,
        date: new Date(formData.date).toISOString(),
        end_time: endTimeIso,
        location: locationValue,
        credits_required: isBookedShow ? 0 : parseInt(formData.credits_required),
        ...earlyRegistration,
        audience_capacity: isTicketed ? parseInt(formData.audience_capacity || '15') : 0,
        audience_deposit_credits: isTicketed && formData.tickets_redeemable_credits_enabled
          ? parseInt(formData.tickets_redeemable_credits_amount || '5')
          : 0,
        food_coupon_enabled: !isBookedShow && !isTicketed && !!formData.food_coupon_enabled,
        spot_fee_credits: !isBookedShow && !isTicketed && formData.food_coupon_enabled ? parseInt(formData.spot_fee_credits || '0') : 0,
        food_coupon_value_cents: !isBookedShow && !isTicketed && formData.food_coupon_enabled ? parseInt(formData.food_coupon_value_cents || '0') : 0,
        food_coupon_expires_hours: !isBookedShow && !isTicketed && formData.food_coupon_enabled ? parseInt(formData.food_coupon_expires_hours || '24') : 24,
        max_attendees: nextMax,
        // Open mics: spot cancellation policy. Booked shows: ticket cancellation policy (defaults to 24h).
        cancellation_hours: parseInt(formData.cancellation_hours) || (isBookedShow ? 24 : 4),
        registration_opens_at: formData.open_registration_now 
          ? null 
          : formData.registration_opens_at 
            ? new Date(formData.registration_opens_at).toISOString() 
            : null,
        updated_at: new Date().toISOString()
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
        throw artTypeError
      }

      if (formData.tickets_enabled && !formData.external_event) {
        const ticketPrice = Math.round(parseFloat(formData.ticket_price) * 100)
        const ticketQuantity = parseInt(formData.ticket_quantity)
        // This form edits one ticket. Events can now have several ticket types
        // (set up in Manage Events); those are left untouched here.
        const ticketSave = await saveSingleTicketForEvent(supabase, editingEvent.id, {
          price_cents: ticketPrice,
          quantity: ticketQuantity,
        })
        if (ticketSave.skippedBecauseMultiple) {
          toast.info('This event has several ticket types. Edit them from Manage Events — they were not changed here.')
        }
      }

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
      setShowEditForm(false)
      setEditingEvent(null)
      resetFormData()
      loadEvents()
    } catch (error: any) {
      console.error('Full error:', error)
      toast.error('Error: ' + (describeEarlyRegistrationSaveError(error) || error.message))
    } finally {
      setSubmitting(false)
    }
  }

  function resetFormData() {
    setFormData({
      title: '',
      description: '',
      theme: '',
      rating: '18+',
      event_type: 'open_mic',
      open_mic_type: 'comedy_open_mic',
      variety_use_max_attendees: false,
      is_multilingual: false,
      languages: ['English'],
      tickets_enabled: false,
      external_event: false,
      external_ticket_url: '',
      ticket_price: '',
      ticket_quantity: '',
      date: '',
      end_time: '',
      duration_hours: '2',
      venue_id: '',
      credits_required: '5',
      early_registration_free_enabled: false,
      early_registration_free_days: '4',
      audience_capacity: '15',
      tickets_redeemable_credits_enabled: false,
      tickets_redeemable_credits_amount: '5',
      food_coupon_enabled: false,
      spot_fee_credits: '5',
      food_coupon_value_cents: '500',
      food_coupon_expires_hours: '24',
      max_attendees: '',
      cancellation_hours: '4',
      open_registration_now: true,
      registration_opens_at: ''
    })
    setLanguageInput('')
    setVarietyArtTypes([])
    setEditVarietyOpen(false)
  }

  async function handleCancelEvent(eventId: string, eventTitle: string) {
    const shouldProceed = await confirm({
      title: 'Cancel event?',
      message: `Cancel "${eventTitle}" and refund all attendees? This cannot be undone.`,
      confirmText: 'Yes, cancel event',
      cancelText: 'Keep event',
      variant: 'destructive',
    })
    if (!shouldProceed) {
      return
    }

    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('Not authenticated')

      const response = await fetch('/api/cancel-event', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ eventId }),
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error || 'Failed to cancel event')
      }

      const data = await response.json()
      if (data.alreadyCancelled) {
        toast.info('This event is already cancelled.')
        return
      }

      toast.success('Event cancelled and refunds processed.')
      loadEvents()
    } catch (error: any) {
      console.error('Error cancelling event:', error)
      toast.error('Error: ' + error.message)
    }
  }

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
        // Resilient if suggestion fails — user can still edit manually.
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

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-64 w-full" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-3xl font-bold text-gray-900">Event Management</h2>
        <Button onClick={() => {
          setCreateStep('details')
          setShowCreateForm(true)
        }}>
          + Create Event
        </Button>
      </div>

      {/* Events Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {events.map((event) => (
          <Card key={event.id}>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-lg">{event.title}</CardTitle>
                {event.status === 'cancelled' && (
                  <Badge variant="destructive">Cancelled</Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground mb-4 line-clamp-2">{event.description}</p>
              
              <div className="text-sm text-muted-foreground mb-4 space-y-1">
                <p>{formatDateTime(event.date)}</p>
                <p>{event.location}</p>
                {event.theme && <p>Theme: {event.theme}</p>}
                <p>Rating: {event.rating || '18+'}</p>
                {event.event_type === 'booked_show' ? (
                  <p>{event.tickets_enabled ? (event.external_event ? 'External tickets' : 'Tickets') : 'Free RSVP'}</p>
                ) : (
                  <p>{event.credits_required} credits</p>
                )}
                {event.max_attendees && <p>Max {event.max_attendees} attendees</p>}
                {event.event_type === 'booked_show' ? (
                  <p>Ticket cancellation: up to {event.cancellation_hours || 24} hours before showtime</p>
                ) : (
                  <p>Cancel up to {event.cancellation_hours || 4} hours before</p>
                )}
            </div>

              <div className="flex flex-wrap gap-2">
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
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="bg-sky-50 hover:bg-sky-100 border-sky-200 text-sky-700"
                  disabled={
                    posterUploadingId === event.id ||
                    posterCaptionLoadingId === event.id ||
                    !!posterCaptionDraft
                  }
                  onClick={() => posterInputRefs.current[event.id]?.click()}
                >
                  {posterCaptionLoadingId === event.id
                    ? 'Preparing…'
                    : posterUploadingId === event.id
                      ? 'Saving…'
                      : event.poster_url
                        ? 'Update Poster'
                        : 'Add Poster'}
                </Button>
                {event.poster_url && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700"
                    onClick={() => handlePosterRemove(event.id)}
                    disabled={
                      posterUploadingId === event.id ||
                      posterCaptionLoadingId === event.id ||
                      !!posterCaptionDraft
                    }
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
                <Button
                  onClick={() => handleEditEvent(event)}
                  variant="default"
                  size="sm"
                  className="flex-1"
                  disabled={event.status === 'cancelled'}
                >
                  <Edit className="w-4 h-4 mr-1" />
                  Edit
                </Button>
                
                <Button
                  onClick={() => handleCancelEvent(event.id, event.title)}
                  variant="destructive"
                  size="sm"
                  disabled={event.status === 'cancelled'}
                >
                  Cancel
                </Button>

                <Button
                  onClick={() => {
                    const publicUrl = `${window.location.origin}/events/${(event as any).slug || event.id}`
                    navigator.clipboard.writeText(publicUrl)
                    toast.success('Public link copied!')
                  }}
                  variant="outline"
                  size="sm"
                  className="bg-green-50 hover:bg-green-100 border-green-200 text-green-700"
                >
                  <LinkIcon className="w-4 h-4" />
                </Button>

                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="bg-purple-50 hover:bg-purple-100 border-purple-200 text-purple-700"
                >
                  <Link href={`/admin/events/${event.id}/qr`}>
                    <QrCode className="w-4 h-4" />
                </Link>
                </Button>

                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="bg-orange-50 hover:bg-orange-100 border-orange-200 text-orange-700"
                >
                  <Link href={`/admin/events/${event.id}/attendance`}>
                    <Users className="w-4 h-4" />
                </Link>
                </Button>
              </div>
              {event.poster_url && (
                <div className="text-xs text-sky-700 mt-2 space-y-1">
                  <div className="flex items-center gap-1">
                    <ImageIcon className="w-3.5 h-3.5" />
                    Poster published
          </div>
                  <div className="text-muted-foreground">
                    Posted: {posterJobSummary[event.id]?.posted || 0} | Pending: {posterJobSummary[event.id]?.pending || 0} | Failed: {posterJobSummary[event.id]?.failed || 0}
                  </div>
                  <div className="text-muted-foreground">
                    Publishes: {posterPublishMeta[event.id]?.count || 0}
                    {posterPublishMeta[event.id]?.lastPublishedAt
                      ? ` | Last: ${new Date(posterPublishMeta[event.id].lastPublishedAt as string).toLocaleString()}`
                      : ''}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {events.length === 0 && (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
          No events yet. Create your first event!
          </CardContent>
        </Card>
      )}

      {/* Edit Event Dialog */}
      <Dialog open={showEditForm} onOpenChange={(open) => {
        if (!open) {
          setShowEditForm(false)
          setEditingEvent(null)
          resetFormData()
        }
      }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Event</DialogTitle>
            <DialogDescription>Update event details</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUpdateEvent} className="space-y-4">
              <div>
              <Label htmlFor="edit-title">Event Title *</Label>
              <Input
                id="edit-title"
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  required
                />
              </div>

              <div>
              <Label htmlFor="edit-description">Description *</Label>
              <Textarea
                id="edit-description"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  rows={3}
                  required
                />
              </div>

              <div>
              <Label htmlFor="edit-theme">Theme (Optional)</Label>
              <Input
                id="edit-theme"
                type="text"
                value={formData.theme}
                onChange={(e) => setFormData({ ...formData, theme: e.target.value })}
                placeholder="e.g., Networking, Workshop, Social, etc."
              />
            </div>

            <div>
              <Label htmlFor="edit-rating">Rating</Label>
              <select
                id="edit-rating"
                value={formData.rating}
                onChange={(e) => setFormData({ ...formData, rating: e.target.value })}
                className="w-full px-4 py-2 border border-input bg-background rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="18+">18+</option>
                <option value="All Ages">All Ages</option>
                <option value="16+">16+</option>
                <option value="13+">13+</option>
              </select>
            </div>

            <div>
              <Label>Event Type</Label>
              <div className="flex items-center gap-4">
                {[
                  { value: 'open_mic', label: 'Open Mic' },
                  { value: 'booked_show', label: 'Booked Show' },
                ].map((option) => (
                  <label key={option.value} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <input
                      type="radio"
                      name="edit-event-type"
                      value={option.value}
                      checked={formData.event_type === option.value}
                        onChange={(e) => {
                          const nextType = e.target.value
                          setFormData({
                            ...formData,
                            event_type: nextType,
                            open_mic_type: nextType === 'open_mic' ? (formData.open_mic_type || 'comedy_open_mic') : null as any,
                            variety_use_max_attendees: nextType === 'open_mic' ? formData.variety_use_max_attendees : false,
                            credits_required: nextType === 'booked_show' ? '0' : formData.credits_required || '5',
                            cancellation_hours: nextType === 'booked_show' ? '24' : formData.cancellation_hours || '4',
                          })
                        }}
                      className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                    />
                    {option.label}
                </label>
                ))}
              </div>
            </div>

            {formData.event_type === 'open_mic' && (
              <div>
                <Label>Open Mic Type</Label>
                <div className="flex items-center gap-4">
                  {[
                    { value: 'comedy_open_mic', label: 'Comedy Open Mic' },
                    { value: 'variety_arts_open_mic', label: 'Variety Arts Open Mic' },
                  ].map((option) => (
                    <label key={option.value} className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                        type="radio"
                        name="edit-open-mic-type"
                        value={option.value}
                        checked={formData.open_mic_type === option.value}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            open_mic_type: e.target.value as any,
                            variety_use_max_attendees: e.target.value === 'variety_arts_open_mic'
                              ? formData.variety_use_max_attendees
                              : false,
                          })
                        }
                        className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {formData.event_type === 'open_mic' && formData.open_mic_type === 'variety_arts_open_mic' && (
              <div className="border rounded-lg p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Variety performance types</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => setEditVarietyOpen((prev) => !prev)}>
                    {editVarietyOpen ? 'Hide' : 'Configure variety slots'}
                  </Button>
                </div>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={formData.variety_use_max_attendees}
                    onChange={(e) => setFormData({ ...formData, variety_use_max_attendees: e.target.checked })}
                    className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                  />
                  Use max attendees for all variety slots
                </label>
                {editVarietyOpen && (
                  <div className="space-y-2">
                    {varietyArtTypes.map((item, index) => (
                      <div key={`${item.id || 'edit'}-${index}`} className="grid grid-cols-[1fr_140px_auto] gap-2">
                        <Input
                          value={item.art_type_name}
                          onChange={(e) => updateVarietyArtType(index, { art_type_name: e.target.value })}
                          placeholder="Art type"
                        />
                        <Input
                          type="number"
                          min="1"
                          value={item.slot_capacity}
                          onChange={(e) => updateVarietyArtType(index, { slot_capacity: e.target.value })}
                          disabled={formData.variety_use_max_attendees}
                        />
                        <Button type="button" variant="outline" size="sm" onClick={() => removeVarietyArtType(index)}>
                          Remove
                        </Button>
                      </div>
                    ))}
                    <Button type="button" variant="outline" onClick={addVarietyArtType} disabled={varietyArtTypes.length >= 5}>
                      Add Art Type
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div>
              <Label htmlFor="edit-date">Date & Time *</Label>
              <Input
                id="edit-date"
                  type="datetime-local"
                  value={formData.date}
                onChange={(e) => {
                  const nextDate = e.target.value
                  const durationMinutes = hoursToMinutes(formData.duration_hours)
                  const nextEndTime = computeEndTime(nextDate, durationMinutes)
                  setFormData({ ...formData, date: nextDate, end_time: nextEndTime })
                }}
                  required
                />
              </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Duration (hours)</Label>
                <select
                  value={formData.duration_hours}
                  onChange={(e) => {
                    const nextDuration = e.target.value
                    const durationMinutes = hoursToMinutes(nextDuration)
                    const nextEndTime = computeEndTime(formData.date, durationMinutes)
                    setFormData({ ...formData, duration_hours: nextDuration, end_time: nextEndTime })
                  }}
                  className="w-full px-4 py-2 border border-input bg-background rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {[0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6].map((hours) => (
                    <option key={hours} value={hours.toString()}>{hours} hr</option>
                  ))}
                </select>
              </div>
              <div>
                <Label>End Time</Label>
                <Input
                  type="datetime-local"
                  value={formData.end_time}
                  onChange={(e) => {
                    const nextEnd = e.target.value
                    const nextDuration = computeDurationMinutes(formData.date, nextEnd)
                    setFormData({
                      ...formData,
                      end_time: nextEnd,
                      duration_hours: nextDuration ? minutesToHoursString(nextDuration) : formData.duration_hours,
                    })
                  }}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="edit-venue">Venue *</Label>
              <select
                id="edit-venue"
                value={formData.venue_id}
                onChange={(e) => setFormData({ ...formData, venue_id: e.target.value })}
                className="w-full px-4 py-2 border border-input bg-background rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                required
              >
                <option value="">Select a venue</option>
                {venues.map((venue) => (
                  <option key={venue.id} value={venue.id}>
                    {venue.name} - {venue.address}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <Label htmlFor="edit-credits">Credits Req'd *</Label>
                <Input
                  id="edit-credits"
                  type="number"
                  value={formData.credits_required}
                  onChange={(e) => setFormData({ ...formData, credits_required: e.target.value })}
                  min="0"
                disabled={formData.event_type === 'booked_show'}
                  required
                />
              </div>

              <div>
                <Label htmlFor="edit-max">Max Attendees</Label>
                <Input
                  id="edit-max"
                  type="number"
                  value={formData.max_attendees}
                  onChange={(e) => setFormData({ ...formData, max_attendees: e.target.value })}
                  min="1"
                  placeholder="Unlimited"
                />
              </div>

              <div>
                <Label htmlFor="edit-cancel">
                  {formData.event_type === 'booked_show' ? 'Ticket Cancellation Hours *' : 'Cancel Hours *'}
                </Label>
                <Input
                  id="edit-cancel"
                  type="number"
                  value={formData.cancellation_hours}
                  onChange={(e) => setFormData({ ...formData, cancellation_hours: e.target.value })}
                  min="0"
                disabled={formData.event_type !== 'booked_show' && formData.tickets_enabled}
                  required
                />
                <p className="text-xs text-muted-foreground mt-1">
                  {formData.event_type === 'booked_show'
                    ? 'Hours before showtime that ticket buyers can cancel for a full credit refund (ticket cancellation policy)'
                    : formData.tickets_enabled
                      ? 'Not applicable for ticketed events'
                      : 'Hours before event to allow spot cancellation with refund'}
                </p>
              </div>
            </div>

            <EarlyRegistrationFreeFields
              visible={formData.event_type === 'open_mic'}
              enabled={formData.early_registration_free_enabled}
              days={formData.early_registration_free_days}
              onChange={({ enabled, days }) =>
                setFormData((prev) => ({
                  ...prev,
                  early_registration_free_enabled: enabled,
                  early_registration_free_days: days,
                }))
              }
            />

            {formData.event_type === 'open_mic' && !formData.tickets_enabled && (
              <div className="border-t pt-4 space-y-3">
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={formData.food_coupon_enabled}
                    onChange={(e) => setFormData({ ...formData, food_coupon_enabled: e.target.checked })}
                    className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                  />
                  Enable venue food coupon
                </label>
                {formData.food_coupon_enabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <Label>Spot fee credits</Label>
                      <Input
                        type="number"
                        min="0"
                        value={formData.spot_fee_credits}
                        onChange={(e) => setFormData({ ...formData, spot_fee_credits: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Coupon value (cents)</Label>
                      <Input
                        type="number"
                        min="0"
                        value={formData.food_coupon_value_cents}
                        onChange={(e) => setFormData({ ...formData, food_coupon_value_cents: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Coupon expiry (hours)</Label>
                      <Input
                        type="number"
                        min="1"
                        value={formData.food_coupon_expires_hours}
                        onChange={(e) => setFormData({ ...formData, food_coupon_expires_hours: e.target.value })}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="border-t pt-4 space-y-3">
              <div className="space-y-2 rounded-lg border p-3">
                <Label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                    type="checkbox"
                    checked={formData.is_multilingual}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        is_multilingual: e.target.checked,
                        languages: e.target.checked ? formData.languages : ['English'],
                      })
                    }
                    className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                  />
                  Multilingual event
                </Label>
                {formData.is_multilingual && (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <Input
                        value={languageInput}
                        onChange={(e) => setLanguageInput(e.target.value)}
                        placeholder="Add language (free text)"
                      />
                      <Button type="button" variant="outline" size="sm" onClick={addLanguageTag}>
                        Add
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {formData.languages.map((lang) => (
                        <span key={lang} className="inline-flex items-center gap-2 rounded-full border px-2 py-1 text-xs">
                          {lang}
                          {lang.toLowerCase() !== 'english' && (
                            <button type="button" onClick={() => removeLanguageTag(lang)} aria-label={`Remove ${lang}`}>
                              ×
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-3">
                <Label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={formData.tickets_enabled}
                    onChange={(e) => {
                      const nextValue = e.target.checked
                      setFormData({
                        ...formData,
                        tickets_enabled: nextValue,
                        external_event: nextValue ? formData.external_event : false,
                        external_ticket_url: nextValue ? formData.external_ticket_url : '',
                      })
                    }}
                    className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                  />
                  Add tickets
                </Label>
                {formData.tickets_enabled && (
                  <Button type="button" size="sm" variant="outline" onClick={() => setCreateStep('tickets')}>
                    Configure tickets
                  </Button>
                )}
              </div>
            </div>

            {formData.event_type !== 'booked_show' && (
              <div className="border-t pt-4">
                <div className="mb-4">
                  <Label className="flex items-center">
                    <input
                      type="checkbox"
                      checked={formData.open_registration_now}
                      onChange={(e) => setFormData({ ...formData, open_registration_now: e.target.checked })}
                      className="mr-2 h-4 w-4"
                    />
                    <span className="text-sm font-medium">
                      Open Registration Now
                    </span>
                  </Label>
                  <p className="text-xs text-muted-foreground ml-6 mt-1">
                    If unchecked, registration will open at a specific date/time
                  </p>
                </div>

                {!formData.open_registration_now && (
                  <div>
                    <Label htmlFor="edit-reg-opens">Registration Opens At *</Label>
                    <Input
                      id="edit-reg-opens"
                      type="datetime-local"
                      value={formData.registration_opens_at}
                      onChange={(e) => setFormData({ ...formData, registration_opens_at: e.target.value })}
                      required={!formData.open_registration_now}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="border-t pt-4 space-y-3">
              <div className="space-y-2 rounded-lg border p-3">
                <Label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={formData.is_multilingual}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        is_multilingual: e.target.checked,
                        languages: e.target.checked ? formData.languages : ['English'],
                      })
                    }
                    className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                  />
                  Multilingual event
                </Label>
                {formData.is_multilingual && (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <Input
                        value={languageInput}
                        onChange={(e) => setLanguageInput(e.target.value)}
                        placeholder="Add language (free text)"
                      />
                      <Button type="button" variant="outline" size="sm" onClick={addLanguageTag}>
                        Add
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {formData.languages.map((lang) => (
                        <span key={lang} className="inline-flex items-center gap-2 rounded-full border px-2 py-1 text-xs">
                          {lang}
                          {lang.toLowerCase() !== 'english' && (
                            <button type="button" onClick={() => removeLanguageTag(lang)} aria-label={`Remove ${lang}`}>
                              ×
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <Label className="text-sm font-semibold">Tickets</Label>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={formData.tickets_enabled}
                  onChange={(e) => {
                    const nextValue = e.target.checked
                    setFormData({
                      ...formData,
                      tickets_enabled: nextValue,
                      external_event: nextValue ? formData.external_event : false,
                      external_ticket_url: nextValue ? formData.external_ticket_url : '',
                    })
                  }}
                  className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                />
                Add tickets
              </label>

              {formData.tickets_enabled && (
                <>
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={formData.external_event}
                      onChange={(e) => setFormData({ ...formData, external_event: e.target.checked })}
                      className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                    />
                    External event
                  </label>

                  <div>
                    <Label htmlFor="create-external-link">External ticket link</Label>
                    <Input
                      id="create-external-link"
                      type="url"
                      value={formData.external_ticket_url}
                      onChange={(e) => setFormData({ ...formData, external_ticket_url: e.target.value })}
                      disabled={!formData.external_event}
                      placeholder="https://tickets.example.com"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label>Audience capacity</Label>
                      <Input
                        type="number"
                        min="0"
                        value={formData.audience_capacity}
                        onChange={(e) => setFormData({ ...formData, audience_capacity: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="flex items-center gap-2 text-sm text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={formData.tickets_redeemable_credits_enabled}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              tickets_redeemable_credits_enabled: e.target.checked,
                              tickets_redeemable_credits_amount: e.target.checked
                                ? (formData.tickets_redeemable_credits_amount || '5')
                                : '5',
                              ticket_price: e.target.checked ? '0' : formData.ticket_price,
                            })
                          }
                          className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                        />
                        Redeemable credits
                      </label>
                      <Input
                        type="number"
                        min="0"
                        value={formData.tickets_redeemable_credits_amount}
                        onChange={(e) => setFormData({ ...formData, tickets_redeemable_credits_amount: e.target.value })}
                        disabled={!formData.tickets_redeemable_credits_enabled}
                      />
                    </div>
                  </div>

                  {!formData.external_event && (
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="create-ticket-price">Ticket price (CAD)</Label>
                        <p className="text-xs text-muted-foreground mb-2">Enter 0 for free tickets.</p>
                        <Input
                          id="create-ticket-price"
                          type="number"
                          min="0"
                          step="0.01"
                          value={formData.ticket_price}
                          onChange={(e) => setFormData({ ...formData, ticket_price: e.target.value })}
                          placeholder="20.00"
                          disabled={formData.tickets_redeemable_credits_enabled}
                        />
                      </div>
                      <div>
                        <Label htmlFor="create-ticket-quantity">Ticket quantity</Label>
                        <Input
                          id="create-ticket-quantity"
                          type="number"
                          min="1"
                          value={formData.ticket_quantity}
                          onChange={(e) => setFormData({ ...formData, ticket_quantity: e.target.value })}
                          placeholder="100"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex gap-3 pt-4">
              <Button
                type="submit"
                disabled={submitting}
                className="flex-1"
              >
                {submitting ? 'Updating...' : 'Update Event'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setShowEditForm(false)
                  setEditingEvent(null)
                  resetFormData()
                }}
                className="flex-1"
              >
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Event Dialog */}
      <Dialog open={showCreateForm} onOpenChange={(open) => {
        if (!open) {
          setShowCreateForm(false)
          setCreateStep('details')
          resetFormData()
        }
      }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create New Event</DialogTitle>
            <DialogDescription>Create a new event for users to book</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateEvent} className="space-y-4">
            {createStep === 'details' && (
              <>
            <div>
              <Label htmlFor="create-title">Event Title *</Label>
              <Input
                id="create-title"
                  type="text"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  required
                />
              </div>

                <div>
              <Label htmlFor="create-description">Description *</Label>
              <Textarea
                id="create-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows={3}
                required
              />
            </div>

            <div>
              <Label htmlFor="create-theme">Theme (Optional)</Label>
              <Input
                id="create-theme"
                type="text"
                value={formData.theme}
                onChange={(e) => setFormData({ ...formData, theme: e.target.value })}
                placeholder="e.g., Networking, Workshop, Social, etc."
              />
            </div>

            <div>
              <Label htmlFor="create-rating">Rating</Label>
              <select
                id="create-rating"
                value={formData.rating}
                onChange={(e) => setFormData({ ...formData, rating: e.target.value })}
                className="w-full px-4 py-2 border border-input bg-background rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="18+">18+</option>
                <option value="All Ages">All Ages</option>
                <option value="16+">16+</option>
                <option value="13+">13+</option>
              </select>
            </div>

            <div>
              <Label>Event Type</Label>
              <div className="flex items-center gap-4">
                {[
                  { value: 'open_mic', label: 'Open Mic' },
                  { value: 'booked_show', label: 'Booked Show' },
                ].map((option) => (
                  <label key={option.value} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <input
                      type="radio"
                      name="create-event-type"
                      value={option.value}
                      checked={formData.event_type === option.value}
                        onChange={(e) => {
                          const nextType = e.target.value
                          setFormData({
                            ...formData,
                            event_type: nextType,
                            open_mic_type: nextType === 'open_mic' ? (formData.open_mic_type || 'comedy_open_mic') : null as any,
                            variety_use_max_attendees: nextType === 'open_mic' ? formData.variety_use_max_attendees : false,
                            credits_required: nextType === 'booked_show' ? '0' : formData.credits_required || '5',
                            cancellation_hours: nextType === 'booked_show' ? '24' : formData.cancellation_hours || '4',
                          })
                        }}
                      className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </div>

            {formData.event_type === 'open_mic' && (
              <div>
                <Label>Open Mic Type</Label>
                <div className="flex items-center gap-4">
                  {[
                    { value: 'comedy_open_mic', label: 'Comedy Open Mic' },
                    { value: 'variety_arts_open_mic', label: 'Variety Arts Open Mic' },
                  ].map((option) => (
                    <label key={option.value} className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                        type="radio"
                        name="create-open-mic-type"
                        value={option.value}
                        checked={formData.open_mic_type === option.value}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            open_mic_type: e.target.value as any,
                            variety_use_max_attendees: e.target.value === 'variety_arts_open_mic'
                              ? formData.variety_use_max_attendees
                              : false,
                          })
                        }
                        className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {formData.event_type === 'open_mic' && formData.open_mic_type === 'variety_arts_open_mic' && (
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">Set art performance types and slot capacities.</p>
                <Button type="button" size="sm" variant="outline" onClick={() => setCreateStep('variety')}>
                  Configure variety slots
                </Button>
              </div>
            )}

            <div>
              <Label htmlFor="create-date">Date & Time *</Label>
              <Input
                id="create-date"
                type="datetime-local"
                value={formData.date}
                onChange={(e) => {
                  const nextDate = e.target.value
                  const durationMinutes = hoursToMinutes(formData.duration_hours)
                  const nextEndTime = computeEndTime(nextDate, durationMinutes)
                  setFormData({ ...formData, date: nextDate, end_time: nextEndTime })
                }}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Duration (hours)</Label>
                <select
                  value={formData.duration_hours}
                  onChange={(e) => {
                    const nextDuration = e.target.value
                    const durationMinutes = hoursToMinutes(nextDuration)
                    const nextEndTime = computeEndTime(formData.date, durationMinutes)
                    setFormData({ ...formData, duration_hours: nextDuration, end_time: nextEndTime })
                  }}
                  className="w-full px-4 py-2 border border-input bg-background rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {[0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6].map((hours) => (
                    <option key={hours} value={hours.toString()}>{hours} hr</option>
                  ))}
                </select>
              </div>
              <div>
                <Label>End Time</Label>
                <Input
                  type="datetime-local"
                  value={formData.end_time}
                  onChange={(e) => {
                    const nextEnd = e.target.value
                    const nextDuration = computeDurationMinutes(formData.date, nextEnd)
                    setFormData({
                      ...formData,
                      end_time: nextEnd,
                      duration_hours: nextDuration ? minutesToHoursString(nextDuration) : formData.duration_hours,
                    })
                  }}
                />
              </div>
            </div>

            {/* Recurring toggle */}
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="admin-create-recurring"
                checked={isRecurring}
                onChange={(e) => {
                  setIsRecurring(e.target.checked)
                  if (e.target.checked && formData.date) {
                    const d = new Date(formData.date)
                    setRecurrenceConfig((prev) => ({ ...prev, day_of_week: d.getDay() }))
                  }
                }}
                className="h-4 w-4 rounded border-gray-300"
              />
              <label htmlFor="admin-create-recurring" className="text-sm font-medium cursor-pointer">
                Make this a recurring event
              </label>
            </div>

            {isRecurring && (
              <RecurrencePicker
                value={recurrenceConfig}
                onChange={setRecurrenceConfig}
                prefillDayOfWeek={formData.date ? new Date(formData.date).getDay() : undefined}
              />
            )}

            <div>
              <Label htmlFor="create-venue">Venue *</Label>
              <select
                id="create-venue"
                value={formData.venue_id}
                onChange={(e) => setFormData({ ...formData, venue_id: e.target.value })}
                className="w-full px-4 py-2 border border-input bg-background rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
                required
              >
                <option value="">Select a venue</option>
                {venues.map((venue) => (
                  <option key={venue.id} value={venue.id}>
                    {venue.name} - {venue.address}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <Label htmlFor="create-credits">Credits Req'd *</Label>
                <Input
                  id="create-credits"
                    type="number"
                    value={formData.credits_required}
                    onChange={(e) => setFormData({ ...formData, credits_required: e.target.value })}
                  min="0"
                disabled={formData.event_type === 'booked_show'}
                    required
                  />
                </div>

                <div>
                <Label htmlFor="create-max">Max Attendees</Label>
                <Input
                  id="create-max"
                    type="number"
                    value={formData.max_attendees}
                    onChange={(e) => setFormData({ ...formData, max_attendees: e.target.value })}
                    min="1"
                    placeholder="Unlimited"
                  />
                </div>

                <div>
                <Label htmlFor="create-cancel">
                  {formData.event_type === 'booked_show' ? 'Ticket Cancellation Hours *' : 'Cancel Hours *'}
                </Label>
                <Input
                  id="create-cancel"
                    type="number"
                    value={formData.cancellation_hours}
                    onChange={(e) => setFormData({ ...formData, cancellation_hours: e.target.value })}
                    min="0"
                disabled={formData.event_type !== 'booked_show' && formData.tickets_enabled}
                    required
                  />
                <p className="text-xs text-muted-foreground mt-1">
                  {formData.event_type === 'booked_show'
                    ? 'Hours before showtime that ticket buyers can cancel for a full credit refund (ticket cancellation policy)'
                    : formData.tickets_enabled
                      ? 'Not applicable for ticketed events'
                      : 'Hours before event to allow spot cancellation with refund'}
                </p>
                </div>
              </div>

            <EarlyRegistrationFreeFields
              visible={formData.event_type === 'open_mic'}
              enabled={formData.early_registration_free_enabled}
              days={formData.early_registration_free_days}
              onChange={({ enabled, days }) =>
                setFormData((prev) => ({
                  ...prev,
                  early_registration_free_enabled: enabled,
                  early_registration_free_days: days,
                }))
              }
            />

            {formData.event_type === 'open_mic' && !formData.tickets_enabled && (
              <div className="border-t pt-4 space-y-3">
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={formData.food_coupon_enabled}
                    onChange={(e) => setFormData({ ...formData, food_coupon_enabled: e.target.checked })}
                    className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                  />
                  Enable venue food coupon
                </label>
                {formData.food_coupon_enabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <Label>Spot fee credits</Label>
                      <Input
                        type="number"
                        min="0"
                        value={formData.spot_fee_credits}
                        onChange={(e) => setFormData({ ...formData, spot_fee_credits: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Coupon value (cents)</Label>
                      <Input
                        type="number"
                        min="0"
                        value={formData.food_coupon_value_cents}
                        onChange={(e) => setFormData({ ...formData, food_coupon_value_cents: e.target.value })}
                      />
                    </div>
                    <div>
                      <Label>Coupon expiry (hours)</Label>
                      <Input
                        type="number"
                        min="1"
                        value={formData.food_coupon_expires_hours}
                        onChange={(e) => setFormData({ ...formData, food_coupon_expires_hours: e.target.value })}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {formData.event_type !== 'booked_show' && (
              <div className="border-t pt-4">
                <div className="mb-4">
                  <Label className="flex items-center">
                    <input
                      type="checkbox"
                      checked={formData.open_registration_now}
                      onChange={(e) => setFormData({ ...formData, open_registration_now: e.target.checked })}
                      className="mr-2 h-4 w-4"
                    />
                    <span className="text-sm font-medium">
                      Open Registration Now
                    </span>
                  </Label>
                  <p className="text-xs text-muted-foreground ml-6 mt-1">
                    If unchecked, registration will open at a specific date/time
                  </p>
                </div>

                {!formData.open_registration_now && (
                  <div>
                    <Label htmlFor="create-reg-opens">Registration Opens At *</Label>
                    <Input
                      id="create-reg-opens"
                      type="datetime-local"
                      value={formData.registration_opens_at}
                      onChange={(e) => setFormData({ ...formData, registration_opens_at: e.target.value })}
                      required={!formData.open_registration_now}
                    />
                  </div>
                )}
              </div>
            )}
            </>
            )}

            {createStep === 'tickets' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-lg font-semibold">Ticket Settings</h4>
                  <Button type="button" variant="outline" size="sm" onClick={() => setCreateStep('details')}>
                    Back
                  </Button>
                </div>

                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={formData.external_event}
                    onChange={(e) => setFormData({ ...formData, external_event: e.target.checked })}
                    className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                  />
                  External event
                </label>

                <div>
                  <Label htmlFor="create-external-link">External ticket link</Label>
                  <Input
                    id="create-external-link"
                    type="url"
                    value={formData.external_ticket_url}
                    onChange={(e) => setFormData({ ...formData, external_ticket_url: e.target.value })}
                    disabled={!formData.external_event}
                    placeholder="https://tickets.example.com"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Label>Audience capacity</Label>
                    <Input
                      type="number"
                      min="0"
                      value={formData.audience_capacity}
                      onChange={(e) => setFormData({ ...formData, audience_capacity: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={formData.tickets_redeemable_credits_enabled}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            tickets_redeemable_credits_enabled: e.target.checked,
                            tickets_redeemable_credits_amount: e.target.checked
                              ? (formData.tickets_redeemable_credits_amount || '5')
                              : '5',
                            ticket_price: e.target.checked ? '0' : formData.ticket_price,
                          })
                        }
                        className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                      />
                      Redeemable credits
                    </label>
                    <Input
                      type="number"
                      min="0"
                      value={formData.tickets_redeemable_credits_amount}
                      onChange={(e) => setFormData({ ...formData, tickets_redeemable_credits_amount: e.target.value })}
                      disabled={!formData.tickets_redeemable_credits_enabled}
                    />
                  </div>
                </div>

                {!formData.external_event && (
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="create-ticket-price">Ticket price (CAD)</Label>
                      <p className="text-xs text-muted-foreground mb-2">Enter 0 for free tickets.</p>
                      <Input
                        id="create-ticket-price"
                        type="number"
                        min="0"
                        step="0.01"
                        value={formData.ticket_price}
                        onChange={(e) => setFormData({ ...formData, ticket_price: e.target.value })}
                        placeholder="20.00"
                        disabled={formData.tickets_redeemable_credits_enabled}
                      />
                    </div>
                    <div>
                      <Label htmlFor="create-ticket-quantity">Ticket quantity</Label>
                      <Input
                        id="create-ticket-quantity"
                        type="number"
                        min="1"
                        value={formData.ticket_quantity}
                        onChange={(e) => setFormData({ ...formData, ticket_quantity: e.target.value })}
                        placeholder="100"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {createStep === 'variety' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-lg font-semibold">Variety Performance Types</h4>
                  <Button type="button" variant="outline" size="sm" onClick={() => setCreateStep('details')}>
                    Back
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">Add up to 5 art types with slot counts.</p>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={formData.variety_use_max_attendees}
                    onChange={(e) => setFormData({ ...formData, variety_use_max_attendees: e.target.checked })}
                    className="h-4 w-4 text-blue-600 focus:ring-blue-500"
                  />
                  Use max attendees for all variety slots
                </label>
                <div className="space-y-2">
                  {varietyArtTypes.map((item, index) => (
                    <div key={`${item.id || 'new'}-${index}`} className="grid grid-cols-[1fr_140px_auto] gap-2">
                      <Input
                        value={item.art_type_name}
                        onChange={(e) => updateVarietyArtType(index, { art_type_name: e.target.value })}
                        placeholder="Art type (e.g. Spoken Word)"
                      />
                      <Input
                        type="number"
                        min="1"
                        value={item.slot_capacity}
                        onChange={(e) => updateVarietyArtType(index, { slot_capacity: e.target.value })}
                        disabled={formData.variety_use_max_attendees}
                      />
                      <Button type="button" variant="outline" size="sm" onClick={() => removeVarietyArtType(index)}>
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
                <Button type="button" variant="outline" onClick={addVarietyArtType} disabled={varietyArtTypes.length >= 5}>
                  Add Art Type
                </Button>
              </div>
            )}

              <div className="flex gap-3 pt-4">
              <Button
                  type="submit"
                  disabled={submitting}
                className="flex-1"
                >
                  {submitting ? 'Creating...' : 'Create Event'}
              </Button>
              <Button
                  type="button"
                variant="outline"
                  onClick={() => {
                    setShowCreateForm(false)
                  setCreateStep('details')
                  resetFormData()
                }}
                className="flex-1"
                >
                  Cancel
              </Button>
              </div>
            </form>
        </DialogContent>
      </Dialog>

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
                  <Label htmlFor="admin-poster-caption-textarea">Caption</Label>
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
                  id="admin-poster-caption-textarea"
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