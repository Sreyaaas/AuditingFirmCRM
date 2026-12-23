-- 021_dsc_password.sql
-- Run before deploying the app version that uses it. Safe to run again. No existing row is changed.

-- 1. A DSC can be saved for a person who is not a client.
ALTER TABLE public.dsc_records DROP CONSTRAINT IF EXISTS dsc_records_client_name_check;

-- 2. DSC passwords are kept with the other encrypted passwords (migration 016), so they are opened
--    one at a time, every view is recorded, and backups hold them encrypted.
--    category = 'dsc' and label = the id of the DSC.
ALTER TABLE public.portal_credentials DROP CONSTRAINT IF EXISTS portal_credentials_category_check;
ALTER TABLE public.portal_credentials ADD CONSTRAINT portal_credentials_category_check
  CHECK (category IN ('income-tax', 'gst', 'mca', 'traces', 'epf-esi', 'other', 'dsc'));

-- 3. Deleting a DSC deletes its password too.
CREATE OR REPLACE FUNCTION public.dsc_delete_password() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM public.portal_credentials WHERE category = 'dsc' AND label = OLD.id::text;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.dsc_delete_password() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS dsc_delete_password ON public.dsc_records;
CREATE TRIGGER dsc_delete_password AFTER DELETE ON public.dsc_records
  FOR EACH ROW EXECUTE FUNCTION public.dsc_delete_password();

NOTIFY pgrst, 'reload schema';
