-- 016_password_manager.sql
-- Encrypted storage for client portal logins.
--
--  * Passwords and private notes are encrypted with AES-256 (pgcrypto). The key is created here
--    and held in Supabase Vault, not in any table, backup or the app.
--  * No role can read the encrypted columns. A password is returned one at a time by
--    credential_reveal(), which records who opened it and refuses unusually many in a short time.
--  * Existing passwords are COPIED in. The old columns are left alone here; migration 019 clears
--    them later, once the copies have been checked.
--
-- Needs the pgcrypto and supabase_vault extensions (both already installed).

-- ---------------------------------------------------------------- key
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'crm_credential_key') THEN
    PERFORM vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'crm_credential_key',
      'Encrypts client portal passwords in portal_credentials. Deleting it makes them unreadable.'
    );
  END IF;
END $$;

-- ---------------------------------------------------------------- tables
CREATE TABLE IF NOT EXISTS public.portal_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL CHECK (category IN ('income-tax', 'gst', 'mca', 'traces', 'epf-esi', 'other')),
  client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  client_name TEXT NOT NULL CHECK (btrim(client_name) <> ''),
  label TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL DEFAULT '',
  registered_mobile TEXT NOT NULL DEFAULT '',
  registered_email TEXT NOT NULL DEFAULT '',
  secret_enc BYTEA,
  notes_enc BYTEA,
  has_password BOOLEAN GENERATED ALWAYS AS (secret_enc IS NOT NULL) STORED,
  has_notes BOOLEAN GENERATED ALWAYS AS (notes_enc IS NOT NULL) STORED,
  updated_by TEXT NOT NULL DEFAULT '',
  password_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS portal_credentials_login_key
  ON public.portal_credentials (category, lower(btrim(client_name)), lower(btrim(label)), lower(btrim(username)));
CREATE INDEX IF NOT EXISTS portal_credentials_client_id_idx ON public.portal_credentials (client_id);

CREATE TABLE IF NOT EXISTS public.credential_access_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  profile_id UUID,
  user_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  credential_id UUID,
  client_name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS credential_access_log_at_idx ON public.credential_access_log (at DESC);
CREATE INDEX IF NOT EXISTS credential_access_log_profile_idx ON public.credential_access_log (profile_id, at DESC);

ALTER TABLE public.portal_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credential_access_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.portal_credentials FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.credential_access_log FROM PUBLIC, anon, authenticated;

-- Everything except the two encrypted columns. All changes go through the functions below.
GRANT SELECT (id, category, client_id, client_name, label, username, registered_mobile, registered_email,
              has_password, has_notes, updated_by, password_updated_at, created_at, updated_at)
  ON public.portal_credentials TO authenticated;
GRANT SELECT ON public.credential_access_log TO authenticated;

DROP POLICY IF EXISTS portal_credentials_select ON public.portal_credentials;
CREATE POLICY portal_credentials_select ON public.portal_credentials
  FOR SELECT TO authenticated USING (public.is_active_user());
DROP POLICY IF EXISTS credential_access_log_select ON public.credential_access_log;
CREATE POLICY credential_access_log_select ON public.credential_access_log
  FOR SELECT TO authenticated USING (public.is_admin());

-- ---------------------------------------------------------------- internal helpers (not callable by users)
CREATE OR REPLACE FUNCTION public.credential_encrypt(p_text TEXT) RETURNS BYTEA
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE v_key TEXT;
BEGIN
  IF p_text IS NULL OR p_text = '' THEN RETURN NULL; END IF;
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'crm_credential_key';
  IF v_key IS NULL THEN RAISE EXCEPTION 'The password key is missing. Nothing was saved.'; END IF;
  RETURN pgp_sym_encrypt(p_text, v_key, 'cipher-algo=aes256, compress-algo=0');
END $$;

CREATE OR REPLACE FUNCTION public.credential_decrypt(p_data BYTEA) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE v_key TEXT;
BEGIN
  IF p_data IS NULL THEN RETURN ''; END IF;
  SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'crm_credential_key';
  IF v_key IS NULL THEN RAISE EXCEPTION 'The password key is missing.'; END IF;
  RETURN pgp_sym_decrypt(p_data, v_key);
END $$;

CREATE OR REPLACE FUNCTION public.credential_caller() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE((SELECT p.name FROM public.profiles p WHERE p.id = public.current_profile_id()), 'System');
$$;

