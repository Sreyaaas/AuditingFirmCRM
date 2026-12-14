-- 012_task_statuses.sql
-- Other assignments use the statuses "Under Review" and "Completed", which the original
-- tasks_status_check did not allow, so those changes were rejected and the old status came
-- back on reload. This replaces the rule with one that allows every status the app uses.
-- No rows are changed. RLS and grants are unchanged. Safe to re-run.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.tasks'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.tasks DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.tasks ADD CONSTRAINT tasks_status_check
  CHECK (status IN ('Docs Pending', 'In Progress', 'Draft Ready', 'Filed', 'Overdue', 'Under Review', 'Completed'));
