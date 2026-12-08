# Household

A simple web app for families to share a grocery list, record purchases and manage a monthly budget in Malaysian Ringgit (RM).

## What you can do

- Add, edit and remove shopping items.
- Add an optional note to shopping items, such as a preferred brand or substitute.
- Add several items quickly, grouped by category.
- Tick items into a shared basket while shopping and add prices later.
- Record a purchase from the shopping list, or add one that was not on it.
- Enter either the unit price or the total paid.
- Undo a deleted item or purchase.
- Print the items still needed or save them as a PDF with checkboxes.
- View purchase history, search items and filter by date.
- Export total spending and matching purchases as a PDF.
- Track monthly spending and remaining budget, with alerts at 80% and 100%.
- Get an in-app reminder when the current month's budget has not been set.
- Invite family members to the same household and see who added each record.
- Remove members as the owner, or leave a household as a member.
- See shared changes in real time on desktop and mobile.

## Built with

| Technology | Purpose |
| --- | --- |
| Next.js and React | Web application framework and interface |
| TypeScript | Type checking for application code |
| Tailwind CSS and CSS | Styling and responsive layouts |
| Supabase and PostgreSQL | Backend and database |
| Supabase Auth | Registration, login and account access |
| Supabase Realtime | Live updates between family members |
| Row Level Security (RLS) | Restricts records to household members |
| Vercel | Deployment platform |

## Run locally

You need Node.js 22 and a Supabase project. A hosted Supabase project works; you do not need to run Supabase on your computer.

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and fill in:

   ```env
   NEXT_PUBLIC_SUPABASE_URL=your_project_url
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_publishable_key
   ```

   Keep `.env.local` private. Never use a secret or service-role key here.

3. For a new database, run these files in the Supabase SQL Editor, in this order:

   - `supabase/migrations/202612010002_simple_household.sql`
   - `supabase/migrations/202612010003_member_usernames.sql`
   - `supabase/migrations/202612020001_shopping_item_notes.sql`
   - `supabase/migrations/202612080001_basket_categories_members.sql`

   For an existing database, run only migrations you have not already applied.

4. Follow the [Supabase authentication setup](docs/operations.md#supabase-settings).

5. Start the app:

   ```bash
   npm run dev
   ```

   Open the local address shown in your terminal, usually `http://127.0.0.1:3000`.
   In PowerShell, use `npm.cmd` if `npm` is blocked.

## Start using the app

Register with a username, email address and a password of 6-128 characters, then create a household or join one using an invitation code. Usernames use 3-24 letters, numbers or underscores, are saved in lowercase and must be unique. Email confirmation is turned off, so new users can sign in immediately. Open **Settings** from the profile menu to change your username or password while signed in. Sign in using your email address and password.

Email password resets are unavailable in this setup. If you forget your password and cannot sign in, use **Password help** for guidance and contact the website owner. The owner can verify your identity and use the local [password reset script](scripts/reset-password.ps1) to restore access.

On **Shopping List**, set a monthly budget and add the groceries you need. In the add form, type a name and press Enter, then type the next one. The category is suggested from the name and can be changed.

While shopping, tick an item to move it to **In basket**; everyone in the household sees it. Select **Add price** now or after you pay. You can also use **Record purchase** without ticking first. The list and budget update when the purchase is saved.

Purchases in kg and g, or litres and ml, are converted: buying 500 g of a 1 kg item leaves 0.5 kg on the list. If the units cannot be compared, such as pack and kg, saving marks the whole item as bought, and the form says so first.

After deleting an item or purchase, select **Undo** in the message at the bottom of the screen. It disappears after 10 seconds.

In **Settings**, the owner can remove a member, which also replaces the invitation code. Members can leave. The owner cannot leave or transfer ownership in the app. Records added by former members are kept.

Each month needs its own budget; budgets and unused balances do not carry over. A reminder appears on both pages, or in the budget card itself, until the current month's budget is saved, including when a new month starts while the app is open. Month changes follow Malaysia time. The month picker advances if it was showing the previous current month; a different selected month stays selected. Shopping items, notes and purchase history remain saved.

On **Shopping List**, select **Export PDF**, then choose **Save as PDF** or a printer in your browser's print dialog. The printout includes the household name, date, and all items still needed, with notes, quantities, units and checkboxes, even when search is active. Items in the basket are left out. Purchase history, budgets and account details are excluded. Turn off browser headers and footers in the print dialog if you do not want the page URL printed.

On **Purchases**, select **Add purchase** for something that was not on the list, and review, edit or delete your records. When entering a price, choose **Price per unit** or **Total paid**. The total spending card follows your search and date filters. On **Shopping List**, the budget card follows the selected month. On a phone, select **Details** in the card to change the month or edit the budget.

On **Purchases**, select **Export PDF** below the search box and choose **Save as PDF** in the print dialog. The report includes the household name, export date, date range, search filter, total spending and matching purchases with dates, quantities, unit prices and totals. With no filters, it includes all saved purchases. Account controls and budgets are excluded.

## Checks

```bash
npm run check
```

This runs type checking, lint, automated tests and a production build. Run the browser checks separately:

```bash
npx playwright install chromium
npm run test:e2e
```

Browser checks use an isolated build with blank Supabase settings. They check setup screens, navigation, mobile auth layouts, unconfigured API responses and printable reports, including spending PDF generation. They do not verify live login, email or shared household updates. See [testing and deployment details](docs/operations.md) for the live checks.

## Deploy on Vercel

Initialize Git and connect a GitHub repository if needed, then commit and push the code. Keep `.env.local` out of the repository; `.gitignore` already excludes it.

Import the repository into Vercel as a Next.js project, select Node.js 22 and add the two environment variables above before deploying. Confirm all database migrations listed above have been applied.

Set Supabase's Auth Site URL to your deployed address and add that address followed by `/auth/callback` to its allowed redirect URLs. Enable email/password sign-in and new user signups, and turn **Confirm email** off in the hosted dashboard. Custom SMTP is not required for this setup. See [Supabase settings](docs/operations.md#supabase-settings). Redeploy whenever you change the public environment variables.

Before household use, complete the [live acceptance checks](docs/operations.md#live-acceptance-required-before-household-use), including immediate registration, password changes, owner-assisted account recovery, invitations, purchase totals and updates between two devices. A successful local build does not verify the hosted configuration.

More technical information: [API documentation](docs/api.md) and [setup, testing and operations](docs/operations.md).
