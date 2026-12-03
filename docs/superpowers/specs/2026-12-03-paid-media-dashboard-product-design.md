# Paid Media Dashboard: product design

Status: draft for review, 2026-12-03. Owner: Paul. Branch `docs/colourpop-paid-media-spec` (base `dev`).

This is the design for the whole Paid Media dashboard in the product brief: every tab, every source, every client. Its
first phase is the ColourPop pilot, specified in detail in
[`2026-12-03-colourpop-paid-media-dashboard-design.md`](./2026-12-03-colourpop-paid-media-dashboard-design.md) (the
"pilot spec", decisions D1 to D17). This document does not repeat the pilot's page and metric detail; it sets the
product shape the pilot fits into and designs what comes after it. Where the two disagree, this one wins and the pilot
spec is corrected.

No client figure, account id, API key or deck number is in this repo. Account ids live in each client's Neon `clients`
row; keys live in Secret Manager.

An architecture diagram follows once this spec is final (section 15).

---

## 1. Why

- **Replace manual reporting.** The paid team rebuilds decks by hand each week and month: an executive summary, a slide
  per channel, a creative review, a TikTok Shop report and the Blitz workbook. One dashboard replaces all of them and
  shows what changed, why, what drove it and what to do next.
- **Comparable channels.** Every channel tab has the same structure, so a CPA on Snapchat reads against a CPA on Meta.
- **No Supermetrics.** The licence ends 2027-01-20. Every number comes from Avenue Z's own connectors through BigQuery.
- **Onboarding without code.** A new client is account sharing on each platform plus a `clients` row, not a new app,
  a new page or a redeploy.

## 2. Goals, non-goals, anti-goals

**Goals:**
- Every view in the brief: Executive Summary, a tab per media channel (Meta, Snapchat, AXON, LinkedIn, TikTok, plus
  Google Ads), TikTok Shop, Blitz Reporting and Creative Analysis.
- Each client sees only the tabs for channels it runs.
- Each number names its source (Triple Whale, Shopify, TikTok Shop or the platform) and its attribution window.
- Previous-period and year-over-year comparison on every KPI, where history allows.
- One credential per platform for all clients wherever the platform allows it (P5).
- Internal first; the client portal once insights pass a human review layer (P9).

**Non-goals:**
- Rokt and other channels outside the brief get no tab. Their spend still counts in blended totals through Triple
  Whale's spend mirror (pilot D16).
- Budget management or campaign editing. The dashboard reads; it never writes to an ad platform.
- Organic social, SEO, GA4 and the other reports in this app, which are unchanged.

**Anti-goals (a failure even if it works):**
- A headline revenue or ROAS that silently differs from the source the client already trusts.
- A blank tile or a stale number with no notice; a missing value shown as 0.
- Any call to Supermetrics, or a vendor API call at page load.
- A client-specific shortcut that has to be rewritten for the next client.
- A person's own login holding up any client's data.

## 3. Product decisions

The pilot's D1 to D17 hold for the whole product. The product adds these.

| # | Decision | Source |
|---|---|---|
| P1 | **Built in this app, on the BigQuery path, no Supermetrics** (pilot D1, D2). Platform APIs → Cloud Run connectors in `data-warehouse` → BigQuery `raw` → dbt `staging`/`core`/`marts` → `lib/bq` → report sections. | Paul, 2026-12-02 |
| P2 | **Outcome source is a per-client setting.** Each client's config names where revenue, orders and new customers come from, in this order of preference: Triple Whale (Triple Attribution), then Shopify through the public app, then platform-reported. Every number carries the source it used, on the page and in the definitions drawer. | Paul, 2026-12-03 |
| P3 | **Result type is set per client, with a per-channel override.** A channel counts either purchases (value: revenue) or leads (value: none, or pipeline later). The tab structure is the same for both; labels and formulas follow the result type (CPA becomes cost per lead; ROAS is hidden without revenue). Blended ROAS, MER and CPA on the Executive Summary are computed only over purchase channels; leads get their own total and cost per lead. **Only the purchase type is built** until the first lead-gen client moves over; the data model and components take result type as a parameter from the start, so nothing hard-codes "revenue". | My recommendation, 2026-12-03; Paul to confirm in review |
| P4 | **Tabs follow the client's channels.** A channel tab shows when the client's config lists that channel. TikTok DTC (ads to the website) and TikTok Shop are separate tabs, as the brief requires. | Product brief |
| P5 | **Shared agency access** on every platform that offers it (pilot D17, section 5.3): one Avenue Z home per platform owned by a shared mailbox, clients share into it, connectors read with one credential. Per-client credentials only where a platform has no agency model, stored in Secret Manager and named in the client row. | Paul, 2026-12-03 |
| P6 | **One public, unlisted Shopify app** for every client store, reviewed once by Shopify (pilot 5.2). | Paul, 2026-12-03 |
| P7 | **Rollout order:** ColourPop pilot → TikTok Shop → Blitz → LinkedIn and lead-gen → client portal (section 13). | Paul, 2026-12-03 |
| P8 | **Blitz is designed in outline only** until the Blitz team says where the per-video record lives (O11). No pilot client runs Blitz. | Paul, 2026-12-03 |
| P9 | **Insights are rules plus staff notes until the portal phase.** LLM-drafted insights come later, through Glean, and reach a client only after a named staff reviewer approves them (section 10). | Pilot D9; AI review layer |
| P10 | **Goals and benchmarks live in Neon** (`paid_media_goals`, pilot section 6). Entered through Drizzle Studio until the goals screen ships (section 13). | Pilot D11 |

