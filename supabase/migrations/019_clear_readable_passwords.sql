-- 019_clear_readable_passwords.sql      *** RUN ONLY AFTER THE OWNER APPROVES IT SEPARATELY ***
-- Removes the old readable copies of client passwords, from the old columns and from saved
-- snapshots. This cannot be undone. A password is removed only when the encrypted copy has been
-- opened and is exactly the same; any other is left where it is and counted.
DO $$
DECLARE
  v_left INTEGER;
BEGIN
  UPDATE public.master_data_records m SET password = ''
   WHERE COALESCE(m.password, '') <> ''
     AND EXISTS (SELECT 1 FROM public.portal_credentials p
       WHERE p.category = CASE m.category WHEN 'monthly-gst' THEN 'gst' WHEN 'quarterly-tds' THEN 'traces' ELSE 'income-tax' END
         AND lower(btrim(p.client_name)) = lower(btrim(m.client_name))
         AND public.credential_decrypt(p.secret_enc) = m.password);

  UPDATE public.clients c SET
    gst_password = CASE WHEN EXISTS (SELECT 1 FROM public.portal_credentials p WHERE p.category = 'gst'
      AND lower(btrim(p.client_name)) IN (lower(btrim(c.trade_name)), lower(btrim(c.name)))
      AND public.credential_decrypt(p.secret_enc) = c.gst_password) THEN NULL ELSE c.gst_password END,
    it_password = CASE WHEN EXISTS (SELECT 1 FROM public.portal_credentials p WHERE p.category = 'income-tax'
      AND lower(btrim(p.client_name)) IN (lower(btrim(c.trade_name)), lower(btrim(c.name)))
      AND public.credential_decrypt(p.secret_enc) = c.it_password) THEN NULL ELSE c.it_password END,
    traces_password = CASE WHEN EXISTS (SELECT 1 FROM public.portal_credentials p WHERE p.category = 'traces'
      AND lower(btrim(p.client_name)) IN (lower(btrim(c.trade_name)), lower(btrim(c.name)))
      AND public.credential_decrypt(p.secret_enc) = c.traces_password) THEN NULL ELSE c.traces_password END
   WHERE COALESCE(c.gst_password, '') <> '' OR COALESCE(c.it_password, '') <> '' OR COALESCE(c.traces_password, '') <> '';

  SELECT (SELECT count(*) FROM public.master_data_records WHERE COALESCE(password, '') <> '')
       + (SELECT count(*) FROM public.clients WHERE COALESCE(gst_password, '') <> '' OR COALESCE(it_password, '') <> '' OR COALESCE(traces_password, '') <> '')
    INTO v_left;
  RAISE NOTICE '% rows still hold a password that differs from the encrypted copy. Check these by hand.', v_left;

  -- Snapshots: only once nothing is left to check, so a differing password is never lost.
  IF v_left = 0 THEN
    UPDATE public.crm_backups b SET payload = jsonb_set(jsonb_set(b.payload,
        '{master_data_records}', COALESCE((SELECT jsonb_agg(e - 'password') FROM jsonb_array_elements(b.payload->'master_data_records') e), '[]'::jsonb)),
        '{clients}', COALESCE((SELECT jsonb_agg(e - 'gst_password' - 'it_password' - 'traces_password') FROM jsonb_array_elements(b.payload->'clients') e), '[]'::jsonb))
     WHERE jsonb_typeof(b.payload->'master_data_records') = 'array' AND jsonb_typeof(b.payload->'clients') = 'array';
  ELSE
    RAISE NOTICE 'Snapshots were not changed.';
  END IF;
END $$;
