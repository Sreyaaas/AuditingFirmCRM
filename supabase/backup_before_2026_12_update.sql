-- Copies every table in `public` into the private schema `backup_20261223`, inside the same database.
-- Run once, before migrations 015 to 018. It stops if the copy already exists, so it can never
-- replace a good copy with later data. Website users cannot open it. It holds the old readable
-- passwords, so it is removed together with them when migration 019 is approved: DROP SCHEMA backup_20261223 CASCADE;
DO $$
DECLARE
  t RECORD;
  v_from BIGINT;
  v_to BIGINT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'backup_20261223') THEN
    RAISE EXCEPTION 'The copy already exists. Nothing was changed.';
  END IF;
  CREATE SCHEMA backup_20261223;
  REVOKE ALL ON SCHEMA backup_20261223 FROM PUBLIC, anon, authenticated;
  -- One moment in time for all tables: nobody can write until the copy is done (a few seconds).
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename LOOP
    EXECUTE format('LOCK TABLE public.%I IN SHARE MODE', t.tablename);
  END LOOP;
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename LOOP
    EXECUTE format('CREATE TABLE backup_20261223.%I AS TABLE public.%I', t.tablename, t.tablename);
    EXECUTE format('ALTER TABLE backup_20261223.%I ENABLE ROW LEVEL SECURITY', t.tablename);
    EXECUTE format('REVOKE ALL ON backup_20261223.%I FROM PUBLIC, anon, authenticated', t.tablename);
    EXECUTE format('SELECT count(*) FROM public.%I', t.tablename) INTO v_from;
    EXECUTE format('SELECT count(*) FROM backup_20261223.%I', t.tablename) INTO v_to;
    IF v_from <> v_to THEN RAISE EXCEPTION 'Copy of % is not complete. Nothing was changed.', t.tablename; END IF;
  END LOOP;
END $$;