## 4. Approach

The pilot spec's approach A holds for the product: extend the existing `paid-media` report. Each view is a report
section under `components/report-sections/`, the channel tabs are one shared component reading one cross-channel mart,
and the shell (client header, date range, compare, "Data as of", PDF export, commentary) is reused. TikTok Shop and
Blitz are their own sub-tabs with their own components, because their data is commerce and production, not ad delivery.

## 5. System overview

In words, until the diagram (section 15) exists:

1. **Avenue Z homes on each platform** (section 6.1). Clients share their accounts into them.
2. **Connectors** in `data-warehouse`, one Cloud Run job per source, scheduled daily (and intraday where the source
   allows and a view needs it). They read the list of clients and their account ids from Neon, authenticate with the
   platform credential from Secret Manager, and write to BigQuery `raw`. Each has a data contract (`contract.yaml`) and
   freshness monitoring, as the offboarding connectors do.
3. **dbt** turns `raw` into `staging` and `core`, then the marts in section 8.
4. **This app** reads marts through `lib/bq` in server components, joins them with Neon config (goals, product map,
   commentary), and renders the report sections. Nothing calls a vendor API at page load.
5. **Two inputs come from people, not APIs:** goals and benchmarks, and (once O11 is settled) the Blitz video record.
6. **The Shopify app** is the one write path into this system from outside: its install flow runs in this app and
   stores each store's offline token (section 6.2).

## 6. Data sources and access

### 6.1 Sources

| Source | Feeds | Avenue Z home (P5) | Credential | Phase |
|---|---|---|---|---|
| Meta Ads | Meta tab, Creative, Executive | Business portfolio, system user | One system user token | Live; extended in the pilot |
| Google Ads | Google Ads tab, Executive | Manager account and the connector's service account | One service account | Live; extended in the pilot |
| Triple Whale | Outcomes (P2), shop totals, spend mirror | Partner account on the Partner Platform | API key; one or per shop to be confirmed (pilot O8) | Pilot |
| Snapchat Ads | Snapchat tab, Creative | Snap organization with a shared member user | One OAuth refresh token | Pilot |
| AXON (AppLovin) | AXON tab, Creative | None found | Report key per client (pilot O10) | Pilot |
| TikTok Ads | TikTok tab, GMV Max on the TikTok Shop tab, Creative | Business Center, with our developer app | One advertiser authorization | TikTok Shop phase (needed there for GMV Max) |
| TikTok Shop | TikTok Shop tab, Executive (GMV) | Partner Center app, authorized by each shop | Per-shop token from the app's authorization | TikTok Shop phase |
| Shopify | Outcomes when there is no Triple Whale (P2), shop totals | The public app (P6) | Per-store offline token | Built alongside the pilot; used by the first client without Triple Whale |
| LinkedIn Ads | LinkedIn tab, Creative | The existing connector's setup | As today | LinkedIn phase |
| Blitz record | Blitz tab | Depends on O11 (Trybe, a sheet or our own table) | Depends on O11 | Blitz phase |

