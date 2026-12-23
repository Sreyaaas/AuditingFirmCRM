# Shameer & Associates CRM — change log and handoff notes

Audience: developers and AI coding agents (Claude, Gemini, …) continuing work on this repository.
Read this together with `AGENTS.md` (design and domain rules) before changing anything.

Last updated: 24 December 2026.

---

## 1. Summary of the production pass

| Area | Before | Now |
| :--- | :--- | :--- |
| Sign-in | Quick-login buttons and self-registration; any email logged in without a password; header let anyone "switch user" | Email + password only, verified by **Supabase Auth**. No sign-up page, no account switching. Forgot-password email flow, change-password dialog, idle auto sign-out |
| Passwords | Not stored or checked | Stored by Supabase Auth as **bcrypt hashes** (one-way). The app never sees or stores them. Admins set passwords through a server-side Edge Function |
| Database access | `enable_crm_sync.sql` let the anonymous key read and write every table | Row Level Security on every table; anonymous role has no access; fee tables gated by per-person permissions; audit trail append-only |
| Data | Large hard-coded seed files shown even when the database was connected | Production reads only from Supabase (empty stays empty). Sample data (≤ 4 rows per section) is used only when no database is configured |
| Debtors | Four hard-coded months (Aug–Nov) | Month-by-month history (any number of months), imported directly from the office Excel workbook |
| Filing references | "Filed" invented random ARN / acknowledgement numbers | Staff enter the real ARN / acknowledgement number |
| Settings | Stored in one browser's localStorage | Stored in Supabase `app_settings` — same on every device |
| UI | Status dots, tinted pills, sync indicators, jargon ("ledger", "practice", "engagement") | Plain coloured status text, neutral tags, no sync bar, plain wording |

---

## 2. One-time setup (must be done before anyone can sign in)

1. **Run the migration.** Supabase Dashboard → SQL Editor → paste and run
   `supabase/migrations/001_production_security.sql`. Safe to re-run.
2. **Turn off public sign-ups.** Dashboard → Authentication → Sign In / Providers →
   disable "Allow new users to sign up". (Defence in depth: new Auth users also start *Inactive*.)
3. **Create the first administrator logins.** Dashboard → Authentication → Users → Add user →
   Create new user, with strong passwords and "Auto Confirm User" ticked. The current
   administrators are `sreyassai7@gmail.com` and `ameenshameer007@gmail.com`.
4. **Make them administrators.** Run `supabase/migrations/002_bootstrap_admins.sql`
   (edit the email list in it to add or change administrators).
4a. **Remove sample rows** left by the original `schema.sql` (placeholder team members,
   six sample clients and debtors): run `supabase/migrations/003_remove_sample_data.sql`.
   It deletes only rows with the fixed sample IDs and never touches real logins or imports.
5. **Deploy the admin function** (needed for Team → Add Member / Set password / Deactivate):
   ```
   npx supabase login
   npx supabase functions deploy admin-users --project-ref <project-ref>
   ```
6. **Set the password-reset redirect.** Dashboard → Authentication → URL Configuration →
   Site URL = the deployed app URL (and add it to Redirect URLs).
7. **Import the debtors workbook.** Sign in as an admin → Debtors → Import Excel →
   choose the office `debtors.xlsx` → review the preview (it lists any rows whose opening
   balance does not match the previous month) → Import.
8. **Fill in firm and bank details.** Settings → Firm & banking. Fee reminders include the
   bank account and UPI ID, which now start empty instead of placeholder numbers.

Environment variables (`.env`, never committed): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
The service-role key is **never** placed in the frontend; Supabase injects it into the Edge Function.

---

## 3. Architecture

```
src/
  App.tsx                     Auth gate, data loading, all mutations (handlers), routing by tab
  services/
    supabaseClient.ts         Client from env vars only; isSupabaseConfigured()
    authService.ts            signIn / signOut / reset / changePassword / admin* (Edge Function)
    dbSyncService.ts          All table reads/writes. Local-only fallback when no database
    firmConfigService.ts      app_settings: firm profile, WhatsApp templates, AppPreferences
  utils/
    debtors.ts                Monthly balance maths: recalcDebtor, applyPayment, applyBilling
    debtorWorkbook.ts         Parser for the office Excel workbook (Debtors + monthly billing sheets)
    excelExport.ts            Export in the same layout, so files round-trip through Import
  data/sampleData.ts          Local-development sample rows only (≤ 4 per section)
  components/ui/index.tsx     Design-system primitives (Button, Badge, Modal, TableCard …)
supabase/
  schema.sql                  Original tables
  migrations/001_production_security.sql   RLS, helper functions, new tables/columns
  migrations/002_bootstrap_admins.sql      Promote the partners to admin
  functions/admin-users/index.ts           Create login / set password / activate-deactivate
```

### Modes
* **Connected** (`VITE_SUPABASE_*` set): login required; data from Supabase only.
* **Sample mode** (variables missing): no login, first sample admin is signed in, a banner says
  "Sample data". Used for UI work and the e2e tests. Never shows real data.

### Auth flow
`App` reads the Supabase session (`getSession` + `onAuthStateChange`). After sign-in it loads all
data, then maps the session to a profile (`profileForSession`: `auth_user_id` → `id` → email).
No profile, or an inactive one → "Your account is not active" screen. `PASSWORD_RECOVERY` events
show `SetNewPasswordView`.

### Permissions (enforced in the database by RLS, mirrored in the UI)
| Capability | Admin | Staff with fee access | Staff |
| :--- | :---: | :---: | :---: |
| Clients, tasks, ITR, GST returns, calls (read/write) | ✓ | ✓ | ✓ |
| Debtors and billing register (read) | ✓ | ✓ | — |
| Record payments / bills | ✓ | if "Record payments" is on | — |
| Import debtors workbook | ✓ | — | — |
| Team, Settings, Audit trail | ✓ | — | — |
| Delete or archive anything | ✓ | — | — |

Per-person toggles live on the Team page; defaults for new staff live in Settings → Access & security.

---

## 4. Data model notes

### Debtors (`DebtorRecord`)
```ts
months: { month: 'YYYY-MM'; opening: number; received: number; billed: number }[]  // oldest first
currentBalance  // closing of the latest month; negative = paid in advance
status          // Pending | Partially Paid | Overdue | Cleared | Advance
agingBucket     // consecutive recent months carrying a balance with no payment
```
* Closing = opening − received + billed. `recalcDebtor` re-derives every opening from the first
  month, so balances stay consistent after any change. Always mutate through
  `applyPayment` / `applyBilling`.
