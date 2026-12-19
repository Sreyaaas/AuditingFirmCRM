-- 014_safety_hardening.sql
-- Non-destructive safety hardening. No rows are modified or deleted.
-- 1. Keep debtor_records (receivable balances & payment history) when a client is deleted.
-- 2. Allow deleting a staff profile even if they logged/were assigned call tickets.
-- 3. Revoke anon table privileges on master_data_records and restrict DELETE to admins.

ALTER TABLE public.debtor_records
  DROP CONSTRAINT IF EXISTS debtor_records_client_id_fkey;
ALTER TABLE public.debtor_records
  ADD CONSTRAINT debtor_records_client_id_fkey
  FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE SET NULL;

ALTER TABLE public.tickets
  DROP CONSTRAINT IF EXISTS tickets_assigned_staff_id_fkey;
ALTER TABLE public.tickets
  ADD CONSTRAINT tickets_assigned_staff_id_fkey
  FOREIGN KEY (assigned_staff_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.tickets
  DROP CONSTRAINT IF EXISTS tickets_logged_by_staff_id_fkey;
ALTER TABLE public.tickets
  ADD CONSTRAINT tickets_logged_by_staff_id_fkey
  FOREIGN KEY (logged_by_staff_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

REVOKE ALL ON public.master_data_records FROM anon;
REVOKE ALL ON public.master_data_records FROM PUBLIC;

DROP POLICY IF EXISTS master_data_delete ON public.master_data_records;
CREATE POLICY master_data_delete ON public.master_data_records
  FOR DELETE TO authenticated USING (public.is_admin());
