-- 011_billing_previous_outstanding.sql
-- Stores the earlier balance carried onto an invoice so the Invoices tab shows the
-- full amount the client was asked to pay. Display only: that balance is already in
-- debtor_records, so it is never billed again. RLS on office_billings is unchanged.
ALTER TABLE public.office_billings
  ADD COLUMN IF NOT EXISTS previous_outstanding NUMERIC(12, 2) NOT NULL DEFAULT 0;
