# Paid Media Dashboard: product design

Status: approved by Paul, 2026-12-03. Owner: Paul. Branch `docs/colourpop-paid-media-spec` (base `dev`).

This is the design for the whole Paid Media dashboard in the product brief: every tab, every source, every client. Its
first phase is the ColourPop pilot, specified in detail in
[`2026-12-03-colourpop-paid-media-dashboard-design.md`](./2026-12-03-colourpop-paid-media-dashboard-design.md) (the
"pilot spec", decisions D1 to D17). This document does not repeat the pilot's page and metric detail; it sets the
product shape the pilot fits into and designs what comes after it. Where the two disagree, this one wins and the pilot
spec is corrected.

No client figure, account id, API key or deck number is in this repo. Account ids live in each client's Neon `clients`
row; keys live in Secret Manager.

The architecture diagram is linked in section 15.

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
| P1 | **Built in this app, on the BigQuery path, no Supermetrics** (pilot D1, D2). Platform APIs → Cloud Run connectors in `data-warehouse` → BigQuery `raw` → dbt `staging`/`core`/`marts` → `lib/bq` → report sections. The new pages read our connectors' rows directly, not through `connector_switch_union`, and are not behind the `bqEnabled` env gate (`DATA_BACKEND_*`, `BQ_CLIENTS`), which exists to fall back to Supermetrics; they have no Supermetrics fallback. Both keep onboarding free of code and redeploys. | Paul, 2026-12-02 |
| P2 | **Outcome sources are per-client settings, two of them.** *Attribution* (revenue and orders per channel, campaign and ad) comes from Triple Whale's Triple Attribution when the client has it, otherwise platform-reported. *Shop totals* (total sales, orders, new and returning customers, for MER and AOV) come from Triple Whale, otherwise Shopify through the public app. Shopify cannot attribute to ads, which is why the two are separate. Every number carries the source it used, on the page and in the definitions drawer. | Paul, 2026-12-03 |
| P3 | **Purchases only, until a lead-gen client moves over.** Everything built counts purchases and revenue; no result-type setting, no leads column and no lead labels are built now. The lead-gen design is a phase 4 note (section 8): a result type per client with a per-channel override, the same tab structure with cost per lead in place of CPA and no ROAS, and Executive Summary blends computed only over purchase channels. Metric labels and formulas live in one definitions table, so phase 4 changes one place. | Paul, 2026-12-03 (O16) |
| P4 | **One rule for which Paid Media pages a client gets.** A client with a `paid_media_config` gets the new pages; one without keeps today's Paid Media overview and sub-tabs (Renaissance). For a client with the config, a tab shows when `channels` lists it and `hiddenReports` does not hide it. TikTok DTC (ads to the website) and TikTok Shop are separate tabs, as the brief requires. | Product brief; my call on the rule |
| P5 | **Shared agency access** on every platform that offers it (pilot D17, section 5.3): one Avenue Z home per platform owned by a shared mailbox, clients share into it, connectors read with one credential. Per-client credentials only where a platform has no agency model, stored in Secret Manager and named in the client row. | Paul, 2026-12-03 |
| P6 | **One public Shopify app with limited visibility** ("unlisted") for every client store, reviewed once by Shopify. The client only installs it: no per-client app, secret or stored token. It is free, with no charges of any kind (pilot 5.2). | Paul, 2026-12-03 and 2026-12-16 |
| P7 | **Rollout order:** ColourPop pilot → TikTok Shop → Blitz → LinkedIn and lead-gen → client portal (section 13). | Paul, 2026-12-03 |
| P8 | **Blitz is designed in outline only** until the Blitz team says where the per-video record lives (O11). No pilot client runs Blitz. | Paul, 2026-12-03 |
| P9 | **Insights are rules plus staff notes until the portal phase.** LLM-drafted insights come later, through Glean, and reach a client only after a staff approver signs them off (section 10). | Pilot D9; AI review layer |
| P10 | **Goals and benchmarks live in Neon** (`paid_media_goals`, pilot section 6). Entered through Drizzle Studio until the goals screen ships (section 13). | Pilot D11 |
| P11 | **Google Ads gets a tab, though the brief does not list it.** For ColourPop it is the top source of new customers (its 2026 lookback deck); total spend, MER and blended ROAS are wrong without its spend anyway, and without a tab that spend could only come through Triple Whale's spend mirror (pilot D16) with no drill-down; and its connector is live and already reads ColourPop's account. The brief's channel list looks drawn from the paid social team's reports, so whoever owns search for a client confirms before its Google Ads numbers appear in this view (O20). | My call (pilot D5); Paul, 2026-12-03 |
| P12 | **BigQuery is the one store the pages read, with the app's cache in front; no second serving store for now.** The marts are small (daily rows by ad for a handful of clients, a few million a year), partitioned by date so a page scans only its days, and the data changes once a day, so the existing `cached(...)` reads (`lib/bq/meta.ts`, `lib/bq/googleads.ts`) and the cache-warm cron serve most views without touching BigQuery. BigQuery also keeps full history, which year-over-year needs. A second copy (for example daily aggregates synced into Neon) would add a sync job and a copy that can lag or disagree with the definitions drawer. **Revisit** when any of these is true: the usual views still take over about 2 to 3 seconds with the cache warm; BigQuery cost becomes noticeable; or the portal opens to many client users, since BigQuery is not built for many small concurrent queries. The first step then is BigQuery BI Engine (no app change); serving daily aggregates from Postgres, with BigQuery as the archive, is the bigger step. | My recommendation; Paul, 2026-12-03 |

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
6. **The Shopify app** is the one write path into this system from outside: its screen and webhooks run in this app and
   record which stores have it installed, never a token (pilot 5.2). A team member links each store to a client.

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
| Shopify | Shop totals when there is no Triple Whale (P2) | The public app (P6) | The app's private key, in Secret Manager; a one-hour key per store is requested on each run | App and warehouse connector alongside the pilot; used by the first client without Triple Whale |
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
- **Shopify** needs no per-store secret: the connector signs each request with the app's one private key, also in Secret
  Manager (pilot 5.2).