* Stored in `debtor_records.ledger` (JSONB). The legacy `aug_* … nov_*` columns are read only as
  a fallback.
* Payments and bills post to the latest month. To start a new month, import the updated workbook
  (or extend `ensureMonth` usage when a monthly roll-over feature is added).

### Workbook import (`utils/debtorWorkbook.ts`)
* Debtors sheet: header row containing "Client Name"; the row directly above holds month names;
  each month spans Outstanding · Payment cleared · Current billing.
* Billing sheets: any sheet with "Name of Client" and "Professional income" headers; the sheet
  name gives the month.
* "FY 26-27" anywhere in the first rows sets the year (Apr–Dec → 2026, Jan–Mar → 2027).
* Accounts match on client name (case-insensitive); billing rows on `external_id`, so
  re-importing an updated file updates rather than duplicates.
* Verified against the office workbook: month blocks, billing sheets and balances parse correctly.
  Rows whose opening balance does not match the previous month's closing are listed as warnings
  in the import preview.

### Settings (`app_settings` table, keys)
`preferences` (`AppPreferences`: financial year, due-soon windows, WhatsApp country code, invoice
prefix + next number, idle timeout, new-staff fee defaults), `firm_profile`, `whatsapp_templates`.
Dropdown lists remain in `practice_configs`.

---

## 5. UI conventions (summary — full rules in AGENTS.md)
* Use primitives from `src/components/ui`; colours only via tokens (`text-fg-muted`, `bg-surface` …).
* Status = coloured text via `<Badge tone=… dot>` (the `dot` prop now means "status text", no dot is drawn).
  Tags = `<Badge>` without `dot` (neutral outline).
* No status dots, tinted pills, sync/connection indicators or marketing words
  ("ledger", "practice", "engagement", "seamless", "immutable").
* Sentence case for headings and labels; Title Case for button labels.
* Never invent identifiers (ARN, acknowledgement, invoice, GSTIN) or money amounts in code.

---

## 6. Testing
* `npm run build` — type-checks via Vite/TS and builds.
* `npx tsc --noEmit -p .` — type-check only.
* E2E: start the sample-mode server (`VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run dev -- --port 3001`,
  or the `crm-local-sample` entry in `.claude/launch.json`), then `npm run test:selenium`.
  Against a real project: `TEST_URL=… TEST_EMAIL=… TEST_PASSWORD=… npm run test:selenium`
  (test 9 changes a task status — use a staging project, not production).

---

## 6a. Delete and archive (admins only)
* Clients: **Archive** (hides from lists, pickers and counts; an Archived tab appears; reversible) or **Delete** (removes the client with its tasks and ITR returns). Debtor accounts are kept.
* Tasks, ITR returns, calls and debtor accounts each have a Delete action behind a confirmation dialog.
* Enforced twice: the UI only receives the `onDelete` / `onArchive` props for admins, and the database policies allow DELETE only for `is_admin()`. A delete that affects 0 rows is reported as an error.
* Every delete or archive is written to the audit trail.

## 6b. Review fixes and design pass (11 Nov 2026)
* **Live app shows real data only.** Sample rows appear only when no database is configured. Empty or failed loads in connected mode return an empty list (with empty states), never sample rows, because edits to sample rows cannot be saved.
* **Sign-out clears cached firm data** from the browser (`clearLocalDataCache`), keeping only theme and settings caches. Important on shared office PCs.
* **Add debtor account:** the opening balance is stored as a single month entry, so recalculation no longer resets it to ₹0; after saving, debtors are reloaded so the row carries its database id (prevents a duplicate-insert error on the next payment); duplicate client names are refused.
* **Overview:** past due dates show "N days overdue" (previously "Due today"); overdue tasks show "Nd overdue" (previously "Due in -Nd"); day counts use the start of today.
* **WhatsApp:** the direct-chat button is labelled "Send to Client" (it opens the client's number, not the staff owner's).
* **Menu:** selected item shows a check, not a dot.
* **Design:** per-person avatar colours (`.av-0` … `.av-7`, stable by name, light/dark aware); KPI progress bars and a receivables ageing bar (`Metric` `progress` / `segments` props); time-of-day greeting; tinted due-date tiles (green done, red overdue, amber soon, accent later); "All caught up" state; accent-tinted active sidebar item and accent tab underline; split-screen login with a firm panel.
* **Logo:** one `BrandLogo` component (src/components/ui) used in the sidebar (44px, in a 64px top bar), sign-in panel (64px) and mobile header (36px). It uses `logo-light.png` and turns it white on dark surfaces. Tailwind `darkMode` is now `class` so `dark:` follows every dark theme (it previously matched only a theme named exactly "dark", so dark themes showed the navy logo on navy). Favicon redrawn as an "SA" monogram in the firm navy.
* **Section colours:** each section has a soft colour defined in src/components/ui/sections.ts (Overview blue, Deadlines orange, GST & Audit violet, ITR teal, Clients green, Debtors amber, Calls pink, Team indigo, Audit Trail and Settings slate). Used for sidebar icons (.tx-N), the active sidebar item and the badge beside each page title (PageHeader section prop, .av-N), and the Overview KPI tile icons (Metric icon/hue props). Clients get a coloured initials avatar in every table (nameInitials, seeded by client name so the colour is stable across pages).
* **Colour accents toggle:** Settings → Appearance and the header theme menu have a "Colour accents" switch (everyone, per device). Stored in localStorage `crm-colour-accents` (`on`/`off`), applied as `html[data-accents]` by App.tsx and by the pre-paint script in index.html. When off, CSS in index.css turns every `.tx-N` / `.av-N` grey; status colours (success / warning / danger) are unaffected.
* **Tests:** test 7 uses the header theme picker; test 9 matches the portal menu.

## 6c. Monthly roll-over and backups (11 Nov 2026)
* **Start next month (Debtors, admins only):** a "Start <Month>" button opens the next month on every
  account. The previous closing balance becomes the opening balance; received and billed start at 0.
  Allowed up to one month ahead of today. Logic: `startMonth()` in `utils/debtors.ts`; saved through
  `importDebtorWorkbookToDb(records, [])` (matches accounts by client name, no billing rows touched).
  Logged in the audit trail as "Debtor month started".
