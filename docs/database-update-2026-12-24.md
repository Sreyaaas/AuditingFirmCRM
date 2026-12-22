# Database update 020, 24 December 2026 (for Antigravity)

Project `nnndhmwzrwbtmojflmma`. This is the live database and the office is using it. Get the files from branch `feat/dec-2026-client-changes`. Follow the steps in order and stop at the first error. Do not fix or edit anything yourself: send me the exact error. Never paste client names, usernames or passwords in your reply, only counts.

This update adds two columns, one table and one function. It does not change or delete any existing row, and the current website keeps working with it.

1. **Record the counts before:** rows in `debtor_records`, `office_billings` and `dsc_records`; `sum(current_balance)` of `debtor_records`; `sum(received_amount)` and `sum(advance_received)` of `office_billings`.
2. **Copy the tables first**, inside the database:

   ```sql
   BEGIN;
   CREATE SCHEMA backup_20261224;
   REVOKE ALL ON SCHEMA backup_20261224 FROM PUBLIC, anon, authenticated;
   CREATE TABLE backup_20261224.debtor_records AS TABLE public.debtor_records;
   CREATE TABLE backup_20261224.office_billings AS TABLE public.office_billings;
   CREATE TABLE backup_20261224.dsc_records AS TABLE public.dsc_records;
   REVOKE ALL ON ALL TABLES IN SCHEMA backup_20261224 FROM PUBLIC, anon, authenticated;
   COMMIT;
   ```

   Confirm the three copies have the same row counts as step 1, and that neither `backup_20261224` nor `backup_20261223` is listed under Settings → API → Exposed schemas.
3. **Run `supabase/migrations/020_safe_money_and_dsc_pan.sql`** exactly as it is.
4. **Run `supabase/test_020_save_money.sql`** exactly as it is. It tries the new function on made-up rows and undoes them itself, so it ends with an error on purpose. The good result is `ERROR: TEST PASSED, nothing was kept`. Any other message is a failure: send it to me and stop.
5. **Report the counts after**, the same list as step 1. Rows and sums must be the same, apart from anything the office entered in between.
6. **Security check.** Confirm: `anon` has no privileges on `public.money_saves` and cannot execute `public.save_money`; row level security is on for `public.money_saves`; `authenticated` can execute `public.save_money`; public sign-ups are off under Authentication → Sign In / Providers.

**Do NOT run `019_clear_readable_passwords.sql`**, do not delete any backup, and do not merge or deploy the website. I will do that after your report.
