-- 009_billing_debtor_sync.sql
-- Persists invoice payment tracking, spot/partial receipts, line items,
-- OneDrive metadata, and explicit client/debtor linking across devices.

-- Index client_id on debtor_records for fast lookup
CREATE INDEX IF NOT EXISTS debtor_records_client_id_idx
  ON public.debtor_records (client_id)
  WHERE client_id IS NOT NULL;

-- Expand office_billings with payment & relational metadata
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS client_id TEXT;
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS debtor_id TEXT;
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS advance_received NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS received_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS payment_mode TEXT DEFAULT '';
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS bank_account TEXT DEFAULT '';
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS payment_ref TEXT DEFAULT '';
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS paid_date DATE;
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS line_items JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS onedrive_synced BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS onedrive_url TEXT DEFAULT '';
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS onedrive_synced_at TIMESTAMPTZ;
