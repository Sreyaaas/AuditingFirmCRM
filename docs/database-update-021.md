# Database update 021 (for Antigravity)

Project `nnndhmwzrwbtmojflmma`. This is the live database and the office is using it. Get the file from branch `feat/dec-2026-client-changes`. Stop at the first error, do not fix anything yourself, and send me the exact error. Never paste names, usernames or passwords, only counts.

This update lets a DSC be saved without a client and lets its password be kept with the other encrypted passwords. It changes no existing row, and the current website keeps working with it.

1. **Counts before:** rows in `dsc_records` and `portal_credentials`, and how many of each have `client_id` filled in.
2. **Run `supabase/migrations/021_dsc_password.sql`** exactly as it is.
3. **Counts after:** the same list. They must be the same, apart from anything the office entered in between.
4. **Check:**
   - `dsc_records` no longer has the constraint `dsc_records_client_name_check`.
   - `portal_credentials_category_check` includes `dsc` beside the six earlier values.
   - The trigger `dsc_delete_password` is on `dsc_records`, and neither `anon` nor `authenticated` can execute the function `dsc_delete_password()`.
   - `authenticated` still cannot select `secret_enc` or `notes_enc` of `portal_credentials`.

**Do NOT run `019_clear_readable_passwords.sql`**, do not delete any backup, and do not merge or deploy the website.
