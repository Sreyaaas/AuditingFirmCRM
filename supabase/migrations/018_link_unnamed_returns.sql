-- 018_link_unnamed_returns.sql
-- One-time repair. "Generate Month Tasks" made December 2026 returns for clients who were on the
-- Monthly GST list in Master Data but not in Clients, so those returns lost their client.
-- This adds the missing clients and links the returns to them. Nothing is deleted.
--
-- The unnamed returns of one type are identical (same period, due date and status, never worked
-- on), so each can be given to any of the missing clients. It stops without changing anything if
-- that is not exactly true. Running it again does nothing.
DO $$
DECLARE
  v_missing INTEGER;
  v_tasks INTEGER;
  v_bad INTEGER;
  v_code INTEGER;
BEGIN
  SELECT count(*) INTO v_tasks FROM public.tasks WHERE client_id IS NULL AND category = 'monthly' AND period = 'Dec 2026';
  IF v_tasks = 0 THEN
    RAISE NOTICE 'No unnamed returns: nothing to do.';
  ELSE
    CREATE TEMP TABLE missing_clients ON COMMIT DROP AS
      SELECT DISTINCT ON (lower(btrim(m.client_name)))
             gen_random_uuid() AS id, btrim(m.client_name) AS name, m.legal_constitution, m.username, m.email,
             m.period_values, 0 AS rn
        FROM public.master_data_records m
       WHERE m.category = 'monthly-gst' AND btrim(m.client_name) <> ''
         AND m.effective_from <= '2026-12' AND (m.removed_from IS NULL OR m.removed_from > '2026-12')
         AND NOT EXISTS (SELECT 1 FROM public.clients c
                          WHERE lower(btrim(c.trade_name)) = lower(btrim(m.client_name)) OR lower(btrim(c.name)) = lower(btrim(m.client_name)))
       ORDER BY lower(btrim(m.client_name)), m.updated_at DESC;
    UPDATE missing_clients x SET rn = y.rn FROM (SELECT id, row_number() OVER (ORDER BY lower(name)) AS rn FROM missing_clients) y WHERE x.id = y.id;
    SELECT count(*) INTO v_missing FROM missing_clients;

    SELECT count(*) INTO v_bad FROM public.tasks
     WHERE client_id IS NULL AND category = 'monthly' AND period = 'Dec 2026'
       AND (status <> 'Docs Pending' OR COALESCE(arn_number, '') <> '' OR COALESCE(notes, '') <> ''
            OR filing_type NOT IN ('GSTR-1 (Sales)', 'GSTR-3B (Summary)'));
    IF v_bad > 0 THEN RAISE EXCEPTION '% unnamed returns have been worked on. Nothing was changed.', v_bad; END IF;
    IF EXISTS (SELECT 1 FROM public.tasks WHERE client_id IS NULL AND category = 'monthly' AND period = 'Dec 2026'
                GROUP BY filing_type HAVING count(*) <> v_missing) OR v_tasks <> v_missing * 2 THEN
      RAISE EXCEPTION 'Unnamed returns (%) do not match missing clients (%). Nothing was changed.', v_tasks, v_missing;
    END IF;

    SELECT COALESCE(max((regexp_match(client_code, '^C-(\d+)$', 'i'))[1]::int), 0) INTO v_code FROM public.clients;
    INSERT INTO public.clients (id, client_code, name, trade_name, entity_type, gst_username, email, is_recurring_gst, city, status)
    SELECT id, 'C-' || lpad((v_code + rn)::text, 3, '0'), name, name,
           COALESCE(NULLIF(btrim(legal_constitution), ''), 'Proprietorship'), NULLIF(btrim(username), ''), COALESCE(email, ''), TRUE, 'Kochi', 'Active'
      FROM missing_clients;

    UPDATE public.tasks t
       SET client_id = c.id, client_name = c.name,
           tax_payable = COALESCE((c.period_values->'2026-12'->>'taxPayable')::numeric, 0),
           updated_at = NOW()
      FROM (SELECT id, row_number() OVER (PARTITION BY filing_type ORDER BY created_at, id) AS rn
              FROM public.tasks WHERE client_id IS NULL AND category = 'monthly' AND period = 'Dec 2026') u
      JOIN missing_clients c ON c.rn = u.rn
     WHERE t.id = u.id;
    RAISE NOTICE 'Added % clients and linked % returns.', v_missing, v_tasks;
  END IF;

  -- Keep the name on every task from now on.
  UPDATE public.tasks t SET client_name = COALESCE(NULLIF(btrim(c.trade_name), ''), c.name)
    FROM public.clients c WHERE c.id = t.client_id AND t.client_name IS NULL;

  UPDATE public.portal_credentials p SET client_id = c.id
    FROM public.clients c
   WHERE p.client_id IS NULL AND c.status = 'Active'
     AND lower(btrim(p.client_name)) IN (lower(btrim(c.trade_name)), lower(btrim(c.name)));

  -- Fee accounts found only by name: link them, so a renamed client keeps the same account even
  -- when the person renaming it may not see fees. Only where exactly one client and one account match.
  UPDATE public.debtor_records d SET client_id = m.client_id
    FROM (SELECT x.id AS debtor_id, min(c.id::text)::uuid AS client_id
            FROM public.debtor_records x
            JOIN public.clients c ON lower(btrim(x.client_name)) IN (lower(btrim(c.trade_name)), lower(btrim(c.name)))
           WHERE x.client_id IS NULL GROUP BY x.id HAVING count(DISTINCT c.id) = 1) m
   WHERE d.id = m.debtor_id AND d.client_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.debtor_records o WHERE o.client_id = m.client_id)
     AND (SELECT count(*) FROM public.debtor_records y JOIN public.clients c2 ON c2.id = m.client_id
           WHERE y.client_id IS NULL AND lower(btrim(y.client_name)) IN (lower(btrim(c2.trade_name)), lower(btrim(c2.name)))) = 1;

  -- A few GSTIN boxes hold the GST portal username instead. Move it to the username box when that
  -- is empty or the same, and leave anything else for the office to check.
  UPDATE public.clients c SET gst_username = c.gstin, gstin = ''
   WHERE COALESCE(c.gstin, '') <> '' AND c.gstin !~* '^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
     AND (COALESCE(c.gst_username, '') = '' OR lower(c.gst_username) = lower(c.gstin))
     AND EXISTS (SELECT 1 FROM public.master_data_records m WHERE m.category = 'monthly-gst' AND lower(btrim(m.username)) = lower(btrim(c.gstin)));

  -- Quarters saved without a year: add the financial year recorded on the same task.
  UPDATE public.tasks SET period = period || ' ' || substring(financial_year FROM '\d{4}-\d{2}')
   WHERE period ~ '^Q[1-4]' AND period !~ '\d{4}' AND financial_year ~ '\d{4}-\d{2}';
END $$;
