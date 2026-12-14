You are deploying a small, finished fix to the production CRM for Shameer & Associates.
The code is DONE. Do NOT rewrite, refactor or "improve" any code. There is NO database change in this deploy.
Do every step in order; only stop to ask me if a step fails.

Repository: the folder open in this workspace (remote https://github.com/Sreyaaas/AuditingFirmCRM.git, branch main).
Read docs/CHANGES.md section "6g" for what changed.

Changed files (uncommitted): src/App.tsx, src/services/dbSyncService.ts, src/components/ComplianceTaskManager.tsx,
src/components/ITRFilingsManager.tsx, src/components/StaffTicketDesk.tsx, docs/CHANGES.md, docs/DEPLOY_PROMPT_2026-12-14c.md

PRODUCTION DATA SAFETY:
The Supabase project holds the firm's real client data. This deploy needs NO Supabase changes.
Do not run any SQL that writes (no INSERT/UPDATE/DELETE/ALTER/DROP/TRUNCATE), no migrations, no seeds,
no RLS or grant changes. Read-only SELECTs only, and only in Step 3.

STEP 1 — Local checks (both must pass with zero errors):
  npx tsc --noEmit -p .
  npm run build
If either fails, stop and send me the exact error. Do not fix code yourself.

STEP 2 — Commit and push:
  git status   (confirm only the 7 files above are changed; if others are, stop and tell me)
  git add src/App.tsx src/services/dbSyncService.ts src/components/ComplianceTaskManager.tsx src/components/ITRFilingsManager.tsx src/components/StaffTicketDesk.tsx docs/CHANGES.md docs/DEPLOY_PROMPT_2026-12-14c.md
  git commit -m "feat: edit Monthly/Quarterly tasks, ITR returns and calls; fix: report failed ITR/call/GST status saves; Monthly GST label follows Master Data list"
  git push origin main
Never add .env files or anything with keys. Do not force-push.

STEP 3 — Read-only sanity check (Supabase MCP, production project):
  SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
   WHERE conrelid='public.tasks'::regclass AND contype='c';
  -> tasks_status_check should include 'Under Review' and 'Completed' (from the previous deploy). Just report it.

STEP 4 — Vercel (Vercel MCP):
  - Find the deployment for the commit you pushed; wait until READY (poll ~30s, up to 10 min).
  - If ERROR, send me the exact failing build log lines; do not change code.
  - Confirm it is Production and aliased to the production domain; fetch the production URL -> HTTP 200,
    page title contains "Shameer and Associates".

STEP 5 — Report in one short message: tsc/build result, commit hash, Step 3 result, Vercel state + URL, production check.

Manual check for the office after deploy (tell me; you cannot sign in):
  1. Annual Compliance (ITR): change a status, refresh -> it stays. If it can't save, a red message now appears.
  2. Calls & Tickets: assign a call / mark Resolved, refresh -> it stays.
  3. Clients: the "Monthly GST" badge on a client matches whether they are on the Monthly GST tab.
  4. Monthly Compliance, Annual Compliance and Calls & Tickets: each row has a pencil (Edit). Change a due date /
     owner / priority -> Save -> refresh -> the change stays.
