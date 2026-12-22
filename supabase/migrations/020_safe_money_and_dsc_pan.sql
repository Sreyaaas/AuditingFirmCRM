-- 020_safe_money_and_dsc_pan.sql
-- Run before deploying the app version that uses it. Safe to run again. No existing row is changed.

-- 1. PAN of the person whose digital signature it is.
ALTER TABLE public.dsc_records ADD COLUMN IF NOT EXISTS holder_pan TEXT NOT NULL DEFAULT '';

-- 2. How much of an invoice's advance was added to the client's balance by the invoice itself.
--    Empty on older invoices: the whole advance is then taken as added by the invoice.
ALTER TABLE public.office_billings ADD COLUMN IF NOT EXISTS advance_booked NUMERIC(12, 2);

-- 3. Money saves already done, so a save repeated after a lost connection is not booked twice.
CREATE TABLE IF NOT EXISTS public.money_saves (
  id UUID PRIMARY KEY,
  result JSONB,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS money_saves_at_idx ON public.money_saves (at);
ALTER TABLE public.money_saves ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.money_saves FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.money_saves TO authenticated;
DROP POLICY IF EXISTS money_saves_all ON public.money_saves;
CREATE POLICY money_saves_all ON public.money_saves FOR ALL TO authenticated
  USING (public.can_edit_payments()) WITH CHECK (public.can_edit_payments());

-- 4. Saves balances and invoices together: either everything is saved or nothing is.
--    It runs with the caller's own rights, so the existing table rules decide who may do what.
--    An account or invoice that somebody changed in the meantime stops the whole save.
CREATE OR REPLACE FUNCTION public.save_money(
  p_id UUID, p_accounts JSONB DEFAULT '[]', p_invoices JSONB DEFAULT '[]', p_deletes JSONB DEFAULT '[]'
) RETURNS JSONB
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  v_item JSONB;
  v_row JSONB;
  v_seen JSONB;
  v_uuid UUID;
  v_result JSONB;
  v_accounts UUID[] := '{}';
  v_invoices UUID[] := '{}';
BEGIN
  IF NOT public.can_edit_payments() THEN
    RAISE EXCEPTION 'You do not have permission to change fees and payments.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.money_saves (id) VALUES (p_id) ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT m.result INTO v_result FROM public.money_saves m WHERE m.id = p_id;
    RETURN v_result;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_accounts) LOOP
    v_row := v_item->'row';
    v_uuid := NULL;
    IF v_item->>'id' IS NULL THEN
      INSERT INTO public.debtor_records
        (client_id, s_no, client_name, phone, entity_type, assigned_staff, ledger, current_balance, status, aging_bucket, updated_at)
      SELECT r.client_id, r.s_no, r.client_name, COALESCE(r.phone, ''), COALESCE(r.entity_type, ''), COALESCE(r.assigned_staff, ''),
             r.ledger, r.current_balance, r.status, r.aging_bucket, clock_timestamp()
        FROM jsonb_populate_record(NULL::public.debtor_records, v_row) r
      ON CONFLICT DO NOTHING
      RETURNING id INTO v_uuid;
    ELSE
      UPDATE public.debtor_records d SET
        client_id = COALESCE(r.client_id, d.client_id), s_no = r.s_no, client_name = r.client_name, phone = r.phone,
        entity_type = r.entity_type, assigned_staff = r.assigned_staff, ledger = r.ledger,
        current_balance = r.current_balance, status = r.status, aging_bucket = r.aging_bucket, updated_at = clock_timestamp()
        FROM jsonb_populate_record(NULL::public.debtor_records, v_row) r
       WHERE d.id = (v_item->>'id')::uuid AND d.updated_at IS NOT DISTINCT FROM (v_item->>'seen')::timestamptz
      RETURNING d.id INTO v_uuid;
    END IF;
    IF v_uuid IS NULL THEN RAISE EXCEPTION 'ACCOUNT_CHANGED'; END IF;
    v_accounts := v_accounts || v_uuid;
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_invoices) LOOP
    v_row := v_item->'row';
    v_seen := v_item->'seen';
    v_uuid := NULL;
    -- The invoice belongs to an account saved above, which may only have got its id just now.
    IF v_item->>'account' IS NOT NULL THEN
      v_row := jsonb_set(v_row, '{debtor_id}', to_jsonb(v_accounts[(v_item->>'account')::int + 1]::text));
    END IF;
    BEGIN
      IF v_seen IS NULL OR jsonb_typeof(v_seen) = 'null' THEN
        INSERT INTO public.office_billings
          (id, serial_no, invoice_number, date, client_name, nature_of_service, filing_month, professional_income, oop_expenses,
           rcm, tax_amount, billing_status, period, user_name, client_id, debtor_id, advance_received, advance_booked, received_amount,
           payment_mode, bank_account, payment_ref, paid_date, line_items, previous_outstanding)
        SELECT (v_item->>'id')::uuid, r.serial_no, r.invoice_number, r.date, r.client_name, r.nature_of_service, r.filing_month, r.professional_income, r.oop_expenses,
               r.rcm, r.tax_amount, r.billing_status, r.period, r.user_name, r.client_id, r.debtor_id, r.advance_received, r.advance_booked, r.received_amount,
               r.payment_mode, r.bank_account, r.payment_ref, r.paid_date, r.line_items, r.previous_outstanding
          FROM jsonb_populate_record(NULL::public.office_billings, v_row) r
        RETURNING id INTO v_uuid;
      ELSE
        UPDATE public.office_billings b SET
          invoice_number = r.invoice_number, date = r.date, client_name = r.client_name, nature_of_service = r.nature_of_service,
          filing_month = r.filing_month, professional_income = r.professional_income, oop_expenses = r.oop_expenses, rcm = r.rcm,
          tax_amount = r.tax_amount, billing_status = r.billing_status, period = r.period, client_id = r.client_id,
          debtor_id = r.debtor_id, advance_received = r.advance_received, advance_booked = r.advance_booked,
          received_amount = r.received_amount, payment_mode = r.payment_mode, bank_account = r.bank_account,
          payment_ref = r.payment_ref, paid_date = r.paid_date, line_items = r.line_items, previous_outstanding = r.previous_outstanding
          FROM jsonb_populate_record(NULL::public.office_billings, v_row) r
         WHERE b.id = (v_item->>'id')::uuid
           AND COALESCE(b.professional_income, 0) = (v_seen->>'income')::numeric AND COALESCE(b.oop_expenses, 0) = (v_seen->>'expenses')::numeric
           AND COALESCE(b.advance_received, 0) = (v_seen->>'advance')::numeric AND COALESCE(b.received_amount, 0) = (v_seen->>'received')::numeric
           AND COALESCE(b.billing_status, '') = v_seen->>'status'
        RETURNING b.id INTO v_uuid;
      END IF;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'INVOICE_NUMBER_TAKEN';
    END;
    IF v_uuid IS NULL THEN RAISE EXCEPTION 'INVOICE_CHANGED'; END IF;
    v_invoices := v_invoices || v_uuid;
  END LOOP;

  IF jsonb_array_length(p_deletes) > 0 AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only administrators can delete invoices.' USING ERRCODE = '42501';
  END IF;
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_deletes) LOOP
    v_seen := v_item->'seen';
    DELETE FROM public.office_billings b
     WHERE b.id = (v_item->>'id')::uuid
       AND COALESCE(b.professional_income, 0) = (v_seen->>'income')::numeric AND COALESCE(b.oop_expenses, 0) = (v_seen->>'expenses')::numeric
       AND COALESCE(b.advance_received, 0) = (v_seen->>'advance')::numeric AND COALESCE(b.received_amount, 0) = (v_seen->>'received')::numeric
       AND COALESCE(b.billing_status, '') = v_seen->>'status';
    IF NOT FOUND THEN RAISE EXCEPTION 'INVOICE_CHANGED'; END IF;
  END LOOP;

  v_result := jsonb_build_object('accounts', to_jsonb(v_accounts), 'invoices', to_jsonb(v_invoices));
  UPDATE public.money_saves SET result = v_result WHERE id = p_id;
  DELETE FROM public.money_saves WHERE at < NOW() - INTERVAL '7 days';
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.save_money(UUID, JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_money(UUID, JSONB, JSONB, JSONB) TO authenticated;

NOTIFY pgrst, 'reload schema';
