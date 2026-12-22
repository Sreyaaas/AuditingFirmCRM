# Database update, 23 December 2026 (for Antigravity)

Project `nnndhmwzrwbtmojflmma`. This is the live database and the office is using it. Follow the steps in order and stop at the first error. Do not fix or edit anything yourself: send me the exact error. Never paste client names, usernames or passwords in your reply, only counts.

1. **Copy first.** The owner has decided against a downloaded backup and approved a copy inside the database instead. Run `supabase/backup_before_2026_12_update.sql` exactly as it is, once. Then confirm that schema `backup_20261223` has the same number of tables as `public`, that each has the same row count, that `anon` and `authenticated` have no access to the schema, and that it is not listed under Settings → API → Exposed schemas. Do not go on unless all of this is true. Do not delete the copy.
2. **Record the counts before:** rows in `clients`, `tasks`, `itr_filings`, `debtor_records`, `office_billings`, `master_data_records`, `tickets`, `profiles`; `sum(current_balance)` of `debtor_records`; the number of tasks with no `client_id`; the number of non-empty `password` values in `master_data_records` and of non-empty `gst_password`, `it_password` and `traces_password` values in `clients`.
3. Confirm the extension `supabase_vault` is enabled (`select count(*) from vault.secrets` works). If not, enable it from Dashboard → Database → Extensions.
4. From the project folder on this computer (branch `feat/dec-2026-client-changes`, not pushed yet), run these files exactly as they are, one at a time, in this order:
   - `supabase/migrations/015_work_details_and_dsc.sql`
   - `supabase/migrations/016_password_manager.sql`
   - `supabase/migrations/017_backup_without_passwords.sql`
   - `supabase/migrations/018_link_unnamed_returns.sql`

   **Do NOT run `019_clear_readable_passwords.sql`.** It cannot be undone and has not been approved.
5. **Report the counts after**, the same list as step 2. Expected: about 29 more clients, 0 tasks without a client, every other count and the balance total unchanged. Also give the rows in `portal_credentials` by `category`, and how many have `has_password`.
6. **Security check.** Confirm: `anon` has no privileges on any table in `public`; row level security is on for every table in `public`; `authenticated` cannot select the encrypted columns of `portal_credentials`; and `authenticated` cannot execute `credential_encrypt`, `credential_decrypt` or `credential_store`.
7. **Staff logins.** Confirm the Edge Function `admin-users` is deployed and matches `supabase/functions/admin-users/index.ts` on that branch. Deploy it if not. Confirm public sign-ups are off under Authentication → Sign In / Providers.
8. **Read only: the ₹4,250 billing gap.** For December 2026, compare per account the `billed` amount in `debtor_records.ledger` with the total of that client's invoices in `office_billings` (fees plus out-of-pocket expenses, leaving out drafts). List only the accounts that differ, as "Account 1, 2, 3…", with both amounts, the difference and the debtor row id. Change nothing.

Do not deploy the website. I will do that after your report.
