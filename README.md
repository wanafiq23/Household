# Household

A simple web app for families to share a grocery list, record purchases and manage a monthly budget in Malaysian Ringgit (RM).

## What you can do

- Add, edit and remove shopping items.
- Add an optional note to shopping items, such as a preferred brand or substitute.
- Record a purchase directly from the shopping list.
- Print the pending shopping list or save it as a PDF with checkboxes.
- View purchase history, search items and filter by date.
- Track monthly spending and remaining budget, with alerts at 80% and 100%.
- Invite family members to the same household and see who added each record.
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

   For an existing database, run only migrations you have not already applied.

4. Follow the [Supabase authentication setup](docs/operations.md#supabase-settings).

5. Start the app:

   ```bash
   npm run dev
   ```

   Open the local address shown in your terminal, usually `http://127.0.0.1:3000`.
   In PowerShell, use `npm.cmd` if `npm` is blocked.

## Start using the app

Register with a username, email address and a password of 6-128 characters, then create a household or join one using an invitation code. Usernames use 3-24 letters, numbers or underscores, are saved in lowercase and must be unique. Email confirmation is turned off, so new users can sign in immediately. Open **Account settings** from the profile menu to change your username or password while signed in. Sign in using your email address and password.

Email password resets are unavailable in this setup. If you forget your password and cannot sign in, use **Password help** for guidance and contact the website owner. The owner can verify your identity and use the local [password reset script](scripts/reset-password.ps1) to restore access.

On **Shopping List**, set a monthly budget and add the groceries you need. Select **Record purchase** when you buy an item. Enter its price and save; the list and budget update automatically.

Select **Export PDF**, then choose **Save as PDF** or a printer in your browser's print dialog. The printout includes the household name, date, and all pending items with notes, quantities, units and checkboxes, even when search is active. Purchase history, budgets and account details are excluded. Turn off browser headers and footers in the print dialog if you do not want the page URL printed.

On **Purchases**, review, edit or delete your records. The total spending card follows your search and date filters. On **Shopping List**, the monthly budget summary follows the selected month.

## Class design

The app uses React components, functions and TypeScript types. This diagram shows the data types in [`src/lib/grocery.ts`](src/lib/grocery.ts); `Household` and `MonthlyBudget` label inline object shapes rather than separate classes. Optional or nullable fields are described below.

```mermaid
classDiagram
    class GroceryData {
        household
        string email
        string role
        string user_id
        string username
        boolean profiles_ready
        members
        items
        purchases
        budgets
    }
    class Household {
        string id
        string name
    }
    class HouseholdMember {
        string user_id
        string username
        string role
    }
    class ListItem {
        string id
        string name
        string note
        number quantity
        string unit
        string status
        number version
        string created_by
    }
    class GroceryPurchase {
        string id
        string name
        number quantity
        string unit
        number unit_price_sen
        number total_sen
        string purchase_date
        string shopping_item_id
        number version
        string created_by
    }
    class MonthlyBudget {
        string month_start
        number amount_sen
    }
    GroceryData "1" --> "1" Household : household
    GroceryData "1" --> "0..*" HouseholdMember : members
    GroceryData "1" --> "0..*" ListItem : items
    GroceryData "1" --> "0..*" GroceryPurchase : purchases
    GroceryData "1" --> "0..*" MonthlyBudget : budgets
    GroceryPurchase "0..*" --> "0..1" ListItem : shopping_item_id
```

`GroceryData.user_id`, `username`, `members` and `profiles_ready` are optional for compatibility; usernames can also be null. `ListItem.note` is optional for compatibility with databases awaiting the notes migration; migrated items default to an empty note. Both record types allow an optional, nullable `created_by`. A purchase's `shopping_item_id` can be null, and a linked item may be absent from the snapshot because only active shopping items are returned. `ListItem.status` is `active` or `purchased`.

## Database design

This diagram shows the current tables and their key columns from the [household](supabase/migrations/202612010002_simple_household.sql), [username](supabase/migrations/202612010003_member_usernames.sql) and [shopping note](supabase/migrations/202612020001_shopping_item_notes.sql) migrations. `auth_users` represents Supabase's `auth.users`; the other tables are in `public`. Legacy archive tables are omitted.

```mermaid
erDiagram
    auth_users ||--o| household_members : joins
    auth_users ||--o| member_profiles : has
    auth_users o|--o{ grocery_list_items : creates
    auth_users o|--o{ grocery_purchases : records
    auth_users ||--o{ monthly_budgets : updates
    households ||--o{ household_members : includes
    households ||--o| household_invitations : offers
    households ||--o{ grocery_list_items : contains
    households ||--o{ grocery_purchases : contains
    households ||--o{ monthly_budgets : sets
    grocery_list_items o|--o{ grocery_purchases : linked_to

    auth_users {
        uuid id PK
    }
    households {
        uuid id PK
        text name
        text currency
        text timezone
    }
    household_members {
        uuid household_id PK,FK
        uuid user_id PK,FK,UK
        text role
    }
    member_profiles {
        uuid user_id PK,FK
        text username UK
        timestamptz updated_at
    }
    household_invitations {
        uuid household_id PK,FK
        text code UK
        timestamptz expires_at
    }
    grocery_list_items {
        uuid id PK
        uuid household_id FK
        text name
        text note
        numeric quantity
        text unit
        text status
        integer version
        uuid request_id
        uuid created_by FK "nullable"
        timestamptz deleted_at "nullable"
    }
    grocery_purchases {
        uuid id PK
        uuid household_id FK
        text name
        numeric quantity
        text unit
        numeric unit_price_sen
        bigint total_sen "generated"
        date purchase_date
        uuid shopping_item_id FK "nullable"
        numeric shopping_quantity_applied
        integer version
        uuid request_id
        uuid created_by FK "nullable"
        timestamptz deleted_at "nullable"
    }
    monthly_budgets {
        uuid id PK
        uuid household_id FK
        date month_start
        integer amount_sen
        uuid updated_by FK
    }
```

- Each user belongs to at most one household. Membership roles are `owner` or `member`; a username profile is optional and usernames are globally unique.
- A household has at most one current invitation, with a unique code and an expiry time, and one budget per month through a unique `(household_id, month_start)` constraint.
- Shopping items and purchases each have unique `(household_id, request_id)` pairs to prevent duplicate creates on retries. Purchases link to items through a composite foreign key `(household_id, shopping_item_id)`, which prevents links across households.
- Money is stored in sen. PostgreSQL generates `total_sen` by rounding `quantity * unit_price_sen`. Recording, editing or deleting a linked purchase adjusts shopping quantities transactionally.
- `version` detects stale edits; `deleted_at` preserves soft-deleted records. `created_by` identifies the original author and can be null for historical records or deleted users.
- Row Level Security restricts access by household. Grocery writes use membership-checked database functions; users can update only their own username profile, and invitation access is owner-only.

## Checks

```bash
npm run check
```

This runs type checking, lint, automated tests and a production build. Run the browser checks separately:

```bash
npx playwright install chromium
npm run test:e2e
```

Browser checks use an isolated build with blank Supabase settings. They check setup screens, navigation, mobile auth layouts and unconfigured API responses; they do not verify live login, email or shared household updates. See [testing and deployment details](docs/operations.md) for the live checks.

## Deploy on Vercel

Initialize Git and connect a GitHub repository if needed, then commit and push the code. Keep `.env.local` out of the repository; `.gitignore` already excludes it.

Import the repository into Vercel as a Next.js project, select Node.js 22 and add the two environment variables above before deploying. Confirm all database migrations listed above have been applied.

Set Supabase's Auth Site URL to your deployed address and add that address followed by `/auth/callback` to its allowed redirect URLs. Enable email/password sign-in and new user signups, and turn **Confirm email** off in the hosted dashboard. Custom SMTP is not required for this setup. See [Supabase settings](docs/operations.md#supabase-settings). Redeploy whenever you change the public environment variables.

Before household use, complete the [live acceptance checks](docs/operations.md#live-acceptance-required-before-household-use), including immediate registration, password changes, owner-assisted account recovery, invitations, purchase totals and updates between two devices. A successful local build does not verify the hosted configuration.

More technical information: [API documentation](docs/api.md) and [setup, testing and operations](docs/operations.md).