- **Per-store tokens from an app install** (TikTok Shop) are written by the install flow, encrypted, to Neon,
  never to an env var, so a new store needs no redeploy. Neon, because the app's only Google credential is the read-only
  BigQuery key (`lib/bq/client.ts`) and the warehouse connectors already read Neon.
- Shared logins and the homes in 6.1 are owned by a shared Avenue Z mailbox with at least two staff admins.

## 7. Client configuration

Each client's `clients` row gains a `paid_media_config` (JSON, typed in `lib/db/schema.ts`). It holds only what no
column holds today: Meta, Google Ads and LinkedIn ids stay in `meta_config`, `paid_search_config` and `linkedin_config`,
and the Triple Whale shop id in `triplewhale_shop_id`, which the configurable dashboard already uses.

| Field | Meaning |
|---|---|
| `channels` | The channel tabs this client gets (P4): any of `meta`, `google-ads`, `snapchat`, `axon`, `linkedin`, `tiktok`, `tiktok-shop`, `blitz`. These are the sub-tab ids (section 9). |
| `attributionSource` | `triple_whale` or `platform` (P2). |
| `shopTotalsSource` | `triple_whale` or `shopify` (P2). |
| Account ids | Snapchat ad account, AXON account (its Supermetrics login too, for history: pilot D15), TikTok advertiser, TikTok Shop shop id. A Shopify store is linked in `shopify_installs.client_id` instead (pilot 5.2). |
| Secret names | For per-client credentials only (6.2). |
| `internalOnly` | While true, the new tabs render only under `/dashboard`; the portal page, portal sidebar, `exportablePages` and the export route leave them out (pilot 7.5). |

Onboarding a client is: share each account into the Avenue Z homes (or install the apps), fill in `paid_media_config`,
enter goals. No code, no redeploy.

## 8. Data model

All marts are keyed by the platform's own ids (account, shop, advertiser), never by a client slug; the app resolves a
client's ids from its `clients` row, as `lib/bq` does today. Every money column carries its currency (pilot D14).
A metric a source lacks is NULL, never 0.

