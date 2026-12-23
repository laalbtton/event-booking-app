-- ============================================================
-- Spoken Word at Sukoon Ghar — sign-ups from /laalbutton/spoken-word
-- (the page the poster QR code points to).
-- Run this in the Supabase SQL editor. Safe to re-run.
-- ============================================================
--
-- Kept apart from founding_members on purpose: that table feeds the Brampton
-- Comedy Insider counter and the Tuesday comedy reminder texts, which these
-- people did not sign up for.

CREATE TABLE IF NOT EXISTS public.spoken_word_signups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  -- Optional. Stored normalized, e.g. +14165550100.
  phone TEXT,

  -- The wording shown under the phone field when they gave their number.
  sms_consent_text TEXT,
  sms_consent_recorded_at TIMESTAMPTZ,

  -- When the welcome messages last went out (NULL = never sent).
  welcome_email_sent_at TIMESTAMPTZ,
  welcome_sms_sent_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_spoken_word_signups_created_at
  ON public.spoken_word_signups (created_at DESC);

-- updated_at trigger (shared helper; created here too in case it is missing)
CREATE OR REPLACE FUNCTION public.set_updated_at_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS spoken_word_signups_set_updated_at ON public.spoken_word_signups;
CREATE TRIGGER spoken_word_signups_set_updated_at
  BEFORE UPDATE ON public.spoken_word_signups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at_timestamp();

-- ── RLS ──────────────────────────────────────────────────────
-- The website writes through the service-role key (which bypasses RLS).
-- RLS is on with an admin-only read policy so no anonymous client can read
-- the list of names, emails and phone numbers.
ALTER TABLE public.spoken_word_signups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "spoken_word_signups: admin read" ON public.spoken_word_signups;
CREATE POLICY "spoken_word_signups: admin read"
  ON public.spoken_word_signups FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    OR EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())
  );

COMMENT ON TABLE public.spoken_word_signups IS
  'People who signed up on the Spoken Word (Sukoon Ghar) page; service-role writes, admin read';
