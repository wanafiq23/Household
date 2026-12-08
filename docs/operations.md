# Operations and acceptance

## Rollout

For the basket, undo, unit conversion and member removal, apply
`202612080001_basket_categories_members.sql` once after the shopping notes migration.
It keeps existing function signatures, so the previous app version continues to
work: apply it first, then deploy.
The `category` column and `save_grocery_item_with_category` it adds are unused.

For shopping notes, apply `202612020001_shopping_item_notes.sql` once after
the simple household and username migrations. Existing items get an empty note.
The new RPC keeps household checks, trusted authors, versions and retry safety;
the original RPC remains compatible. Deploy after applying the migration.

Back up the database before applying a migration. Apply migrations once, in
filename order for CLI upgrades. A fresh project can run the current
`202612010002_simple_household.sql` directly in SQL Editor. Existing installations
should apply only the new migration.
The application requires `202612010002_simple_household.sql`; deploy the new code
after applying it. The migration retains administrator-only legacy tables, revokes obsolete RPC
permissions, copies shopping entries
and confirmed receipt lines, and does not activate old drafts or voided receipts.

CLI users should link the project, inspect `supabase db push --dry-run`, then
apply the migration. If the initial SQL was applied manually, reconcile its CLI
migration history before pushing. Never apply production migrations from a
preview deployment. Back up and test restoration using an isolated project.

## Supabase settings

Enable email/password sign-in and new account signups. Turn **Confirm email** off
in Authentication > Sign In / Providers so new users can sign in immediately.
The local `supabase/config.toml` also disables confirmation; it does not change
the hosted project's settings. Email addresses are not verified in this setup.
Set the minimum password length to 6 characters. Set the Auth Site URL to the
app's address (locally usually `http://127.0.0.1:3000`, or port 3001 if used).
Add that address followed by `/auth/callback` to the allowed redirect URLs.

Custom SMTP and email templates are not required for this setup. The Password
help page explains that email recovery is unavailable, and the app rejects email
reset requests. Signed-in users can change passwords in Settings.
For locked-out users, verify account ownership before using the local reset
script below; provide the temporary password privately and ask them to change it
after signing in. Existing unconfirmed accounts may need administrator assistance.

Realtime must be enabled for
`grocery_list_items`, `grocery_purchases`, `monthly_budgets`, `households` and
`member_profiles`; the household and username migrations add them to
`supabase_realtime` when that publication exists.

Only the publishable API key belongs in the app. Administrative password reset
is available through `scripts/reset-password.ps1`; its key is entered locally in
a hidden prompt, never saved as a public environment variable.

## Local verification

Run `npm.cmd run check` and `npm.cmd run test:e2e`. Browser checks use a separate
build with blank Supabase settings, never your family database. PostgreSQL tests
verify database migrations, shopping notes, unit conversion, the basket, undo,
member removal, isolation, invitations, concurrency versions, retry-safe
purchase creation, totals and list restoration on purchase edits/deletes.
Browser checks also verify shopping-list print visibility, spending report totals,
filter labels, empty reports and PDF generation using fixture data. They do not
exercise authenticated purchase filtering or month rollover against a live project.

## Live acceptance (required before household use)

Use a development project and test accounts:

- Register with a username and verify immediate access without a confirmation email;
  check the username in Settings and beside new contributions. Try an
  already-taken username and verify choosing another completes registration
  without creating another account. Log out and log in again using email and password.
- Verify password changes in Settings, and that the old password no longer works.
- Verify Password help offers owner-assisted recovery without sending an email.
  On a test account, verify the local administrative reset and subsequent sign-in.
- Create a household, generate an invitation and join it from another account.
- Verify expired/replaced codes fail; members cannot rotate codes or rename home.
- Create a second household; verify its records cannot be read or changed by the
  first household through the app, REST or RPCs.
- On the combined Shopping List page, set RM100 budget. Add 4 bottles of milk to the shopping list. Record 2 for RM10 total:
  list has 2 remaining, spending RM10, remaining budget RM90.
- Edit the purchase to 1 bottle for RM7 total: list has 3 remaining, spending RM7.
- Delete that purchase: list has 4 remaining and spending returns to zero.
- Buy the full outstanding quantity: the item leaves Shopping List and appears
  in Purchases. There are no manual status controls or separate Purchased tab.
- Buy more than the requested quantity, then delete the purchase: only the actual
  quantity removed from the shopping list is restored.
- Add a 1 kg item and record 500 g: 0.5 kg stays on the list. Record it as 1 pack:
  the form warns that the whole item will be marked as bought.
- Tick an item on one device: it moves to In basket on the other.
- Delete an item and a linked purchase, and undo each one.
- Remove a test member: they lose access, their open page leaves the household
  within about 30 seconds, and the previous invitation code no longer works.
- Open two devices in the same household. Add/edit/delete items, purchases and
  budget; verify the other device updates through Realtime without reloading.
- Reconnect after going offline and verify current totals. Stale edits should show
  a conflict and never overwrite another member's work silently.
- Check fractional quantities, zero prices, overspending, month boundaries and
  date filters. Confirm historical migration totals against old records.
- Verify the current-month budget reminder appears on both pages when no budget
  exists and clears after either member saves it. A zero budget counts as set.
  Check a Malaysia-time month boundary with the app open: the reminder updates,
  and the month picker advances only if it was showing the previous current month.
  Confirm an already-open budget form still saves to its original month.
- Export the shopping list and confirm all items still needed and their notes
  appear even with a search active, and that basket items are left out. Export Purchases with date/search filters and confirm the
  report total and rows match the screen. Save both using the browser's Save as
  PDF option and confirm account controls are excluded.
- Check keyboard navigation, modal focus, profile menu and mobile layouts.
- Deploy to Vercel, set production public variables before build, configure the
  final Auth URL, and repeat login, invites and two-device checks there.

Automated local tests do not establish hosted email, Realtime delivery, production
provider configuration or true multi-connection concurrency. They must not be
reported as a complete live acceptance run.
