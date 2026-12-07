-- Open-mic early registration: waive performer credits if booked N days before the event.
-- Run in the Supabase SQL editor.

ALTER TABLE public.events
ADD COLUMN IF NOT EXISTS early_registration_free_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.events
ADD COLUMN IF NOT EXISTS early_registration_free_days INTEGER;

ALTER TABLE public.events
DROP CONSTRAINT IF EXISTS events_early_registration_free_days_positive;

ALTER TABLE public.events
ADD CONSTRAINT events_early_registration_free_days_positive
CHECK (early_registration_free_days IS NULL OR early_registration_free_days >= 1);

COMMENT ON COLUMN public.events.early_registration_free_enabled IS
  'When true, performer spots are free until early_registration_free_days before event start.';
COMMENT ON COLUMN public.events.early_registration_free_days IS
  'Number of days before event start that credits begin applying. NULL when the option is off.';

ALTER TABLE public.event_series
ADD COLUMN IF NOT EXISTS early_registration_free_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.event_series
ADD COLUMN IF NOT EXISTS early_registration_free_days INTEGER;

ALTER TABLE public.event_series
DROP CONSTRAINT IF EXISTS event_series_early_registration_free_days_positive;

ALTER TABLE public.event_series
ADD CONSTRAINT event_series_early_registration_free_days_positive
CHECK (early_registration_free_days IS NULL OR early_registration_free_days >= 1);
