# Avenue Z Reporting Platform — Engineering Handoff

> Last updated: July 2026. Written for engineers joining this project.
> Read this before writing any code. `CLAUDE.md` is the canonical AI-context file — this document is the human-readable complement to it.

---

## What This Is

A **white-labeled, multi-client marketing intelligence platform** for Avenue Z and its clients. Avenue Z team members see a full internal dashboard with access to all clients and all reports. Clients log in to a scoped portal showing only their own data.

**No external auth service. No per-user cost.**

Clients and users live in a **Neon Postgres database**, accessed via Drizzle ORM (`lib/db/`). The database drives all routing, permissions, and available reports. To onboard a new client, insert rows into the `clients` and `users` tables — see "Client Configuration" below. (Earlier versions used a flat `lib/clients.config.ts` file; it has been removed.)

---

## Tech Stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | **Next.js 16 (App Router)** | RSC, Server Actions, API routes |
| Language | **TypeScript 5, strict mode** | |
| Auth | **Auth.js v5 (NextAuth beta)** | Google + Credentials providers |
| Styling | **Tailwind CSS v4** | |
| Charts | **Recharts (via shadcn/ui charts)** | |
| Deployment | **Vercel Pro** | ~$20/mo per dev seat |
| React | **19.2** | |

---

## Repository Map

