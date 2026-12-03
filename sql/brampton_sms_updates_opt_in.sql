-- Optional SMS reminder opt-in for Brampton website signups.
-- Safe to re-run.

ALTER TABLE public.founding_members
  ADD COLUMN IF NOT EXISTS sms_updates_opt_in BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.founding_members.sms_updates_opt_in IS
  'True when the person entered a phone on the Brampton website form and agreed to the Tuesday reminder text.';