* **Backup (Settings → Backup, admins only):** Download Excel (one sheet per dataset, debtor months
  flattened, built by `utils/dataExport.ts`) or Download JSON. Files are generated in the browser and
  saved to the user's Downloads folder; nothing is uploaded. Passwords are never included (they live only
  in Supabase Auth). Each download is logged in the audit trail ("Backup downloaded", category Security).
  The last download date is remembered per device (localStorage `crm-last-backup`) and a weekly copy
  is suggested when it is over 7 days old. There is no restore-from-backup yet.

## 6d. New client from task forms, optional GSTIN (9 Dec 2026)
* The New Task / New Assignment dialog (Monthly, Quarterly, Annual and Other Assignments) has a **New Client** button beside the client picker. It opens the normal Add Client dialog; once saved, the client is selected and its phone and GSTIN are filled in. If the save fails, nothing is selected.
* **GSTIN is optional** in the task form (it already was in the client form and database). Blank GSTINs show as "Unregistered".
* Financial year options and default periods in the task form are worked out from today's date instead of being fixed to 2026-27.
* e2e tests updated for the Moon/Sun theme switch and the renamed Monthly / Annual Compliance pages.

## 6e. Invoice outstanding and debtor receipts (14 Dec 2026)

* **Invoices tab shows the carried outstanding.** When "Include previous outstanding balance" is ticked, the amount is saved on the invoice (`office_billings.previous_outstanding`, migration `011_billing_previous_outstanding.sql`, run it once in the SQL Editor). The Invoices table total and the WhatsApp message include it (with an "incl. … outstanding" line); reopening the invoice restores it. It is display only: the balance is already in `debtor_records`, so it is never billed twice. Editing an invoice no longer resets the debtor balance to the old outstanding. If the migration is not run, invoices still save, just without this field.
* **Outstanding is found when billing from Debtors.** The invoice form now looks up the client's account from the current debtor list (by account, client id, then name) when it opens, when a client is picked or typed, and when "Include previous outstanding balance" is ticked, so the box is no longer empty for a client who owes money.
* **Debtor receipts land in the month on screen.** Receive payment (Debtors and Invoices) now books into the register's latest month instead of the account's own last month, which could be an older month for accounts that missed a "Start month" and so looked unrecorded. Invoice updates from a receipt are awaited and errors shown; a new debtor's database id is kept after a receipt.
* **Spot payments can cover the outstanding.** "Paid on Spot" now settles everything on the invoice, fee plus carried outstanding. A partial spot payment larger than the fee is no longer cut down: the full amount reduces the client's balance, the invoice records the part for its own fee, and the rest settles the client's older open invoices, oldest first.
* **Advances reach Debtors.** "Advance Received (Less)" on a new invoice is now recorded as received in Debtors. If the advance was already entered in Debtors (the account shows a credit), only the part not already there is recorded, so nothing is counted twice. Editing an invoice's advance adjusts the balance by the difference.
* **Invoice "Due" matches Debtors.** The Due line under an invoice is for that invoice's own fee; the carried outstanding is shown as "incl. … outstanding". Any payment (Debtors → Receive, Invoices → Receive Payment, or spot) larger than one invoice settles the client's other open invoices oldest first (`settleOpenInvoices` in `App.tsx`).
* **Editing an invoice's date to another month** moves its bill to the new month in Debtors instead of adjusting the old month.

## 6f. Other assignments and monthly task generation (14 Dec 2026)

* **"Completed" / "Under Review" now save.** The original `tasks_status_check` only allowed Docs Pending, In Progress, Draft Ready, Filed and Overdue, so these two statuses were rejected by the database and the old status came back on the next reload. Migration `012_task_statuses.sql` replaces the rule with one that allows every status the app uses (no rows changed). `updateTaskStatusInDb` now returns the database error; the screen puts the old status back and shows "Status change was not saved".
* **Edit assignment.** Other Assignments has an Edit button (pencil) per row: title, client, owner, due date, financial year, estimated fee and notes. Saved with the new `updateTaskInDb` (an update, never a new row).
* **Generate Month Tasks uses only Master Data lists.** GST tasks are created only for clients on the Monthly GST list in Master Data (what the Monthly GST tab shows); the Clients directory "Monthly GST" flag is no longer used, because the New Client form ticked it by default and nearly every client had it. TDS tasks use only the TDS list and no longer fall back to all GST clients. The dialog lists the clients before generating.
* **New clients are not Monthly GST by default.** The New Client form now starts with Monthly GST unticked, and a client auto-created from a task is no longer flagged Monthly GST. Existing clients keep their current flag (it no longer affects task generation).

## 6g. Saves that failed silently, Monthly GST label (14 Dec 2026)

* Status saves no longer fail silently. ITR status, call status / assignment and "mark GST filed" now
  report database errors and put the old value back (as tasks already did). Updates also check that a
  row was actually changed (`.select('id')`), and an item still being created reports "still being saved"
  instead of being skipped.
* Clients tab "Monthly GST" filter and the client detail badge follow the Master Data Monthly GST list
  (display only, nothing written) once that list has entries; the old per-client tick box is ignored there.
* Edit buttons (pencil) on Monthly / Quarterly Compliance rows (owner, notes, and due date + ARN per
  return; saved with `updateTaskInDb`, which now also writes `arn_number` and `tax_payable`), Annual
  Compliance rows (form, owner, due date, regime, tax, fee, acknowledgement, phone; real ITR rows use the
  new `updateItrFilingInDb`, annual tasks go through `updateTaskInDb`) and Calls & Tickets (subject,
  caller, phone, category, priority, details via `updateTicketInDb`). All are updates of the existing
  row, never new rows; a failed save shows an error and restores the old values.

## 6h. Bulletproof invoicing, debtors math, and workflow fixes (19 Dec 2026)

