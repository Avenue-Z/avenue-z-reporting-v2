# Avenue Z Reporting Platform — CLAUDE.md

> Canonical reference for Claude Code. Read this fully before writing any code.

> ## 🚨🚨 ACTIVE TEMPORARY CHANGE: MUST BE REVERTED 🚨🚨
>
> **What.** A Place for Mom (`a-place-for-mom`) has `dash_social_config.reportingMonths.opensOnDay = 8` on
> **staging and production**, plus a `temporaryChange` note on the same object saying so. The same write moves
> `clientMonths` from 2 to 3, so clients keep September when November opens (Jasmine, 2026-12-04). It runs on or after
> 2026-12-08 New York only, because 3 months before then would show August. Nothing else on the row changed.
> `clientMonths` 3 is NOT part of the revert: it stays until the permanent "every month from September" setting replaces it,
> which must be live before 2027-01-12 (December opens then, and with 3 months September would drop).
>
> **Why.** A one-month exception: November 2026 opens to APFM's clients on every Organic Social tab at 00:00 New York on
> Tuesday 2026-12-08, instead of Monday 2026-12-14 (the default open day is the 12th, and Dec 12 is a Saturday). It is a
> database setting, not code (`opensOn`, `lib/organic-social/reporting-months.ts`), so the repo does not show it anywhere
> else. November's lock day is unchanged (Friday 2026-12-04, the earlier of the lock day and the open day, `lockOn` in
> `lib/organic-social/lock-day.ts`).
>
> **Revert window: on or after Monday 2026-12-14, before Friday 2027-01-08.** Remove only `opensOnDay` and `temporaryChange` from
> APFM's `reportingMonths` on both databases with the guarded script's `--rollback` (it lives with the other private
> production scripts, `apfm-nov-open-day-2026-12.mts`). Reverting before Dec 14 hides November from APFM's clients again
> until Dec 14. Leaving it past Jan 7 opens December on Jan 8 instead of Jan 12.
>
> **Tripwire.** `lib/organic-social/temporary-change-tripwire.test.ts` fails on purpose from 2026-12-14 (New York), in every
> local test run and every CI run, until the revert is done. After the revert, delete that test and this banner in one PR.

---

## What This Is

A white-labeled, multi-client marketing reporting platform. It is a
**presentation and routing layer** over multiple marketing data sources, and it
hosts **two products** that share one spine (Neon Postgres + Drizzle, Auth.js v5,
and the per-client `clients` row):

1. **Reports** (client-facing) — per-client, multi-section report pages
   (`components/report-sections/`) shown to the Avenue Z team at `/dashboard`
   and to clients at `/portal/[clientSlug]`, gated by the client's
   `enabledReports`. Onboarding guide: [`ENGINEERS.md`](./ENGINEERS.md).
2. **Configurable dashboard** (internal) — a JSON-configured, drag-and-arrange
   grid of data blocks stored in `clients.dashboard_config`, authored in the
   browser with no deploy. Architecture: [`lib/dashboard/ENGINEERS.md`](./lib/dashboard/ENGINEERS.md).

> **Which docs are canonical?** [`README.md`](./README.md) has the full
> Documentation Map. In short: this file, `README.md`, `ENGINEERS.md`, and
> everything under `lib/dashboard/` are **current**; `Guides/claude.md` and
> `Guides/progress.md` are **archived** and describe a superseded architecture —
> do not follow them.

**Data sources.** GA4, Google Search Console, HubSpot, Peec AI, and Profound AI
are queried via their **native APIs** (`lib/ga4`, `lib/gsc`, `lib/hubspot`,
`lib/peec`, `lib/profound`). The **Supermetrics Data API** (`lib/supermetrics`)
backs **only** the paid/social ad sections — Paid Search (`lib/paid-search`),
Meta (`lib/meta`), and LinkedIn (`lib/linkedin`) — plus the configurable
dashboard's Supermetrics adapter. Supermetrics is **not** the single data layer,
does **not** handle auth, and its Branded Authentication has been removed;
platform connection state is derived from environment variables.

**No external auth service fees.**

Two audiences:

1. **Internal (Avenue Z team)** — full access to all clients, all reports
2. **Clients** — permissioned, scoped view of their own data only

The **Authentication Hub** (a feature of the Reports product) shows per-platform
connection status (`CONNECTED` / `NOT_CONFIGURED`) driven by environment variables.

---

## Tech Stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | **Next.js 16 (App Router)** | RSC, API routes, proxy.ts |
| Language | **TypeScript** | Strict mode |
| Auth | **Auth.js v5 (NextAuth)** | Free, no vendor, credentials + Google provider |
| UI | **shadcn/ui** | Copy-paste, Tailwind-native |
| Charts | **Tremor + shadcn/ui Charts** | Both on Recharts; Tremor for KPI cards, shadcn for time-series |
| Styling | **Tailwind CSS v4** | Required by both Tremor and shadcn |
| Database | **Neon Postgres + Drizzle ORM** | Stores clients + users; helpers in `lib/db/queries.ts` |
| Deployment | **Vercel Pro** | ~$20/month per dev seat |

**Total monthly cost: ~$40–60/month** (Vercel Pro for 2–3 devs). Everything else is free or open source.

---

## How Auth Works

Auth.js v5 handles **who can log in to this app**. It does not handle
Supermetrics permissions — those are managed by Supermetrics workspaces.

### Setup (`auth.ts`)

```typescript
import NextAuth from 'next-auth'
import Google from 'next-auth/providers/google'
import Credentials from 'next-auth/providers/credentials'
import { getClientByEmail } from '@/lib/db/queries'

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Google,               // Avenue Z internal team (@avenuez.com domain)
    Credentials({ ... }) // email/password fallback for clients
  ],
  callbacks: {
    async session({ session, token }) {
      const clientConfig = await getClientByEmail(token.email) // async — DB-backed
      session.user.role = clientConfig?.role ?? 'CLIENT_VIEWER'
      session.user.clientSlug = clientConfig?.slug ?? null
      return session
    }
  }
})
```

### Route Protection (`proxy.ts`)

`middleware.ts` has been removed. Route protection now happens in `proxy.ts`
combined with NextAuth's JWT callback. The conceptual model is the same:
unauthenticated requests redirect to `/login`, internal routes (`/dashboard`)
require `INTERNAL_ADMIN` or `INTERNAL_ANALYST` role, and client portal routes
(`/portal/[clientSlug]`) are scoped to the session's `clientSlug`. Role and
`clientSlug` are set at sign-in and re-read from the database on every request
(`getClientByEmail`, once per render, in `lib/auth/jwt-callback.ts`), so a
removed or moved client user loses the old access on their next request; staff
with no row keep the default `INTERNAL_ANALYST` view.

---

## Client Configuration (Neon Postgres + Drizzle ORM)

Clients and users now live in a Neon Postgres database. There is no static
config file.

**Schema and types** — `lib/db/schema.ts` contains the Drizzle table
definitions for `clients` and `users`, the `clientRole` enum, and the inferred
TypeScript types (`Client`, `User`, `ClientRole`, `ReportSlug`, `PRConfig`).
These types are the source of truth — read them for field names and shapes.

**Query helpers** — `lib/db/queries.ts` exports the three primary async helpers:
`getClientBySlug`, `getClientByEmail`, and `getAllClients`. All are wrapped in
`React.cache()` for per-render deduplication.

**Identifiers vs. secrets** — GA4 property IDs and GSC site URLs are
identifiers stored directly in DB columns (`ga4_property_id`, `gsc_site_url`).
HubSpot access tokens are secrets: the DB column `hubspot_token_env_var` stores
only the _name_ of the env var; the value stays in the environment.

**To onboard a new client:** insert a row into the `clients` table and one or
more rows into the `users` table (via Drizzle Studio, the Neon dashboard SQL
editor, or a future admin UI). If the client uses HubSpot, also add the
`HUBSPOT_ACCESS_TOKEN_<CLIENT>` env var to Vercel and set `hubspot_token_env_var`
in the DB row to that var name. No code change, no redeploy required for the
data entry itself.

---

## Supermetrics Integration

Supermetrics provides data for the **paid/social ad channels only** — Paid
Search (Google Ads), Meta, and LinkedIn (plus Shopify at the data layer).
Everything else (GA4, GSC, HubSpot, Peec, Profound, News API) uses native APIs.
Only the **Data API** is used.

### Base URL

```
https://api.supermetrics.com/enterprise/v2
```

### Data API — `smQuery()`

`lib/supermetrics/client.ts` exposes one server-side helper, `smQuery()`. The
caller passes the per-client API key in — read from the env var named in the
client's `sm_api_key_env_var` column. `smQuery()` does **not** look the client
up itself.

```typescript
// lib/supermetrics/types.ts
export interface SmQueryParams {
  apiKey: string
  dsId: string               // a DS_IDS value
  dsAccounts: string         // the Supermetrics account id for this client
  fields: string[]
  dateRange: string          // 'YYYY-MM-DD,YYYY-MM-DD'
  filters?: string
  settings?: Record<string, unknown>
  maxRows?: number
}
export interface SmResult { header: string[]; rows: string[][] }
```

`smQuery()` POSTs to `/query/data/json`. Normal queries respond synchronously
with the data array; large/queued queries return a `schedule_id` without data,
and the helper polls `/query/data/json/{schedule_id}` until the data appears
(~60s ceiling via `maxPolls`) or throws `SmTimeoutError`. Each request has a
15s hang guard (`REQUEST_TIMEOUT_MS`, via `AbortController`; callers needing
more pass `timeoutMs`, as every Salesforce *pipeline* query does — the contact
queries in `lib/salesforce/contacts.ts` still take the default) and bounded retries for
the three transient cases: HTTP 429, HTTP 5xx, and socket-level failures. 429
and 5xx honor `Retry-After` when present; a 4xx is an answer and is never
retried, and neither is our own abort. Rows are keyed by canonical `field_id` (from
`meta.query.fields`), not the display-name header row; `parseSmRows(result)`
turns the `{ header, rows }` shape into objects.

Each channel wraps `smQuery()` in its own `base.ts` (which resolves the key +
account from the DB and applies field mapping); report sections call those
wrappers, never `smQuery()` directly. The real pattern:

```typescript
// lib/paid-search/base.ts
import { smQuery, parseSmRows, DS_IDS } from '@/lib/supermetrics/client'
import { getClientBySlug } from '@/lib/db/queries'

export async function awQuery(slug: string, fields: string[], dateRange: string) {
  const client = await getClientBySlug(slug)
  const cfg = client?.paidSearchConfig
  const envVar = client?.smApiKeyEnvVar
  if (!cfg || !envVar) throw new Error(`paid_search_config / sm_api_key_env_var missing for ${slug}`)
  const apiKey = process.env[envVar]
  if (!apiKey) throw new Error(`Missing env var ${envVar}`)

  const result = await smQuery({
    apiKey,
    dsId: DS_IDS.GOOGLE_ADS,
    dsAccounts: cfg.googleAdsAccountId,
    fields,
    dateRange, // 'YYYY-MM-DD,YYYY-MM-DD'
  })
  return parseSmRows(result)
}
```

### Data Source IDs (`ds_id`)

Live values in `lib/supermetrics/constants.ts` — only the channels in use.
Never hardcode the raw strings in components. (`constants.ts` also exports
`SM_TIME_DIMENSION`, the per-DS day/week/month field-id map.)

```typescript
// lib/supermetrics/constants.ts
export const DS_IDS = {
  GA4:         'GAWA',
  GOOGLE_ADS:  'AW',
  META:        'FA',
  LINKEDIN:    'LIA',
  SHOPIFY:     'SHP',
} as const
```

### Branded Authentication — removed

Earlier versions used Supermetrics Branded Authentication (login links) so
clients could connect ad accounts under Avenue Z branding. **This has been
removed:** `lib/supermetrics/auth.ts` is now an empty deprecated stub, and the
`createLoginLink()` / `getConnectionStatus()` helpers no longer exist. Platform
connections are configured via **environment variables** — the Connections page
(`app/dashboard/connections`) and the per-client Auth Hub show a `CONNECTED` /
`NOT_CONFIGURED` status based on whether the relevant env var is set. The
`app/api/auth/supermetrics-callback` route remains but is vestigial. The
Supermetrics Management API is not used.

---

## Directory Structure

```
/app
  /login                                        # Auth.js sign-in page
  /unauthorized                                 # Access denied

  /dashboard                                    # Internal Avenue Z view
    /page.tsx                                   # Client list
    /[clientSlug]/page.tsx                      # Per-client overview
    /[clientSlug]/auth/page.tsx                 # Manage platform connections
    /[clientSlug]/reports/[reportSlug]/page.tsx

  /portal                                       # Client-facing view
    /[clientSlug]/page.tsx                      # Their report home
    /[clientSlug]/auth/page.tsx                 # Connect their accounts
    /[clientSlug]/reports/[reportSlug]/page.tsx

  /api
    /auth/[...nextauth]/route.ts                # Auth.js handler
    /auth/supermetrics-callback/route.ts        # Post-OAuth redirect

/components
  /charts/                                      # Tremor + shadcn chart wrappers
  /report-sections/                             # One folder per report section
  /auth-hub/                                    # Platform connection card grid
  /layout/                                      # Shell, sidebar, nav, header

/lib
  /db/
    client.ts                                   # Drizzle client singleton (Neon serverless)
    schema.ts                                   # Table definitions + inferred TS types
    queries.ts                                  # Async helpers: getClientBySlug, getClientByEmail, getAllClients
  /supermetrics/
    client.ts                                   # smQuery() Data API helper + parseSmRows
    auth.ts                                     # deprecated empty stub (Branded Auth removed)
    constants.ts                                # DS_IDS (GA4, GOOGLE_ADS, META, LINKEDIN, SHOPIFY)
    types.ts                                    # SmQueryParams, SmResult, error classes

/drizzle/                                       # Auto-generated SQL migrations (committed to git)
/scripts/
  seed.ts                                       # One-time seed of initial client/user data

auth.ts                                         # Auth.js v5 config
proxy.ts                                        # Route protection (replaces middleware.ts)
```

---

## Report Section Specs

All report pages share a common shell:

- Client logo + name in header
- Global date range picker (passed as prop to all sections)
- Section navigation tabs (only showing `enabledReports` from client config)
- Export button (PDF/CSV)
- "Data as of [timestamp]" from last Supermetrics query

Each report section is a self-contained React Server Component in
`/components/report-sections/[slug]/`. It receives `clientSlug: string` and
`dateRange: string` as props and fetches its own data server-side.

---

### `exec-summary` — Executive Summary

The one-page leave-behind for leadership.

**Metrics:** Total Impressions, Clicks, Spend (paid channels), Sessions,
Users, Conversions (GA4), Email Opens & Revenue, Blended ROAS or CPA,
MoM / prior period comparison for each KPI

**Components:** Tremor `Metric` + `BadgeDelta` KPI card grid, `AreaChart`
trend lines, summary comparison table

---

### `ga4` — Web Analytics

Full website performance view.

**Metrics:** Sessions, Users, New Users, Bounce Rate, Avg Session Duration,
Pages/Session, Goal Completions, Conversion Rate, Top Pages, Traffic by
Channel, Device breakdown

**Components:** Line chart (sessions over time), bar chart (channel
breakdown), data table (top pages), donut chart (device split)

**Supermetrics:** `ds_id: DS_IDS.GA4`

---

### `meta-ads` — Meta Ads

Facebook/Instagram paid media performance.

**Metrics:** Impressions, Reach, CPM, Clicks, CTR, CPC, Spend, Conversions,
CPA, ROAS, Frequency

**Components:** Bar chart (spend vs conversions), line chart (CTR over
time), KPI cards, campaign-level data table

**Supermetrics:** `ds_id: DS_IDS.META`

---

### `google-ads` — Google Ads

Search/Display/PMax campaign performance.

**Metrics:** Impressions, Clicks, CTR, CPC, Spend, Conversions, CPA,
Conversion Rate

**Supermetrics:** `ds_id: DS_IDS.GOOGLE_ADS`

---

### `email-marketing` — Email Marketing

Mailchimp, Klaviyo, or HubSpot channel performance.

**Metrics:** Sends, Deliveries, Open Rate, Click Rate, Unsubscribes,
Revenue (e-commerce), Top Campaigns

**Components:** Bar chart (sends vs opens), line chart (open rate trend),
campaign table

---

### `blended-performance` — Blended / Cross-Channel

Full-funnel unified view across all active channels.

**Metrics:** Total Spend by channel, Blended CPA, Blended ROAS, Impression
share by channel, Conversion attribution by channel

**Components:** Stacked area chart (spend by channel over time), donut
(spend share), funnel chart (impressions → clicks → conversions)

---

## UI & UX Conventions

- **Chart palette:** Define a single `CHART_COLORS` constant in
  `lib/constants.ts` and use it across all charts for consistency
- **Loading states:** Every report section must have a skeleton loader
  (Tremor has these built in)
- **Empty states:** When a platform is not connected, show a prompt card
  linking to the Auth Hub — never show an error
- **Error states:** Wrap each report section in a React Error Boundary;
  a failed Supermetrics query must never crash the full report page
- **Date range:** Default to `last_30_days`; persist in `localStorage`
  per client slug
- **Component split:** Use Tremor `Card`, `Metric`, `BadgeDelta`, `Text`
  for KPI cards. Use shadcn/ui `AreaChart`, `BarChart` for time-series data.

---

## Environment Variables