```
/app
  page.tsx                                   # Root: role-aware redirect after login
  login/page.tsx                             # Auth.js login page (credentials + Google)
  unauthorized/page.tsx                      # Access-denied fallback

  dashboard/                                 # Internal Avenue Z view (INTERNAL_* roles only)
    layout.tsx                               # Auth guard: session check + role check
    page.tsx                                 # Client list
    connections/page.tsx                     # Global Supermetrics connection status
    settings/page.tsx                        # Platform settings
    [clientSlug]/
      page.tsx                               # Per-client overview
      auth/page.tsx                          # Manage platform connections for client
      reports/
        page.tsx                             # Report index
        report-nav.tsx                       # Tab navigation (reads enabledReports)
        report-date-range.tsx                # Date range picker (client component)
        [reportSlug]/
          page.tsx                           # Renders the correct report section
          report-date-range.tsx

  portal/                                    # Client-facing view (scoped to own slug)
    [clientSlug]/
      layout.tsx                             # Auth guard: session + slug ownership check
      page.tsx                               # Redirect to /reports
      auth/page.tsx                          # Connect their own marketing accounts
      reports/
        page.tsx
        report-nav.tsx
        [reportSlug]/
          page.tsx
          report-date-range.tsx

  tools/                                     # Internal tools area (per-team utilities)
    page.tsx
    [teamSlug]/page.tsx

  actions/
    auth.ts                                  # signInWithGoogle, signInWithCredentials, signOutAction
    client-access.ts                         # Admin: grant/revoke client access for users
    report-request.ts                        # "Request a report" submissions
    supermetrics.ts                          # Server actions for Supermetrics queries
    team.ts                                  # Tools-area / team server actions

  api/
    auth/[...nextauth]/route.ts              # Auth.js handler
    auth/supermetrics-callback/route.ts      # Vestigial: returns 410 (Branded Authentication removed)
    cache-warm/route.ts                      # Cron (:30 hourly): pre-warm report caches
    discovery/sm-dimension-values/route.ts   # Supermetrics dimension values for the configurable dashboard
    export/pdf/route.ts                      # Server-rendered PDF export
    health/sweep/route.ts                    # Cron (:15 and :45): health sweep of report pages
    lock-sweep/route.ts                      # Cron (:00 hourly): Organic Social locked-months sweep
    perf/boundary/route.ts                   # Perf telemetry marker (404 unless PERF_LOG=1)
    shopify/install/route.ts                 # Shopify OAuth bootstrap, step 1 (one-time setup)
    shopify/callback/route.ts                # Shopify OAuth bootstrap, step 2

/components
  layout/
    sidebar.tsx                              # Internal dashboard sidebar
    portal-sidebar.tsx                       # Client portal sidebar
    header.tsx                               # Top bar with logo + sign-out
    date-range-picker.tsx                    # Global date picker
    avenue-z-logo.tsx                        # SVG logo component
    sticky-report-header.tsx                 # Scrollable report header

  charts/
    area-chart.tsx                           # Recharts area wrapper
    bar-chart.tsx                            # Recharts bar wrapper
    donut-chart.tsx                          # Recharts donut wrapper
    data-table.tsx                           # Sortable table
    kpi-card.tsx                             # Metric card with delta badge

  auth-hub/
    platform-card.tsx                        # OAuth connection card (Supermetrics login link)
    connect-button.tsx                       # "Connect" / "Reconnect" CTA
    platform-icons.tsx                       # Icon map per platform slug

  report-sections/
    error-boundary.tsx                       # Wraps every report section; catches fetch errors
    empty-state.tsx                          # Shown when platform is not connected

    # --- Fully built report sections ---
    ga4/                                     # Web analytics (Google Analytics 4)
    inbound-funnel/                          # HubSpot CRM + Forms: leads, lifecycle, quality
    hubspot-performance/                     # HubSpot deal pipeline + lead sources
    google-search-console/                   # GSC query/page performance
    demand-overview/                         # AI demand signals (Profound + PEEC composite)
    peec-ai/                                 # PEEC AI brand visibility in LLMs
    profound-ai/                             # Profound AI brand visibility in LLMs
    pr-placements/                           # News API earned media coverage
    ffci/                                    # Full-funnel cost intelligence
    paid-search/                             # Google paid search (Supermetrics)
    meta-ads/                                # Meta Ads (Supermetrics)
    linkedin-ads/                            # LinkedIn Ads (Supermetrics)
    organic-social/                          # Organic social (Dash Social)
    ai-summaries/                            # AI-generated per-channel narrative summaries
    conversational-summary/                  # AI chat-style summary (BigQuery + Gemini)
    request-a-report/                        # Client-facing "request a report" form
    report-generator/                        # Report assembly / export building blocks

    # --- Scaffold / placeholder sections (static or awaiting data wiring) ---
    exec-summary/                            # GA4 + HubSpot KPIs (partial)
    email-marketing/
    blended-performance/
    tiktok-ads/
    tiktok-shop/
    snapchat-ads/
    reddit-ads/
    bing-ads/
    shopify-performance/
    gohighlevel/
    ticket-sales/

  data-chat/index.tsx                        # AI chat overlay (BigQuery + Gemini)
  export-pdf-button.tsx                      # PDF export trigger

/lib
  db/
    client.ts                                # Drizzle client singleton (Neon serverless)
    schema.ts                                # Table definitions + inferred TS types
    queries.ts                               # getClientBySlug, getClientByEmail, getAllClients
    admin-queries.ts                         # Admin-panel reads/writes
  auth/
    password.ts                              # Password hashing + verifyPassword
    credential-login.ts                      # Credential-login policy evaluation
    test-admin.ts                            # Env-gated, preview-only admin login
  constants.ts                               # Shared constants (chart colors, feature flags)
  utils.ts                                   # Utility helpers (cn, formatters)

  ga4/
    client.ts                                # ga4Query() — Google Analytics Data API wrapper
    types.ts                                 # GA4 response types

  gsc/
    client.ts                                # gscQuery() — Google Search Console wrapper

  hubspot/
    client.ts                                # HubSpot CRM Search API + Forms API client

  peec/
    client.ts                                # PEEC AI API client
    brand-types.ts                           # PEEC response types

  profound/
    client.ts                                # Profound AI API client

  supermetrics/
    client.ts                                # smQuery() — Supermetrics Data API wrapper + parseSmRows
    auth.ts                                  # deprecated empty stub (Branded Auth removed)
    constants.ts                             # DS_IDS (GA4, GOOGLE_ADS, META, LINKEDIN)
    types.ts                                 # SmQueryParams, SmResult, error classes

  # Supermetrics-backed paid/social report data (each builds queries via lib/supermetrics)
  paid-search/                               # Google paid search KPIs, campaigns, keywords, geo
  meta/                                      # Meta Ads KPIs, creative tree, geo
  linkedin/                                  # LinkedIn Ads KPIs, creative, geo
  organic-social/                            # Organic social headlines, trends, top content
  dash-social/                               # Dash Social API client (organic social source)

  # Other data-source clients
  shopify/                                   # Shopify client (catalog + OAuth); section not yet wired
  triplewhale/                               # Triple Whale client (used by the configurable dashboard)

  # AEO / AI-visibility + content + SEO crawls
  aeo/                                       # Answer-engine optimization helpers
  content-calendar/                          # Content calendar sync
  pr-proof/                                  # PR proof-point data
  technical-audit/                           # Technical Audit snapshots: SF/Ahrefs sweep, GSC upload parsers, issue map, view model

  # Platform internals
  admin/                                     # Admin-panel domain logic
  dashboard/                                 # Configurable dashboard engine (adapters: supermetrics/shopify/triplewhale)
  health/                                    # Health alerting (Slack)
  report-generator/                          # Report data snapshot + assembly

  bigquery/
    client.ts                                # BigQuery client (used by data-chat)
    gemini.ts                                # Gemini AI client (used by data-chat)

  newsapi.ts                                 # News API client (PR placements)
  glean.ts                                   # Glean AI client (dashboard NL proposer, Peec AI synopses)
  platforms/constants.ts                     # Platform metadata (names, icons, slugs)

/types
  react-simple-maps.d.ts                     # Ambient module declaration for react-simple-maps

auth.ts                                      # Auth.js v5 configuration
proxy.ts                                     # Next.js 16 route protection (replaces middleware.ts)
```

