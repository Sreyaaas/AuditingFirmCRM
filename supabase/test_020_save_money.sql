-- Run after 020. Tries save_money as an administrator on made-up rows.
-- It always ends with an error on purpose, so the database undoes everything it did.
-- Good result:  ERROR: TEST PASSED, nothing was kept
DO $$
DECLARE
  v_admin UUID;
  v_id UUID := gen_random_uuid();
  v_inv UUID := gen_random_uuid();
  v_first JSONB;
  v_again JSONB;
  v_acc UUID;
  v_balance NUMERIC;
  v_count INT;
BEGIN
  SELECT auth_user_id INTO v_admin FROM public.profiles
   WHERE role = 'admin' AND status = 'Active' AND auth_user_id IS NOT NULL LIMIT 1;
  IF v_admin IS NULL THEN RAISE EXCEPTION 'TEST FAILED: no active administrator found'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  SET LOCAL ROLE authenticated;

  v_first := public.save_money(v_id,
    '[{"id":null,"row":{"s_no":999999,"client_name":"ZZ TEST save_money","ledger":[{"month":"2026-12","opening":0,"received":0,"billed":100}],"current_balance":100,"status":"Pending","aging_bucket":"0-30 Days"}}]',
    jsonb_build_array(jsonb_build_object('id', v_inv, 'account', 0, 'seen', NULL, 'row', jsonb_build_object(
      'serial_no', 999999, 'invoice_number', 'ZZ/TEST/' || left(v_inv::text, 8), 'date', '2026-12-24', 'client_name', 'ZZ TEST save_money',
      'nature_of_service', 'Test', 'professional_income', 100, 'oop_expenses', 0, 'rcm', 0, 'tax_amount', 0, 'billing_status', 'Pending',
      'period', 'December 2026', 'user_name', 'Test', 'advance_received', 0, 'received_amount', 0, 'line_items', '[]'::jsonb, 'previous_outstanding', 0))));
  v_again := public.save_money(v_id, '[]', '[]');
  IF v_first IS DISTINCT FROM v_again THEN RAISE EXCEPTION 'TEST FAILED: a repeated save gave another answer'; END IF;

  v_acc := (v_first->'accounts'->>0)::uuid;
  SELECT current_balance INTO v_balance FROM public.debtor_records WHERE id = v_acc;
  SELECT count(*) INTO v_count FROM public.office_billings WHERE id = v_inv AND debtor_id::text = v_acc::text;
  IF v_balance IS DISTINCT FROM 100 OR v_count <> 1 THEN
    RAISE EXCEPTION 'TEST FAILED: balance %, invoices %', v_balance, v_count;
  END IF;

  PERFORM public.save_money(gen_random_uuid(), '[]', '[]', jsonb_build_array(jsonb_build_object('id', v_inv,
    'seen', '{"income":100,"expenses":0,"advance":0,"received":0,"status":"Pending"}'::jsonb)));
  IF EXISTS (SELECT 1 FROM public.office_billings WHERE id = v_inv) THEN RAISE EXCEPTION 'TEST FAILED: the invoice was not deleted'; END IF;

  RAISE EXCEPTION 'TEST PASSED, nothing was kept';
END $$;