* **Invoice ↔ Debtors ↔ PDF ↔ WhatsApp totals always agree:**
  - Batch PDF (`utils/invoicePdf.ts`) now subtracts both `advanceReceived` and `receivedAmount` (`invoicePaidOf`), includes `previousOutstanding`, formats paise consistently with `numberToWordsINR`, and trims client name matching.
  - Quick WhatsApp (`InvoicesManager.tsx`) now subtracts `receivedAmount` (not only advance), reads bank details from `firmProfile` instead of hardcoded IDFC strings, and stops resurrecting stale `localStorage` advances when DB `advanceReceived === 0`.
  - `InvoiceGeneratorModal.tsx` now uses a `DecimalInput` so typing `1000.50` no longer strips `.` and becomes `100050`; switching an edited invoice back to **Credit** explicitly clears its payment (`clearPayment`) and reverses it in Debtors; reopening a partial spot payment with `previousOutstanding` no longer forces `full` / `₹0` balance due; reimbursement-only invoices paid on spot save cleanly; `handleDownloadPdf` is awaited before closing the modal; WhatsApp cover note includes `previousOutstanding` and `spotPaidAmount`; and stale `localStorage` advance fallback only runs when DB `advanceReceived` is missing (`null`/`undefined`).
  - `App.tsx`: `handleRecordBilling` now scopes invoice-number collision fallback to the active prefix, copies edited `invoiceNumber` when unique, settles `spotExtra` on invoice edits, books payment deltas in the right month, rolls back React state if `saveDebtorToDb` or `saveBillingToDb` fails, and keeps `debtorId` in sync on state; `handleDeleteBilling` / `handleBulkDeleteBillings` also reverse `advanceReceived` so deleting an invoice with an advance leaves no ghost credit, and guard empty identifiers; `handleRecordDebtorPayment` and `handleReceiveInvoicePayment` persist in safe order with rollback on failure (no split-brain); `onUpdateBilling` guards blank `invoiceNumber`, awaits `saveBillingToDb`, and rolls back on error.
  - `utils/debtors.ts` rounds currency to 2 decimals (`round2`) to eliminate IEEE-754 residue (e.g. `2.8e-14`) leaving settled accounts as `Partially Paid`, and prevents `billingMatchesParty` from falling through to name matching when IDs explicitly belong to a different client.
  - `ReceivePaymentModal.tsx` leaves the amount blank (instead of pre-filling the full invoice total) when `due === 0`.
