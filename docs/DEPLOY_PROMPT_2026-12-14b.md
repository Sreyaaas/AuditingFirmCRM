You are deploying a finished, already-tested fix to the production CRM for Shameer & Associates.
The code changes are DONE. Do NOT rewrite, refactor, restyle or "improve" any application code.
Your job is only: apply one database migration, verify it, commit + push, confirm the Vercel deploy succeeds.
Work through every step in order and do not stop to ask me questions unless a step actually fails.

Repository: the folder open in this workspace (git remote: https://github.com/Sreyaaas/AuditingFirmCRM.git, branch main).
Read AGENTS.md and docs/CHANGES.md section "6f" first so you understand what changed.

WHAT CHANGED (already in the working tree, uncommitted):
- src/App.tsx, src/services/dbSyncService.ts, src/components/OtherAssignmentsManager.tsx,
  src/components/ComplianceTaskManager.tsx, src/components/NewClientModal.tsx, docs/CHANGES.md
- NEW: supabase/migrations/012_task_statuses.sql
Fixes: (1) Other Assignments: "Completed" / "Under Review" are now accepted by the database
(they were rejected, so the status went back to "In Progress" on reload);
(2) new Edit button for each assignment;
(3) Generate Month Tasks creates tasks only for clients on the Master Data Monthly GST / TDS lists
and shows the list before generating; new clients are no longer marked Monthly GST by default.

STEP 1 — Local checks (must both pass, zero errors):
  npx tsc --noEmit -p .
  npm run build
If either fails, stop and tell me the exact error. Do not try to fix app code yourself.

PRODUCTION DATA SAFETY — READ BEFORE TOUCHING SUPABASE:
The Supabase project holds the firm's REAL client data (clients, tasks, debtors, invoices, staff).
- The ONLY change you may make is migration 012 in Step 2. It replaces the rule (check constraint)
  on which status values tasks may have. It does not change or remove any row.
- NEVER run DELETE, UPDATE, INSERT, TRUNCATE, DROP TABLE, reset, seed scripts, or other migrations,
  and do not "fix" data you think looks wrong. Everything else is read-only SELECT.
- Do not create a Supabase branch and merge it. Do not change RLS policies or grants.
- If anything unexpected happens (error, row counts change), STOP immediately and report. Do not attempt a repair.

STEP 1b — Snapshot before (read-only, Supabase MCP, the production project = VITE_SUPABASE_URL in .env):
  SELECT 'clients' t, count(*) FROM public.clients
  UNION ALL SELECT 'tasks', count(*) FROM public.tasks
  UNION ALL SELECT 'debtor_records', count(*) FROM public.debtor_records
  UNION ALL SELECT 'office_billings', count(*) FROM public.office_billings;
  SELECT status, count(*) FROM public.tasks GROUP BY status ORDER BY status;
  SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
   WHERE conrelid='public.tasks'::regclass AND contype='c';
  Also check the earlier migration is in place (it should already be):
  SELECT count(*) FROM information_schema.columns
   WHERE table_schema='public' AND table_name='office_billings' AND column_name='previous_outstanding';  -> expect 1.
  If it is 0, STOP and tell me (migration 011 from the previous deploy is missing).
Confirm a backup exists (daily backups or PITR enabled; note the latest backup time). If none, STOP before Step 2.

STEP 2 — Apply migration 012 with the Supabase MCP "apply migration" tool, name `012_task_statuses`,
using EXACTLY the SQL in supabase/migrations/012_task_statuses.sql (copy it from the file, do not edit it).
It drops only CHECK constraints on public.tasks that mention "status", then adds tasks_status_check allowing:
'Docs Pending', 'In Progress', 'Draft Ready', 'Filed', 'Overdue', 'Under Review', 'Completed'.

STEP 3 — Verify (read-only):
  a) Re-run the constraint query from 1b -> expect exactly one status constraint, tasks_status_check,
     listing all 7 statuses above. Any other non-status check constraints must still be there unchanged.
  b) Re-run the row counts and the status breakdown from 1b -> must be EXACTLY equal to before.
  c) SELECT relrowsecurity FROM pg_class WHERE oid='public.tasks'::regclass;  -> expect true.
  d) Run the Supabase security advisor (get_advisors, type "security") and report any NEW issue mentioning tasks.
  e) NOTIFY pgrst, 'reload schema';

STEP 4 — Commit and push to main (this triggers the Vercel production deploy):
  git add src/App.tsx src/services/dbSyncService.ts src/components/OtherAssignmentsManager.tsx src/components/ComplianceTaskManager.tsx src/components/NewClientModal.tsx docs/CHANGES.md supabase/migrations/012_task_statuses.sql docs/DEPLOY_PROMPT_2026-12-14.md docs/DEPLOY_PROMPT_2026-12-14b.md
  git commit -m "fix(tasks): allow Completed/Under Review statuses, edit assignments, generate month tasks only for Master Data GST/TDS lists"
  git push origin main
Do not add any other files (never .env, .env.test, or anything with keys). Do not force-push.

STEP 5 — Confirm the Vercel deploy with the Vercel MCP:
  - Find the deployment for the commit you just pushed; wait until it is READY (poll every ~30s, up to 10 min).
  - If it is ERROR, fetch the build logs and give me the exact failing lines. Do not change code to make it pass.
  - Confirm it is the Production deployment and aliased to the production domain.
  - Fetch the production URL and confirm HTTP 200 and a page title containing "Shameer and Associates".

STEP 6 — Report back in one short message:
  - tsc/build result, backup time, before/after counts and status breakdown (must match),
    constraint before/after, migration applied (yes/no), checks a–d, commit hash, Vercel URL + state, production URL check.

Manual check for the office after deploy (tell me to do this; you cannot sign in):
  1. Other Assignments → set one to Completed → refresh the page after a minute: it stays Completed.
  2. Other Assignments → pencil (Edit) → change the due date or owner → Save: the row updates and stays after refresh.
  3. Monthly Compliance → Generate Month Tasks: open "GST returns for N clients" and check the list matches the Monthly GST tab
     (Mohammed Roshan, Paripalana, Naima, Opum Foundation should NOT be there unless they are on the Monthly GST list).
  4. Clients → New Client: "Monthly GST" starts unticked.
