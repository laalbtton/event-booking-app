import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let cachedClient: SupabaseClient | null = null

function getSupabaseClient(): SupabaseClient {
  if (cachedClient) return cachedClient

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
    )
  }

  cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      // Use implicit flow to avoid PKCE verifier storage issues in client-only OAuth.
      flowType: 'implicit',
      persistSession: true,
      autoRefreshToken: true,
    },
  })

  return cachedClient
}

/**
 * Built on first use rather than at import. `next build` loads every route
 * module to collect page data, so constructing eagerly made the whole build
 * fail wherever the Supabase env vars are absent — the Appflow iOS build being
 * the case that surfaced it. Using the client without config still throws.
 */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, property) {
    const client = getSupabaseClient()
    const value = Reflect.get(client, property) as unknown
    return typeof value === 'function'
      ? (value as (...args: unknown[]) => unknown).bind(client)
      : value
  },
})

// Type definitions
// User roles
export type UserRole = 'performer' | 'audience' | 'event_creator' | 'admin'

export type ProfileRoleChangeSource = 'settings' | 'admin' | 'system'

export type ProfileRoleHistory = {
  id: string
  user_id: string
  from_role: UserRole
  to_role: UserRole
  changed_at: string
  changed_by: string | null
  source: ProfileRoleChangeSource
  notes: string | null
}

// Full profile (for own profile)
export type Profile = {
  id: string
  email: string
  full_name: string | null
  avatar_url: string | null
  username: string | null
  credits: number
  credits_purchased?: number
  credits_complimentary?: number
  audience_free_passes_remaining?: number
  role: UserRole
  stripe_customer_id?: string | null
  stripe_customer_mode?: 'test' | 'live' | null
  instagram_link: string | null
  instagram_prompt_snoozed_until?: string | null
  instagram_no_account?: boolean
  youtube_link: string | null
  twitter_link: string | null
  website_link: string | null
  bio: string | null
  referred_by?: string | null
  created_at: string
  updated_at: string
}

// Red Button Promo
export type RedButtonSession = {
  id: string
  event_id: string
  host_user_id: string
  active: boolean
  winner_user_id: string | null
  winner_approved: boolean
  coupon_issued: boolean
  created_at: string
  deactivated_at: string | null
  // secret_code intentionally omitted — never sent to non-host clients
}

export type RedButtonResponse = {
  id: string
  session_id: string
  user_id: string
  correct: boolean
  credits_issued: boolean
  submitted_at: string
}

export type EventLiveState = {
  event_id: string
  live_performer_user_id: string | null
  enabled: boolean
  updated_by: string | null
  updated_at: string
}

export type PerformerVoteColor = 'green' | 'red'

export type EventPerformerVote = {
  id: string
  event_id: string
  voter_user_id: string
  performer_user_id: string
  vote: PerformerVoteColor
  created_at: string
  updated_at: string
}

// Public profile (for viewing others)
export type PublicProfile = {
  id: string
  full_name: string | null
  avatar_url: string | null
  bio: string | null
  instagram_link: string | null
  youtube_link: string | null
  twitter_link: string | null
  website_link: string | null
  created_at: string
}

export type Event = {
  id: string
  slug?: string | null
  title: string
  description: string | null
  theme: string | null
  rating: string | null
  status?: string | null
  event_type: 'open_mic' | 'booked_show'
  open_mic_type?: 'comedy_open_mic' | 'variety_arts_open_mic' | null
  variety_use_max_attendees?: boolean
  is_multilingual?: boolean
  languages?: string[]
  tickets_enabled: boolean
  external_event: boolean
  external_ticket_url: string | null
  eventbrite_id?: string | null
  eventbrite_url?: string | null
  poster_url?: string | null
  poster_caption?: string | null
  poster_updated_at?: string | null
  recap_caption?: string | null
  date: string
  end_time: string | null
  venue_id?: string | null
  location: string | null
  credits_required: number
  early_registration_free_enabled?: boolean
  early_registration_free_days?: number | null
  food_coupon_enabled?: boolean
  spot_fee_credits?: number
  food_coupon_value_cents?: number
  food_coupon_expires_hours?: number
  no_show_penalty_enabled?: boolean | null
  no_show_penalty_credits?: number | null
  max_attendees: number | null
  cancellation_hours: number
  registration_opens_at: string | null
  audience_capacity?: number
  audience_deposit_credits?: number
  host_user_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  chat_enabled?: boolean
  chat_mode?: 'open' | 'host_only'
  // Recurring series fields
  series_id?: string | null
  series_occurrence_number?: number | null
  series_overridden?: boolean
}