-- Adds or updates the login typed on a client, in Master Data, or in an Excel import.
CREATE OR REPLACE FUNCTION public.credential_store(
  p_category TEXT, p_client_id UUID, p_client_name TEXT, p_username TEXT, p_password TEXT
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
BEGIN
  IF COALESCE(btrim(p_client_name), '') = '' OR COALESCE(p_password, '') = '' THEN RETURN; END IF;
  -- The same password already saved with its username: a second entry without one adds nothing.
  IF COALESCE(btrim(p_username), '') = '' AND EXISTS (
    SELECT 1 FROM public.portal_credentials p
     WHERE p.category = p_category AND lower(btrim(p.client_name)) = lower(btrim(p_client_name))
       AND public.credential_decrypt(p.secret_enc) = p_password) THEN
    RETURN;
  END IF;
  INSERT INTO public.portal_credentials (category, client_id, client_name, username, secret_enc, updated_by, password_updated_at)
  VALUES (
    p_category,
    COALESCE(p_client_id, (SELECT c.id FROM public.clients c
      WHERE lower(btrim(c.trade_name)) = lower(btrim(p_client_name)) OR lower(btrim(c.name)) = lower(btrim(p_client_name))
      ORDER BY (c.status = 'Active') DESC, c.created_at LIMIT 1)),
    btrim(p_client_name), btrim(COALESCE(p_username, '')),
    public.credential_encrypt(p_password), public.credential_caller(), NOW()
  )
  ON CONFLICT (category, lower(btrim(client_name)), lower(btrim(label)), lower(btrim(username))) DO UPDATE
    SET secret_enc = EXCLUDED.secret_enc,
        client_id = COALESCE(public.portal_credentials.client_id, EXCLUDED.client_id),
        updated_by = EXCLUDED.updated_by,
        password_updated_at = NOW(),
        updated_at = NOW();
END $$;

-- ---------------------------------------------------------------- functions the app calls
CREATE OR REPLACE FUNCTION public.credential_save(
  p_id UUID, p_category TEXT, p_client_id UUID, p_client_name TEXT, p_label TEXT, p_username TEXT,
  p_mobile TEXT, p_email TEXT, p_password TEXT DEFAULT NULL, p_notes TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT public.is_active_user() THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  IF COALESCE(btrim(p_client_name), '') = '' THEN RAISE EXCEPTION 'Enter the client name.'; END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.portal_credentials
      (category, client_id, client_name, label, username, registered_mobile, registered_email,
       secret_enc, notes_enc, updated_by, password_updated_at)
    VALUES (p_category, p_client_id, btrim(p_client_name), btrim(COALESCE(p_label, '')), btrim(COALESCE(p_username, '')),
       btrim(COALESCE(p_mobile, '')), btrim(COALESCE(p_email, '')),
       public.credential_encrypt(p_password), public.credential_encrypt(p_notes), public.credential_caller(),
       CASE WHEN COALESCE(p_password, '') <> '' THEN NOW() END)
    RETURNING id INTO v_id;
  ELSE
    -- NULL means "not changed"; an empty value clears it.
    UPDATE public.portal_credentials SET
      category = p_category,
      client_id = p_client_id,
      client_name = btrim(p_client_name),
      label = btrim(COALESCE(p_label, '')),
      username = btrim(COALESCE(p_username, '')),
      registered_mobile = btrim(COALESCE(p_mobile, '')),
      registered_email = btrim(COALESCE(p_email, '')),
      secret_enc = CASE WHEN p_password IS NULL THEN secret_enc ELSE public.credential_encrypt(p_password) END,
      notes_enc = CASE WHEN p_notes IS NULL THEN notes_enc ELSE public.credential_encrypt(p_notes) END,
      password_updated_at = CASE WHEN p_password IS NULL THEN password_updated_at ELSE NOW() END,
      updated_by = public.credential_caller(),
      updated_at = NOW()
    WHERE id = p_id
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'This login no longer exists. Refresh the page.'; END IF;
  END IF;

  INSERT INTO public.credential_access_log (profile_id, user_name, action, credential_id, client_name, category)
  VALUES (public.current_profile_id(), public.credential_caller(), CASE WHEN p_id IS NULL THEN 'added' ELSE 'saved' END,
          v_id, btrim(p_client_name), p_category);
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'This client already has a login with the same username here.';
END $$;

CREATE OR REPLACE FUNCTION public.credential_reveal(p_id UUID, p_action TEXT DEFAULT 'viewed')
RETURNS TABLE (password TEXT, notes TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  v_row public.portal_credentials%ROWTYPE;
  v_profile UUID;
  v_recent INTEGER;
BEGIN
  IF NOT public.is_active_user() THEN RAISE EXCEPTION 'Please sign in again.'; END IF;
  v_profile := public.current_profile_id();

  -- Stops anyone from copying out the whole list: far above normal use, far below "all of them".
  -- The lock makes requests sent at the same moment count one after another.
  PERFORM pg_advisory_xact_lock(hashtext('credential_reveal:' || v_profile::text));
  SELECT count(DISTINCT l.credential_id) INTO v_recent FROM public.credential_access_log l
   WHERE l.profile_id = v_profile AND l.action IN ('viewed', 'copied', 'edited') AND l.at > NOW() - INTERVAL '10 minutes';
  IF v_recent >= 40 THEN
    RAISE EXCEPTION 'Many passwords were opened in a short time. Please wait 10 minutes.';
  END IF;

  SELECT * INTO v_row FROM public.portal_credentials c WHERE c.id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'This login no longer exists. Refresh the page.'; END IF;

  INSERT INTO public.credential_access_log (profile_id, user_name, action, credential_id, client_name, category)
  VALUES (v_profile, public.credential_caller(),
          CASE WHEN p_action IN ('viewed', 'copied', 'edited') THEN p_action ELSE 'viewed' END,
          v_row.id, v_row.client_name, v_row.category);

  RETURN QUERY SELECT public.credential_decrypt(v_row.secret_enc), public.credential_decrypt(v_row.notes_enc);
END $$;

CREATE OR REPLACE FUNCTION public.credential_delete(p_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_name TEXT; v_cat TEXT;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Only administrators can delete logins.'; END IF;
  DELETE FROM public.portal_credentials WHERE id = p_id RETURNING client_name, category INTO v_name, v_cat;
  IF v_name IS NULL THEN RAISE EXCEPTION 'This login no longer exists. Refresh the page.'; END IF;
  INSERT INTO public.credential_access_log (profile_id, user_name, action, credential_id, client_name, category)
  VALUES (public.current_profile_id(), public.credential_caller(), 'deleted', p_id, v_name, v_cat);
END $$;

-- Puts logins back from a backup. Backups hold them encrypted; only this database's key opens them.
CREATE OR REPLACE FUNCTION public.credential_restore(p_rows JSONB) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE r JSONB; n INTEGER := 0;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Only administrators can restore logins.'; END IF;
  FOR r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    -- Stops with an error, changing nothing, if the backup came from a database with another key.
    PERFORM public.credential_decrypt((r->>'secret_enc')::bytea);
    INSERT INTO public.portal_credentials (id, category, client_id, client_name, label, username, registered_mobile,
      registered_email, secret_enc, notes_enc, updated_by, password_updated_at, created_at, updated_at)
    VALUES ((r->>'id')::uuid, r->>'category',
      (SELECT c.id FROM public.clients c WHERE c.id = (r->>'client_id')::uuid),
      r->>'client_name', COALESCE(r->>'label', ''), COALESCE(r->>'username', ''), COALESCE(r->>'registered_mobile', ''),
      COALESCE(r->>'registered_email', ''), (r->>'secret_enc')::bytea, (r->>'notes_enc')::bytea,
      COALESCE(r->>'updated_by', ''), (r->>'password_updated_at')::timestamptz,
      COALESCE((r->>'created_at')::timestamptz, NOW()), NOW())
    ON CONFLICT (id) DO UPDATE SET
      category = EXCLUDED.category, client_id = EXCLUDED.client_id, client_name = EXCLUDED.client_name,
      label = EXCLUDED.label, username = EXCLUDED.username, registered_mobile = EXCLUDED.registered_mobile,
      registered_email = EXCLUDED.registered_email, secret_enc = EXCLUDED.secret_enc, notes_enc = EXCLUDED.notes_enc,
      updated_by = EXCLUDED.updated_by, password_updated_at = EXCLUDED.password_updated_at, updated_at = NOW();
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.credential_encrypt(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.credential_decrypt(BYTEA) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.credential_caller() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.credential_store(TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.credential_save(UUID, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.credential_reveal(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.credential_delete(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.credential_restore(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.credential_save(UUID, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.credential_reveal(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.credential_delete(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.credential_restore(JSONB) TO authenticated;

-- ---------------------------------------------------------------- copy the existing passwords
-- Oldest first, so when the same login appears twice the newest password is the one kept.
DO $$
DECLARE r RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM public.portal_credentials) THEN RETURN; END IF;
  FOR r IN
    SELECT * FROM (
      SELECT CASE m.category WHEN 'monthly-gst' THEN 'gst' WHEN 'quarterly-tds' THEN 'traces' ELSE 'income-tax' END AS category,
             NULL::uuid AS client_id, m.client_name, m.username, m.password, m.updated_at
        FROM public.master_data_records m
      UNION ALL
      SELECT 'gst', c.id, COALESCE(NULLIF(btrim(c.trade_name), ''), c.name), c.gst_username, c.gst_password, c.updated_at FROM public.clients c
      UNION ALL
      SELECT 'income-tax', c.id, COALESCE(NULLIF(btrim(c.trade_name), ''), c.name), c.it_username, c.it_password, c.updated_at FROM public.clients c
      UNION ALL
      SELECT 'traces', c.id, COALESCE(NULLIF(btrim(c.trade_name), ''), c.name), '', c.traces_password, c.updated_at FROM public.clients c
    ) s
    WHERE COALESCE(s.password, '') <> ''
    ORDER BY (COALESCE(btrim(s.username), '') = ''), s.updated_at NULLS FIRST
  LOOP
    PERFORM public.credential_store(r.category, r.client_id, r.client_name, r.username, r.password);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- new passwords typed elsewhere in the CRM
-- A password typed on a client, in Master Data or in an import goes straight into the encrypted
-- table and is never written to the old column.
CREATE OR REPLACE FUNCTION public.master_data_move_password() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
BEGIN
  -- An older copy of the app re-saving a row it has not changed: nothing new to store.
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.master_data_records m WHERE m.id = NEW.id AND m.password = NEW.password) THEN
    RETURN NEW;
  END IF;
  IF COALESCE(NEW.password, '') <> '' AND (TG_OP = 'INSERT' OR NEW.password IS DISTINCT FROM OLD.password) THEN
    PERFORM public.credential_store(
      CASE NEW.category WHEN 'monthly-gst' THEN 'gst' WHEN 'quarterly-tds' THEN 'traces' ELSE 'income-tax' END,
      NULL, NEW.client_name, NEW.username, NEW.password);
    NEW.password := '';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.clients_move_password() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  v_name TEXT := COALESCE(NULLIF(btrim(NEW.trade_name), ''), NEW.name);
  -- During an insert the client row does not exist yet, so the link is made by the name instead.
  v_id UUID := CASE WHEN TG_OP = 'UPDATE' THEN NEW.id END;
BEGIN
  IF COALESCE(NEW.gst_password, '') <> '' AND (TG_OP = 'INSERT' OR NEW.gst_password IS DISTINCT FROM OLD.gst_password) THEN
    PERFORM public.credential_store('gst', v_id, v_name, NEW.gst_username, NEW.gst_password);
    NEW.gst_password := NULL;
  END IF;
  IF COALESCE(NEW.it_password, '') <> '' AND (TG_OP = 'INSERT' OR NEW.it_password IS DISTINCT FROM OLD.it_password) THEN
    PERFORM public.credential_store('income-tax', v_id, v_name, NEW.it_username, NEW.it_password);
    NEW.it_password := NULL;
  END IF;
  IF COALESCE(NEW.traces_password, '') <> '' AND (TG_OP = 'INSERT' OR NEW.traces_password IS DISTINCT FROM OLD.traces_password) THEN
    PERFORM public.credential_store('traces', v_id, v_name, '', NEW.traces_password);
    NEW.traces_password := NULL;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.master_data_move_password() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clients_move_password() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS master_data_move_password ON public.master_data_records;
CREATE TRIGGER master_data_move_password BEFORE INSERT OR UPDATE ON public.master_data_records
  FOR EACH ROW EXECUTE FUNCTION public.master_data_move_password();
DROP TRIGGER IF EXISTS clients_move_password ON public.clients;
CREATE TRIGGER clients_move_password BEFORE INSERT OR UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.clients_move_password();
