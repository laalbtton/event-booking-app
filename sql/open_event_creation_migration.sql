-- Open event creation to every signed-in user.
--
--   * Platform event creators and admins: unlimited events (unchanged).
--   * Community event creators / co-admins / admins: unlimited events (unchanged).
--   * Everyone else: up to 10 events. Cancelled events do not count.
--
-- Safe to run more than once. Run in the Supabase SQL editor.
-- The app-side copy of this rule lives in lib/eventCreationLimit.ts.

-- ─── 1. Anyone signed in may insert an event they own ───────────────────────
DROP POLICY IF EXISTS "event_creators_and_admins_can_create_events" ON public.events;
DROP POLICY IF EXISTS "authenticated_users_can_create_own_events" ON public.events;

CREATE POLICY "authenticated_users_can_create_own_events"
ON public.events
FOR INSERT
TO authenticated
WITH CHECK (created_by = auth.uid());

-- ─── 2. Limit for regular users ─────────────────────────────────────────────
-- Enforced in the database so the limit holds even if someone bypasses the app.
-- Only applies to inserts made by the signed-in user themselves; server-side
-- jobs (service role) check permissions in the API before inserting.
CREATE OR REPLACE FUNCTION public.enforce_event_creation_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  regular_user_limit CONSTANT integer := 10;
  existing_count integer;
BEGIN
  IF NEW.created_by IS NULL OR auth.uid() IS NULL OR auth.uid() <> NEW.created_by THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = NEW.created_by
      AND p.role IN ('event_creator', 'admin')
  ) THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.admin_users a
    WHERE a.user_id = NEW.created_by
  ) THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.community_members cm
    WHERE cm.user_id = NEW.created_by
      AND cm.role IN ('event_creator', 'co_admin', 'admin')
  ) THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO existing_count
  FROM public.events e
  WHERE e.created_by = NEW.created_by
    AND COALESCE(e.status, 'active') <> 'cancelled';

  IF existing_count >= regular_user_limit THEN
    RAISE EXCEPTION 'EVENT_LIMIT_REACHED: you can have up to % events. Apply to become an event creator for unlimited events.', regular_user_limit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_event_creation_limit_trigger ON public.events;

CREATE TRIGGER enforce_event_creation_limit_trigger
BEFORE INSERT ON public.events
FOR EACH ROW
EXECUTE FUNCTION public.enforce_event_creation_limit();