export const EVENT_PERFORMER_ROLE_KEYS = ['time_keeper', 'setup_wrapup'] as const

export type EventPerformerRoleKey = (typeof EVENT_PERFORMER_ROLE_KEYS)[number]

/**
 * An optional extra job a confirmed performer can take at a comedy open mic
 * (or an older open mic that never received an `open_mic_type`).
 *
 * A missing row for an (event, role) pair means the role is offered and
 * unclaimed, so events created before this feature need no backfill. Read
 * these through `lib/performerRoles.ts` rather than assuming a row exists.
 */
export type EventPerformerRole = {
  id: string
  event_id: string
  role_key: EventPerformerRoleKey
  enabled: boolean
  assigned_user_id: string | null
  assigned_at: string | null
  /** Null when the performer claimed it themselves, otherwise the host who assigned it. */
  assigned_by: string | null
  notified_at: string | null
  created_at: string
  updated_at: string
}

export type RecurrenceType = 'weekly' | 'biweekly' | 'monthly_weekday'

export type EventSeries = {
  id: string
  recurrence_type: RecurrenceType
  day_of_week: number | null       // 0 (Sun) – 6 (Sat)
  week_of_month: number | null     // 1-4, or -1 for last; only for monthly_weekday
  start_time_local: string         // 'HH:MM' Eastern wall-clock time
  duration_minutes: number | null
  horizon_weeks: number
  status: 'active' | 'paused' | 'ended'
  title: string
  description: string | null
  venue_id: string | null
  location: string | null
  credits_required: number
  early_registration_free_enabled?: boolean
  early_registration_free_days?: number | null
  max_attendees: number | null
  cancellation_hours: number
  host_user_id: string | null
  created_by: string | null
  event_type: string
  open_mic_type: string | null
  rating: string | null
  theme: string | null
  created_at: string
  updated_at: string
}

export type EventReview = {
  id: string
  event_id: string
  reviewer_id: string
  comment: string | null
  host_rating: number | null
  creator_rating: number | null
  performance_rating: number | null
  performance_rated_user_id: string | null
  snapshot_host_user_id: string | null
  snapshot_created_by: string | null
  created_at: string
  updated_at: string
}

export type ProfileRatingDimensionStats = { avg: number | null; count: number }
export type ProfileRatingAggregates = {
  performance: ProfileRatingDimensionStats
  hosting: ProfileRatingDimensionStats
  event_creator: ProfileRatingDimensionStats
}

export type ProfileReviewSnippet = {
  comment: string
  eventTitle: string
  createdAt: string
}

export type Booking = {
  id: string
  user_id: string
  event_id: string
  event_art_type_id?: string | null
  credits_used: number
  booked_at: string
  status: string // 'confirmed' | 'cancelled' | 'waitlist' | 'interested'
  booking_scope?: 'performer' | 'audience'
  party_size?: number
  waitlist_position: number | null
  attendance_status: string | null // 'attended', 'no_show', or null (confirmed)
  attendance_marked_at?: string | null
  audience_checkin_code?: string | null
  audience_deposit_returned_at?: string | null
  no_show_penalty_charged_at?: string | null
  no_show_penalty_credits?: number
  cancellation_date?: string | null
}

export type EventArtType = {
  id: string
  event_id: string
  art_type_name: string
  slot_capacity: number
  created_at: string
  updated_at: string
}

export type EventInvite = {
  id: string
  event_id: string
  invited_user_id: string
  invited_by: string
  status: 'pending' | 'accepted' | 'declined'
  created_at: string
}

export type EventInviteLink = {
  id: string
  event_id: string
  token: string
  max_uses: number
  uses: number
  expires_at: string
  created_by: string
  created_at: string
}

