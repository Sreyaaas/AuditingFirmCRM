You are deploying a finished, already-tested fix to the production CRM for Shameer & Associates.
The code changes are DONE. Do NOT rewrite, refactor, restyle or "improve" any application code.
Your job is only: apply one database migration, verify it, commit + push, confirm the Vercel deploy succeeds.
Work through every step in order and do not stop to ask me questions unless a step actually fails.

Repository: the folder open in this workspace (git remote: https://github.com/Sreyaaas/AuditingFirmCRM.git, branch main).
Read AGENTS.md and docs/CHANGES.md section "6e" first so you understand what changed.

WHAT CHANGED (already in the working tree, uncommitted):
- src/types/crm.ts, src/services/dbSyncService.ts, src/App.tsx,
  src/components/InvoiceGeneratorModal.tsx, src/components/InvoicesManager.tsx, docs/CHANGES.md
- NEW: supabase/migrations/011_billing_previous_outstanding.sql
Fixes: (1) invoices now store and show the "previous outstanding" carried onto them;
(2) the invoice form finds the client's outstanding when billing from Debtors;
(3) payments recorded in Debtors are booked in the month shown on screen and sync to invoices;
(4) spot payments that cover the outstanding are recorded in full;
(5) advance received on an invoice is recorded in Debtors (never twice);
(6) payments larger than one invoice settle the client's older invoices, so Invoices and Debtors agree;
(7) changing an invoice's date to another month moves its bill to that month.

STEP 1 — Local checks (must both pass, zero errors):
  npx tsc --noEmit -p .
  npm run build
If either fails, stop and tell me the exact error. Do not try to fix app code yourself.

PRODUCTION DATA SAFETY — READ BEFORE TOUCHING SUPABASE:
The Supabase project holds the firm's REAL client data (clients, debtors, invoices, filings, staff).
- The ONLY write you may run is the single ALTER TABLE ... ADD COLUMN IF NOT EXISTS in Step 2.
  It adds an empty column with default 0; it does not change or remove any existing row.
- NEVER run DELETE, UPDATE, INSERT, TRUNCATE, DROP, ALTER ... DROP, reset, seed scripts,
  db reset/push of other migrations, or "fix" data you think looks wrong. Everything else is read-only SELECT.
- Do not create a Supabase branch and merge it, and do not re-run older migrations (001–010).
- If anything unexpected happens (error, row counts change), STOP immediately and report. Do not attempt a repair.

STEP 1b — Snapshot before (read-only, with the Supabase MCP). Run and save the numbers:
  SELECT 'clients' t, count(*) FROM public.clients
  UNION ALL SELECT 'debtor_records', count(*) FROM public.debtor_records
  UNION ALL SELECT 'office_billings', count(*) FROM public.office_billings;
  SELECT coalesce(sum(current_balance),0) AS total_debtor_balance FROM public.debtor_records;
  SELECT coalesce(sum(professional_income + oop_expenses),0) AS total_billed FROM public.office_billings;
(If a table name differs, list tables with SELECT table_name FROM information_schema.tables WHERE table_schema='public' and use the matching ones — still read-only.)
Also confirm a backup exists: in the Supabase MCP / dashboard check that daily backups (or PITR) are enabled for the project
and note the latest backup time. If no backup is available, STOP and tell me before Step 2.

STEP 2 — Apply the database migration with the Supabase MCP (production project used by this app;
the project URL is VITE_SUPABASE_URL in .env — use that project, no other).
Run exactly this SQL (it is safe to re-run, it only adds a column):

  ALTER TABLE public.office_billings
    ADD COLUMN IF NOT EXISTS previous_outstanding NUMERIC(12, 2) NOT NULL DEFAULT 0;

Prefer the MCP "apply migration" tool with name `011_billing_previous_outstanding` so it is recorded.
Do NOT drop, truncate, update or delete any rows. Do NOT change RLS policies or grants.

STEP 3 — Verify the migration with the Supabase MCP (read-only queries):
  a) SELECT column_name, data_type, column_default, is_nullable
     FROM information_schema.columns
     WHERE table_schema='public' AND table_name='office_billings' AND column_name='previous_outstanding';
     -> expect 1 row: numeric, default 0, NOT NULL.
  b) SELECT relrowsecurity FROM pg_class WHERE oid='public.office_billings'::regclass;  -> expect true.
  c) Re-run ALL the Step 1b snapshot queries. Every count and both totals must be EXACTLY equal to before.
     Also: SELECT count(*) FROM public.office_billings WHERE previous_outstanding <> 0;  -> expect 0 (existing invoices untouched).
  d) Run the Supabase security advisor (get_advisors, type "security") and report any NEW issue mentioning office_billings.
  e) Reload the PostgREST schema cache so the API sees the new column: NOTIFY pgrst, 'reload schema';

STEP 4 — Commit and push to main (this triggers the Vercel production deploy):
  git add src/types/crm.ts src/services/dbSyncService.ts src/App.tsx src/components/InvoiceGeneratorModal.tsx src/components/InvoicesManager.tsx docs/CHANGES.md supabase/migrations/011_billing_previous_outstanding.sql docs/DEPLOY_PROMPT_2026-12-14.md
  git commit -m "fix(invoices,debtors): carry previous outstanding on invoices, find outstanding when billing from Debtors, book receipts in the open month"
  git push origin main
Do not add any other files (never .env, .env.test, or anything with keys). Do not force-push.

STEP 5 — Confirm the Vercel deploy with the Vercel MCP:
  - Find the deployment for the commit you just pushed; wait until its state is READY (poll every ~30s, up to 10 min).
  - If it is ERROR, fetch the build logs and give me the exact failing lines. Do not change code to make it pass.
  - Confirm it is the Production deployment and is aliased to the production domain.
  - Fetch the production URL and confirm it returns HTTP 200 and the page title contains "Shameer and Associates".

STEP 6 — Report back in one short message:
  - tsc/build result, backup time, before/after snapshot table (must match), migration applied (yes/no), verification results (a–d),
  - commit hash, Vercel deployment URL + state, production URL check result.

Manual check for the office after deploy (tell me to do this; you cannot sign in):
  1. Debtors → pick a client with a balance → Bill: "Include previous outstanding balance" is ticked with the amount filled in.
  2. Save → Invoices tab: total shows fee + outstanding with "incl. ₹… outstanding" under it.
  3. Debtors → Receive ₹ amount: it appears in the Received column for the month on screen and the balance drops.
  4. Bill a client who owes money, choose Partial and enter more than the fee: Debtors balance drops by the full amount.
  5. Bill with an Advance: Debtors balance goes up by fee minus advance.
  6. After any payment, the client's invoices in the Invoices tab and the Debtors balance tell the same story.