**Paid media (from the pilot, section 6 there):** `mart_paid_channel_daily` (every ad channel in one schema),
`mart_paid_geo_daily` (campaign × country), `mart_paid_creative` (and its daily video table), `mart_tw_attribution_daily`, `mart_tw_shop_daily`,
`mart_tw_spend_daily`.

**Added for the product:**

| Mart | Grain | Holds |
|---|---|---|
| `mart_paid_outcomes_daily` | date × source × channel × account × campaign × ad set × ad | A thin dbt view: Triple Whale attribution rows and platform-reported purchases and revenue side by side, with a `source` column. The app picks rows by the client's `attributionSource` (P2), so switching source is a config change. In phase 1 it is a view over `mart_tw_attribution_daily` and `mart_paid_channel_daily`, no new pipeline. |
| `mart_shop_daily` | date × source × shop | A thin view: total sales, orders, new and returning customers, sessions where known, with `source` (Triple Whale or Shopify). The app picks by `shopTotalsSource`. Feeds MER, AOV and blended numbers. |
| `mart_tiktok_shop_daily` | date × shop | Raw GMV, refunds, GMV net of refunds, orders, customers, new and returning customers, items sold, co-funding where available. |
| `mart_tiktok_shop_product_daily` | date × shop × product | GMV, orders, items sold, refunds. |
| `mart_tiktok_shop_creator_daily` | date × shop × creator | Affiliate GMV, orders, commission, content count. |
| `mart_tiktok_shop_content_daily` | date × shop × content | Shoppable video, LIVE and product card: views, GMV, orders, by format. |
| `mart_gmv_max_daily` | date × advertiser × campaign | GMV Max spend, attributed GMV, orders, ROI, at the finest grain the API gives (O13). |
| `mart_tiktok_shop_health` | snapshot × shop | Shop health and platform status as the API exposes them (O12). |
| Blitz marts | per O11 | A video table (one row per video, status dates) and a monthly rollup that reconciles to it. Designed once O11 is settled. |

**Lead-gen (phase 4 note, nothing built now, P3):** a result type per client with a per-channel override; leads in
`mart_paid_channel_daily` (or from HubSpot, O15) and a `result_type` on the outcomes view. Meta leads are out unless the
team reverses its decision to drop them (`lib/paid-media/overview.ts:17-21`).

**Neon tables:** `paid_media_goals`, `paid_media_product_map` and `paid_media_creative_notes` (pilot sections 6 and
7.3), commentary as today.

## 9. Pages

Navigation, shown per client (P4), with sub-tab ids: Executive Summary (the overview, no id), Meta (`meta`), Google
Ads (`google-ads`), Snapchat (`snapchat`), AXON (`axon`), LinkedIn (`linkedin`), TikTok (`tiktok`), TikTok Shop
(`tiktok-shop`), Blitz Reporting (`blitz`), Creative Analysis (`creative`). `meta` and `linkedin` keep their ids and
render the new component for a client with `paid_media_config`, the old one otherwise; old clients keep `paid-search`.

**Shared across every page** (pilot section 7): the report shell; date range with daily, weekly, monthly and custom;
previous period and previous year side by side (pilot D8, D13); drill-down carried in the URL; a definitions drawer
naming each metric's formula and source; CSV per table (PDF export of the new tabs waits for the portal phase, pilot
7.4); empty states that say why ("No Snapchat spend
in this range"), never an error.

**Executive Summary and channel tabs:** as the pilot spec's 7.1 and 7.2, with numbers from the client's sources (P2).
For a client with TikTok Shop, the Executive Summary has two blocks that are never blended:
- **Website (DTC):** spend on the channels that send traffic to the website (TikTok DTC included), attributed revenue,
  ROAS, CPA, and MER over shop total sales.
- **TikTok Shop:** TikTok Shop ad spend (GMV Max and other Shop ads), Shop GMV, ROI and TACoS.
- A total spend card shows both blocks and their sum. No ROAS or MER is computed across the two.
- If the client syncs TikTok Shop orders into Shopify, shop total sales leave them out (by sales channel), so Shop GMV
  is not counted twice (O18).

**Creative Analysis:** as the pilot's 7.3, across every channel the client runs. TikTok Shop content (affiliate videos,
LIVE) is not an ad creative and stays on the TikTok Shop tab.