The pilot spec's 5.3 sets out each home and what a client does once. Two sources need an app approved by the platform,
which takes weeks, so both start well before their phase: the Shopify app (already in phase 0) and the TikTok Shop
Partner Center app (section 13).

### 6.2 Credentials and tokens

- **Platform-wide credentials** (Meta system user, Google service account, Snap refresh token, TikTok authorization,
  Triple Whale partner key if pilot O8 allows) live in Secret Manager in `avenue-z-data-warehouse-prod`, one secret each.
- **Per-client credentials** (AppLovin report keys, Triple Whale keys if pilot O8 says per shop) live in Secret Manager, one
  secret per client; the client row stores only the secret's name, as `hubspot_token_env_var` does for HubSpot.
- **Per-store tokens from an app install** (Shopify, TikTok Shop) are written by the install flow to Secret Manager
  (or encrypted in Neon; left to the builder), never to an env var, so a new store needs no redeploy.
- Shared logins and the homes in 6.1 are owned by a shared Avenue Z mailbox with at least two staff admins.

## 7. Client configuration

Each client's `clients` row gains a `paid_media_config` (JSON, typed in `lib/db/schema.ts`), alongside the existing
`meta_config` and `paid_search_config` that already hold Meta and Google ids:

| Field | Meaning |
|---|---|
| `channels` | The channel tabs this client gets (P4): any of `meta`, `google_ads`, `snapchat`, `axon`, `linkedin`, `tiktok`, `tiktok_shop`, `blitz`. |
| `outcomeSource` | `triple_whale`, `shopify` or `platform` (P2). |
| `resultType` | `purchase` or `lead`, the client default (P3). |
| `resultTypeByChannel` | Optional per-channel override (P3). |
| Account ids | Snapchat ad account, AXON account, TikTok advertiser, TikTok Shop shop id, Triple Whale shop id, Shopify store domain. |
| Secret names | For per-client credentials only (6.2). |
| `internalOnly` | While true, the new tabs render only under `/dashboard` (pilot 7.5). |

Onboarding a client is: share each account into the Avenue Z homes (or install the apps), fill in `paid_media_config`,
enter goals. No code, no redeploy.

## 8. Data model

All marts are keyed by client and by the platform's own ids, and every money column carries its currency (pilot D14).
A metric a source lacks is NULL, never 0.

**Paid media (from the pilot, section 6 there):** `mart_paid_channel_daily` (every ad channel in one schema),
`mart_paid_creative` (and its daily video table), `mart_tw_attribution_daily`, `mart_tw_shop_daily`,
`mart_tw_spend_daily`.

**Added for the product:**

| Mart | Grain | Holds |
|---|---|---|
| `mart_paid_outcomes_daily` | date × client × channel × campaign × ad set × ad | The outcome the client's config chooses (P2): Triple Whale rows where the source is Triple Whale, platform-reported purchases and revenue otherwise, with a `source` column. Shopify cannot attribute to ads, so a Shopify client's channel rows are platform-reported and only its shop totals come from Shopify. The pages read this, never a source-specific mart, so P2 is a config change. |
| `mart_shop_daily` | date × client | Total sales, orders, new and returning customers, sessions where known, with `source` (Triple Whale or Shopify). Feeds MER, AOV and blended numbers. |
| `mart_tiktok_shop_daily` | date × shop | Raw GMV, refunds, GMV net of refunds, orders, customers, new and returning customers, items sold, co-funding where available. |
| `mart_tiktok_shop_product_daily` | date × shop × product | GMV, orders, items sold, refunds. |
| `mart_tiktok_shop_creator_daily` | date × shop × creator | Affiliate GMV, orders, commission, content count. |
| `mart_tiktok_shop_content_daily` | date × shop × content | Shoppable video, LIVE and product card: views, GMV, orders, by format. |
| `mart_gmv_max_daily` | date × advertiser × campaign | GMV Max spend, attributed GMV, orders, ROI, at the finest grain the API gives (O13). |
| `mart_tiktok_shop_health` | snapshot × shop | Shop health and platform status as the API exposes them (O12). |
| Blitz marts | per O11 | A video table (one row per video, status dates) and a monthly rollup that reconciles to it. Designed once O11 is settled. |

**Lead-gen (designed, not built, P3):** `mart_paid_channel_daily` gains `leads` (platform lead forms and lead
conversions) and the outcomes mart a `result_type` column. Whether leads come from the platforms or from HubSpot is
decided with the first lead-gen client (O15).

