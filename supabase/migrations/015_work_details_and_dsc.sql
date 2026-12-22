-- 015_work_details_and_dsc.sql
-- Adds columns and one new table. No existing row is changed or deleted.
-- Safe to run more than once, and safe while the current version of the CRM is in use.

-- 1. Tasks: keep the client's name (so a task never loses it), priority and the date it was filed.
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS client_name TEXT;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'Normal';
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS filed_at TIMESTAMPTZ;
ALTER TABLE public.itr_filings ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'Normal';
ALTER TABLE public.itr_filings ADD COLUMN IF NOT EXISTS filed_at TIMESTAMPTZ;

ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_priority_check;
ALTER TABLE public.tasks ADD CONSTRAINT tasks_priority_check CHECK (priority IN ('High', 'Medium', 'Normal'));
ALTER TABLE public.itr_filings DROP CONSTRAINT IF EXISTS itr_filings_priority_check;
ALTER TABLE public.itr_filings ADD CONSTRAINT itr_filings_priority_check CHECK (priority IN ('High', 'Medium', 'Normal'));

-- 2. Calls: allow "Medium" beside the existing priorities.
ALTER TABLE public.tickets DROP CONSTRAINT IF EXISTS tickets_priority_check;
ALTER TABLE public.tickets ADD CONSTRAINT tickets_priority_check
  CHECK (priority IN ('Urgent', 'High', 'Medium', 'Normal', 'Low'));

-- 3. Invoices: the same number can never be saved twice.
CREATE UNIQUE INDEX IF NOT EXISTS office_billings_invoice_number_key
  ON public.office_billings (invoice_number)
  WHERE invoice_number IS NOT NULL AND invoice_number <> '';

-- 4. Digital signatures (USB tokens) kept for clients.
CREATE TABLE IF NOT EXISTS public.dsc_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  client_name TEXT NOT NULL CHECK (btrim(client_name) <> ''),
  holder_name TEXT NOT NULL DEFAULT '',
  holder_phone TEXT NOT NULL DEFAULT '',
  token_type TEXT NOT NULL DEFAULT '',
  token_serial TEXT NOT NULL DEFAULT '',
  tag_colour TEXT NOT NULL DEFAULT '',
  tag_label TEXT NOT NULL DEFAULT '',
  certificate_type TEXT NOT NULL DEFAULT '',
  issued_by TEXT NOT NULL DEFAULT '',
  valid_from DATE,
  valid_till DATE,
  location TEXT NOT NULL DEFAULT 'In office' CHECK (location IN ('In office', 'With client', 'With staff')),
  held_by TEXT NOT NULL DEFAULT '',
  moved_on DATE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS dsc_records_valid_till_idx ON public.dsc_records (valid_till);
CREATE INDEX IF NOT EXISTS dsc_records_client_id_idx ON public.dsc_records (client_id);

ALTER TABLE public.dsc_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dsc_records FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dsc_records TO authenticated;

DROP POLICY IF EXISTS dsc_select ON public.dsc_records;
CREATE POLICY dsc_select ON public.dsc_records FOR SELECT TO authenticated USING (public.is_active_user());
DROP POLICY IF EXISTS dsc_insert ON public.dsc_records;
CREATE POLICY dsc_insert ON public.dsc_records FOR INSERT TO authenticated WITH CHECK (public.is_active_user());
DROP POLICY IF EXISTS dsc_update ON public.dsc_records;
CREATE POLICY dsc_update ON public.dsc_records FOR UPDATE TO authenticated
  USING (public.is_active_user()) WITH CHECK (public.is_active_user());
DROP POLICY IF EXISTS dsc_delete ON public.dsc_records;
CREATE POLICY dsc_delete ON public.dsc_records FOR DELETE TO authenticated USING (public.is_admin());

-- 5. TRUNCATE ignores Row Level Security, so signed-in users must not hold it on any table.
DO $$
DECLARE t RECORD;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.%I FROM authenticated, anon', t.tablename);
  END LOOP;
END $$;