**TikTok Shop** (its own sub-tab):
- KPI cards: raw GMV, GMV net of refunds, total sales, orders, customers, new and returning customers, items sold, AOV.
- GMV Max: spend, attributed GMV, ROI (ROAS), and TACoS (TikTok Shop ad spend ÷ Shop GMV; TikTok DTC spend is not in it).
- Breakdowns: product, creator (affiliate GMV, commission), format (shoppable video, LIVE, product card).
- Trends over time for customers, products, creators and formats.
- Co-funding where the API reports it; shop health and platform status (O12).
- TikTok DTC ads stay on the TikTok tab; this tab never mixes them in.

**Blitz Reporting** (outline, P8):
- Overview with filters (Blitz, type, month, platform, creator, product; the brief's client filter implies a
  cross-client view, which the per-client report route cannot host, O19) and counts by status: samples sent,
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
- a staff approver signs it off through the existing commentary approval flow. `COMMENTARY_APPROVERS` is one
  app-wide list today, so any approver can approve any client; the portal phase adds a per-client reviewer list
  (in `paid_media_config`) so each client's drafts have a named reviewer;
- the approval, the approver and the approved text are kept as the audit trail;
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
- **Days are each source's own.** Triple Whale rows (the shop's time zone) and platform rows (each ad account's time
  zone) join on the date each reports. The definitions drawer says so; a day's totals can differ slightly between them.

## 13. Phases

| Phase | What | Gate to start |
|---|---|---|
| 0 | Shared homes and access requests (pilot section 11); create the public Shopify app; **create the TikTok Shop Partner Center app and the TikTok developer app and submit them for review**, since their approval takes weeks. | Now |
| 1 | ColourPop pilot, phases 1 to 2 of the pilot spec: Triple Whale, Meta, Google Ads, Snapchat, AXON, Creative, Executive Summary. Built on `paid_media_config` and the two thin outcome views from the start, so a client on other sources (P2) needs no page change. | Supermetrics offboarding's Dec 18 gate |
| 2 | **TikTok Shop**, with a client that runs it (a TikTok Shop client such as Eskiin, O14): TikTok Ads connector (with GMV Max), TikTok Shop connector, the TikTok Shop marts and tab, and the Executive Summary's TikTok Shop block. ColourPop gets its TikTok tab when it restarts TikTok. | Pilot parity; TikTok apps approved |
| 3 | **Blitz**, with a client that runs it: the record from O11, the Blitz marts and tab. | O11 answered |
| 4 | **LinkedIn and lead-gen**: build the lead result type from the phase 4 note (P3, section 8), the LinkedIn tab, and moving a lead-gen client (Renaissance) onto the new tabs. | A lead-gen client ready to move; O15 |
| 5 | **Client portal**: LLM insight drafts through Glean with the review layer and per-client reviewers (section 10); the goals screen; PDF export of the new tabs; turning off `internalOnly` client by client. | Staff have used the tabs for a full reporting cycle |

## 14. Open items

Pilot open items O1 to O10 (pilot spec, section 12) stay open there, except O7, which moved here as O11. Product-level
items continue the numbering:

| # | Item | Who |
|---|---|---|
| O11 | **Blitz per-video record.** The Blitz workbook is a finance ledger with no row per video or status dates. Does the Blitz team track videos in Trybe, and for every client and every Blitz (including TikTok and TikTok Shop)? Can Trybe export or give API access to that data? If not, a structured sheet or a table with an entry screen in this app. Asked of Dianna, 2026-12-03. Trybe appears to cover Meta and Shopify only, from third-party reviews. | Dianna with the Blitz team |
| O12 | **TikTok Shop API coverage.** Which of the brief's metrics the Partner Center API gives (product, creator, LIVE, video and product card performance, co-funding, shop health) versus Seller Center only. Third-party guides say some analytics are dashboard-only; check the official docs before the TikTok Shop phase. | Builder, during phase 0 app setup |
| O13 | **GMV Max grain.** The Marketing API has a dedicated GMV Max report; reports differ on whether it gives ad or video level and on a 30-day limit for daily queries. Decides the grain of `mart_gmv_max_daily`. | Builder |
| O14 | **TikTok Shop pilot client.** The brief's TikTok Shop reference report is Eskiin's; confirm the client and its access. | Paul with Dianna |
| O15 | **Lead source for lead-gen clients:** platform lead conversions or HubSpot (already connected for some clients). | Paul, at phase 4 |
| O16 | Resolved 2026-12-03: Paul confirmed P3 (purchases only now; the lead result type in phase 4). | — |
| O17 | **What the history fallback (pilot D15) needs for Snapchat and AppLovin.** `connector_switch_union` accepts only googleads, meta and linkedin today, so it needs extending. AppLovin's Supermetrics table has no account column, only the Supermetrics login, so the stitch is keyed by that login mapped to a client. The existing Snapchat and AppLovin staging models turn NULL into 0, so the stitched path keeps NULLs. AppLovin reports conversions in five windows (0, 1, 2, 3 and 7 days); pick the one ColourPop's reporting uses. Only needed if the APIs stop short of 13 months (pilot O5). | Builder; the window with the paid team |
| O18 | **TikTok Shop orders in Shopify.** Whether the TikTok Shop client syncs Shop orders into Shopify, and how to tell them apart (sales channel), so shop totals leave them out. | Builder, with the TikTok Shop client |
| O19 | **Cross-client Blitz view.** The brief's Blitz client filter implies one view across clients. The report routes are per client; a cross-client view is a new internal page. Decide in the Blitz phase. | Paul, at phase 3 |
| O20 | **Who owns search for each client.** Before a client's Google Ads tab is shown, the team that runs its search confirms the numbers belong in this view (P11). For ColourPop, ask Dianna. | Paul with Dianna |
| O21 | **Do Shopify's metric cards work with the address allowlist on?** Their data calls start in the merchant's browser, not at our fixed address. Test on a development store before submitting; if they are blocked, the screen shows the connection state and the dates pulled instead. | Builder |
| O22 | **Can Avenue Z submit a new app now?** Shopify allows one new app in review at a time, and blocks a submission while any app the organization already has on the App Store has under 10 paid installs. Once this app is published the same rule blocks our next new app until this one has 10. **Checked 2026-12-16: not blocked.** None of the 40 apps in the organization is published or in review; three public apps are drafts, and the organization has not registered for the App Store yet (the fee shows as waived). It becomes blocked if another app is submitted first, or is published and has under 10 paid installs, so check again just before submitting. | Paul |
| O23 | **Data protection answers for Level 2 approval:** how long we keep data, who can see it, how access is logged and what we do in an incident. They must be true, so they need an owner. The privacy policy text needs the same sign-off. | Paul with Thomas |
| O24 | **How Kind Patches moves to the shared app.** Its configurable dashboard runs arbitrary ShopifyQL live from Vercel (`lib/dashboard/adapters/shopify.ts`), which has no fixed address. Either its metrics move to the warehouse or those calls go through the fixed address. Until then its own app stays, and needs its own allowlist before 2027-01-01. The old install routes (`app/api/shopify/install`, `callback`) go with it. | Paul and the builder |
| O25 | **How far back ShopifyQL goes and what a no-sales day returns.** The docs' 60-day limit is on `read_orders`, not `read_reports`; check on the first real store, since year-over-year needs 13 months. | Builder |

## 15. Architecture diagram

Drawn 2026-12-03 from this spec and the pilot spec, as a private claude.ai page (Paul shares it):
<https://claude.ai/artifact/US1ubKmutLCg1twC7neXMd>. It shows the platform homes (6.1), Secret Manager and the
connectors, BigQuery `raw`, dbt and the marts (8), the app's cached reads and report sections (9), the readers (staff
now, clients in phase 5), the app-install flows, staff inputs, and Neon holding configuration only (7), with the phase
each part lands in. Update it when a decision or open item here changes a box or an arrow (O8, O10, O11, O12, O13, O18).
Changed since it was drawn: Shopify stores no token (6.2), and its connector calls out through one fixed address.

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