* **Excel import/export round-trip:** `debtorWorkbook.ts` accepts ISO `YYYY-MM-DD` dates, accounting parentheses negatives `(5,000)`, `'Partially Paid'` status, skips `"Total"` / `"Grand Total"` summary rows, deduplicates month headers, preserves explicit opening balances for clients starting in month 2+, and uses the Indian Apr–Mar FY fallback. `excelExport.ts` avoids duplicate sheet names and ambiguous month headers across multiple FYs. `importDebtorWorkbookToDb` replaces the failing `ON CONFLICT (external_id)` upsert (partial unique index) with explicit match-then-update/insert, and preserves local invoices when rolling a new month in local mode.
* **Master Data, Compliance, Clients & Tickets fixes:**
  - `autoAdvanceMasterDataToIST` now reads `periods[0]` (newest) instead of `periods[periods.length - 1]` (oldest).
  - `mappedAnnualTasksToITR` computes Indian Assessment Year as `FY start + 1` (e.g. `FY 2025-26` → `AY 2026-27`).
  - `clientsForDisplay` checks `isVisibleInPeriod` so clients removed from Master Data Monthly GST are not marked Monthly GST.
  - Monthly task generation matches both `tradeName` and `name` (trimmed) for deduplication and TDS lookups.
  - `EditTaskGroupModal` only overwrites `assignedStaffId`/`notes` when actually changed, preserving distinct owners/notes on sibling returns; period changes reset `currentPage` and clear `selectedTaskIds`; `Generate Month Tasks` excludes `'All Months'`.
  - `handleAssignTicket` preserves `'Waiting on Client'` / `'Resolved'` status instead of reverting to `'In Progress'`.
  - `handleDeleteClient` removes the cascaded debtor row from React state; `ClientDirectory` stays accessible if the last archived client is restored/deleted; `ClientDetailDrawer` resets unmasked passwords on client switch, hides `billings` without `canViewFees`, guards `onGenerateInvoice` by `canEditFees`, shows `—` instead of a fake green `Cleared` badge when `debtor` is hidden, and opens `WhatsAppModal` cleanly for ITR-only and client-only records.
  - `WhatsAppModal` removes fake fallback phone `+91 98200 00000` and fake tax `₹14,250`, enables client-only mode, and honors configured `countryCode`.
  - `DebtorsManager` computes top monthly KPI cards over all matching accounts for the month (so settled payments and advances aren't hidden by the default `'due'` table filter), fixes the `'0-30 Days'` aging option, resets `paymentRef` on close, awaits payment/billing callbacks, and uses `billingMatchesParty` + `invoiceTotalOf` in the statement modal.
  - `dbSyncService.ts` includes `rcm`/`tax_amount` in `saveBillingToDb`, tightens `isMissingColumnError`, quotes `.or()` filter values, escapes LIKE wildcards in `saveDebtorToDb`, adds `s` flag to multi-line task notes fallback regex, stops returning `{ success: true }` on DB errors in profile/config/log saves, uses local/IST dates for `daysRemaining` and `filedDate`, and clears `sa_debtor_excluded_clients` + `inv_meta_*`/`inv_lines_*` on sign-out.
  - `PracticeConfigManager` surfaces `{ error }` from `onImportDebtors` and renders import errors in red instead of a green checkmark.
  - `ITRFilingsManager` guards invalid/blank `dueDate` against `Due in NaNd`; `NewClientModal` trims GSTIN before slicing PAN; `NewTaskModal` fixes quarterly due-date overflow and aligns monthly/quarterly period strings.
* **Local Backup/Restore & Weekly Database Snapshots (`013_db_backups.sql`, `services/backupService.ts`):**
  - Local `Download JSON` and `Download Excel` now include `Master Data` as well (still excluding auth passwords).
  - Settings → Backup & Import adds **Restore JSON** with a preview modal showing exact counts; restores are non-destructive upserts and take an automatic `pre-restore` DB snapshot first when connected.
  - Added admin-only `public.crm_backups` table (RLS enabled, `anon` revoked) and `public.take_crm_backup()` SQL function (keeps newest 12 snapshots). An automatic `auto-weekly` snapshot is created when an admin signs in and the newest snapshot is missing or ≥ 7 days old; admins can also **Backup Now**, **Download**, **Restore**, or **Delete** snapshots directly from Settings.
* **Production schema catch-up & safety hardening (`004`, `005`, `006`, `010`, `014_safety_hardening.sql`):**
  - Applied previously missing additive migrations on production (`tasks` category/FY/assignment_title/estimated_fee + nullable `client_id`; `clients` partner contact and portal credential columns).
  - Changed `debtor_records.client_id` FK from `ON DELETE CASCADE` to `ON DELETE SET NULL` (deleting a client never wipes receivable balances), added `ON DELETE SET NULL` on `tickets.assigned_staff_id` and `tickets.logged_by_staff_id`, revoked `anon` privileges on `master_data_records`, and restricted `master_data_records` `DELETE` to `is_admin()`.

## 6i. Multi-year longevity & scaling pass (19 Dec 2026)

* **Removed the 1,000-row PostgREST ceiling (`dbSyncService.ts`):** Added `fetchAllRows()` paging via `.range()` with stable `id` tie-breakers for `clients`, `tasks`, `itr_filings`, `debtor_records`, `office_billings`, `gst_returns`, `tickets`, and `master_data_records`. Previously, tables silently stopped returning rows past 1,000 (~9 months of monthly GST tasks).
* **No more transient lockout / debtor wipe:** `fetchProfilesFromDb` and `fetchDebtorsFromDb` throw on real DB/network errors instead of returning `[]` (so a brief blip never locks out an admin as "inactive" or creates fake 0-balance debtors).
* **Eliminated hardcoded years & fake placeholders (`utils/date.ts`):** Added IST `currentFyRange()` and `fyToAyLabel()` helpers and removed hardcoded `2025-26`, `2026-27`, `Aug/Sep/Oct 2026`, `Dec 2026`, `"October filings"`, `2026-11-16`, `2026-01-01`, fake PAN `AABCA0000A`, and fake phone `+91 98200 00000` across `App.tsx`, `ComplianceTaskManager`, `GSTComplianceTracker`, `StaffWorkloadView`, `OtherAssignmentsManager`, `OverviewStats`, `InvoicesManager`, `ITRFilingsManager`, `WhatsAppModal`, and `dbSyncService`.
* **10-year auto-rollover guard:** `autoAdvanceDebtorsToIST` bumped from 24 to 120 months; `OtherAssignmentsManager` page-size selector now includes `50`.
* **Master Data import fixed:** Rendered the missing hidden `<input type="file" ref={fileRef} />` in `MasterDataManager.tsx` so `Import Excel` works; `masterDataWorkbook.ts` matches exact column headers before substring fallback (prevents `Company` matching `pan`), parses `(5,000)` accounting negatives, and stamps each imported sheet with the period key matching its own cadence.
* **Edge Function & sign-out hardening:** `admin-users` matches profiles by `auth_user_id` on create (with orphan cleanup on failure), requires an explicit boolean on `set_status` (updating `profiles` before banning Auth), and clears `tickets.logged_by_staff_id` on delete. `App.tsx` clears all in-memory data arrays on sign-out and awaits the sign-out audit log.

## 6j. Client changes: priority, import, passwords, DSC, invoices, staff access (23 Dec 2026)

**Database: run migrations 015 to 018, in order, before deploying this version.** 019 removes the old readable passwords and cannot be undone: run it only when the owner approves it separately. The copy made before the update (schema `backup_20261223`, also with readable passwords) is dropped at the same time.

* **Work pages** open on *Open*; finished work is under *Completed*. Every client and period is its own row with a period tag. Priority (`High` / `Medium`) is set by hand from the flag beside the client. Statuses go through `utils/work.ts`: use `isDone` / `isOverdue`, never compare status strings.
* **Import Clients** (Monthly, Quarterly, Annual) replaces "Generate Month Tasks": tick people from Clients, Debtors or Master Data. Returns a client already has are skipped; people missing from Clients are added.
* **Password Manager** (`services/vaultService.ts`, migration 016): passwords are encrypted in the database with a key in Supabase Vault. The app asks for one at a time through `credential_reveal`, which records who asked. Everyone signed in may view; only administrators delete, restore or read the log. Excel exports no longer contain passwords.
* **DSC Tracker** (`dsc_records`, migration 015): tag colour, holder, expiry and who has the USB.
* **Invoices**: period, service, payment and payment-mode filters; the figures always add up the listed invoices (`utils/invoiceStats.ts`); month-by-month totals; finished returns not billed yet.
* **Overview**: each person chooses up to six figures (`utils/overviewKpis.ts`, kept in that browser).
* **Hidden, not removed**: `config/features.ts` has `SHOW_OWNER` and `SHOW_MASTER_AMOUNTS`.
* **Fee access**: amounts the firm charges are hidden through `useFeeAccess()` (`utils/feeAccess.ts`) for staff without it. Recording payments needs both permissions. The database still sends `clients.monthly_audit_fee` and `tasks.estimated_fee` to every signed-in person.
* **Adding at the same time**: a new client or call whose number was just used by someone else takes the next free one. Before, a new client could replace the other person's.
* **Restore from a downloaded JSON** puts tasks, returns and calls back under their own ids instead of adding second copies.
* Tests: `npm test` (logic), `npm run test:selenium` and `npm run test:roles` (sample server on port 3001). In sample mode `?as=staff`, `?as=staff-view` and `?as=staff-fees` open the CRM as staff.

## 6k. Safe payments, shared editing, folder saving (24 Dec 2026)

**Database: run migration 020 before deploying this version.** Without it payments, invoices and DSC records cannot be saved. Then run `supabase/test_020_save_money.sql`, which checks the new function and undoes itself. Steps: `docs/database-update-2026-12-24.md`.

* **Payments and invoices** are saved with `saveMoney` (`services/dbSyncService.ts`), which calls the database function `save_money`: the balance and the invoices are saved together or not at all. The rules for what an invoice, payment, edit or deletion does to a balance are in `utils/money.ts`. Do not write `debtor_records` or `office_billings` separately for a payment.
  * Every save has its own id (`money_saves`), so one repeated after a lost connection is booked once.
  * If somebody else changed the account in the meantime, the newest copy is read and the change is worked out again. If the invoice itself changed, the save stops with a message.
  * `office_billings.advance_booked` is the part of an advance that the invoice itself added to the balance (empty = all of it), so deleting or editing the invoice takes back the right amount.
  * A dialog stays open when its save fails, and messages appear only after the save has worked.
* **Editing the same record at the same time**: tasks, returns, clients and Master Data send only the fields that were changed, so one person no longer undoes another's work.
* **Filing dates** stay as first recorded when a filed return is edited or restored.
* **Debtors**: correcting a balance changes the first opening balance, not the amounts billed or received. Entering something in a month before the account began keeps the opening balance.
* **Debtors Excel import** keeps months after the last one in the file, saves a copy of the data first, and refuses a file with no accounts in it.
* **JSON restore** stops if the safety copy cannot be made first.
* **Bulk draft invoices** skip work that already has one.
* **Invoices** can be saved as PDF into a folder chosen on that computer (`utils/invoiceFolder.ts`; Chrome and Edge only).
* **DSC Tracker** has the holder's PAN.
* **Look**: wider sidebar so names are not cut off, Team and Audit Trail fit the screen, no empty block among the figures on phones.
* Tests: `tests/unit/money.test.ts` covers the money rules, including random sequences of office work.

## 6l. DSC password, client optional (after the 24 Dec 2026 release)

**Database: run migration 021 before deploying this version** (steps: `docs/database-update-021.md`).

* The DSC form has a password instead of the holder's phone. It is stored in `portal_credentials` with `category = 'dsc'` and `label` = the id of the DSC, so it is encrypted, opened one at a time and every view is recorded. It is shown in the DSC Tracker only, not in the Password Manager. Deleting a DSC deletes its password (database trigger).
* `holder_phone` stays in the database but is no longer shown or asked.
* The client is optional and can be any name; nothing is added to Clients. A client or a holder name is needed, so the entry can be found again.

## 6m. Invoice services, client accounts, loading (24 Dec 2026)

* **Which account belongs to a client** (`findDebtorForClient`, `findClientForDebtor` in `utils/debtors.ts`): the saved link decides only when the account is not clearly somebody else's. An old fault let new clients overwrite older ones, which left accounts linked to the wrong client; their invoices then showed another account's outstanding (often ₹0). Pass `clients` / `debtors` when they are known.
* **Services on an invoice** (`utils/invoiceStats.ts`): each line is counted under its own service. Only a line that names no work ("Professional fees") takes the invoice's description. `expensesByService` does the same for out-of-pocket expenses, `invoicePart` gives one service's share.
* **Invoices page**: with a service chosen, the rows and cards show only that service's work, fees and expenses. Due, Collected and Still to collect are for the whole invoice.
* **New invoice**: the first line and amount come from the templates in Settings (`startingServiceLine`): GST for clients with GST work, income tax for the others. It follows the chosen client until it is edited. Nothing of the invoice opened before is kept.
* **Invoice copies**: Settings → Backup & Import has the folder choice and a guide. Saving to a folder is for administrators only.
* **Loading**: when the connection drops while the app downloads, `index.html` tries again twice and then shows a message with a button, instead of an empty page. `ErrorBoundary` shows a message when a screen fails. `vercel.json` no longer answers a missing file in `/assets/` with the home page.
* **New month** (`autoAdvanceDebtorsToIST`): each account is brought to the current month by itself, so one that was missed when the connection dropped catches up at the next load.
* **Money Summary** (button on the Invoices page, `MoneySummaryModal`): billed, received and still due for each kind of work in a period. Payments are stored per invoice, so a part payment on an invoice with several kinds of work is shared by amount (`invoiceTotals().byService`); "Received" is what has been paid so far on the invoices dated in the period, not the payments made in it.
* **Service lines**: the template list ends with "Others", an empty line to type in. The optional field is called Period (Nov 2026, Q1, H1, FY 2026-27) in the form, the invoice and the PDF; it is still stored as `month` in `line_items`.
* Tests: `tests/unit/accounts.test.ts`.

## 7. Known gaps / next steps
* Bulk delete, and undo for deletes (use Archive when in doubt).
* `src/utils/whatsapp.ts`: only `sendToGroup` is used; the other helpers are unused.
* Clients, tasks and ITR rows still use the original `schema.sql` columns; tasks and ITR require
  a client selected from the Clients list.
* GST returns are stored in the new `gst_returns` table but there is no "add GST return" form yet.
* Staff seen in the billing register (Mathew, Ashik, Ann) do not have logins; add them from Team
  if they should sign in.
* Client documents tab links to the client's SharePoint/OneDrive folder; no file listing.

---

## 8. Earlier changes (v2 UI)
* `48db237` — token-based design system, shared primitives, full page restyle.
* `3a7dd6e` — calmer badges, tags and KPI tiles.
* Resilient sample fallback (`readLocalListOrSeed`) across all database sync routines so Overview, GST & Audit, and ITR Returns properly display records even on initial unseeded/empty database setups.
* Added ITR returns KPI metric and attention items to Overview dashboard.
* Added `+ Add Account` modal dialog to Debtors view matching Apple/Vercel design system.
* Fixed table cell dropdown clipping in `Menu` primitive using React `createPortal` with viewport-aware dynamic positioning, preventing clipping by table containers or row boundaries.
* Added `vercel.json` SPA rewrite rule to ensure client-side routing resolves properly on Vercel deployments.
* Refined WhatsApp messaging workflow: table rows trigger centered preview modal directly; modal footer includes dual-action "Send to Group" and "Send to Owner" along with direct text copy.
* Replaced old light/dark boolean toggle with a 10-theme enterprise system (5 light themes: Classic Zinc, Firm Signature, Warm Parchment, Nordic Sage, Architectural Stone; 5 dark themes: Midnight Zinc, Firm Midnight, Espresso Roast, Forest Night, Pitch OLED). Added a quick-select Palette dropdown in Header toolbar and a 2-column grouped selector in Settings > Preferences.
* Softened the 5 light theme palettes in `src/index.css` by replacing harsh 255 255 255 white card surfaces with harmonized porcelain, iceberg, alabaster, tea-white, and limestone tones.
* Moved theme selection out of company Preferences into a dedicated "Appearance" section at the end of Settings navigation, styled as a compact, responsive 5-column swatch picker without bulky cards.
* Added office-grade Invoice Generator modal (`InvoiceGeneratorModal`) with live A4 preview, Indian numbering currency words (`numberToWordsINR`), `@media print` A4 PDF export, and direct WhatsApp invoice delivery matching Shameer & Associates' office invoice template. Wired to "Create Invoice" in Debtors and "Generate Invoice" in Client Directory / Client Drawer.
* Added dedicated Invoices module (`InvoicesManager`) to sidebar navigation (`invoices`), showing all generated invoices, KPI summaries, and simulated Microsoft 365 SharePoint / OneDrive document cloud archiving. Elevated A4 invoice preview with SAC codes, tax practitioner credentials, brand bar, and payment details.
* Standardized invoice typography to **Plus Jakarta Sans** with executive medium (500) and semi-bold (600) weights, eliminating thin/spindly text, strengthening label and ink contrast, and adding Google Fonts weights 400–800.
* Replaced confusing "Record in Ledger" button with "Save Invoice", and streamlined print/export options to high-resolution "Download PDF" (retiring the "Print Office Printer" duplicate).
* Removed dollar-signed receipt icon (`Receipt`) in favor of `ReceiptText` across the entire application.
* Upgraded New Task modal category selector from a full-width segmented control to Apple/Vercel standard modal header underline tabs (`Tabs`).
* Fixed invoice print preview overlap by auto-dismissing background drawers.
* **Fixed React Error #310 on authentication:** Moved `monthlyWorkTasks`, `quarterlyTasks`, and `otherAssignmentTasks` `useMemo` hooks above the early return render gates in `src/App.tsx`. Previously, these hooks were executed only after sign-in, violating React's Rules of Hooks and causing a fatal blank screen crash upon user login.
* **Itemized Multi-Service Invoices:** Upgraded `InvoiceGeneratorModal` and `OfficeBillingEntry` with `lineItems` support. When loading prefill billing with multiple services (or comma/newline delimited services in `natureOfService`), services are automatically split into separate numbered rows (`01`, `02`, `03`...) on the printed A4 invoice and permanently saved as individual line items rather than collapsing into a single line.
* **Invoice Modal Input Sync & Viewport Stability:** Fixed form reset bug using `isInitializedRef` so background syncs never wipe active user input; prevented client selection from overwriting custom entered line items; added comma-stripped decimal parsing to allow pasting formatted amounts (e.g. "1,50,000"); added responsive `overflow-x-auto` and `min-w-[540px]` scaling to the A4 print preview; and combined reimbursements into saved `lineItems` with `itemType`.
* **Sidebar Hover Flyouts & Dual-Level Service Filter Tabs:**
  - Upgraded Workspace navigation labels to "Monthly Compliance", "Quarterly Compliance", "Annual Compliance", and "Other Assignments".
  - Dedicated arrow icon button on compliance nav rows: hovering or clicking the chevron opens the flyout menu, while clicking the main row navigates to the default view.
  - Clicking any flyout service item navigates directly to that tab and activates the matching filtered service tab without forcibly opening the modal.
  - Added full Annual Compliance structure matching Shameer & Associates taxonomy with two-tier tabs (Tier 1: Income Tax Return, Audit, ROC Compliance; Tier 2: Sub-services such as Individual, Business, Tax Audit, Company, Statutory Audit, GSTR-9, GSTR-9C, AOC-4, DPT-3) with synchronized counts and real-time status filtering.
  - Streamlined task creation to a single clean `+ New Task` button in the compliance page action toolbar, eliminating duplicate ghost buttons and hiding redundant top-header buttons on compliance modules.
  - Added contextual category locking (`lockCategory`) to `NewTaskModal` so section-specific `New Task` buttons lock the category and display tailored titles/descriptions while the global header button retains full category tab switching.
* **Official Microsoft OneDrive Repository Integration:**
  - Configured the firm's authentic live OneDrive repository (`https://1drv.ms/f/c/6d023fceb42274e4/IgCNp_1ksPz6T7DWVH-fWb9BAS4cixWOzACXwdw4XkMGDjY?e=LV2A9e`) via `VITE_ONEDRIVE_ROOT_URL` in `.env` and `.env.example` with safe fallback in `src/services/firmConfigService.ts`.
  - Replaced all obsolete placeholder `shameerassociates.sharepoint.com` URLs across `ClientDetailDrawer`, `InvoicesManager`, `InvoiceGeneratorModal`, `NewClientModal`, and sample data.
  - Added an editable "Document storage (Microsoft OneDrive)" management section to `PracticeConfigManager` under Firm Settings so administrators can inspect or update the master repository URL anytime directly from the CRM interface.
  - Wired client documents tab, invoice cloud archiving preview, and modal shortcuts to smoothly launch the firm's authentic OneDrive workspace.
* **Client Partner Contacts & Destination Bank Selection:**
  - Added partner name, partner WhatsApp, and secondary phone number fields to `Client` model (`src/types/crm.ts`) and `NewClientModal.tsx`.
  - Added contact display for partner and secondary numbers in `ClientDetailDrawer.tsx` under "Contact & Partners".
  - Removed outdated "Monthly GST" and "Statutory audit" checkboxes from the "Work & fees" section in `NewClientModal.tsx`.
  - In `DebtorsManager.tsx` (Record Payment modal): Added a "Landed in Bank" dropdown for all non-cash payment modes (`Bank transfer`, `UPI`, `Cheque`) with choices: `Office BOB`, `Office IDFC`, and `Shameer HDFC`.
  - Wired destination bank and payment details into `App.tsx` activity logs and toast notifications.
  - Added database migration `supabase/migrations/005_client_partner_contacts.sql` with safe fallback handling in `dbSyncService.ts`.
* **Client Details Editing & Bill Records Integration:**
  - Added full client editing workflow accessible from both the Client Directory (quick row action `Pencil` icon and `...` menu "Edit client details…") and the Client Profile Modal (Profile section "Edit Details" button and modal footer "Edit Client" button).
  - Enhanced `NewClientModal` with `clientToEdit` and `onUpdateClient` props, dynamic titles ("Edit Client Details" vs "New Client"), pre-populated form state on selection change, and status/service toggle controls.
  - Upgraded `saveClientToDb` and `updateClientInDb` in `src/services/dbSyncService.ts` to cleanly update existing client records in Supabase and `localStorage` without duplication or dropping custom fields.
  - Integrated dedicated "Bill records" tab into `ClientDetailDrawer` with live bill count, itemized invoice table, status badges, and quick invoice viewer.
* **Multi-Contact Recipient Selection for WhatsApp & Invoices:**
  - Created centered `SelectRecipientModal` and helper `getClientPhoneOptions` to automatically detect when a client has optional/multiple contact numbers (Primary contact, Partner / Director, Secondary / Office phone).
  - When clicking "Send to Client", "WhatsApp PDF", or "Text Only", if multiple phone numbers exist, the system prompts the user to choose the exact recipient with a 1-click dialog showing name, role tag, and monospace number.
  - If only a single number exists, messages and invoice PDFs continue to send immediately with zero friction.
  - Added interactive recipient selection chips to `WhatsAppModal` so practitioners can also view and toggle recipient numbers directly while editing messages.
* **Client Portal Credentials Vault & Missed Invoices Radar:**
  - Added secure credential storage for GST Portal, Income Tax e-Filing, and TRACES in `Client` model (`gstUsername`, `gstPassword`, `itUsername`, `itPassword`, `tracesPassword`).
  - Added migration `006_client_portal_credentials.sql` with safe fallback handling in `dbSyncService.ts`.
  - Added "Portal Access Vault" card in `ClientDetailDrawer.tsx` with masked passwords, show/hide toggle (`Eye`/`EyeOff`), 1-click copy with instant feedback, and direct portal links.
  - Built "Missed Invoices Radar" in `InvoicesManager.tsx` cross-checking completed compliance tasks against billed invoices with KPI counters (Filed Returns Audited, Billed Returns, Missed Invoices, Unbilled Potential) and 1-click invoice drafting.
  - Fixed location formatting duplication (`Partnership · Kerala, Kerala` / `Kerala, Kerala, India`) via `formatLocation` normalization.
  - Added prominent `Edit` button in `ClientDetailDrawer` header and transformed "Contact & Partners" into interactive cards with 1-click WhatsApp and copy actions for each contact.
  - Wired `SelectRecipientModal` into `ClientDetailDrawer` footer WhatsApp action for multi-contact clients.
* **Invoice High-Definition Print Engine & Tabular Numeral Typography Refinement:**
  - Upgraded PDF generation engine in `InvoiceGeneratorModal.tsx` (`handleDownloadPdf` and `handleShareWhatsAppPdf`) with `scale: 3.5`, `quality: 1.0`, `windowWidth: 1200`, and `onclone` fixed A4 sizing (`width: 794px`, `maxWidth: 794px`, `minWidth: 794px`). This delivers 356+ DPI print-grade resolution that stays tack-sharp when zoomed in up to 300%–400% on phones and high-DPI displays without pixelation or compression artifacts.
  - Eliminated "AI slop" typewriter monospace font (`JetBrains Mono / Consolas`) on currency figures, totals, and dates. Replaced with `INVOICE_FONT_STACK` (`"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`) with OpenType tabular figures (`font-variant-numeric: tabular-nums; font-feature-settings: 'tnum', 'cv11'`).
  - Native Indian Rupee symbol `₹` now matches the exact typeface, weight, baseline, and optical density of the digits across line items, subtotals, advances, and amount payable.
  - Alphanumeric tax/banking codes (GSTIN, PAN, Bank A/C, IFSC, Invoice No, SAC) formatted with dedicated crisp character spacing (`identStyle`).
  - Left invoice editor panel updated to use `.num font-semibold` and `.num font-medium` instead of raw monospace fonts.
  - Paginated "Needs attention" on home screen and Compliance Task Manager tables to 5 items per page with page size selector to keep views calm and uncluttered.
* **Progressive Web App (PWA) Transformation:**
  - Integrated `vite-plugin-pwa` with auto-updating Service Worker lifecycle (`workbox`) precaching application shell and fonts for instant, offline-capable startup.
  - Generated full set of brand-tailored PWA icons: `pwa-64x64.png`, `pwa-192x192.png`, `pwa-512x512.png`, Android adaptive `maskable-icon-512x512.png`, and iOS `apple-touch-icon.png` (180x180) in firm navy `#1B365D`.
  - Added Web App Manifest (`manifest.webmanifest`) with standalone display mode, orientation locking, theme color `#1B365D`, background `#0C0C0E`, and desktop/mobile app shortcuts to Clients, Invoices, and Monthly Compliance.
  - Added mobile PWA meta tags in `index.html` (`viewport-fit=cover`, `apple-mobile-web-app-capable`, `black-translucent` status bar).
  - Built custom `usePwa` hook to capture `beforeinstallprompt`, detect standalone launch, track online/offline connectivity, and detect iOS.
  - Added header "Install App" action, user dropdown menu option, and dedicated "Progressive Web App (PWA)" management card in Practice Settings.
  - Created centered Apple/Vercel minimal dialog `PwaInstallModal` with 1-click installation trigger and step-by-step iOS Safari "Add to Home Screen" visual walkthrough.
  - Implemented network connection awareness with subtle `<Badge tone="warning">Offline</Badge>` indicator when connection drops.
  - Optimized production bundle with Rollup code-splitting for vendor libraries (`react`, `supabase`, `xlsx`, `html2pdf`).
* **Master Data Recurring Registers Module:**
  - Added **Master Data** navigation item directly under **Clients** in `Sidebar.tsx`, registered in `sections.ts` and `Header.tsx`.
  - Built `MasterDataManager.tsx` with 5 category tabs (*Monthly GST*, *ITR Individual & Business*, *Quarterly / TDS*, *Tax Audit & Firms*, *Company / ROC*), period switcher (monthly & financial-year cadences), and inline editable cells for Professional Fees, Tax Payable, OOP Expenses, and Current Outstanding Balance.
  - Implemented non-destructive recurring period carryover (`effectiveFrom` + `removedFrom` in `src/utils/masterData.ts`) so adding or removing clients in a period (e.g. December) carries forward to future months/years without altering historical periods (e.g. November).
  - Added Excel/CSV import (`src/utils/masterDataWorkbook.ts`) tolerant of office workbook headers and `.xlsx` export per category and period.
  - Added `supabase/migrations/007_master_data.sql` with RLS policies for authenticated active staff and `dbSyncService.ts` sync with `localStorage` fallback.
* **Unified Clients, Invoices, Spot/Receive Payments & Debtors Balance Sync:**
  - Automatically syncs all active clients from the Clients Directory into Debtors (`loadAll` backfill + `handleAddNewClient` + `handleUpdateClient`) and adds a **Sync Clients** action in `DebtorsManager.tsx`, with normalized matching across `clientId`, `tradeName`, and `name` (`src/utils/debtors.ts`).
  - Wired `handleRecordBilling` (`src/App.tsx`) to update or auto-create the client's Debtor account in the invoice's period, adjust deltas when invoices are edited, and reverse billed/paid amounts when an invoice is deleted.
  - Added **Spot Payment** (`Credit` / `Paid on Spot` / `Partial`) inside `InvoiceGeneratorModal.tsx` with payment mode, bank account, and UTR/reference, updating both invoice status and Debtor `received` simultaneously.
  - Added `ReceivePaymentModal.tsx` and **Receive Payment** actions directly on unpaid invoice rows in `InvoicesManager.tsx` and inside `ClientDetailDrawer.tsx`, plus FIFO open-invoice settlement when recording payments in `DebtorsManager.tsx`.
  - Exposed live **Outstanding** balances in `ClientDirectory.tsx` and aligned `ClientDetailDrawer.tsx` bill summaries with the Debtors ledger.
  - Added `supabase/migrations/009_billing_debtor_sync.sql` (with safe base-column fallback in `dbSyncService.ts`) to persist `client_id`, `debtor_id`, `advance_received`, `received_amount`, `payment_mode`, `bank_account`, `payment_ref`, `paid_date`, `line_items`, and OneDrive metadata.
