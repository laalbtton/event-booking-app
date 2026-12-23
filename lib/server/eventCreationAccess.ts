import type { SupabaseClient } from '@supabase/supabase-js'
import { hasUnlimitedEventCreation } from '@/lib/eventCreationLimit'

/**
 * Server-side check for "may create events without a limit": platform event
 * creators and admins, plus people who run events for a community.
 *
 * API routes that create events with the service-role client must call this
 * themselves — the database limit (sql/open_event_creation_migration.sql) only
 * applies to inserts made as the signed-in user.
 */
export async function userHasUnlimitedEventCreation(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const [profileResult, adminResult, membershipsResult] = await Promise.all([
    supabase.from('profiles').select('role').eq('id', userId).maybeSingle(),
    supabase.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle(),
    supabase.from('community_members').select('role').eq('user_id', userId),
  ])

  if (adminResult.data) return true

  return hasUnlimitedEventCreation({
    platformRole: (profileResult.data as { role?: string | null } | null)?.role ?? null,
    communityRoles: ((membershipsResult.data || []) as { role: string | null }[]).map((row) => row.role),
  })
}