export type EventTicket = {
  id: string
  event_id: string
  name: string
  price_cents: number
  quantity: number
  sold: number
  created_at: string
}

export type CreditTransaction = {
  id: string
  user_id: string
  amount: number
  transaction_type: string
  credit_source?: 'purchase' | 'cash' | 'in_kind' | 'install_bonus' | null
  source_reason?: string | null
  reference_id: string | null
  notes: string | null
  created_by: string | null
  stripe_payment_id?: string | null
  created_at: string
}

export type AppInviteLink = {
  id: string
  token: string
  welcome_credits: number
  expires_at: string
  max_uses: number | null
  uses: number
  is_active: boolean
  created_by: string
  created_at: string
}

export type AppInviteCreditGrant = {
  id: string
  invite_link_id: string
  user_id: string
  credits_granted: number
  created_at: string
}

export type BookingVoucherStatus = 'issued' | 'redeemed' | 'cancelled' | 'expired'

export type BookingVoucherType = 'food_coupon' | 'lucky_draw' | 'promo_chai'

export type BookingVoucher = {
  id: string
  booking_id: string | null
  event_id: string | null
  user_id: string
  venue_id: string | null
  code: string
  value_cents: number
  voucher_type?: BookingVoucherType
  status: BookingVoucherStatus
  expires_at: string | null
  redeemed_at: string | null
  redeemed_by: string | null
  metadata: Record<string, unknown>
  created_at: string
  updated_at: string
}

export type VoucherRedemption = {
  id: string
  voucher_id: string
  event_id: string | null
  user_id: string
  redeemed_by: string | null
  discount_cents: number
  order_total_cents: number | null
  notes: string | null
  created_at: string
}

export type SocialProvider = 'instagram'

export type SocialAccount = {
  id: string
  user_id: string
  provider: SocialProvider
  external_account_id: string
  account_username: string | null
  access_token: string
  refresh_token: string | null
  expires_at: string | null
  metadata: Record<string, unknown>
  is_active: boolean
  created_at: string
  updated_at: string
}

export type PosterAutoPostPreference = {
  id: string
  user_id: string
  event_id: string | null
  auto_post_enabled: boolean
  created_at: string
  updated_at: string
}

export type SocialPostJobStatus = 'pending' | 'processing' | 'posted' | 'failed' | 'skipped'

export type SocialPostJob = {
  id: string
  user_id: string
  event_id: string
  provider: SocialProvider
  job_type?: 'poster' | 'recap_carousel'
  poster_url: string
  poster_caption: string | null
  payload?: Record<string, unknown>
  status: SocialPostJobStatus
  idempotency_key: string
  attempt_count: number
  last_error: string | null
  scheduled_for: string
  processed_at: string | null
  created_at: string
  updated_at: string
}

export type EventRecapPhotoStatus = 'pending' | 'posting' | 'posted' | 'deleted' | 'failed'

export type EventRecapPhoto = {
  id: string
  event_id: string
  uploaded_by: string
  storage_path: string
  public_url: string
  sort_order: number
  status: EventRecapPhotoStatus
  posted_at: string | null
  deleted_at: string | null
  created_at: string
  updated_at: string
}

/** How a founding_members row entered the email list. */
export type FoundingMemberSource = 'insider_campaign' | 'brampton_email' | 'event_signup_sheet' | 'crm'

/** Canonical marketing email list (Brampton Comedy Insider + sign-up sheets). */
export type FoundingMember = {
  id: string
  first_name: string | null
  email: string
  phone: string | null
  profile_user_id: string | null
  signup_completed: boolean
  preferences_completed: boolean
  email_updates_opt_in: boolean
  sms_updates_opt_in: boolean
  whatsapp_updates_opt_in: boolean
  app_account_activated: boolean
  total_credits_earned: number
  // Audience sign-up sheet import fields
  source: FoundingMemberSource | string | null
  source_event_id: string | null
  import_batch_id: string | null
  imported_at: string | null
  consent_text: string | null
  consent_recorded_at: string | null
  language_preferences: string[]
  welcome_sent_at: string | null
  last_attended_event_id: string | null
  last_attended_at: string | null
  attended_event_count: number
  created_at: string
  updated_at: string
}

