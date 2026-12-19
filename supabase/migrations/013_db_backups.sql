-- 013_db_backups.sql
-- Stores weekly, manual, and pre-restore full snapshots inside Supabase so the firm
-- always has an in-database recovery copy in addition to local JSON/Excel downloads.
-- Strictly admin-only. No existing tables or rows are modified. Never stores auth passwords.

CREATE TABLE IF NOT EXISTS public.crm_backups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label TEXT NOT NULL,
  backup_type TEXT NOT NULL DEFAULT 'manual'
    CHECK (backup_type IN ('auto-weekly', 'manual', 'pre-restore')),
  created_by TEXT NOT NULL DEFAULT '',
  row_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload JSONB NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS crm_backups_created_at_idx
  ON public.crm_backups (created_at DESC);

ALTER TABLE public.crm_backups ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.crm_backups FROM anon;
REVOKE ALL ON public.crm_backups FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON public.crm_backups TO authenticated;

DROP POLICY IF EXISTS crm_backups_admin_select ON public.crm_backups;
CREATE POLICY crm_backups_admin_select ON public.crm_backups
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS crm_backups_admin_insert ON public.crm_backups;
CREATE POLICY crm_backups_admin_insert ON public.crm_backups
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS crm_backups_admin_delete ON public.crm_backups;
CREATE POLICY crm_backups_admin_delete ON public.crm_backups
  FOR DELETE TO authenticated USING (public.is_admin());

-- Creates an atomic full snapshot of all CRM tables directly inside Postgres
-- and prunes snapshots beyond the newest 12 to keep database usage bounded.
CREATE OR REPLACE FUNCTION public.take_crm_backup(
  p_type TEXT DEFAULT 'manual',
  p_label TEXT DEFAULT ''
)
RETURNS TABLE (
  id UUID,
  label TEXT,
  backup_type TEXT,
  created_by TEXT,
  row_counts JSONB,
  size_bytes INTEGER,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type TEXT;
  v_label TEXT;
  v_caller TEXT;
  v_payload JSONB;
  v_counts JSONB;
  v_bytes INTEGER;
  v_id UUID;
  v_created TIMESTAMPTZ;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only administrators can create database backups.';
  END IF;

  v_type := CASE
    WHEN p_type IN ('auto-weekly', 'manual', 'pre-restore') THEN p_type
    ELSE 'manual'
  END;

  v_label := NULLIF(btrim(COALESCE(p_label, '')), '');
  IF v_label IS NULL THEN
    v_label := CASE v_type
      WHEN 'auto-weekly' THEN 'Weekly backup (' || to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY') || ')'
      WHEN 'pre-restore' THEN 'Before restore (' || to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY HH24:MI') || ')'
      ELSE 'Manual backup (' || to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY HH24:MI') || ')'
    END;
  END IF;

  SELECT COALESCE(p.name, p.email, 'Admin')
    INTO v_caller
  FROM public.profiles p
  WHERE p.id = public.current_profile_id()
  LIMIT 1;
  v_caller := COALESCE(v_caller, 'Admin');

  v_payload := jsonb_build_object(
    'version', 2,
    'source', 'db-snapshot',
    'exportedAt', NOW(),
    'clients', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.clients t), '[]'::jsonb),
    'tasks', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.tasks t), '[]'::jsonb),
    'itr_filings', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.itr_filings t), '[]'::jsonb),
    'gst_returns', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.gst_returns t), '[]'::jsonb),
    'debtor_records', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.debtor_records t), '[]'::jsonb),
    'office_billings', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.office_billings t), '[]'::jsonb),
    'master_data_records', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.master_data_records t), '[]'::jsonb),
    'tickets', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.tickets t), '[]'::jsonb),
    'app_settings', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.app_settings t), '[]'::jsonb),
    'practice_configs', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.practice_configs t), '[]'::jsonb),
    'profiles', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'email', t.email,
        'role', t.role,
        'designation', t.designation,
        'phone', t.phone,
        'status', t.status,
        'can_access_financials', t.can_access_financials,
        'can_edit_payments', t.can_edit_payments
      ))
      FROM public.profiles t
    ), '[]'::jsonb)
  );

  v_counts := jsonb_build_object(
    'clients', jsonb_array_length(v_payload->'clients'),
    'tasks', jsonb_array_length(v_payload->'tasks'),
    'itr_filings', jsonb_array_length(v_payload->'itr_filings'),
    'gst_returns', jsonb_array_length(v_payload->'gst_returns'),
    'debtor_records', jsonb_array_length(v_payload->'debtor_records'),
    'office_billings', jsonb_array_length(v_payload->'office_billings'),
    'master_data_records', jsonb_array_length(v_payload->'master_data_records'),
    'tickets', jsonb_array_length(v_payload->'tickets')
  );

  v_bytes := octet_length(v_payload::text);

  INSERT INTO public.crm_backups (label, backup_type, created_by, row_counts, payload, size_bytes)
  VALUES (v_label, v_type, v_caller, v_counts, v_payload, v_bytes)
  RETURNING crm_backups.id, crm_backups.created_at INTO v_id, v_created;

  -- Keep the newest 12 snapshots so database storage stays small and predictable.
  DELETE FROM public.crm_backups
  WHERE crm_backups.id IN (
    SELECT b.id FROM public.crm_backups b
    ORDER BY b.created_at DESC
    OFFSET 12
  );

  RETURN QUERY
    SELECT v_id, v_label, v_type, v_caller, v_counts, v_bytes, v_created;
END;
$$;

REVOKE ALL ON FUNCTION public.take_crm_backup(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.take_crm_backup(TEXT, TEXT) TO authenticated;