The complete, annotated list is **[`.env.example`](./.env.example)** (the single
source of truth — `cp .env.example .env.local`). Per-integration notes and Vercel
Production/Preview scoping live in [`ENGINEERS.md`](./ENGINEERS.md#environment-variables).
Do not re-list env vars here — add new ones to `.env.example` so they aren't
documented in three places and left to diverge.

Key principle (see **Client Configuration** above): per-client **identifiers**
(GA4 property IDs, GSC site URLs) live in DB columns; per-client **secrets**
(HubSpot tokens) stay in env, and the DB stores only the env-var *name* pointer.

---

## Development Rules for Claude Code

1. **All Supermetrics API calls are server-side only.** Never call from a
   Client Component. Use Server Components, Server Actions, or API routes.

2. **`ds_id` values live in `lib/supermetrics/constants.ts`.** Never
   hardcode `"GAWA"`, `"FA"`, etc. in components.

3. **Client data lives in the database.** Use `lib/db/queries.ts` to read
   (always async — add `await`). To write, use Drizzle Studio or the Neon
   dashboard SQL editor. Schema and inferred TypeScript types are in
   `lib/db/schema.ts`. Never hardcode client names, slugs, or identifiers.

4. **Each report section is a self-contained RSC** in
   `/components/report-sections/[slug]/`. Props: `clientSlug` and
   `dateRange`. Data fetching happens inside the component.

5. **Wrap every report section in a React Error Boundary.** One failed
   Supermetrics query must never take down the whole report.

6. **Type all Supermetrics responses** in `lib/supermetrics/types.ts`.
   No `any`.

7. **Check `enabledReports` from client config** before rendering a report
   tab. Don't show sections a client hasn't been configured for.

8. **Build one section at a time.** Scaffold the shell first (layout,
   nav, date picker), then wire in real data section by section.

9. **Connection state is derived from environment variables**, not Supermetrics
   Branded Auth (removed). A platform shows `CONNECTED` when its configuring env
   var is set, otherwise `NOT_CONFIGURED`.

---

## Branch Flow & Promotion Pipeline (canonical, required every session)

Work flows `feature → dev → staging → main`. Each hop is a gate with a distinct
purpose. The one mistake we do NOT repeat: merging a feature straight into `dev`
before it has been code-reviewed on its own PR. FB-067 did exactly that (merged
to dev via PR #139 before the review PR), and that is what we are correcting.

**Stage 1: feature branch off `dev` (code review gate).**
Every feature is built on its own branch cut from `dev`, and every feature gets
its own PR for code review. ALL code changes and reviewer feedback happen on
that PR BEFORE anything reaches `dev`. Nothing merges to `dev` until the code
review is done on the PR and every piece of feedback is accounted for. Do NOT
merge to `dev` first and review after.

The reviewers on the Stage-1 PR are Paul and Thomas. CI (type-check, tests)
must be green on the PR before it merges to `dev`, and every reviewer comment
must be resolved on the branch first.

The code-review artifact is a standalone review-record doc, same format Paul
used for the FB-065/FB-066 review (template: PR #138 `docs(review): FB-065/FB-066
Profound sentiment code review record`). It is a markdown file at
`docs/qa/<feature>-code-review.md`, opened as its own PR off `dev`, titled
`docs(review): <feature> … code review record`. The review PR changes NO code;
fixes are follow-ups. It is written against the FEATURE BRANCH (it cites the
feature-branch diff range) and is the gate that must clear before the feature
merges to `dev`, not a record written after the fact. Faithful skeleton:
- **Header:** exact scope, meaning the feature PR(s)/commits under review and
  the precise diff range (e.g. `097b811^..2024b56`, "no unrelated code"), plus
  one line stating no code is changed in this doc.
- **§1 How it works:** comprehension summary. Where every number comes from
  (which endpoint, formula, filter), so a client question ("how is this sourced
  / ranked / calculated?") is answerable straight from the doc.
- **§2 Verification method:** how each finding was actually probed, not just
  read (static anchor confirmed at the stated line, logic executed in a
  throwaway probe spec, external-API triggers flagged rather than asserted).
- **§3 Findings table:** columns `# | Sev | Status | Location | Finding`.
  Sev legend: **●** correctness, **○** cleanup/convention. Status legend:
  CONFIRMED (proven in-tree) / PLAUSIBLE (code assumption confirmed, external
  trigger unverified). Location is `file:line`.
- **§4 Detail:** one block per finding: the mechanism, then a suggested fix.
- **§5 Blast radius:** REQUIRED, never omit. Which clients this actually reaches
  and by what mechanism, whether any client needs telling before a changed
  number ships, and if the change is per-client, why that is correct. See
  **Blast Radius Check** below for why this is its own section: a ticket named
  after one client is not evidence the fix is scoped to that client.
- **§6 Follow-ups:** the fixes, tracked separately (not applied in the review
  PR), bucketed (e.g. Correctness / Needs a live call first / Decide together /
  Cleanup), noting which block the ship and which is highest-value.

**Stage 2: `dev → staging` (integration testing).**
Once `dev` holds the reviewed changes with all feedback accounted for, it feeds
`staging`. Integration testing = do the features work together correctly on the
combined build (data flows, no cross-feature regressions), not just each one in
isolation.

**Stage 3: `staging` (stakeholder QA).**
`staging` is where the stakeholder (Tina) QAs the build and confirms it all
works as intended. If any feature or change is requested there, that feature
goes back to its feature branch, gets reworked, and must pass the upstream gates
again (code review, then dev, then integration testing) to return to `staging`.

**Stage 4: `staging → main` (functional testing).**
From `staging` the build promotes to `main`. Functional testing = does the whole
product do what the spec and stakeholder signed off on, end to end, on a
prod-like build. The `main`-merge self-review gate below still applies on top of
this, and we never merge to `main` without Thomas's explicit go-ahead.

**No hotfix fast lane.** Every fix, including a production-critical bug on
`main`, starts on a feature branch off `dev` and walks all four stages. There is
no shortcut straight to `main`.

---

## Code Review & Merge Process (required before anything merges to `main`)

Every change that goes into `main` must pass a self-review first. This is not a
line-by-line audit — it is a comprehension gate. The point is that whoever
merged the code can explain *why it works* when a client or teammate asks,
so we never end up in a "Tina asked how AIVX was ranked and we didn't know"
situation again.

**The process:**

0. **Run the Blast Radius Check** (own section below). Which clients does this
   reach, and does a changed number need flagging before it ships? Required in
   every review, at every stage.

1. **Understand the implementation.** Read through the code/implementation on
   the branch until you have a solid grasp of the general *why* — how the pieces
   fit together and the logic behind them. You do NOT need to be able to say
   "line 42 does X"; you DO need to explain how a metric is derived, where a
   number comes from, and why the approach was chosen. If a client could
   plausibly ask "how is this calculated / ranked / sourced?", you must be able
   to answer it from this review.

2. **Write a review comment on the PR** outlining that understanding — a short
   plain-English summary of what the change does and the reasoning/data behind
   any non-obvious metric or logic. This is the artifact that proves the
   comprehension gate was met.

3. **Apply the `self-reviewed` label** to the PR once the comment is posted.

4. **Merge** — but only once the `self-reviewed` label is on AND all other
   correctness checks (type-check, tests, any CI) pass. The label without green
   checks is not enough; green checks without the label is not enough.

**Never merge to `main` without an explicit go-ahead from Thomas**, even when
the self-review and checks are green. The self-review is a prerequisite for
merging, not a license to merge on your own.

---

## Blast Radius Check (required in EVERY code review, every stage)

**Almost nothing in this repo is per-client. Assume a change ships to every client
until you have proven otherwise, and say so explicitly in the review.**

This is easy to get wrong because tickets arrive named after one client ("Renaissance
Focus", "Bristol is seeing…"), which reads as if the fix is scoped to that client. It
almost never is. A change reviewed as if it were one-client, then shipped to all, is how
a client sees numbers move without warning.

### Why: the platform is shared by construction

| Surface | Shared or per-client | Proof |
|---|---|---|
| Section templates | **Global.** One row per section for the whole platform | `section_slug` is the PRIMARY KEY of `section_templates` (`lib/db/schema.ts`). No client column exists, so per-client templates are not representable. |
| Template lookup | **Global** | `getSectionTemplate(section)` takes no client argument (`lib/db/queries.ts`). |
| Template fallback | **Global** | `const template = dbTemplate ?? PEEC_TEMPLATE`, a single constant. |
| Bespoke parts | Escape hatch exists, **currently unused** | `BESPOKE_PARTS` is `{}` (`parts/bespoke/registry.ts`). |
| Per-client overrides | Real, but **layout only** | `clients.report_section_config` controls order, hidden, labels, thresholds, extraParts. It has **no lever for business or matching logic**. |
| `lib/**` helpers | **Global, and below the template layer entirely** | Not parts, not template entries, not overridable. |

The trap: a defect in `lib/**` is invisible to the override system. You cannot fix it for
one client, and you cannot get it right for one client and wrong for another. It lands
everywhere at once.

Genuinely per-client surfaces are narrow: DB columns on the `clients` row (`pr_proof_sheet_id`,
`pr_proof_column_map`, `ga4_property_id`, `gsc_site_url`, the `*_config` jsonb columns,
`enabled_reports`), and `report_section_config` for layout. If your change is not in one
of those, it is global.

### What every review must state

Answer these in the review comment. Not implied, written down:

1. **Which clients does this actually reach?** Name the mechanism (shared `lib/`,
   global template, per-client column), do not assert it from the ticket title.
2. **If it changes a number a client already saw, does anyone need telling before it
   ships?** A metric that silently drops is a client-trust problem, not just a diff.
3. **If it is genuinely per-client, why is that correct?** Truth and correctness
   requirements should never be per-client configurable. Styling and layout can be.

Worked example: `docs/official-feedback/tina-2026-07-20-pr-changes.md` §8. Ticket was
filed as "Renaissance Focus"; the defect was in `lib/pr-proof/matchback.ts` and affected
every client with a PR Proof sheet.

---

## Roles Reference

```
INTERNAL_ADMIN    → Full access: all clients, auth hub, all reports
INTERNAL_ANALYST  → All clients + all reports; read-only on the Reports product & admin actions.
                    Exception: MAY edit configurable dashboards (all internal staff can —
                    see canEditDashboard in lib/dashboard/permissions.ts), and MAY save a
                    client's AEO Overview KPIs (setAeoKpis, app/actions/aeo-kpis.ts).
CLIENT_ADMIN      → Full access to own client: auth hub + all enabled reports
CLIENT_VIEWER     → Read-only: own client's enabled reports only
```

Role is derived at sign-in from a DB lookup (`getClientByEmail` in `lib/db/queries.ts`)
and re-read from the database on every request (`lib/auth/jwt-callback.ts`), so a
removed or moved client user loses the old access on their next request. The minted
service cookie and the preview test admin have no user row and are left as they are.

---

## Known Follow-ups: Organic Social annotations (from PR #252)

- [ ] **The Net New Followers tile and the v2 Follower Growth Graph use different windows for the
  same metric** (review of the annotations build, #252). The tiles send the Eastern window
  (`isoRangeTz`, `lib/organic-social/headlines.ts:20`; the outline tiles on #255 the same way),
  while the v2 graphs send the UTC month (`lib/organic-social/followers.ts:35`), which is the
  window Top Content uses so a day on the chart and the post behind it agree. So adding up the
  plotted daily gains does not always equal the tile above them. Measured on real August data for
  the three clients: 0 to 4 followers per channel, which is nothing on a large account and up to a
  third of the total on a small one. Fixing it means giving the tiles the same window, which
  changes what Renaissance requests, so it needs its own PR with a Renaissance proof; a
  client-scoped fix in the outline Data block alone would also work. Decide before the graphs go in
  front of a client.

- [x] **RESOLVED in #283: the trend charts follow the server per day.** Hides follow each new answer per day,
  with an override held only until an answer agrees (never one hash over the whole answer), and both report
  pages note the Suspense key the legend still relies on. `trends.identity.test.tsx` pins it. History: the
  chart seeded its hidden days once per view, so a new answer under the same key was not picked up.

## Known Follow-ups — Configurable Dashboard (from PR #108 review)

> **Feature overview:** for how the configurable dashboard actually works
> (blocks → bindings → resolvers → adapters → UI, caching, sharing), see
> [`lib/dashboard/ENGINEERS.md`](lib/dashboard/ENGINEERS.md). This section is
> only the open bug/tech-debt list.

Tracked tech-debt / latent bugs surfaced reviewing the configurable dashboard.
Fixed in `fix/tw-cache-key-and-leaf-concurrency`: the Triple Whale grouped/series
cross-client cache-key collision and the sequential leaf current/compare fetches.
Still open:

- [ ] **Shopify grouped/series `GROUP BY` clause order** — `resolveShopifyGrouped`/
  `resolveShopifySeries` append `GROUP BY` to `b.query`, but catalog metrics like
  New Customers / Returning Customers / New Subscriptions already contain a `WHERE`,
  producing `…WHERE … GROUP BY …` which is invalid ShopifyQL. Any Shopify bar/line
  block on a `WHERE`-bearing metric errors. Build the query with correct clause order
  instead of string-appending. (`lib/dashboard/adapters/shopify.ts`)
- [ ] **`alignSeries` joins prior values by array index, not date** — when current and
  compare ranges have different bucket counts (e.g. 28- vs 31-day months, gap days),
  every prior point after a gap maps to the wrong date. Join by bucket date / gap-fill.
  (`lib/dashboard/group-join.ts`)
- [ ] **Supermetrics 15s request timeout also caps large synchronous queries** — a wide
  grouped/series query (`max_rows` 10000) that legitimately takes >15s now throws
  `SmTimeoutError`. Consider a higher cap for the submit call or only bounding the poll
  loop. (`lib/supermetrics/client.ts`, `REQUEST_TIMEOUT_MS`)
- [x] **Role-doc drift — RESOLVED.** The Roles Reference now states `INTERNAL_ANALYST`
  is read-only on the Reports product + admin actions but MAY edit configurable
  dashboards, matching `canEditDashboard` in `lib/dashboard/permissions.ts`. The
  wording in `README.md`, `ENGINEERS.md`, and `lib/dashboard/ENGINEERS.md` was
  reconciled to match.
- [ ] **`keyHash` duplicated in 4 files** (`adapters/{supermetrics,shopify,triplewhale}.ts`,
  `app/actions/dashboard.ts`) — extract one shared helper to avoid divergence.
- [ ] **`twSql` masks a malformed success payload as empty** — `{success:true, data:null}`
  returns `[]` → surfaces as "no-data" rather than an error worth alerting on.
  (`lib/triplewhale/client.ts`)

## Known Follow-ups: Organic Social outline tabs (from PR #255)

- [ ] **Validate the client's own Instagram handle when it is saved, instead of inferring trust
  from that month's post authors.** `handleMatchesNoAuthor`
  (`lib/organic-social/outline-top-content.ts:62`) distrusts a stored handle whenever the window's
  Instagram posts carry authors and none is that handle, then falls back to the `#ad` rule. Paul
  raised (PR #255, 2026-09-23) that this distrusts a CORRECT handle in any month whose only posts
  are partner collabs, which puts collab posts without `#ad` into the client's owned Top 5. (Since
  #358 this reaches Renaissance too once its handle is saved: top-content@2 then splits by author, so a
  window in which Renaissance posted only collabs drops the handle and its co-authored posts without
  `#ad` go back to Organic. Paul, #358 review.) He is
  right, and his suggested narrowing (distrust only when there is exactly one distinct author)
  **cannot be implemented**: a renamed account with one partner collab, and a correct handle in a
  month of partner collabs, need opposite answers and the rule cannot tell them apart, because it
  only ever compares an author name to the handle for equality, so renaming every name at once
  cannot change its answer, and renaming is the only difference between the two cases. (An earlier
  version of this entry said the two hand the function "identical input". They do not: what
  matched was a summary the test itself computed. Paul's correction, 2026-09-23. His narrowed rule
  did fix a collab month with several partners; it failed on a single partner, and on the rename
  case above.) The test
  `the own-handle rule cannot separate a rename from a month of partner collabs`
  (`lib/organic-social/outline-top-content.test.ts`) proves it, and `:38` in the same file is the
  existing case his rule would break. Validating at save time works because the handle can be
  checked against Dash directly rather than inferred from whoever happened to post. Write-path
  change in the switch-on script and the admin surface, so its own PR.

  **Before building that check, see whether Dash gives us a stable account id** (Paul, 2026-09-23).
  If `instagram_user` carries an id alongside the handle, store and match the id instead: a rename
  can then never make the stored value stale, and `handleMatchesNoAuthor` can be deleted outright
  rather than validated around. That removes this class of problem instead of managing it.

  It is genuinely unknown today, and here is why, so nobody re-derives it. `authorOf`
  (`lib/organic-social/post-author.ts`) reads only `instagram_user.handle` then `.username`,
  through a narrow cast, so the shape is never typed. Every `instagram_user` in the repo is a
  hand-written test fixture carrying `{ handle }` only (`fetch-top-content-author.test.ts:38`,
  `fetch-top-content-parity.test.ts:26`), so the tests cannot answer it. The one live probe that
  touched this object (`probes/collab-posts-authors.ts`, 2026-09-21) read the same two named fields
  and printed the derived handle, never the object or its keys, so its saved output does not
  contain the answer either.

  **The probe that settles it:** one read-only CONTENT call for a single Instagram post, printing
  `Object.keys(post.instagram_user)`. Do that before designing the save-time check, because the
  answer decides whether it is "validate a handle" or "store an id and stop caring".

- [ ] **The health sweep and cache warmer only reach the first platform tab for clients that hide
  Overview** (Paul, #255). The per-client loops in `app/api/health/sweep/route.ts:65` and
  `app/api/cache-warm/route.ts:114` build one Organic Social URL per client with no subsection, which
  for a client that hides Overview lands on its first platform tab only. Add the tabs from
  `organicSocialSubsections(client)` (`lib/constants.ts:207`) so every tab, and its outline Data
  request, is probed and warmed. Lock every number (#256) also edits the warmer; land this after it.
- [ ] **A single null metric still plots a zero on the YTD graphs** (review of the YTD build, #255).
  `buildOutlineKpis` (`lib/organic-social/outline-headlines.ts`) marks a month `noData` only when
  EVERY metric is null, and coerces each null to 0. So a month where Dash returns a null Total
  Followers but other metrics have values is not `noData`: the tile reads 0 and the YTD line drops
  to zero and back, which reads as a collapse rather than a gap. YTD cannot tell the difference (the
  null is gone before it sees it); the fix belongs in the tiles' builder, which the YTD work must
  not touch. Decide with the outline Data block, not here. Since the QA fixes (F3), a locked month
  can no longer store a null Total Followers; a live month still shows it as 0
  (`outline-headlines.ts:35`), and the YTD Views line reads a post-level metric
  (`lib/organic-social/metrics.ts:110,123,160,184`), so a blank there can still lock as 0.
- [x] **The YTD block fails all or nothing across up to 12 requests: RESOLVED** (PR #306). Every YTD
  version now sends at most three months at a time with the same requests, and no new month starts once one has failed
  (`lib/concurrency.ts`). A partial graph is still never drawn, by design.
- [x] **The timeout card tells a YTD viewer to shorten the date range: RESOLVED** (PR
  #306). `Fallback` takes an optional `timeoutText`; the YTD blocks pass "Taking longer than usual. Try
  again in a minute." Every other part's card is unchanged.
- [ ] **One Organic Social title rule instead of four copies** (from my own #255 work). The tab title
  rule lives in the two SPA routes (`pageTitle`, `app/dashboard/[clientSlug]/reports/page.tsx:176`,
  `app/portal/[clientSlug]/reports/page.tsx:212`) and the two deep-link routes (`reportName`,
  `app/dashboard/[clientSlug]/reports/[reportSlug]/page.tsx:107`,
  `app/portal/[clientSlug]/reports/[reportSlug]/page.tsx:127`), in two spellings held together by
  `lib/organic-social/deep-link-parity.test.tsx`. Hoist it into one helper next to
  `resolveOrganicSubsection` (`lib/constants.ts:220`). It edits routes on Renaissance's live path: its
  own PR, with the parity test as the guard.
- [x] **UGC posts without #ad compete for the owned top 5 on outline tabs: RESOLVED** (F1 in
  `docs/superpowers/plans/2026-09-24-qa-fixes.md`). The staging QA found a tagged post in an owned
  slot on two clients, the trigger this entry named. `top-content@3` now asks `fetchTopContent` to mark
  UGC (`markUgc`, `lib/organic-social/top-content.ts:194`), and `partitionByAuthor` sends a UGC post to
  Influencer Posts unless a team member stored another choice
  (`lib/organic-social/outline-top-content.ts:25`). UGC author fields stay unproven and unused.
- [ ] **A `top-content@3` client without locked months would still show tagged posts as owned in
  windows frozen earlier** (Paul, #267). The UGC fix above holds for every client on locked months,
  which skip the older freeze table (`lib/organic-social/frozen.ts:60`), and every client pinned to
  `top-content@3` today is one. A client pinned to it without `reportingMonths` is served the frozen
  snapshot of a finished window (`frozen.ts:74-75`). A window frozen before `markUgc`, or by
  `top-content@2` under the same key (`components/report-sections/organic-social/parts/top-content.tsx:67`),
  carries no `ugc` mark, so a tagged post falls back to the `#ad` rule. Post authors already have the
  same gap, which the part logs (`top-content-outline.tsx:24-26`). No `top-content@3` client is in
  this state, and nothing stops the pin. Since #358 Renaissance meets the same gap on top-content@2:
  once its handle is saved it splits by author with UGC marks, has no locked months, and its windows
  frozen before that (production, 2026-10-09: Instagram Sep, Aug, Jul; Overview Sep, Aug, Jul, Jun and
  two longer ranges) carry neither, so they keep the `#ad` split. Accepted for now: no data work on
  Renaissance's frozen rows (my decision, 2026-10-09; Paul, #358 review). Either refuse the `top-content@3` pin without `reportingMonths`, or re-freeze a window
  when the part version changes.
- [ ] **The Views on Reels failure log names only `kind=error` or `kind=timeout`** (same review).
  `components/report-sections/organic-social/parts/outline-data.tsx:24` does not say whether it was
  a 401, a 500 or a malformed answer. Add the error's name and status.
- [ ] **Renaissance's tiles still flip the change arrow on a negative prior; a decision for Thomas and Paul
  together** (from the QA fixes, F2 in `docs/superpowers/plans/2026-09-24-qa-fixes.md`; the outline clients'
  fallback tabs were fixed in #285 on 2026-10-01, so this is now Renaissance only). The outline tiles now use `outlineDelta`
  (`lib/organic-social/outline-delta.ts`), which divides by the size of the prior value. The shared
  `delta()` (`lib/organic-social/headline-build.ts:18-24`) still divides by the signed prior, so in a
  month after a net follower loss Renaissance's Net New Followers tile shows a red "down" arrow for a rise
  (an outline client's v1 fallback tab did too, until #285 gave it the size-based change, `basis: 'size'`). Fixing it changes what
  Renaissance renders, so Paul and I decide it together under the golden rule; `outline-delta.test.ts` pins
  today's behaviour so it cannot change by accident. Paul (#268) suggests choosing the signed or the
  size-based change by client (for example `hasReportingMonths`,
  `lib/organic-social/reporting-months.ts:75`, or the pinned part) instead of by builder, which would
  also fix an outline client's Overview card and X tab while Renaissance keeps today's arrow. That same
  change is the moment to keep the rule in one place (also Paul, #268): it has three copies today,
  `computeDelta` (`lib/metrics.ts:7`), `delta()` and `outlineDelta`, and a size-based option on
  `computeDelta` with the other two as thin wrappers would leave one.

## Known Follow-ups — GA4 / Web Analytics (from PR #210 review)

Surfaced reviewing the Web Analytics ↔ Overview channel-parity fix (PR #210).
Across five files that PR ordered the three channel queries by sessions desc,
added the share-of-total denominator
(`components/report-sections/ga4/channel-share.ts`), and made a channel absent
from the compare fetch render `—` instead of a fabricated zero
(`components/report-sections/ga4/channel-tabs-chart.tsx`). The items below were
deliberately left out of its scope so it stayed reviewable.

- [ ] **Source/medium drilldown cap fills from the highest-volume channels** —
  the `sessionDefaultChannelGroup, sessionSource, sessionMedium` query takes
  `limit: 150` ordered by sessions desc, so the cap is consumed by the biggest
  channels first. A low-volume channel still shown in the chart can come back
  with zero rows and silently render an empty hover breakdown (the panel is
  gated on `smEntries.length > 0`). The *query* is identical on both pages
  (`components/report-sections/ga4/index.tsx:220-223`,
  `components/report-sections/executive-overview/index.tsx:77`); the *exposure*
  is not. Overview draws channels from a `limit: 25` pool
  (`executive-overview/index.tsx:68`) and its By Conversion tab ranks across all
  25 rows with ≥20 sessions (`executive-overview/reshape.ts:254-257`; its volume
  tab slices to 10 via `VOLUME_DISPLAY_LIMIT`, `reshape.ts:172`, applied at
  `:250`), while ga4 feeds both of its tabs from a single `limit: 10` pool
  (`ga4/index.tsx:144`, consumed at `:371`, `:385`, `:580-582`). So channels
  ranked 11–25 by volume get a hover panel on Overview and can never render on
  ga4 — and those are exactly the low-volume channels the 150-row cap drops. A
  fix has to touch both pages, but the asymmetry sits in the exposure rather
  than the query, so a symmetric fix under-fixes Overview: it has strictly more
  channels able to reach the bug.

- [ ] **Eight rankable GA4 queries still take an arbitrary N** — `limit` without
  `orderBys` lets GA4 return *any* N rows, not the top N by sessions. Highest
  value first:

  - The two compare fetches on `pagePath` / `landingPage`
    (`components/report-sections/ga4/index.tsx:232`, `:242`) drive the Top Pages
    and Entry Pages delta arrows off an arbitrary slice. A page missing from the
    compare fetch renders **nothing** — no prior line and no arrow — because
    both are gated on `hasPrior`
    (`components/report-sections/ga4/top-pages-chart.tsx:210`, applied at `:258`
    and `:260-264`). A delta that silently vanishes is harder to catch in QA
    than a number that reads wrong, since nothing on screen looks broken.
    **"Just add `orderBys`" is the wrong fix here.** #210's channel fix was
    ordering *plus* widening the compare `limit` 10→25 (see the comment at
    `ga4/index.tsx:153-160`); §4 of `docs/qa/ga4-channel-parity-code-review.md`
    puts it plainly — "before ordering, a given channel's absence was luck.
    After ordering, absence became a rule." These page compare fetches are
    *already* at `limit: 25`, the same as their main queries (`:169`, `:176`),
    over a high-cardinality dimension, so ordering them alone converts a latent
    bug into a guaranteed one. Keying the compare to the current period's page
    set needs either a second round-trip or a `dimensionFilter` inList
    (`GA4DimensionFilter` is supported, `lib/ga4/types.ts:38`) — and both
    compare fetches sit in the same `Promise.all` as the current-period query
    (`ga4/index.tsx:118`), so either route serialises two fetches that run in
    parallel today. That structural cost is the reason this was scoped out, not
    an oversight. Fix it together with the absent-vs-zero item below.
  - The main `pagePath` / `landingPage` / `eventName` queries (`limit: 25`) —
    but see the `eventName` exception below.
  - The two 90-day "perennially popular" lookbacks (`ga4/index.tsx:246-252`,
    `:254-260`, `limit: 10`, unordered), which become `stalePagePaths` /
    `staleEntryPaths` (`:443-445`) and are used by the Rising toggle to
    **exclude** rows (`top-pages-chart.tsx:80`, `:99`). An arbitrary 10 of every
    page seen in 90 days makes that exclusion set arbitrary for any site with
    more than 10 pages in 90 days — i.e. effectively every client.
  - `country` (`ga4/index.tsx:212-214`, `limit: 150`) last, since it only bites
    above 150 countries, which is rare.

  The other three **unordered** `limit`-bearing queries in that same
  `Promise.all` are already correctly bounded and need nothing: the two
  `dimensions: ['date']` trend queries (`:126-128`, `:134-136`, `limit: 90`) and
  `dayOfWeek, hour` (`:204-206`, `limit: 200` against 168 possible
  combinations). Of the 14 `limit`-bearing queries in that block, 3 are ordered
  (`:144`, `:160`, `:222`) and 11 unordered; 11 − 3 correctly bounded = the
  eight rankable ones above.

- [ ] **Top Pages / Entry Pages still conflate "absent from the compare fetch"
  with "observed zero"** — `components/report-sections/ga4/top-pages-chart.tsx:207`
  reads `compareMap[row.page] ?? 0` and `:210` gates on `prior > 0`, so a page
  that genuinely had zero prior sessions and a page that simply missed the
  compare fetch are indistinguishable — both render nothing. PR #210 fixed
  exactly this in the channel twin (`const hasPrior = row.name in compareMap`,
  absent renders `—`: `ga4/channel-tabs-chart.tsx:189`, `:228`); Top Pages and
  Entry Pages never got the port. This is the actual defect behind the delta
  arrows above, so fix it alongside the compare-fetch width — widening the fetch
  without fixing the render still shows nothing for a page whose prior really
  was zero.

- [ ] **`eventName` cannot take a sessions-desc order** — the events query
  requests `eventCount, eventCountPerUser, keyEvents` and no `sessions` metric
  (`components/report-sections/ga4/index.tsx:196-198`), yet it sits in the
  rankable list above while the item below proposes hoisting one shared
  `SESSIONS_DESC_ORDER`. Applied together those two produce an invalid GA4
  request. This query needs `eventCount` desc; the shared sessions constant does
  not fit it.

- [ ] **Sessions-desc `orderBys` literal duplicated three times** — the merged
  Overview section defines `SESSIONS_DESC_ORDER`
  (`components/report-sections/executive-overview/index.tsx:29`, used at `:68`,
  `:76`, `:77`); the ga4 section pastes the literal at each of its three call
  sites (`components/report-sections/ga4/index.tsx:145`, `:161`, `:223`). Left
  duplicated on purpose while PR #210 was stacked on #207 so the rebase stayed
  trivial; now that #207 has merged there is no reason not to hoist a single
  shared constant, with `lib/ga4/` the natural home — nothing there defines one
  today (`lib/ga4/order-by.test.ts` exists but tests `buildRunReportRequest` in
  `client.ts`, so it is not the home for it). Mind the `eventName` exception
  above when applying it.

## Known Follow-ups: staff dashboard sidebar (from PR #250 review)

- [ ] **The staff sidebar receives whole client rows.** `app/dashboard/layout.tsx:19` passes
  `getVisibleClients()` rows into the client component `components/layout/sidebar.tsx`, which reads
  only `name`, `slug`, `logoUrl`, `enabledReports` and `hiddenReports`. Props cross the
  server-to-client boundary whether they render or not, so every other field of each visible
  client is sent to the browser too. PR #250 fixed the portal's twin of this with a trimmed mapper;
  give the dashboard sidebar the same treatment (a mapper to exactly the fields it reads, and a test
  that fails if a full row is passed back). Staff-only today. Its own PR, off `dev`.

## Known Follow-ups: Organic Social (from the October set reviews, PRs #247, #254 and #256)

- [ ] **Overview's frozen Top Content key ignores the client's channel set** (Paul, #247).
  `lib/organic-social/frozen.ts:54` keys Overview's frozen Top Content as `'ALL'`, so once a client's
  channel allowlist changes (TikTok joining in #247, say), a window frozen earlier keeps serving the
  old channel mix and disagrees with the platform tabs, with nothing on screen looking wrong. Fold
  the sorted channel set into the key. `frozen.ts` is on Renaissance's path, so changing the key
  changes Renaissance's cache: its own PR, with a Renaissance proof. (Clients on locked months stop
  reading this table once lock every number ships on #256; every other client still does.)
- [ ] **A failed Organic Social graph is never logged** (Paul, #254). On a platform tab the graph
  parts wrap their getter in `safe()` (`components/report-sections/organic-social/parts/shared.tsx:3`),
  which renders "Couldn't load this section." and logs nothing. On Overview,
  `channelErrorPolicy` (`lib/organic-social/metrics.ts:58`) returns the degrade value and the
  channel's series silently drops out. Log both with the client, channel and view. It runs on
  Renaissance's Overview, and #247 edits `metrics.ts`: its own PR, off `dev`, once #247 is in.
- [ ] **Dash windows use a fixed 04:00 UTC offset all year** (from Paul's #256 review; spec edge 27).
  `isoRangeTz` and `resolveCompareIso` (`lib/organic-social/base.ts`) append a fixed `T04:00:00Z`,
  which is New York midnight only in daylight time. From November to March every Organic Social
  window starts and ends at 11 PM New York the evening before, so a post in a month's last hour
  counts toward the next month. It is on Renaissance's path (every tile and graph request), so
  fixing it changes Renaissance's numbers: its own PR, off `dev`, with a Renaissance proof. Locked
  months' "(in progress)" label follows the window as sent (#256), so it moves with the fix.

## Known Follow-ups: AEO Informed Social adapter (from PR #444)

The adapter (`lib/organic-social/aeo-informed/`, guide in its `ENGINEERS.md`) is built and tested but nothing uses it. None of these blocks that PR.

- [ ] **A page that shows it.** No route, tab or sidebar entry exists. Brand logos are not available from Peec (the brands endpoint returns a color and no image), so Mentions shows names and colors.
- [ ] **URL gaps count and order are close, not exact.** The outline's table lists Peec's own rows, and Peec returns a URL as several rows when different competitors cite it, so the adapter now pulls each window whole and keeps those rows (merging by URL had given fewer items). That lands within 1% of the outline's count, and ordering by competitor brands times retrievals is the only sort tried that reproduces the outline's five visible rows. Both are listed in `meta.unverified` (`url_gaps_item_count`, `url_gaps_sort_order`) until settled against a view Peec itself shows.
- [ ] **The competitor table has no reference.** The outline's screenshot for it is a copy of its first table and the filter sentence is cut off, so `socialsCompetitor` (a brand with a registered channel, matched by channel title) is our rule. Settle it from a real competitor view before it is shown to a client.
- [ ] **Competitor Socials is thin by construction.** It only holds tagged channels Peec has registered to a competitor brand, so competitor pages that are in the tagged list but not registered in Peec (some Facebook, YouTube and LinkedIn pages) never appear. If the team wants those, widen the rule to a channel title that matches a tracked competitor name, with tests, and update the own and competitor subset rules in `gate.ts`.
- [ ] **The outline allows "other relevant social channels" for the fourth graph** (page 2). It is Instagram only, which is empty for Renaissance. Facebook has data. Adding a channel graph means a new graph id in `graphs.ts` and `contract.ts`, the graph rules in `gate.ts`, tests, and regenerating the contract YAML.
- [ ] **The page build reuses what exists.** The real tab should use the existing Insights component (Add insights, History) and the Organic Social month and range controls; the mock-up only shows a placeholder. URL gaps defaults to Min 2 (the outline's text) and Renaissance Only to your channels only; both are page defaults, not adapter behavior.
- [ ] **Ownership is proven for the own brand on LinkedIn only** (`ownership.ts`). Matching is by channel title on a platform the brand registered; a channel titled "<Brand> Something" is credited to the brand. Check YouTube and Instagram and each competitor against Peec's own channel view.
- [ ] **The outline crops its tables on the right**, so any column after "Total" is unmapped (`column-map.ts`).
- [x] **The data contract is enforced, not a design copy.** `contract.ts` is the source of truth; the YAML in `docs/contracts/aeo-informed-social/` is generated from it and a test fails on drift; `gate.ts` (50 rules as of 2026-11-13, recounted from the raw Peec rows) enforces it on every result and `contract.test.ts` proves the Peec parsers match it. Remaining: contract-core (Python) cannot run in the app, so its own `reconcile` check is not used.
- [ ] **No URL carries the Organic Social source tag**, so a `url_tag_id` filter returns nothing; only the domain level works. Revisit if URLs get tagged.

## Known Follow-ups: Paid Ads Sentiment pill (from PR #575)

The pill: `lib/organic-social/paid-sentiment/ENGINEERS.md`. Opt in per client; no client has it on when this ships.

- [x] **RESOLVED: the comment sheet stopped on 2026-11-17** (O1). On 2026-12-02 it held ad comments from November 1 through
  November 30 (the coverage line on dev). The coverage panel still warns whenever a month's comments end early.
- [x] **RESOLVED (O2): October's comment count.** Savannah's October slide gives it for October 1 to 31 (2026-12-02). October
  is entered as a paid history row from her deck (spec D28): staging done 2026-12-02, production at launch.
- [x] **RESOLVED (O8): OpenAI billing.** The account runs on my $100 a month of API credit, refreshed every month (2026-12-02).
  A full month's run cost about $0.40 to $0.70 on dev. A call past the month's credit fails `openai-billing` and the run fails
  with that code.
- [ ] **`OPENAI_API_KEY` in Vercel Preview and Production** (O5), the same value as local; **Savannah on `COMMENTARY_APPROVERS`**
  in each environment (O4). That list is app-wide, so she can approve every commentary view.
- [ ] **Editing a model-drafted themes or examples box flattens its list** (whole-branch review, 13): the box editor
  (`lib/organic-social/social-listening/analysis-text.ts`) saves list items back as paragraphs, so a one-word edit loses the
  numbered list. Shared with the Social Listening boxes, so its own PR.
- [ ] **Small spec items not built yet** (review, 15): no staff note when fewer than 5 examples survive (7.4); the ready state
  does not show the run's comment count and cost (section 4); a `CheckFailed` call's tokens are not added to the run's cost.
- [ ] **Vercel runs cron jobs on production deployments only**, so on staging a run left when a browser closed resumes only when
  staff reopen the page (E16). Production is unaffected.
- [ ] **Apply migrations in journal order: 0033 (Technical Audit, #534), then 0034 (Paid Ads Sentiment).** Ours was numbered 0033
  until #534 took that number; its file and `when` are unchanged, so dev (which applied it as 0033) never re-runs it. Drizzle's
  migrator applies only entries newer than the newest one a database recorded, so never apply 0034 by hand ahead of 0033 on
  staging or production: 0033 would then be skipped as older. The normal migrate step does them in order.
- [ ] **Last month's change prefers an approved paid run over the deck's history row** (`store.ts`, `previousFor`). Right
  from the first live month on, since an approved run is what clients saw. So never approve a paid run for a month already
  delivered as a deck (October 2026): enter that deck's figures as history instead, or the next month's change compares against
  the re-labelled month, not what the client was shown.
- [ ] **Takeaways shape is "about" 4 and 2** (D8): the check accepts 2 to 5 insights and 1 to 3 strategy points
  (`jobs.ts`, `checkTakeaways`), so a draft can come out 4 and 3. Tighten to exactly 4 and 2 only if the team wants it.
- [ ] **The section's paid branch has no render test**; the rules it calls (`view.ts`) are tested, and it is checked on dev.
- [ ] **`paidSheet.timeZone` versus the served month's New York clock**: a non-New York zone buckets comments by that zone while
  the page's month follows New York. Every client is New York today.

## Known Follow-ups: AEO Opportunity Model sheet link

- [ ] **Re-pin the sheet whenever a watched part of it changes on purpose.** The hourly check compares the workbook
  with the pinned copy in `lib/aeo-opportunity-model/sheet/structure.json`, made by the read-only
  `scripts/aeo-model-sheet-pin.mts`. When the team fixes the workbook's own Base and High formulas, or changes any
  other watched formula, label or header on purpose, I re-run the script and commit the new pin in its own PR. Until
  then the check reports the change as a structure problem and keeps the last accepted model.
- [ ] **Apply migration 0037 on each database, on my go, before the check can store anything.** Until it is applied the
  check logs `reason=state-read` and stops, and the tool shows the built-in values. Every save is also refused with "Couldn't read the model settings. Try again." until it is applied, because the save action reads the model first.

## Roadmap / Future Considerations

- [ ] Scheduled PDF email delivery of reports
- [ ] AI-generated narrative summaries per section (Claude API)
- [ ] White-label domain per client (`reports.clientdomain.com`)
- [ ] Client annotations on charts
- [ ] Custom report builder (drag-and-drop section order)
- [ ] SEO section via Google Search Console
- [ ] Automated client workspace provisioning via Supermetrics Management API

---

## References

- Supermetrics API Getting Started: https://docs.supermetrics.com/apidocs/getting-started
- Supermetrics Authentication: https://docs.supermetrics.com/apidocs/authentication
- Supermetrics Login Links: https://docs.supermetrics.com/apidocs/ds-login-links
- Supermetrics Async Queries: https://docs.supermetrics.com/apidocs/async-queries
- Supermetrics Management API: https://docs.supermetrics.com/apidocs/management-api
- Build on Supermetrics: https://supermetrics.com/blog/build-on-supermetrics
- Auth.js v5: https://authjs.dev
- shadcn/ui: https://ui.shadcn.com
- Tremor: https://tremor.so
- Next.js App Router: https://nextjs.org/docs/app

## Client months (Organic Social locked months)

Which finished months a client can pick is set per client in `dash_social_config.reportingMonths`:

- **`clientMonths: N`** (all six locked-months clients ran N = 2 as written on 2026-11-13 and 2026-12-01): only the
  newest N opened months. Older
  months leave the client's list as new ones open, so this needs a hand edit whenever the client should keep more.
- **`clientFromMonth: 'YYYY-MM'`** (built on `feat/client-months-from`, PR #664, spec
  `docs/superpowers/specs/2026-12-06-client-months-from-design.md`; not written to any row yet): every opened month
  from that month on, never capped (`clientStartOf`, `lib/organic-social/reporting-months.ts`). It wins over `clientMonths` when both are set,
  so the key can be written before or after a deploy and the code can be rolled back safely. Months before it stay
  team only, tagged "Not shown to clients", and a client's link to one is logged as a hidden-month attempt. With the
  key, both lists walk back at most `MAX_OPEN_ENDED_MONTHS` (600) finished months instead of the 36-entry cap.
  "Team only" means the month picker and the served month. A client still gets numbers from before the start in four
  places, the same as for a month aged out under `clientMonths` (Paul's #664 review): YTD and AEO "All time"; the
  start month's deltas against the month before, because every month compares with the month before it (`comparisonFor`,
  `reporting-months.ts`); and Social Listening, whose page reads the month before the served month for its
  "vs [previous month] report" changes and January to the served month for its YTD line (`servedMonths`,
  `social-listening/view-model.ts`; `ytdSeries`, `social-listening/compare.ts`).
- **`firstMonth` is not the way to hide early months.** Moving it up stops those months' locks being served and
  shortens YTD (`locking-client.ts`, `lock-day.ts` `lockedFrom`, `ytd.ts`).

Goal (Jasmine 2026-12-04, my call 2026-12-06): clients see every month from September 2026 on, on every tab, with
nobody changing a setting each month. The key must be written in production before 2027-01-08 (target 2027-01-07),
or September drops off under `clientMonths: 3` when December opens. December opens for APFM on 2027-01-08 while its
temporary `opensOnDay: 8` is still on the row (due off between 2026-12-14 and 2027-01-07), and on 2027-01-12 for the
other five.

## Known Follow-ups: Organic Social locked months (from PR #256)

From the review of the lock every number build. None blocks the October set.

- [ ] **There is no way to undo a bad lock, and three paths lead to one.** Raised by Paul
  (PR #256, 2026-09-23) as the item to settle before the October clients' first real lock day. A
  locked month is served from storage forever, so any of these ends in a month a client sees that
  is permanently wrong:
  1. **A briefly empty Top Content answer.** An empty `data.content` array counts as complete
     (`lib/organic-social/locking-client.ts`, `completeContent`), so an empty panel locks.
  2. **A briefly empty but well-formed headline or graph answer.** Since the QA fixes (F3 in
     `docs/superpowers/plans/2026-09-24-qa-fixes.md`), a headline answer with a null account-level
     metric (Total Followers, Net New Followers, Profile Views, LinkedIn page views) no longer counts
     as complete: probes showed those are never null for a connected account, even on days with no
     posts, and one had locked as 0 on staging (`ACCOUNT_METRICS` in
     `lib/organic-social/locking-client.ts`). Still open: a null post-level metric (legitimately null
     in a quiet period, so it can't be told apart), a null account-level prior value (blocking on it
     would stop an account's first month locking), and a graph whose `ALL_CHANNELS` is `{}` or has
     null days (the v2 Net New Followers graph fills a null day with 0,
     `lib/organic-social/followers.ts:64`; `locking-client.test.ts:109` asserts the `{}` case).
     The flip side: a month whose account-level metric is genuinely null (an X account, an
     account's first days in Dash, an allowlisted channel with no account, or a metric Dash stops
     reporting) never locks. Every view and the hourly sweep re-read Dash uncached, and the
     `lock skipped (incomplete answer)` warning is the only signal.
  3. **A malformed media answer captured on lock day.** The lock stores Dash's raw response before
     any builder parses it, and the media branch of `completeReportsData` accepts a media answer on
     the brand entry alone, so a malformed one is stored and PR #255's new throw then shows
     "Could not load" for that month for good. Only reachable once #255 and #256 are both on the
     deliverable branch.

  **The manual way out, as far as reading the code gets us.** Delete that client's rows for the
  month from `dash_response_locks` (`lib/db/schema.ts:468`: keyed by `client_id` + `request_key`,
  with `period_end` the column to filter the month on), then let the next render capture it again.
  The lock sweep only runs from a month's lock day through two days after
  (`lib/organic-social/lock-sweep.ts`), so outside that window the re-capture is the next view,
  logged as a late lock. Two things make that plausible rather than hopeful: `readLock`
  (`lib/organic-social/response-lock-store.ts`) looks the row up in the database on every read and
  caches only the answer, keyed by the row's id, so a deleted row is gone on the very next render
  and its recapture (a new row, a new id) is never served from the old cache entry; and the
  re-capture goes through the uncached capture client (`lib/organic-social/base.ts`), so the
  replacement numbers come from Dash now rather than from whatever Next's data cache still holds.

  **Unverified, and it is Paul's open question:** none of that has been executed end to end against
  a real deployment, so it is not known whether anything else in front of the page keeps serving
  the old numbers after the rows are gone. Confirm that on staging before relying on it, and only
  then decide whether a tool is needed or the SQL is enough.

- [ ] **Changing any getter's request shape orphans every lock already stored under the old key.**
  `requestKey` hashes the literal request (`lib/organic-social/lock-day.ts:83`), so a new date
  format, an added KPI or a different `limit` produces new keys, every existing lock for those
  months becomes unreachable, and the months silently recapture from live Dash. The only runtime
  signal is a `late lock` warning. **The edge-27 fix (raised by Paul on PR #250, now merged) does
  exactly this**, and so does adding a KPI to a tab. `lib/organic-social/lock-key-pin.test.ts`
  pins the five keys a scoped Instagram month produces, so a shape change now fails CI instead of
  passing silently. When it does fail, the decision is deliberate: recapture is fine for a month
  no client has seen, otherwise map the old keys forward first. Update the pinned hashes only
  after making that call.

- [ ] **On Overview, a lock store outage silently drops a platform instead of showing an error
  card.** The locking client throws (`lib/organic-social/locking-client.ts`), which is right, but
  Overview's per-channel policy swallows it: `channelErrorPolicy` (`lib/organic-social/metrics.ts:58`)
  returns the degrade value, and the graph getters drop the channel's series. So a locked month's
  Overview can render with a platform missing and no error on screen. The throw is now logged
  (`lock store read failed ...`), which is the signal until this is fixed. It needs a lock-specific
  error the getters rethrow, and those getters are on Renaissance's path: its own PR, with a
  Renaissance proof. The three October clients hide Overview, so they are not exposed today.
- [x] **RESOLVED (feat/os-renaissance-locked-months, spec 4.2c):** a request whose period ends before the 1st of
  `firstMonth` now reads live and is never stored (`lockedFrom`, `lib/organic-social/lock-day.ts`; the bound is checked
  in `lib/organic-social/locking-client.ts`), and the unreachable final return is `null`, pinned by a test over every
  lock day, opening day, weekend rule and day of a year. Clamping `settledThrough` alone would not have done it: a
  client's last locked day is later than every month before its `firstMonth`. Original entry:
  **`settledThrough` ignores `firstMonth`**, so a custom range that ends before a client's first
  reporting month is lockable and writes a row nothing will ever read
  (`lib/organic-social/lock-day.ts:31`). Stray rows only: no number is wrong, and the lock sweep
  already filters by `firstMonth`. Clamp it, and change its unreachable final `return lastOf(key)`
  to `null` in the same pass (a lock day is at most the 28th, so the month before last has always
  locked). The plan's own test asserts today's behaviour, so changing it is a deliberate decision,
  not a silent fix.
- [x] **RESOLVED in #407: the lock sweep runs only from a month's lock day through two days after**
  (`lib/organic-social/lock-sweep.ts`, `SWEEP_DAYS`). It had run on every hourly run, re-rendering two
  months of tabs per opted-in client, and "cheap once captured" was not true: every lock hit pulled
  the stored answer from Neon, about 9.5 MB a run, which used up the project's 5 GB monthly network
  transfer on 2026-10-21. Lock reads are now also cached by row id (`response-lock-store.ts`).
- [ ] **The cache-warm `ok` count cannot show whether a month was captured.** A report page
  returns 200 even when one part of it errored, so the count the cron reports says nothing about
  whether the lock sweep actually stored anything (`app/api/lock-sweep/route.ts`, which reports
  through the shared runner in `lib/cache-warm/run.ts`). Raised by Paul on PR #256 alongside the
  scheduling fix, and not addressed by it: the capture-failure log
  (`lock capture failed ...`, added in the same PR) is the signal until this is fixed.

- [ ] **A transiently empty Top Content answer locks an empty panel** (`locking-client.ts`, `completeContent`, an
  empty `data.content` array counts as complete). This matches the old freeze table's deliberate
  frozen-empty behaviour, without that path's re-freeze escape. Revisit with the unlock tool.

## Known Follow-ups: Organic Social chart notes (from PR #273)

Found while building and QA'ing the notes on the annotated graphs. None blocks the October set.

- [ ] **The notes actions log nothing when they refuse or fail.** `app/actions/chart-notes.ts` returns
  a message and never logs, so nothing says at 3am which client or day a save or approve failed on.
  Commentary's actions do the same (`app/actions/commentary.ts` has no logging either), so add both
  together, with the client, the chart and the day, never the note text.
- [x] **RESOLVED in #283 (issue #277): a note added on a day the team had already hidden now arrives faded**
  with the save's refresh, since the chart follows the server per day (the entry above). Clients never received it.
- [x] **RESOLVED in #283 (issue #276).** **Right after a save, the Add annotation panel can read the previous answer.** Reopened before
  the refreshed chart arrives (about a second), it does not yet know about the note just saved: a
  second save on that day still edits the draft on the server, as it should, but the line after it may
  say "Saved a draft" where "Updated the draft" is true.
- [x] **RESOLVED in #282 (issue #278): the Top Content freeze and the range share one clock.** `isPeriodOpen`
  compares a range's end with `rollingRangeEnd()`, which is `resolveDateRange('last_1_days').endDate`
  (`lib/organic-social/frozen.ts`), so a rolling preset can never read as closed in any time zone. History:
  it compared against the UTC date and froze rolling windows on a machine behind UTC in the evening (seen
  locally 2026-09-24). Vercel's functions run on UTC (verified on #282), where the boundary is unchanged.
- [ ] **Dates from `resolveDateRange` are a day early east of UTC, and the GA4 picker labels them on another
  clock** (Paul, #282). `toISO` (`lib/date-range.ts:7-9`) turns local midnight into a UTC date, so in Tokyo or
  summer London `last_month` on 2026-09-15 is 2026-07-31..2026-08-30 (run 2026-10-01; UTC and New York give
  August). The GA4 date picker is a client component that resolves its label in the browser
  (`components/report-sections/ga4/date-picker.tsx:105`, `formatResolvedRange`), while the data is resolved
  on the UTC server, so the label can name a different day than the data. Paul's fix: `toISO` as
  `format(d, 'yyyy-MM-dd')` (date-fns is already imported; identical on a UTC server), and the server passes
  the resolved start and end to the picker. Reaches GA4 and Renaissance: its own PR with a Renaissance proof,
  before clients get logins, my call.

## Known Follow-ups: Organic Social (from the 2026-10-02 walkthrough changes)

Every open item from the reviews of #306 was fixed or closed in the PR. Resolved: the hidden influencer
section is no longer a one-way door for staff, overlapping sheet reads share one request, the YTD blocks log
why a month failed and a failed client read, a miscased `influencerSection` key warns, the YTD timeout copy
and early stop, an empty heading falls back, the live month never shares the finished month's request, and
the live YTD block names a missing client row. Renaissance's brand was probed read-only on 2026-10-02 and
returns every metric the YTD request asks for on Instagram, Facebook and LinkedIn, and on X on 2026-10-05 (a
finished month, the live month and January). Paul's non-blocking
findings that were not fixed in the PR are filed as issues and linked from it.

**Known behaviour, approved, not defects** (kept here so nobody files them as bugs):
- Renaissance's YTD points will not match its tiles: `ytd-review@3` plots whole months (the sheet, or Dash
  for that month), while its v1 tiles follow the rolling picker window.
- `ytd-review@3` draws on every platform tab, X included; the outline clients' versions (@1, @2) still skip X,
  which has no outline Data rows. Where a month comes from Dash, the views graph plots the tab's exposure tile
  (`IMPRESSIONS_BY_POST` on X and LinkedIn, a views metric elsewhere) under the block's fixed "Views, Year to Date"
  title. On X that by-post figure need not match how the sheet's X column was counted; only months the sheet has
  not filled use it.
- On an outline client's finished month, Total Followers and Views follow the sheet and every other tile
  stays Dash, so the sheet's Total Followers change need not equal Dash's Net New Followers.
- `ytd-review@3` shows finished months only, never a month in progress (2026-10-06): a month appears once its
  last day's Dash window has closed (every window ends at a fixed `T04:00:00Z`), at 04:00 UTC on the 1st of the
  next month. In January it shows the whole previous year, and in February January alone (one bar). Its past
  months taken from Dash can move if Dash revises them, because Renaissance is not locked.
- A live client's note can be on any past day the page offers: the Day list holds only days inside the
  range on screen (`parts/chart-notes.ts:92-103`), so a note always shows on the range it was made on.
- The tiles' prior-year sheet read counts toward health, so an unreadable prior-year entry flags the page.
  Deliberate: it signals a broken sheet. No client has a prior-year entry until 2027.

## Known Follow-ups: AEO Informed Social tab (from PR #444)

The tab: spec `docs/superpowers/specs/2026-11-12-aeo-informed-social-tab-design.md`, plan
`docs/superpowers/plans/2026-11-12-aeo-informed-social-tab.md`, code `lib/organic-social/aeo-tab/` and
`components/report-sections/organic-social/aeo-informed/`. Opt in per client; no client has it when this ships.

- [ ] **Before switching the tab on for Renaissance in production, run the golden check through the tag** (spec
  `docs/superpowers/specs/2026-11-13-aeo-tag-selector-design.md`, C5). The private read-only run of the real adapter against the 27
  figures in Jasmine's outline screenshots must pass every check through the "Organic Social" source tag (it did on 2026-11-13, through the
  tag and through the classification). It holds client figures, so it lives outside this public repo
  (`lib/organic-social/aeo-informed/ENGINEERS.md`, "Checking it against a live project"). Another client needs its own reference
  screenshots first.
- [ ] **The health sweep does not probe the tab.** `app/api/health/sweep/route.ts` builds one Organic Social URL per
  client with no subsection, so a broken AEO tab is not flagged. Its own 60 s limit also covers many pages, and a cold
  YTD pull takes about 32 s since issue 451 (was 39 to 55 s, `docs/findings/2026-11-12-aeo-tab-page-time-limit.md`). Add
  it with a warm cache in mind.
- [ ] **AEO locks live in `dash_response_locks`,** one row per exact request, keyed by `aeoLockKey`
  (`lib/organic-social/aeo-tab/data.ts`). The "no way to undo a bad lock" entry above covers them: deleting a month's
  rows by `period_end` removes its Month, YTD and All time AEO rows too (all three end on the month's last day).
- [ ] **The AEO lock key is pinned** (`lib/organic-social/aeo-tab/aeo-lock-key-pin.test.ts`), as the Dash keys are. It
  hashes the project, selector, window, as-of, min, fourth graph, whether the view compares (MoM only, issue 451) and
  the contract version, so a new adapter field
  (a `CONTRACT_VERSION` bump) orphans every stored AEO lock and those months recapture from live Peec. Decide that
  deliberately, as for the Dash keys.
- [ ] **Months already settled when a client's tab is switched on lock on their first view,** logged as late locks,
  with Peec's numbers as of that day. The lock sweep only captures on a month's lock day, and only the default min;
  any other min locks on its first view.
- [ ] **The staff sidebar receives whole client rows, now including `peecCustomerProjectId`.** The portal's trimmed
  record carries only the `aeoInformedTab` boolean (`lib/portal/sidebar-client.ts`). The staff side is the open
  "staff sidebar receives whole client rows" item above (PR #250); fixing that fixes this.
- [ ] **All time grows every month.** A stored result is everything the tab shows without the list of every tagged
  URL: 676 KB for YTD at min 2 and 1,386 KB at min 1 (measured 2026-11-12), against Next's 2 MB cache item. Over
  1.5 MB logs `[aeo-informed] result near the 2 MB cache limit`; that line is the signal to trim the URL gap rows or
  cap min 1.
- [ ] **A cold export can time out.** The PDF export gives Peec 30 s (inside its 40 s ready budget); the warmer covers
  only the three views of the newest month a client is served, so a staff export of the month in progress, an older
  month's YTD or another min may print the timeout card until the cache is warm. A pull that misses the deadline keeps
  running under `after()` (issue 450, `withDeadline` in `lib/organic-social/aeo-tab/load.ts`) and fills the cache or
  the lock for the next try.
- [ ] **A locked-month miss is never cached, and an empty month is re-pulled** (Paul, issue 452). A miss captures
  straight from Peec (`getAeoTabData`, `lib/organic-social/aeo-tab/data.ts`), and a capture with no tagged social
  sources is shown but never stored, so every view and every hourly warm of that window pulls again. The lock sweep is
  bounded (lock day to 2 days after, `lib/organic-social/lock-sweep.ts:15,29`). Two hits on the SAME view at once each
  run a full capture; the warmer's three views are three different keys, so they are not duplicates. No wrong number
  results, only Peec work. Fix (a short-lived empty marker, and one in-flight capture per key) when the first
  `[aeo-informed] lock skipped (incomplete answer)` line shows up on staging or production, or before a second client.
- [ ] **For a client not on locked months, MoM follows the page's default `last_30_days`** (Paul, PR #444).
  `last_N_days` ends yesterday (`lib/date-range.ts:64-66`), and `aeoWindow` takes the month of that last day
  (`lib/organic-social/aeo-tab/params.ts`), so on the 2nd MoM is the 1st alone, compared with the one day before. A
  client on locked months always gets a full month, so Renaissance is not affected. Settle it from the outline before
  the tab goes on for a client without locked months.

## Known Follow-ups: Social Listening tab (from PR #468)

The tab: `lib/organic-social/social-listening/ENGINEERS.md`. Opt in per client; on for the dev database's client only,
none on staging or production.

- [ ] **Rollout, each step on my go.** Migration `0030_social_listening` and the setting are on the dev client only
  (2026-11-19), with the history backfill. Next staging (Savannah uploads November and checks against her files),
  production after Savannah and Jasmine approve on staging (spec section 13).
- [ ] **The history backfill is written and applied on dev only.** The guarded script lives outside this repo
  (dev or staging only, pinned to each Neon endpoint; dry run by default; one all-or-nothing insert; refuses a client
  that already has history rows; rollback deletes only rows tagged `history-sheet (...)`), with its own tests on an
  in-memory Postgres. Past months are taken as the client was shown them, never from a fresh Talkwalker pull: the
  history sheet now holds January to October as charted in the October report as sent (September's tiles from the
  September report), every row checked against those decks and Confirmed. Applied on dev 2026-11-19 (16 rows, read
  back equal); staging and production wait on the rollout steps. A row written outside the app shows on the page after
  the page read's 5 minute cache (`getSlMonthRows`, `store.ts`).
- [ ] **Phase 2, paid sentiment** (spec section 12, plan P2.1 to P2.4): the paid ad comment sheet is shared with the
  service account and readable (2026-11-19); each month tab's column E is the comment. Next, a spec addendum.
  `socialListening.paidSheet` is reserved for it.
- [ ] **A cap can pass by one under two writes in the same instant.** Two approvals can pass the month's 12 posts and two
  screenshot uploads a post's 4 images (READ COMMITTED; neon-http holds no row lock). The page shows the first 12 and the
  first 4, so a client never sees more.
- [ ] **The health sweep and the cache warmer do not reach the tab**, as for the AEO tab.
- [ ] **Keyword appendix is free text.** The two boxes exist (`b-keywords`, `i-keywords`); a structured keyword list per
  topic is for me and Savannah to align on (team call, 2026-11-19).
- [ ] **Colours.** Media type colours by name are my choice (unknown types get a grey fallback). The brand cloud maps
  the five theme colours the October brand export uses to sentiment; any other colour shows unlabelled.
- [x] **RESOLVED: the tab looks like the approved mockup.** Its stylesheet and its
  charts (the same SVG), now the shared Organic Social design kit in `components/report-sections/organic-social/design/`
  (`kit.module.css`, `charts.tsx`, `frames.tsx`; Phase 0 of the design overhaul), its analysis box (`analysis.tsx`, a drop-in for CommentaryPanel through
  `monthlyCommentary`'s `Panel`), its post cards and its trends are ported from `docs/social-listening/mock.template.html`.
  Every other tab keeps the standard look.
- [ ] **Still to check in a browser: a real client login and a PDF export.** Checked on dev, 2026-11-19, with the real
  October brand and industry exports and the history rows: both pills, the year-to-date charts drawing earlier months from
  the history rows, the changes against the September report, the staff note on a month with a report on record, Preview
  as client both ways, an analysis editor, the live month's "Upload opens when November 2026 ends.", sl kept by the month
  picker, no console or server errors, Renaissance unchanged. Open: a `CLIENT_VIEWER` login, and a PDF export (check that
  the post screenshots print, #475).