---

## Authentication

### How It Works

Auth.js v5 with two providers:

1. **Google OAuth** — for Avenue Z employees. Wired up and functional: the provider sends `hd=avenuez.com`, and a server-side `signIn` callback rejects any non-`@avenuez.com` or unverified account as defense-in-depth. `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` are set in Vercel. Unlisted `@avenuez.com` staff are auto-provisioned as `INTERNAL_ANALYST` on the `avenue-z` client.
2. **Credentials** — email + password for clients. The password is verified against the client's `shared_password_hash` column (`lib/auth/password.ts` → `verifyPassword`; policy in `lib/auth/credential-login.ts`). A separate env-gated, **preview-only** test admin (`lib/auth/test-admin.ts`) is active only when the `TEST_ADMIN_*` vars are set in a Preview deploy.

### Session Shape

After login, the JWT callback in `auth.ts` looks up the user's email in the database (`getClientByEmail` in `lib/db/queries.ts`) and attaches:

- `session.user.role` — one of `INTERNAL_ADMIN`, `INTERNAL_ANALYST`, `CLIENT_ADMIN`, `CLIENT_VIEWER`
- `session.user.clientSlug` — the client slug this user belongs to (null for internal users)

### Route Protection: Three Checks

One rule, in `lib/auth/route-access.ts`: staff (`INTERNAL_ADMIN`, `INTERNAL_ANALYST`) open everything; a
`CLIENT_ADMIN` or `CLIENT_VIEWER` opens only `/portal/<its own clientSlug>`, compared exactly; any other role is
refused. Three places apply it:

```
1. proxy.ts (Next.js 16 proxy), on every request to /dashboard/*, /portal/* or /tools/*
  - Signed out → /login
  - Not allowed by the rule → /unauthorized, with one "[access] refused" log line

2. Every page, as the first statement of its default export (lib/auth/page-access.ts)
  - /portal/[clientSlug] pages: await requirePortalAccess(clientSlug)
  - /dashboard and /tools pages: await requireStaff()
  - Only reading params or searchParams may come before it

3. The layouts
  - app/dashboard/layout.tsx and app/tools/layout.tsx: staff only (isStaff)
  - app/portal/[clientSlug]/layout.tsx: canOpenPortal
```

A new page needs check 2. A layout alone cannot guard a page: a navigation request tells the server which
layouts the browser already holds, and Next skips rendering those. `lib/auth/protected-pages.test.ts` reads
every page's source and fails one that has no check, or runs anything else before it.

