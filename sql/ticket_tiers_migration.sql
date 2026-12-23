-- Ticket types (tiers): several ticket types per event, with basic selling controls.
--
-- Before this migration each event could have exactly one row in event_tickets.
-- After it, an event can have several (General Admission, VIP, Early Bird, …),
-- and each one can carry a description, a selling window, a per-order limit and
-- an on/off switch.
--
-- Existing rows keep working unchanged: every new column is optional and the
-- defaults match how tickets behaved before.
--
-- Safe to run more than once. Run in the Supabase SQL editor.

-- ─── 1. Allow more than one ticket type per event ───────────────────────────
DROP INDEX IF EXISTS public.event_tickets_event_id_unique;
CREATE INDEX IF NOT EXISTS event_tickets_event_id_idx ON public.event_tickets (event_id);

-- ─── 2. Per-ticket-type selling controls ────────────────────────────────────
ALTER TABLE public.event_tickets
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS sales_start_at timestamptz,
  ADD COLUMN IF NOT EXISTS sales_end_at timestamptz,
  ADD COLUMN IF NOT EXISTS max_per_order integer;

COMMENT ON COLUMN public.event_tickets.description IS 'Short note shown to buyers under the ticket name';
COMMENT ON COLUMN public.event_tickets.sort_order IS 'Display order, lowest first';
COMMENT ON COLUMN public.event_tickets.is_active IS 'false = sales paused; hidden from buyers';
COMMENT ON COLUMN public.event_tickets.sales_start_at IS 'Sales open at this time (null = open now)';
COMMENT ON COLUMN public.event_tickets.sales_end_at IS 'Sales close at this time (null = open until the event)';
COMMENT ON COLUMN public.event_tickets.max_per_order IS 'Most tickets one order can contain (null = platform default of 10)';

-- ─── 3. Remember which ticket type was bought ───────────────────────────────
-- ticket_name is a snapshot so the buyer list still reads correctly if the
-- organiser renames or removes a ticket type later.
ALTER TABLE public.ticket_purchases
  ADD COLUMN IF NOT EXISTS ticket_id uuid REFERENCES public.event_tickets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ticket_name text;

CREATE INDEX IF NOT EXISTS ticket_purchases_ticket_id ON public.ticket_purchases (ticket_id);