**Neon tables:** `paid_media_goals` and `paid_media_product_map` (pilot section 6), commentary as today.

## 9. Pages

Navigation, shown per client (P4): Executive Summary, Meta, Google Ads, Snapchat, AXON, LinkedIn, TikTok, TikTok Shop,
Blitz Reporting, Creative Analysis.

**Shared across every page** (pilot section 7): the report shell; date range with daily, weekly, monthly and custom;
previous period and previous year side by side (pilot D8, D13); drill-down carried in the URL; a definitions drawer
naming each metric's formula and source; CSV per table and PDF export; empty states that say why ("No Snapchat spend
in this range"), never an error.

**Executive Summary and channel tabs:** as the pilot spec's 7.1 and 7.2, with labels and formulas from the client's
result type (P3) and outcome source (P2). For a client with TikTok Shop, the Executive Summary adds TikTok Shop GMV as
its own commerce line, beside paid revenue, never summed into it, since the two count different sales.

**Creative Analysis:** as the pilot's 7.3, across every channel the client runs. TikTok Shop content (affiliate videos,
LIVE) is not an ad creative and stays on the TikTok Shop tab.

**TikTok Shop** (its own sub-tab):
- KPI cards: raw GMV, GMV net of refunds, total sales, orders, customers, new and returning customers, items sold, AOV.
- GMV Max: spend, attributed GMV, ROI (ROAS), and TACoS (total TikTok ad spend ÷ total shop GMV).
- Breakdowns: product, creator (affiliate GMV, commission), format (shoppable video, LIVE, product card).
- Trends over time for customers, products, creators and formats.
- Co-funding where the API reports it; shop health and platform status (O12).
- TikTok DTC ads stay on the TikTok tab; this tab never mixes them in.

**Blitz Reporting** (outline, P8):
- Overview with filters (client, Blitz, type, month, platform, creator, product) and counts by status: samples sent,
  collected, produced, approved, posted, rejected, needs revision; budget spent; attributed revenue or GMV; ROAS.
- Video table: one row per video with creator, platform, product, post link, status dates, format and performance.
- Monthly rollup: one row per Blitz per month, planned against actual, commissions and payouts, monthly and lifetime
  totals, reconciled to the video rows.
- Data: the record from O11, the money from the Blitz workbook (insertion orders, commissions), performance from the
  platform marts where a video ran as an ad, and TikTok Shop affiliate GMV where a video sold through the Shop.

## 10. Insights

Per pilot section 8: rules in code compute what changed, what needs attention, winners and losers, fatigue, and a fixed
recommended action per rule; staff add notes in the commentary box. TikTok Shop and Blitz get their own rules in their
phases (for example, a product whose GMV fell sharply, a Blitz behind its planned posts).

**LLM drafts (portal phase).** Drafts are generated through Glean (repo rule). Before any draft reaches a client:
- a named staff reviewer for that client approves it, through the existing commentary approval flow
  (`COMMENTARY_APPROVERS`);
- the approval, the reviewer and the approved text are kept as the audit trail;
- unapproved drafts are visible to staff only.

## 11. Access and roles

Internal staff see every client's tabs under `/dashboard`. While `internalOnly` is set, the portal keeps its current
Paid Media sub-tabs (pilot 7.5). In the portal phase a client's `CLIENT_ADMIN` and `CLIENT_VIEWER` users see their own
enabled tabs, with approved insights only (section 10); `enabledReports` and `hiddenReports` work as for every other
report.

## 12. Failure handling

As pilot section 10, for every source:
- **Parity before trust.** Each new connector is checked against the source's own UI (and against Supermetrics history
  where it overlaps, pilot D15) before its tab is shown.
- **Stale or missing data** shows the existing data-delayed notice with the mart's last date; a missing source hides
  its numbers with a reason, never a 0.
- **Source mismatches stop the build** and come back to Paul rather than being papered over: missing Triple Whale
  attribution (pilot 10.1), mixed currencies (pilot D14), a TikTok Shop GMV that does not reconcile to Seller Center.
- **Each connector logs** which client and account failed, so a failure at 3am names its record.

## 13. Phases