### Login Page

`app/login/page.tsx` is a server component that reads `?error=` from search params and maps Auth.js error codes to human-readable messages. It has two auth paths:

1. Email/password form → `signInWithCredentials` server action
2. "Avenue Z employee?" footnote → `signInWithGoogle` server action

### Post-Login Routing

Both auth paths redirect to `/` after success. The root `app/page.tsx` then routes based on role:
- `INTERNAL_*` → `/dashboard`
- Client users → `/portal/[clientSlug]/reports`

---

## Client Configuration

Clients and users live in a **Neon Postgres database**, accessed via Drizzle ORM. There is no `clients.config.ts` file anymore (deleted in the DB migration PR).

- **Schema:** `lib/db/schema.ts` — Drizzle table definitions for `clients` and `users`, plus inferred TS types (`Client`, `User`, `ClientRole`, `ReportSlug`, `PRConfig`).
- **Helpers:** `lib/db/queries.ts` — three async functions wrapped in `React.cache()`:
  - `getClientBySlug(slug)` → returns `Client & { users: User[] } | null`
  - `getClientByEmail(email)` → returns `{ email, role, slug } | null` (flattened for auth.ts)
  - `getAllClients()` → returns `Client[]` ordered by name
- **Migrations:** `drizzle/*.sql`, generated from the schema. Apply with `npm run db:migrate`.
- **Seed:** `scripts/seed.ts` — inline data for both clients; idempotent upsert. Run with `npm run db:seed`.

The split:
- **Identifiers in the DB** — slug, name, logo URL, GA4 property ID, GSC site URL, Peec customer project ID, sheet IDs, etc. Stored as direct values, no indirection.
- **Secrets in env vars** — HubSpot tokens, the Google service account JSON, the Peec customer token, Auth.js secrets. The DB stores only the env-var *name* pointer when the secret is per-client (e.g. `hubspotTokenEnvVar = 'HUBSPOT_ACCESS_TOKEN_AVENUE_Z'`).

**To add a new client:**

1. Insert a row into the `clients` table via Drizzle Studio (`npm run db:studio`), the Neon dashboard SQL editor, or by extending `scripts/seed.ts` and re-running it.
2. Insert a row into `users` for each user (email + role + client_id).
3. If the client uses HubSpot, set their `hubspot_token_env_var` to the env var name and add that variable to Vercel.
4. No code deploy required for routine onboarding.

---

## Data Clients

### GA4 (`lib/ga4/client.ts`)
- Uses `@google-analytics/data` Node.js SDK
- Auth via a shared Google Service Account (`GOOGLE_SERVICE_ACCOUNT_KEY` env var)
- Property ID read directly from `client.ga4PropertyId` (DB column, e.g. `properties/355114071`)
- `ga4Query()` is the main helper — takes dimensions, metrics, date range, optional filters

### Google Search Console (`lib/gsc/client.ts`)
- Uses `google-auth-library` JWT for service-account-with-impersonation
- Site URL read directly from `client.gscSiteUrl` (DB column, e.g. `sc-domain:avenuez.com`)
- Requires `GSC_IMPERSONATE_EMAIL` env var — domain-wide-delegation user the service account impersonates

### HubSpot (`lib/hubspot/client.ts`)
- Uses `@hubspot/api-client`
- Token env var **name** stored in `client.hubspotTokenEnvVar` (e.g. `'HUBSPOT_ACCESS_TOKEN_AVENUE_Z'`); the actual token still lives in env. Secrets stay in env; only the pointer is in DB.
- React `cache()` wraps all functions — request-scoped memoization
- **Rate limit:** CRM Search API is throttled to ~4 req/s. All year-level cache queries run sequentially (not `Promise.all`)
- `getFormSubmissionCounts` has `[forms-debug]` console.log statements in place — these should be removed once the customer-column bug is resolved (see "Open Issues" below)