/** One pasted / uploaded sign-up sheet. */
export type AudienceSignupImport = {
  id: string
  event_id: string | null
  created_by: string | null
  consent_text: string | null
  row_count: number
  added_count: number
  existing_count: number
  invalid_count: number
  matched_profile_count: number
  welcome_broadcast_id: string | null
  welcome_sent_at: string | null
  welcome_recipient_count: number | null
  welcome_send_mode: 'broadcast' | 'transactional' | null
  created_at: string
  updated_at: string
}

export type SocialPostAttempt = {
  id: string
  job_id: string
  attempt_number: number
  status: 'posted' | 'failed' | 'skipped'
  provider_response: Record<string, unknown> | null
  error_message: string | null
  created_at: string
}

// ─── Community types ─────────────────────────────────────────────────────────

export type CommunityStatus = 'active' | 'archived'
export type CommunityMemberRole = 'member' | 'event_creator' | 'co_admin' | 'admin'
export type CommunityRequestStatus = 'pending' | 'approved' | 'rejected'
export type EventCommunityStatus = 'approved' | 'pending' | 'rejected' | 'expired'

export type Community = {
  id: string
  name: string
  slug: string | null
  description: string | null
  location: string | null
  language: string | null
  avatar_url: string | null
  banner_url: string | null
  is_public: boolean
  status: CommunityStatus
  cant_wait_count: number
  created_by: string | null
  created_at: string
  updated_at: string
}

export type CommunityMember = {
  id: string
  community_id: string
  user_id: string
  role: CommunityMemberRole
  joined_at: string
}

export type CommunityCreationRequest = {
  id: string
  user_id: string
  name: string
  description: string | null
  location: string | null
  language: string | null
  message: string | null
  status: CommunityRequestStatus
  reviewed_by: string | null
  reviewed_at: string | null
  admin_notes: string | null
  created_at: string
}

export type CommunityEventCreatorRequest = {
  id: string
  community_id: string
  user_id: string
  message: string | null
  status: CommunityRequestStatus
  reviewed_by: string | null
  reviewed_at: string | null
  admin_notes: string | null
  created_at: string
}

export type EventCommunity = {
  id: string
  event_id: string
  community_id: string
  is_primary: boolean
  status: EventCommunityStatus
  submitted_by: string | null
  submitted_at: string
  reviewed_by: string | null
  reviewed_at: string | null
  expires_at: string | null
}

// Follow graph ------------------------------------------------------

/**
 * One-way follow between two profiles.
 *
 * Follower counts are intentionally never exposed publicly — RLS restricts
 * reads to the two parties so nobody can tally someone else's followers.
 */
export type ProfileFollow = {
  id: string
  follower_id: string
  following_id: string
  created_at: string
}

// Profile-to-profile reviews ----------------------------------------

export type ProfileReview = {
  id: string
  reviewer_id: string
  ratee_id: string
  rating: number            // 1–5
  comment: string | null
  event_context_id: string | null
  credits_granted: boolean
  is_anonymous: boolean
  created_at: string
  updated_at: string
}

/** Single review row enriched with reviewer public details */
export type ProfileReviewWithReviewer = ProfileReview & {
  reviewer?: {
    full_name: string | null
    avatar_url: string | null
  }
  event_context?: {
    title: string
  } | null
}

/** Summary returned by get_profile_review_summary() RPC */
export type ProfileReviewSummary = {
  avg: number | null    // null when no reviews yet
  count: number
}

/** Single review snippet returned by get_profile_recent_written_reviews() RPC */
export type ProfileReviewSnippetRow = {
  id: string
  rating: number
  comment: string
  createdAt: string
  reviewerName: string | null
  reviewerAvatar: string | null
  eventTitle: string | null
}

/**
 * Review row returned by get_my_received_profile_reviews() RPC.
 * Reviewer name/avatar are null when is_anonymous = true.
 */
export type ReceivedProfileReview = {
  id: string
  rating: number
  comment: string | null
  isAnonymous: boolean
  createdAt: string
  updatedAt: string
  reviewerName: string | null
  reviewerAvatar: string | null
  eventTitle: string | null
}