| Phase | What | Gate to start |
|---|---|---|
| 0 | Shared homes and access requests (pilot section 11); create the public Shopify app; **create the TikTok Shop Partner Center app and the TikTok developer app and submit them for review**, since their approval takes weeks. | Now |
| 1 | ColourPop pilot, phases 1 to 2 of the pilot spec: Triple Whale, Meta, Google Ads, Snapchat, AXON, Creative, Executive Summary. Built on `paid_media_config`, `mart_paid_outcomes_daily` and `mart_shop_daily` from the start, so P2 and P3 need no rework. | Supermetrics offboarding's Dec 18 gate |
| 2 | **TikTok Shop**, with a client that runs it (a TikTok Shop client such as Eskiin, O14): TikTok Ads connector (with GMV Max), TikTok Shop connector, the TikTok Shop marts and tab. ColourPop's TikTok tab fills in when it restarts TikTok. | Pilot parity; TikTok apps approved |
| 3 | **Blitz**, with a client that runs it: the record from O11, the Blitz marts and tab. | O11 answered |
| 4 | **LinkedIn and lead-gen**: the lead result type (P3), the LinkedIn tab, and moving a lead-gen client (Renaissance) onto the new tabs. | A lead-gen client ready to move; O15 |
| 5 | **Client portal**: LLM insight drafts through Glean with the review layer (section 10); the goals screen; turning off `internalOnly` client by client. | Staff have used the tabs for a full reporting cycle |

## 14. Open items

Pilot open items O1 to O10 (pilot spec, section 12) stay open in the pilot spec. Product-level items continue the numbering:

| # | Item | Who |
|---|---|---|
| O11 | **Blitz per-video record.** The Blitz workbook is a finance ledger with no row per video or status dates. Does the Blitz team track videos in Trybe, and for every client and every Blitz (including TikTok and TikTok Shop)? Can Trybe export or give API access to that data? If not, a structured sheet or a table with an entry screen in this app. Asked of Dianna, 2026-12-03. Trybe appears to cover Meta and Shopify only, from third-party reviews. | Dianna with the Blitz team |
| O12 | **TikTok Shop API coverage.** Which of the brief's metrics the Partner Center API gives (product, creator, LIVE, video and product card performance, co-funding, shop health) versus Seller Center only. Third-party guides say some analytics are dashboard-only; check the official docs before the TikTok Shop phase. | Builder, during phase 0 app setup |
| O13 | **GMV Max grain.** The Marketing API has a dedicated GMV Max report; reports differ on whether it gives ad or video level and on a 30-day limit for daily queries. Decides the grain of `mart_gmv_max_daily`. | Builder |
| O14 | **TikTok Shop pilot client.** The brief's TikTok Shop reference report is Eskiin's; confirm the client and its access. | Paul with Dianna |
| O15 | **Lead source for lead-gen clients:** platform lead conversions or HubSpot (already connected for some clients). | Paul, at phase 4 |
| O16 | **P3 confirmation:** result type per client with per-channel override, purchase built first. | Paul, in review of this spec |

## 15. Architecture diagram

To be drawn once this spec is final. It will show the platform homes (6.1), connectors and Secret Manager, BigQuery
layers and the marts (8), Neon config (7), the app's report sections (9), the two app-install flows (Shopify, TikTok
Shop) and the human inputs (goals, Blitz record), with the phase each part lands in.

## Appendix A. Coverage against the product brief

| Brief | Where |
|---|---|
| Executive Summary: KPIs, comparisons, trends, channel table, pacing, insights | Pilot 7.1; section 9 |
| Media channel tabs: Meta, Snapchat, AXON, LinkedIn, TikTok | Pilot 7.2 (Meta, Snapchat, AXON, TikTok); phase 4 (LinkedIn) |
| TikTok DTC separate from TikTok Shop | P4; section 9 |
| TikTok Shop views, GMV Max, TACoS, co-funding, shop health | Section 9; phase 2; O12, O13 |
| Blitz overview, video level, monthly rollup | Section 9 (outline); phase 3; O11 |
| Creative Analysis | Pilot 7.3; section 9 |
| Sources: Meta, Snapchat, AXON, LinkedIn, TikTok Ads, TikTok Shop and GMV Max, Shopify, Triple Whale, Blitz sheet | Section 6.1 |
| Date ranges, comparisons, drill-down, goals, definitions, export | Section 9; P10 |
| What changed, why, what drove it, next action | Section 10 |
| — (not in the brief) Google Ads tab | Pilot D5 |