### Peec AI (`lib/peec/client.ts`)
- Direct HTTP to Peec AI API at `https://api.peec.ai/customer/v1`
- Uses `PEEC_AI_CUSTOMER_TOKEN` (the `skc-` multi-tenant key)
- Per-client `peecCustomerProjectId` from DB is sent in the request body
- Per-client "your brand" label from `client.peecYourBrand` (e.g. `'Avenue Z'` vs `'Renaissance'`) — drives the legend label and the "isYou" row matcher
- Whole `getPeecOverview` is wrapped in `unstable_cache` keyed by `clientSlug` with 1-hour TTL, so each client has its own cache entry (avoids URL-keyed fetch-cache collisions on the same endpoint)

### Profound AI (`lib/profound/client.ts`)
- Direct HTTP to Profound AI API

### News API (`lib/newsapi.ts`)
- PR placements data types and normalizers; the report fetches articles server-side in `components/report-sections/pr-placements/index.tsx`

### Supermetrics (`lib/supermetrics/`)
- Only the **Data API** is live: `smQuery()` in `client.ts` (synchronous POST to `/query/data/json`, with `schedule_id` polling fallback for queued queries). The caller passes the API key in `SmQueryParams.apiKey`, read from the env var named in the client's `sm_api_key_env_var` column.
- **Powers live report sections:** Paid Search (`lib/paid-search/`), Meta Ads (`lib/meta/`), and LinkedIn Ads (`lib/linkedin/`) all build their queries through `smQuery()` (via each lib's `base.ts`). Each surfaces `SmTimeoutError` from `lib/supermetrics/client` for graceful timeout handling.
- `DS_IDS` (`constants.ts`) is `GA4`, `GOOGLE_ADS`, `META`, `LINKEDIN`, `SHOPIFY` (plus a `SM_TIME_DIMENSION` map for granularity field IDs).
- **Branded Authentication (login links) has been removed** — `lib/supermetrics/auth.ts` is a deprecated empty stub; `createLoginLink()` / `getConnectionStatus()` no longer exist. Platform connections are configured via env vars (see Auth Hub below), not Supermetrics OAuth links.
- Remaining ad-platform sections (Email Marketing, TikTok, Snapchat, Reddit, Bing, etc.) are still placeholder scaffolds awaiting wiring.
- See `CLAUDE.md` for the Supermetrics API reference.

### BigQuery + Gemini (`lib/bigquery/`)
- Powers the AI data-chat overlay (`components/data-chat/`)
- Experimental; not yet exposed in any client portal

### Glean (`lib/glean.ts`)
- Backs the configurable dashboard's natural-language proposer (`lib/dashboard/nl/glean-chat.ts`) and the Peec AI synopses (`lib/peec/*synopsis.ts`)
- Server-side only

---

## Report Sections — Build Status

| Report Slug | Status | Data Source |
|---|---|---|
| `demand-overview` | ✅ Built | Profound AI + PEEC AI |
| `ga4` | ✅ Built | Google Analytics 4 |
| `google-search-console` | ✅ Built | Google Search Console |
| `hubspot-performance` | ✅ Built | HubSpot CRM |
| `inbound-funnel` | ✅ Built | HubSpot CRM + Forms API |
| `peec-ai` | ✅ Built | PEEC AI |
| `profound-ai` | ✅ Built | Profound AI |
| `pr-placements` | ✅ Built | News API |
| `ffci` | ✅ Built | Static/placeholder data |
| `paid-search` | ✅ Built | Supermetrics (Google Ads) |
| `meta-ads` | ✅ Built | Supermetrics (Meta) |
| `linkedin-ads` | ✅ Built | Supermetrics (LinkedIn) |
| `organic-social` | ✅ Built | Dash Social |
| `ai-summaries` | ✅ Built | Report-generator snapshot + LLM |
| `conversational-summary` | ✅ Built | BigQuery + Gemini |
| `request-a-report` | ✅ Built | Form → report-request action |
| `exec-summary` | 🟡 Partial | GA4 + HubSpot |
| `blended-performance` | 🟡 Scaffold | Awaiting Supermetrics |
| `email-marketing` | 🟡 Scaffold | Awaiting Supermetrics |
| `tiktok-ads` | 🟡 Scaffold | Awaiting Supermetrics |
| `tiktok-shop` | 🟡 Scaffold | Awaiting Supermetrics |
| `snapchat-ads` | 🟡 Scaffold | Awaiting Supermetrics |
| `reddit-ads` | 🟡 Scaffold | Awaiting Supermetrics |
| `bing-ads` | 🟡 Scaffold | Awaiting Supermetrics |
| `shopify-performance` | 🟡 Scaffold | Awaiting Supermetrics/Shopify |
| `gohighlevel` | 🟡 Scaffold | Awaiting GoHighLevel API |
| `ticket-sales` | 🟡 Scaffold | Awaiting ticketing platform |

---

## Commentary

Seven report views can carry a **commentary** block at the top — a human-written,
client-ready summary with its own reporting period, published through a
`draft → approved` flow. It is **opt-in per client, per view**: it renders only where
the client's `report_section_config[viewKey].sharedParts` pins it. No pin, no block,
no error — which is the first thing to check when someone reports it missing.

**→ [`lib/commentary/ENGINEERS.md`](./lib/commentary/ENGINEERS.md)** for the render
path, permission model, soft-delete semantics, and the server-side client-safety
boundary. Read it before touching commentary or the shared-parts system.

---

## Adding a Report Section

A report section is a self-contained React Server Component fed a `clientSlug`
(and, if it's date-aware, `dateRange` / `compareRange`). Wiring a new one up is
six edits — five in code, one in data:

1. **Add the slug to the `ReportSlug` union** in `lib/db/schema.ts`. This is the
   source-of-truth list; TypeScript keys `enabledReports` off it.
2. **Build the component** at `components/report-sections/<slug>/index.tsx`. It's
   an `async` RSC that fetches its own data server-side (never from the browser —
   see Key Conventions). Handle the three states: a skeleton while loading, an
   empty/`<EmptyState>` when the platform isn't connected, and let thrown fetch
   errors bubble to the section error boundary (don't swallow them). Follow an
   existing built section (`ga4/`, `hubspot-performance/`) as the template.
3. **Add a display name** to `REPORT_NAMES` in `lib/constants.ts` (`slug → "Human
   Name"`) — this titles the page header and the nav tab.
4. **Register it in the dispatcher** — the `getReportSection` switch. **There are
   two, and both must be updated**:
   `app/dashboard/[clientSlug]/reports/[reportSlug]/page.tsx` (internal) and
   `app/portal/[clientSlug]/reports/[reportSlug]/page.tsx` (client-facing). A
   slug missing from a switch renders nothing on that surface.
5. **Enable it per client** by adding the slug to that client's `enabled_reports`
   array (DB — Drizzle Studio / seed). Both report pages **404 on a slug not in
   `enabledReports`**, and the nav only renders tabs from that array, so this is
   what actually makes the section appear. No code deploy for the enable itself.

That's the whole loop: union → component → name → both dispatchers → enable. The
error boundary and `<Suspense>` skeleton are already provided by the shared page
shell, so a section never needs its own.

> **Note — the configurable dashboard is a different mechanism.** Report sections
> are code (the steps above). The configurable dashboard builds blocks from
> JSON config with no deploy — see [`lib/dashboard/ENGINEERS.md`](./lib/dashboard/ENGINEERS.md).
> Don't confuse the two products.

---

## Testing

The repo runs **two test conventions** — know which applies before you write a test:

**1. Vitest** (`npm test` / `npm run test:watch`) — jsdom + Testing Library. The
config (`vitest.config.ts`) **only picks up** these paths:

```
lib/report-sections/**/*.test.{ts,tsx}
app/actions/**/*.test.{ts,tsx}
components/report-sections/**/*.test.{ts,tsx}
```

This is where report-section logic lives, including the peec-ai `*.golden.test.tsx`
snapshot-parity tests. **A test outside these globs is invisible to `npm test`.**

**2. Standalone `tsx` scripts** — most of `lib/` (including the entire
`lib/dashboard/**` engine and `components/dashboard/**`) is tested with plain
`node:assert` files run **individually**:

```bash
npx tsx lib/dashboard/group-join.test.ts     # the header comment names the exact command
```

Each such file carries a `// Run: npx tsx <path>` header and asserts in bare
blocks. They are **not** wired into `npm test` and there is currently no aggregate
runner for them — you run the ones relevant to your change (CI / a pre-merge sweep
is a known gap). When you touch engine code, run its sibling `.test.ts` by hand.

**Other checks:** `npm run lint` (ESLint — ~38 pre-existing errors, see Tech Debt)
and `npm run check:rsc` (`scripts/check-rsc-props.ts`, guards RSC prop
serializability).

---

## Environment Variables

**[`.env.example`](./.env.example) in the repo root is the complete, authoritative,
annotated list** — every key, grouped and commented (`cp .env.example .env.local`,
then fill from the team or Vercel). It is the **single source of truth**; this doc
does not re-list the vars (that only invites drift). What lives here instead is the
engineering context that a flat template can't carry: the identifiers-vs-secrets
split (see [Client Configuration](#client-configuration) and [Data Clients](#data-clients)
above for which integration reads what) and the Vercel scoping rules below.

A couple of easy-to-trip gotchas, called out because they've bitten before:

- The PR-placements key is **`NEWSAPI_AI_KEY`**, not `NEWS_API_KEY`.
- Per-client identifiers (GA4 property IDs, GSC site URLs) are **not** env vars —
  they're DB columns. Only per-client *secrets* (HubSpot tokens) are env vars, and
  the DB stores just the var-*name* pointer.
- The Technical Audit tab (`lib/technical-audit/`) reads **`AHREFS_API_KEY`** (Ahrefs
  Site Audit) and **`TECH_AUDIT_ISSUE_MAP_SHEET_ID`** (the canonical issue-map Sheet,
  read with `GOOGLE_SERVICE_ACCOUNT_KEY`; without it the page uses the built-in map).
  Its data arrives through the daily **`/api/tech-audit/sweep`** cron (`vercel.json`),
  which requires `Authorization: Bearer <CRON_SECRET>` like the other cron routes.
  - **Editing the issue-map Sheet:** don't rename a canonical issue key back to a name it
    had before. If you do, an old hide or note stored under that earlier name comes back
    on its own: Unhide the row and clear its note after you rename it back (doing it
    before the rename back doesn't clear the old name's entry).

### Vercel scoping

Most env vars are shared across Production + Preview with the same value. Two exceptions:

- **`DATABASE_URL` / `DATABASE_URL_UNPOOLED`** — different values per scope. Production points at the prod Neon project; Preview points at the dev Neon project (or per-PR Neon branches if branching is enabled). Add as two separate Vercel entries with non-overlapping scopes.
- **`AUTH_TRUST_HOST`** — same value (`true`), but only meaningful in Production + Preview (dev auto-trusts localhost).

---

## Open Issues / Tech Debt

### 🟢 Security: Password Validation — Implemented

Credential logins are verified against the client's `shared_password_hash` column. `auth.ts` `authorize()` calls `evaluateCredentialLogin()` (`lib/auth/credential-login.ts`), which checks the supplied password via `verifyPassword()` (`lib/auth/password.ts`). The earlier "any password works" behavior is gone. The preview-only test admin (`lib/auth/test-admin.ts`) bypasses this, but only when the `TEST_ADMIN_*` env vars are set in a Preview deploy — it is inert in Production.

### 🟢 Google OAuth — Configured

GWS-only OAuth is wired up: `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` set in Vercel, `hd=avenuez.com` parameter on the provider, server-side `signIn` callback rejects non-`@avenuez.com` accounts as defense-in-depth, and the Google Cloud OAuth client's consent screen is set to Internal. Unlisted `@avenuez.com` staff are auto-provisioned as `INTERNAL_ANALYST` on `avenue-z` client.

### 🟡 Debug Logs in Production Code

`lib/hubspot/client.ts` has numerous `[forms-debug]` console.log statements added during active debugging of the "customers showing 0" issue in the Forms tab. These will spam production logs.

**Fix:** Once the customer-column issue is confirmed resolved, remove all `[forms-debug]` lines from `getFormSubmissionCounts`.

### 🟡 Commentary Server Actions Are Only Partly Tested

The commentary **pure logic** is well covered (`lib/commentary/*.test.ts`), as is the
RSC props boundary (`components/report-sections/commentary/index.test.tsx`) and panel
rendering. Who may call the four server actions in `app/actions/commentary.ts` is covered too
(`app/actions/commentary.access.test.ts`). Nothing exercises their `clientSlug` scoping or their
`isNull(deletedAt)` race guards.

That is the riskiest code in the feature — every recent security fix landed there
(`306aaaa` strip attribution, `a184063` null deletedAt/deletedBy, `ce3a605` client
scoping, `fcfafc8` write guards) — and it is the part with no regression net. The
approve path is the priority: its race guard is coupled to the
`report_commentary_no_deleted_approved` CHECK constraint, so a regression there throws
out of the action instead of returning a `Result`.

**Fix:** Add `app/actions/commentary.test.ts` covering, per action: a row from another client rejected
with `not found`, and a lost delete race returning `not found` rather than `{ ok: true }`.
See [`lib/commentary/ENGINEERS.md`](./lib/commentary/ENGINEERS.md#write-path).

---

## Open Issues

### HubSpot "Customers" Column Shows 0

In the Inbound Funnel → Forms tab, the `customers` column reads 0 despite confirmed customer records in HubSpot. Architecture has been corrected (customers now fetched via a separate paginated `EQ` query in Pass 2a, independent of the `IN`-based ICP/MCP query), but root cause has not been confirmed in production logs yet.

**To debug:** Run the app, navigate to the Forms tab, and check server logs for `[forms-debug]` output. Look for:
- `[forms-debug] customerEmails total: N` — should be > 0
- `[forms-debug] form emails count` — should match submission emails
- If `customerEmails total` is 0, the HubSpot lifecycle stage value may differ from `'customer'` (try `'Customer'` with capital C)

---

## Running Locally

```bash
cd /path/to/avenue-z-reporting
npm install

cp .env.example .env.local   # then fill in values from the team or the Vercel dashboard

# Set up the database (DATABASE_URL_UNPOOLED should point at the dev Neon project)
npm run db:migrate     # apply Drizzle migrations
npm run db:seed        # seed the avenue-z + renaissance clients and users

npm run dev
# Open http://localhost:3000
# Log in with Google (@avenuez.com) or a seeded client credential.
```

---

## Key Conventions

1. **All data fetching is server-side.** No API keys ever reach the browser. Use Server Components, Server Actions, or API routes.
2. **The database is the source of truth.** Never hardcode client names, slugs, or identifiers; read them via `lib/db/queries.ts` (always `await`).
3. **Every report section is wrapped in `<ErrorBoundary>`** (see `components/report-sections/error-boundary.tsx`). A failed data fetch must never crash the full report page.
4. **HubSpot CRM Search calls must be sequential**, not parallel — the API rate-limits to ~4 req/s and will 429 under concurrent load.
5. **`react cache()`** is used in HubSpot and GA4 clients to deduplicate identical calls within a single server render pass.
6. **`enabledReports` on the client row** (DB) controls which tabs appear in both the dashboard and portal. Never render a section for a report not in that array.

---

## Roles

```
INTERNAL_ADMIN    → All clients, all reports, admin actions (e.g. manage connections)
INTERNAL_ANALYST  → All clients, all reports; read-only on the Reports product + admin actions
                    (MAY still edit configurable dashboards — see lib/dashboard/permissions.ts —
                    and save a client's AEO Overview KPIs via setAeoKpis, app/actions/aeo-kpis.ts)
CLIENT_ADMIN      → Own client only: auth hub + all enabled reports
CLIENT_VIEWER     → Own client only: enabled reports, read-only
```

Role and client are set at sign-in and re-read from the database on every request (`getClientByEmail`, in `lib/auth/jwt-callback.ts`). A password session is for one client: a user moved to another client signs in again.
