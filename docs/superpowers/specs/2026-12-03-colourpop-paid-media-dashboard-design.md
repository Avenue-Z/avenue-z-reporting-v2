# Paid Media Dashboard: ColourPop pilot

Status: approved by Paul, 2026-12-03. Owner: Paul. Branch `docs/colourpop-paid-media-spec` (base `dev`).

This is the first phase of the whole Paid Media dashboard, designed in
[`2026-12-03-paid-media-dashboard-product-design.md`](./2026-12-03-paid-media-dashboard-product-design.md) (the product
spec, decisions P1 to P12). Where the two disagree, the product spec wins.

The paid team builds its weekly and monthly paid media reports by hand: decks with an executive summary, a slide per
channel, and a separate creative review. This spec replaces that work with Paid Media tabs in this app, built first for
one client, ColourPop, and shown first to the Avenue Z team only. The full product brief covers nine tabs; this spec
builds the ones ColourPop uses and sets the shape the others will follow.

No client figure, account id, API key or deck number is in this repo. Account ids live in the Neon `clients` row;
figures quoted while planning are in private notes outside it.

## 1. Why

- **Replace manual reporting.** One place that shows what changed, why, what drove it and what to do next, instead of a
  deck rebuilt by hand each week.
- **Comparable channels.** Every channel tab has the same structure, so a CPA on Snapchat can be read against a CPA on
  Meta without translation.
- **No Supermetrics.** The licence ends 2027-01-20. Every number here comes from Avenue Z's own connectors through
  BigQuery, the path the Supermetrics offboarding already set up
  (`dashboard-supermetrics-offboard/docs/2026-10-26-supermetrics-offboarding-roadmap.md`, outside this repo).

## 2. Goals, non-goals, anti-goals

**Goals (pilot):**
- ColourPop's paid team can run its weekly review from the app instead of a deck: Executive Summary, Meta, Google Ads,
  Snapchat, AppLovin, TikTok and Creative Analysis.
- Revenue, purchases and new-customer numbers match what ColourPop already sees in its decks: Triple Whale, Triple
  Attribution.
- Each number says where it comes from (platform-reported or Triple Whale) and what window it uses.
- Previous-period and year-over-year comparisons on every KPI, where history allows.
- Adding the next client is a config row plus any connectors that client needs, not new page code.

**Non-goals (pilot):**
- LinkedIn, TikTok Shop and Blitz tabs. ColourPop runs none of them. They are the next pilots' work (a TikTok Shop
  client such as Eskiin, a Blitz client), and the data model below leaves room for them.
- Rokt Ads. ColourPop runs it, but it is small and outside the product brief.
- Client portal access. The pilot is internal only (D4). The portal comes in a later phase, with the AI review layer.
- LLM-written insights. Insights in the pilot are computed by rules in code plus staff commentary (D9).
- An admin UI for goals. Goals are entered through Drizzle Studio in the pilot.

**Anti-goals (a failure even if it works):**
- A headline ROAS that silently differs from the Triple Whale number ColourPop is used to.
- A blank tile or a stale number with no notice.
- Any call to Supermetrics, or any new vendor API call at page load. (Reading Supermetrics rows already landed in
  `raw` as frozen history is allowed, under D15.)
- A ColourPop-only shortcut that has to be rewritten for the second client.
- Holding up the Supermetrics offboarding. Its Dec 18 gate comes first (section 11).

## 3. Decisions

| # | Decision | Source |
|---|---|---|
| D1 | **Build in this app** (`avenue-z-reporting-v2`), not in `avenue-z-intelligence`. This app has the multi-client shell, roles, the Paid Media report with Meta and Paid Search sub-tabs, the BigQuery read path (`lib/bq/`), PDF export and staff commentary. Intelligence keeps about 30 days of history (no YoY), is wired per client in code, and is a separate product. Its metric maths (`lib/analytics/query.ts`, `metrics.ts`) and CSV export (`lib/server/export.ts`) are worth copying as reference. | Paul, 2026-12-02 |
| D2 | **No Supermetrics.** Platform APIs → Cloud Run connectors in `data-warehouse` → BigQuery `raw` → dbt `staging`/`core`/`marts` → this app's `lib/bq`. The same pattern as the Google Ads, Meta and LinkedIn connectors built for the offboarding. | Paul, 2026-12-02 |
| D3 | **Pilot client: ColourPop.** | Paul, 2026-12-02 |
| D4 | **Internal first.** The new tabs are for the Avenue Z team at `/dashboard/colourpop/...`. ColourPop gets no portal users for this in the pilot. If ColourPop already has portal users, the new sub-tabs are hidden from the portal (section 7.5). | Paul, 2026-12-03 |
| D5 | **Tabs:** Executive Summary, Meta, Google Ads, Snapchat, AppLovin, Creative Analysis. Google Ads is not in the product brief but is ColourPop's top source of new customers, and its connector already exists. TikTok is not shown: ColourPop paused TikTok in H2 2026 and plans to restart it in 2027; its tab appears when `tiktok` joins ColourPop's channels (product spec P4), after the TikTok Ads connector lands in the TikTok Shop phase. | ColourPop 2026 lookback deck; Paul, 2026-12-02 |
| D6 | **Outcome numbers come from Triple Whale; delivery numbers come from the platforms.** Revenue, purchases, new-customer revenue and purchases, ROAS and CPA use Triple Whale's Triple Attribution, which is what ColourPop's own reporting uses ("TW ROAS", "TW NC ROAS"). Spend, impressions, clicks, CTR, CPC, CPM, landing page views, add to cart, checkouts and video metrics come from each platform's own connector. Platform-reported purchases and revenue are kept and shown as a labelled secondary figure. | ColourPop decks; Paul, 2026-12-02 |
| D7 | **Spend comes from the platforms, not Triple Whale.** Platform spend is the billed number. Triple Whale's spend mirror is used for the parity check in 10.2 and, on the Executive Summary, for channels the pilot doesn't pull (D16). | My call: one source per number, and the platform is the system of record for spend |
| D8 | **Comparisons:** every KPI card shows the previous period and the same period a year earlier, side by side. Where a source has less than 13 months of history, the YoY figure shows "—" with a tooltip saying why. | Product brief |
| D9 | **Insights in the pilot are rules plus people.** Code computes "what changed" (largest movers), "needs attention" (goal misses, fatigue flags) and a fixed recommended action per rule (section 8). Staff add free-text notes in the existing commentary box (`lib/commentary/`). No LLM in the pilot. When LLM drafts come later they go through Glean (the repo rule, `docs/official-feedback/handoff.md:105`) and, before any client sees them, the AI review layer. | My call: internal pilot, and rules are checkable before an LLM is |
| D10 | **The Paid Media report gets an ecommerce variant.** The existing Paid Media overview is lead-gen oriented (spend and clicks across Paid Search, Meta, LinkedIn). For a client with a `paid_media_config` (product spec section 7), the overview becomes the Executive Summary in section 7.1 and the sub-tabs are the new ones (product spec section 9 gives the ids); a client without it keeps today's overview and sub-tabs. | My call, see Approaches |
| D11 | **Goals live in Neon,** in a new `paid_media_goals` table (section 6), entered by hand in the pilot. | My call: goals are config, like the rest of the client row |
| D12 | **Where Triple Whale has no outcome at the grain shown, show platform-reported outcomes, labelled.** This covers the market (country) breakdown, which Triple Whale does not split by (the platforms' geo data is campaign × country, section 6), and any channel Triple Whale does not attribute (AppLovin is the likely one). The column header and the definitions drawer say "platform-reported" for those cells. This is different from 10.1: there, Triple Whale's main numbers are missing altogether, and the build stops. | My call (builder check): "—" would leave the market view and maybe a whole tab without outcomes |
| D13 | **The comparison and granularity changes apply only to the new pages.** The existing `compareRange` URL parameter keeps its meaning for every other section and for PDF export. The new pages always show exactly two comparisons: **previous period** (the `compareRange` the picker sets; if none, or if it is the previous year, the equal-length period just before `dateRange`) and **previous year** (the same dates a year earlier, worked out from `dateRange`). | My call (builder check): about a dozen sections and PDF export read `compareRange`, and section 9 promises they stay unchanged |
| D14 | **One currency.** The pilot assumes ColourPop's ad accounts and Triple Whale shop all report in the same currency. Phase 1 checks this first. If they don't, the build stops and the conversion rule comes back to Paul. Checked 2026-12-03: Meta and Google Ads are both USD; Triple Whale is still to check. Their time zones differ (Meta Los Angeles, Google Ads Chicago), so each platform's "day" is its own account's day; cross-channel daily totals are summed as reported, and the definitions drawer says so. | My call (builder check) |
| D15 | **History: API backfill first; frozen Supermetrics history only as a fallback for Snapchat and AppLovin.** Every new connector backfills as far as its API allows. Where Snapchat's or AppLovin's API stops short of 13 months, the gap before the connector's first day is filled from the Supermetrics rows already landed in `raw` (`SCM_*`, `AXON_APPLOVIN_TABLE`), stitched per (source, account) at a switch date like the offboarding's `connector_switch` (`dbt` var block or seed). Those rows are history only: nothing new comes from Supermetrics, and each stitched source gets an overlap parity check before it is shown. Meta and Google use their own API backfill and no Supermetrics history (the Supermetrics Meta raw mixes two attribution settings, `docs/notes/2026-10-27-hub-settings-meta.md` in `data-warehouse`). | Paul, 2026-12-03 |
| D16 | **Total paid spend includes channels the pilot doesn't pull.** On the Executive Summary only, blended spend, MER, blended ROAS and blended CPA add Triple Whale's spend mirror for every channel without its own connector (Rokt and any others), so the blended totals match ColourPop's decks. That spend is labelled "via Triple Whale" in the channel table and the definitions drawer. Channel tabs and pilot-channel rows keep platform spend (D7). | Paul, 2026-12-03 |
| D17 | **Agency-level access on every platform that offers it.** Each platform gets one Avenue Z home (business portfolio, manager account, Triple Whale partner account, Snap organization, TikTok Business Center), owned by a shared mailbox, that clients share their accounts into; connectors read with one Avenue Z credential per platform. Per-client keys only where the platform has no agency model (AppLovin), and never a person's own login (5.3). | Paul, 2026-12-03 |

## 4. Approaches

**A. Extend the Paid Media report (chosen).** Add the ecommerce Executive Summary, the new channel sub-tabs and
Creative Analysis to the existing `paid-media` report. One shared channel-tab component reads one cross-channel mart, so
every channel looks the same and a new channel is a mart row plus a sub-tab name. This reuses the routing
(`app/dashboard/[clientSlug]/reports/page.tsx`, `PAID_MEDIA_SUBSECTION_NAMES`), the date and compare picker, the KPI
cards, the data tables, the data-delayed notice and PDF export.

**B. Build it on the configurable dashboard.** Flexible, but it has no tabs, bar and line blocks take one dimension,
its main data adapter is the Supermetrics one the offboarding removes, and it has open bugs (the compare series joins by
position, not date; `CLAUDE.md`, "Known Follow-ups"). The brief asks for a fixed, comparable structure, which is what
report sections give.

**C. Build it in `avenue-z-intelligence` or a new app.** Rejected in D1.

Paul chose the app (D1); the choice of A over B is mine, for the reasons above.

## 5. Data sources and connector work

All connectors live in `data-warehouse`, follow the `connectors/_shared` pattern (writer, retry, freshness, accounts
from the Neon `clients` table), and each gets a data contract (`contract.yaml`) and freshness monitoring, as the
offboarding connectors did.

| Source | Today | Pilot work | Access needed |
|---|---|---|---|
| Meta | Our connector is live (`connectors/meta`): campaign, ad, ad daily, conversion (by action type), geo, age/gender, video, reach by range. Ad-level rows keep link clicks, landing page views and post engagement only. | Add ColourPop's ad account to its `meta_config`. At ad level, add purchases, add to cart and initiate checkout counts, and request `action_values` (the conversion job asks only for `actions` today, so no platform revenue exists yet). Add purchases and `action_values` to the geo job, which today keeps only landing page views, link clicks and post engagement (D12). Add a creative pull (`/adcreatives`: creative id, format, thumbnail URL, video id). Phase 2: add 3-second views, ThruPlays and p25–p100 to the video job, which today requests only ids (`connectors/meta/FIELDS.md`); hook and hold rate depend on it. | ColourPop's ad account assigned to the system user, `ads_read` (done 2026-12-03) |
| Google Ads | Our connector is live (`connectors/googleads`). | Add ColourPop's customer id to `paid_search_config`. Confirm Shopping and PMax campaigns land in the campaign mart; add product-level (`shopping_performance_view`) only if section 7 needs it (left to the builder). | The connector's service account as a Read only user on ColourPop's account (done 2026-12-03) |
| Triple Whale | This app queries it at page load (`lib/triplewhale/`), reading platform-reported values (`channel_reported_conversion_value`) because the pixel revenue columns came back empty for some shops. | New connector: daily pull of Triple Attribution revenue, orders, new-customer revenue and orders by channel, campaign, ad set and ad, plus shop-level total sales, orders, new customers and sessions. **First task: check the pixel columns are populated for ColourPop's shop** (10.1). Reference: intelligence's Kind Patches Triple Whale pull, which reads new-customer orders (`lib/sources/kind-fetch.ts`, `tw-*.ts`). | ColourPop invites Avenue Z's Triple Whale partner account (User access, expenses not blocked) and confirms its shop id (5.3) |
| Snapchat | Supermetrics Hub transfer into `raw.SCM_*` (staging to `mart_snapchat_campaign_performance`), frozen from Jan 20. | New connector: Snapchat Marketing API stats at campaign, ad squad and ad level, daily: spend, impressions, swipes, video views, conversions (purchases, add to cart, checkouts) and their value, plus creative media URLs. | ColourPop shares its ad account with Avenue Z's Snap organization; our app is authorized once (5.3) |
| AppLovin (AXON) | Supermetrics history in `raw.AXON_APPLOVIN_TABLE` (to `mart_applovin_performance`); the Supermetrics AppLovin licence has lapsed, so nothing new lands. | New connector: AXON reporting API, daily by campaign, ad and creative: spend, impressions, clicks, installs/purchases and value as the API exposes them. | ColourPop's AXON report key, sent to Paul directly (5.3) |
| TikTok Ads | Dead Supermetrics feed. | Phase 3, when ColourPop restarts TikTok (section 11). The tab shows the empty state until then. | TikTok Marketing API developer app |
| Shopify | Not needed for the pilot: Triple Whale's shop-level numbers cover total sales and new customers. | None. | — |

### 5.1 How each connector authenticates

Every connector authenticates once, as Avenue Z, and reads each client's account ids from that client's Neon `clients`
row. Onboarding a client to a platform means sharing the client's account with Avenue Z's identity on that platform;
no per-client connection flow is built. Tokens and keys live in Secret Manager for the Cloud Run jobs, never in the
repo or the database; only account ids go in the `clients` row.

| Platform | API and auth | What ColourPop needs |
|---|---|---|
| Meta | Marketing API (Graph Insights); Bearer token of a system user in the Avenue Z business portfolio (`META_ACCESS_TOKEN`) | Ad account shared into the Avenue Z portfolio and assigned to the system user with `ads_read` |
| Google Ads | Google Ads REST API (GAQL `searchStream`); a Google service account plus our developer token (`GOOGLE_ADS_SERVICE_ACCOUNT`, `GOOGLE_ADS_DEVELOPER_TOKEN`) | The service account added as a Read only user on ColourPop's account (done 2026-12-03; see below) |
| Triple Whale | API v2 (`api.triplewhale.com/api/v2`), `x-api-key`, shop chosen by `shopId` in the request | Invite Avenue Z's partner account; confirm the shop id (5.3, O8) |
| Snapchat | Marketing API, OAuth2: an app registered in Avenue Z's Snap Business Manager, authorized once by our shared Snap user; we keep the refresh token | Share the ad account with Avenue Z's Snap organization (5.3, O9) |
| AppLovin (AXON) | Reporting API with a report key as a query parameter (intelligence's Kind Patches pull is a reference, `lib/sources/hourly-paid-media.ts`) | ColourPop's AXON report key (5.3, O10) |
| TikTok Ads (phase 3) | TikTok API for Business: a developer app, then advertiser approval through OAuth | Not needed until ColourPop restarts TikTok |

Triple Whale and Snapchat have the most lead time: our own partner account and Snap organization have to exist before
ColourPop can share anything with them (5.3). The rest are account-sharing steps for whoever holds admin on each
platform.

**Checked 2026-12-03:** the Meta connector's token (`reporting-connector`) and the Google Ads connector's service account
(`googleads-connector@…`) both read ColourPop's account. The Google Ads connector sends no manager-account
(`login-customer-id`) header, so its service account must be a user on each client account directly, as it is on
Renaissance's and now ColourPop's. Granting it once on the Avenue Z manager account and sending that header would remove
the per-client grant: a small connector change, worth doing before the second Google Ads client after ColourPop.

**Shared logins.** Snapchat, TikTok and Triple Whale grant access to a user. The user that authorizes our app or holds
our key should be a shared Avenue Z account (as `google@avenuez.com` is for Google), not a person's, so one person
leaving does not stop every client's data at once. Section 5.3 sets this out per platform.

### 5.2 One public Shopify app (started in phase 0, alongside the pilot)

Today the dashboard uses one Shopify app per client: custom distribution, which installs on a single store, with its id,
secret and token in per-client env vars (`SHOPIFY_KIND_PATCHES_CLIENT_ID`, `_CLIENT_SECRET`,
`SHOPIFY_ADMIN_TOKEN_KIND_PATCHES`; routes `app/api/shopify/install` and `callback`). That does not scale: every client
needs a new app and a redeploy.

The replacement is **one app, "Avenue Z Reporting", with public distribution and limited visibility** (Shopify's current
name for "unlisted": it has a listing page and a link, but is not in App Store search). A client installs it from that
link and does nothing else. A custom app cannot do this: it installs on one store, or on several stores of one Plus
organization. Shopify reviews a limited-visibility app exactly as it reviews any other. ColourPop does not need the app
(its shop numbers come from Triple Whale), so it never blocks the pilot. Rules below are from shopify.dev, read
2026-12-16; the build plan is `docs/superpowers/plans/2026-12-16-shopify-app.md`.

**State, 2026-12-16:** the app exists as a draft in Avenue Z's Shopify organization. No distribution method is chosen
(the choice is permanent), and it has no scopes, installs or allowlist yet. It can be tested on a development store as
it is.

**How a store connects:**

1. The store owner installs the app from its Shopify listing. Shopify grants the scopes itself (managed installation),
   so there is no OAuth redirect page to build, and the app never asks for a shop domain.
2. Shopify opens the app's screen inside the store's admin. The screen sends Shopify's signed ID token to our server,
   which checks it and records the store in Neon (`shopify_installs`).
3. A team member links that store to a client (`shopify_installs.client_id`). An unlinked store is never pulled, because
   anyone holding the link can install the app.
4. The warehouse's Shopify connector pulls daily totals for linked stores.

**Keys: none stored per store.** A public app may ask Shopify for a one-hour key for any store that has it installed, by
signing the request with the app's own private key ("application-only access"). The connector does that on each run. So
there is one private key in Secret Manager and no per-store token, encryption key or refresh job. This replaces the
earlier plan to store each store's token encrypted in Neon. It also meets Shopify's expiring-token rule.

**What it reads:** daily total sales, orders, new customers and returning customers through ShopifyQL, with one scope,
`read_reports`. No customer-level row is ever requested or stored. Shopify still requires **Level 2 protected customer
data** approval for any ShopifyQL query, even totals, so the request and its data protection answers are part of the
review (product spec O23).

**The screen inside Shopify.** Review requires a working one. It shows the connection state and the store's own totals
for the last 30 days, drawn by Shopify's own metric cards, which read with the viewer's own access. It says what is
shared with Avenue Z, what is not, and links the privacy policy. It has no login of its own, so a reviewer needs no test
account from us.

**No charges.** The app is free: no billing code, no paid plan, and no mention of fees, retainers or agency services on
the screen or the listing, which describe a reporting tool. (Shopify charges Avenue Z a one-time App Store registration
fee; that is ours, not a merchant's.)

**One fixed address.** Shopify requires public apps to list the addresses their Admin API calls come from. Every such
call comes from the connector, through one reserved static address in Google Cloud. Vercel makes no Admin API calls for
this app, so its changing addresses never matter.

**Privacy messages.** Four signed webhooks: `customers/data_request` and `customers/redact` (we hold nothing about
individual customers, so they are acknowledged and logged without their contents), `app/uninstalled` (stops the pulls),
and `shop/redact` (deletes the store's rows from the warehouse and Neon, within Shopify's 30 days).

**Deadline that can block it.** From 2027-01-01 (11:59 PM ET), one Avenue Z custom app without an address allowlist can
stop new installs of any of our apps on outside stores, possibly including this one. Avenue Z has 16 older Shopify apps;
their owners need to act before then. Nothing in this build fixes that.

**Kind Patches** stays on its own app for now. Its configurable dashboard runs arbitrary ShopifyQL live from Vercel,
which daily totals cannot replace (product spec O24).

### 5.3 Shared access across platforms (the Business Manager pattern)

Meta's model is the target everywhere: Avenue Z has one agency home on the platform, each client shares its account into
that home once, and our connector reads every shared account with one Avenue Z credential. Nothing is tied to a
person's login, staff come and go inside our home without the client, and a client revokes us in one place.

Most platforms have an equivalent. Where one does not, the fallback is a per-client key held in Secret Manager, never a
person's login.

| Platform | Avenue Z's home on the platform | What a client does, once | What our connector uses | One credential for every client? |
|---|---|---|---|---|
| Meta | Avenue Z business portfolio, system user `reporting-connector` | Shares its ad account into our portfolio; we assign it to the system user with `ads_read` | The system user's token | Yes. Live; ColourPop added 2026-12-03 |
| Google Ads | Avenue Z manager account (MCC) and the connector's service account | Today: adds the service account as a Read only user on its account. Target: links its account under our manager account | The service account (impersonated) | Per-client grant today. One grant on the manager account once the connector sends `login-customer-id` (5.1) |
| Triple Whale | Avenue Z partner account on the Triple Whale Partner Platform (free, unlimited users and businesses, per Triple Whale) | Invites our partner account from its business settings with User access, and leaves "block expenses" off (D16 needs the spend it tracks for channels we don't pull) | An API key, with the shop picked by `shopId` | To verify (O8). A user-level key reads a shop the user can see (proven on Kind Patches); whether a partner-account key reads every connected shop is not documented |
| Snapchat | Avenue Z organization in Snap Business Manager, with a shared member user and our Marketing API app | Shares its ad account with our organization (Business Details → Ad Accounts → Account Sharing) | One OAuth refresh token for the shared user; accounts shared in are listed by `/v1/me/source_organizations?shared_entity_type=ad_account` | Likely, since Snap tokens follow the user's permissions and pick up newly shared accounts without a new token. To verify on the first shared account (O9) |
| TikTok Ads (phase 3) | Avenue Z Business Center, with our developer app | Adds our Business Center as a partner and assigns its ad account to it | One advertiser authorization from a Business Center admin | Expected; check when TikTok is built |
| AppLovin (AXON) | None found. The report key belongs to one AppLovin account | Sends its report key | That client's key, stored per client in Secret Manager under a name kept in its `clients` row | No, as far as the docs go. Ask AppLovin whether an agency key exists (O10) |
| Shopify (not in the pilot) | The public, limited-visibility app (5.2). Shopify's collaborator access is for staff signing in to a store, not for API data | Installs the app from its Shopify listing link | A one-hour key per store, requested on each run with the app's private key | Yes. One private key; no per-store token |
| LinkedIn (not in the pilot) | The existing connector's setup, unchanged | — | — | — |

**Shared identities to create first (phase 0).** Each home above is owned by a shared Avenue Z mailbox, not a person,
with at least two staff as admins so it never has a single owner: the Triple Whale partner account, the Snap organization
and its member user, and later the TikTok Business Center. Their logins and the connector credentials live in the
team's password manager and Secret Manager; none are in this repo.

**What this changes for onboarding.** A new client's access request becomes a fixed list Dianna can send: share the Meta
ad account to the Avenue Z portfolio, add the Google Ads service account (or link under our manager account), invite the
Triple Whale partner account, share the Snapchat ad account with our organization, send the AppLovin report key. No
per-client app, and no code change, only the account ids in the client's `clients` row.

## 6. Data model

New dbt marts in `marts`, keyed by the platform's own account id (Triple Whale: shop id), full history (no retention cap),
partitioned by date. No mart carries a client slug (none in the warehouse does, and a connector pulls an account once even
when two clients list it); the app resolves a client's account ids from its `clients` row and filters by them, as
`lib/bq` already does.

**Connector rows, not the switch.** The new marts read our connectors' staging directly. They do not go through
`connector_switch_union`, which serves a Meta, Google Ads or LinkedIn account from Supermetrics unless the account has a
line in the `connector_switch` model; Meta and Google Ads use their own API backfill (D15), so the new marts need no
switch line and a new client needs no dbt change.

The pages read outcomes and shop totals through the source-neutral `mart_paid_outcomes_daily` and `mart_shop_daily`
(product spec, section 8), built over the Triple Whale marts below, so a client on Shopify or platform outcomes needs no
page change.

| Mart | Grain | Holds |
|---|---|---|
| `mart_paid_channel_daily` | date × channel × account × campaign × ad set × ad | Spend, impressions, clicks, link clicks, landing page views, add to cart, checkouts, platform purchases, platform revenue, currency. One schema for every channel; a column a platform lacks is NULL, never 0. |
| `mart_tw_attribution_daily` | date × channel × campaign × ad set × ad | Triple Attribution revenue, purchases, new-customer revenue, new-customer purchases, plus the attribution model and window as columns. |
| `mart_tw_shop_daily` | date | Total sales, orders, new customers, returning customers, sessions. Used for MER, AOV and blended numbers. |
| `mart_paid_geo_daily` | date × channel × account × campaign × country | Spend, impressions, clicks, platform purchases and revenue by country. Campaign level because Google Ads' geo report (`geographic_view`) is campaign level, and Meta's action counts do not add up across breakdowns, so country rows never roll up to the ad totals. Feeds the market breakdown (D12). |
| `mart_tw_spend_daily` | date × channel | Triple Whale's spend mirror per channel. Used for the parity check (10.2) and for D16's channels without a connector. |
| `mart_paid_creative` | creative (ad) | Channel, ad id, creative id, ad name, format (image, video, carousel), thumbnail URL, first-spend date, plus daily video metrics in a companion daily table: 3-second views, ThruPlays, p25–p100 completions. |

The existing `mart_fbads_reach_by_range` / `mart_fbads_ad_reach_by_range` keep serving Meta reach and frequency. Reach is
shown only for the preset ranges they hold; custom ranges show "—", as Meta and LinkedIn already do.

**Joins.** Triple Whale rows join platform rows on (date, channel, campaign id, ad set id, ad id). The builder checks
the ids Triple Whale reports match the platform ids for each channel; any channel where they don't is joined at
campaign level only, and the creative table shows platform-reported outcomes for it, labelled.

**Market and product.** Market is the platform's country breakdown, at campaign level (`mart_paid_geo_daily`). Product is not something ad platforms report: in
the pilot it comes from a campaign naming convention or a small mapping table (`paid_media_product_map`: client,
channel, campaign or ad set id, product). Which one is decided with the paid team (section 12).

**Goals** (Neon, new table `paid_media_goals`): `client_id` (foreign key, as other client tables), month, channel (NULL means all channels), metric (spend
budget, ROAS, CPA, new-customer CPA, MER), target, and direction (higher or lower is better). Benchmarks use the same
table with a `kind` column (`goal` or `benchmark`).

## 7. Pages

All pages share the report shell: client header, date range, compare, and the "Data as of" line from mart freshness.
The new pages add a granularity toggle (day, week, month) for trend charts and show the previous period and previous
year together (D8). Both changes stay inside the new pages; the shell itself is unchanged (D13).

### 7.1 Executive Summary (Paid Media overview, ecommerce variant)

- **KPI cards:** total paid spend (D16), revenue (Triple Whale), purchases, CPA, new-customer CPA, ROAS, new-customer ROAS,
  MER (shop total sales ÷ total paid spend), AOV, new customers, and budget pacing. Each card shows the current value,
  previous period and previous year, each with % change.
- **Trends:** spend, revenue, purchases, ROAS and CPA over time, at the chosen granularity.
- **Channel table:** one row per channel: spend, revenue, purchases, CPA, AOV, ROAS, share of spend, and a status
  (on track, watch, off track against that channel's goals; "no goal" when none is set). A row links to the channel tab.
- **Budget pacing:** always the current month, whatever range is selected: month-to-date spend against the month's
  budget, a linear pace line, and the projected month-end. Elsewhere, a monthly budget is prorated by days for any
  other range.
  Spend as a share of revenue sits beside it, against the MER guardrail in `paid_media_goals`.
- **Insights:** the rules output (section 8) and the staff commentary box.

### 7.2 Channel tab (one component; Meta, Google Ads, Snapchat, AppLovin, TikTok)

- **KPI cards:** spend, revenue, purchases, CPA, AOV, ROAS, impressions, reach (where available), CPM, clicks, CTR, CPC,
  landing page views, add to cart, checkouts, conversion rate. A card for a metric the channel lacks is not shown.
- **Daily trend** against the compare period.
- **Breakdown table** with a level switch: campaign → ad set → ad → creative, plus market and product. Each row drills
  into the next level, carried in the URL (`?section=paid-media&subsection=meta&campaign=…`), so a drill-down can be
  linked and the back button works.
- **Insights** for that channel (section 8).
- **Empty state:** a channel with no spend in the range shows "No <channel> spend in this range", not an error.

### 7.3 Creative Analysis

- **Cross-channel table**, sortable: preview thumbnail, channel, ad name, format, creative age (days since first
  spend), spend since launch, impressions, CPM, CTR, CPC, landing page views, add to cart, cost per add to cart,
  purchases, CPA, revenue, ROAS, conversion rate, hook rate and hold rate where the channel has video metrics.
- **Best creative by product** (once the product mapping exists).
- **Groups:** winners, losers and needs more data (section 8).
- **Fatigue and refresh flags** (section 8).
- **Why it works:** a staff note per creative in the pilot, in a small Neon table `paid_media_creative_notes` (client, channel, ad id, note,
  author, updated at), not tied to a period. The commentary system does not fit: its view keys are a closed list and its
  entries belong to a period. The LLM draft comes later (D9).

### 7.4 Export

Every table gets a CSV download (server-side, with the formula-injection guard from intelligence's `lib/server/export.ts`
as reference). **PDF export of the new tabs is off until the portal phase:** the export route authorizes with the
portal's rule and lists Paid Media pages from the shared sub-tab list, so an internal-only tab would either leak into a
client's export or be refused. Existing Paid Media tabs keep their PDF export.

### 7.5 Internal-only gate

One gate: `paid_media_config.internalOnly` (product spec section 7). While it is true, the new sub-tabs render only
under `/dashboard`, and the portal page, the portal sidebar, `exportablePages` (`lib/export/pages.ts`) and the export
route all leave them out. The portal's Paid Media report keeps its current sub-tabs.

## 8. Metric definitions and rules

A definitions drawer on every page lists each metric with its formula and source.

| Metric | Definition | Source |
|---|---|---|
| Spend | Sum of platform spend | Platform |
| Revenue | Triple Attribution revenue | Triple Whale |
| Purchases | Triple Attribution orders | Triple Whale |
| ROAS | Revenue ÷ spend | Both |
| CPA | Spend ÷ purchases | Both |
| New-customer CPA / ROAS | Spend ÷ new-customer purchases; new-customer revenue ÷ spend | Both |
| MER | Shop total sales ÷ total paid spend (all channels) | Triple Whale shop + platforms |
| AOV | Revenue ÷ purchases | Triple Whale |
| CVR | Purchases ÷ landing page views (channel tabs); orders ÷ sessions (Executive Summary) | Both |
| CTR, CPC, CPM | Clicks ÷ impressions; spend ÷ clicks; spend ÷ impressions × 1000 | Platform |
| Hook rate | 3-second video views ÷ impressions | Platform (video) |
| Hold rate | ThruPlays (or the platform's 15-second equivalent) ÷ 3-second views | Platform (video) |
| Creative age | Days since the ad's first day with spend | Platform |

Ratios are computed from summed parts over the range, never averaged from daily ratios.

**Rules (pilot defaults; thresholds live in code constants for the pilot and move to `paid_media_goals` benchmarks
later):**
- **What changed:** the three largest movers in spend, ROAS and CPA by channel and by campaign, against the compare
  period, ignoring rows under a minimum spend.
- **Needs attention:** any goal off track; spend pacing more than 10% over or under the linear pace.
- **Winner / loser / needs data** (creatives): needs data when spend is under 3× the target CPA or purchases are under
  5; otherwise winner when CPA is at or under target, watch when it is up to 30% over, loser when more than 30% over.
  With no CPA goal for the channel, the target is the channel's own CPA over the selected range.
- **Fatigue:** an ad with at least 14 days of spend whose last-7-day CTR is more than 30% below its first-7-day CTR, or
  whose Meta frequency is over 3 in the last 7 days.
- **Recommended action:** a fixed line per rule (for example, fatigue → "Refresh or rotate this creative"; off-track CPA
  → "Review bids and audiences on this channel"). The paid team edits the wording before build.

## 9. Not changed

The existing Paid Media overview and sub-tabs for lead-gen clients (Renaissance), the Supermetrics offboarding work,
the configurable dashboard, and the portal.

## 10. Failure handling

### 10.1 Triple Whale pixel columns

If the Triple Attribution revenue and order columns are empty for ColourPop's shop, the build stops at that point and
the choice comes back to Paul: fix it with Triple Whale, or show platform-reported outcomes, clearly labelled. Never
switch silently.

### 10.2 Parity before trust

Before a tab is used for a review, compare a closed week against the numbers the paid team reported for that week
(platform UI for spend and delivery; Triple Whale's own dashboard for outcomes). Differences go in a parity note with a
reason, as the offboarding connectors did.

### 10.3 Stale or missing data

- A mart older than its expected freshness shows the existing data-delayed notice ("showing through {date}"), per
  source, not per page.
- A source with no rows for the range shows the channel empty state.
- A failed BigQuery read shows the section error boundary; the rest of the page renders.
- Every new raw table is added to the warehouse freshness checks, with alerts on job failure and token expiry.

## 11. Phases

| Phase | When | What |
|---|---|---|
| 0 | Now, alongside the offboarding | Create the shared Avenue Z homes in 5.3 (Triple Whale partner account, Snap organization with its member user and Marketing API app), then send ColourPop the access requests (Triple Whale invite and shop id, Snapchat account sharing, AppLovin key; Meta and Google done 2026-12-03). Add ColourPop's Meta and Google account ids to its `clients` row. Create the shared Shopify app and decide its scopes (5.2; draft created 2026-12-16). No code on the offboarding's critical path. |
| 1 | After the Dec 18 offboarding gate | Triple Whale connector and the pixel check (10.1); Meta connector extensions; the marts in section 6; Executive Summary, Meta and Google Ads tabs; goals table; CSV export. Parity (10.2). In parallel, not gating the pilot: the Shopify app's screen, install record, privacy webhooks and warehouse connector, then submit it for Shopify review (5.2). |
| 2 | After phase 1 parity | Snapchat and AppLovin connectors and tabs, with the D15 history fallback if their APIs stop short (product spec O17 lists what that fallback needs first); Creative Analysis (Meta first, then the other channels as their creative data lands); insights rules. Kind Patches moves to the shared Shopify app once product spec O24 is settled (5.2). |
| 3 | Superseded by the product spec's phases (section 13 there) | TikTok Ads arrives with the TikTok Shop phase and fills ColourPop's TikTok tab when it restarts TikTok; then Blitz, LinkedIn and lead-gen, and the portal with the goals screen and LLM insight drafts. |

## 12. Open items

| # | Item | Who |
|---|---|---|
| O1 | Product mapping: campaign naming convention or a mapping table? | Paul with the ColourPop paid team |
| O2 | The insight rule thresholds and recommended-action wording in section 8. | ColourPop paid team |
| O3 | Which Triple Whale attribution window ColourPop's decks use (the existing code uses 7 days). | Paid team, then the builder checks the pull matches |
| O4 | Does ColourPop already have a `clients` row and portal users in prod? Decides whether 7.5's gate is needed. | Builder |
| O5 | How far back each new API's history goes (Triple Whale, Snapchat, AppLovin), which decides when YoY appears and whether D15's fallback is needed. | Builder |
| O6 | Whether Google Ads product-level data is needed for "best creative by product" or "performance by product" on the Google tab. | Paid team |
| O7 | Moved to the product spec, O11 (the Blitz per-video record). | — |
| O8 | Triple Whale: does a key made in the partner account read every shop connected to it, or does each shop need its own key? Decides one secret or one per client. Also confirm ColourPop's shop id: the key we hold today returned "Access Denied" for the ids tried on 2026-12-03. | Builder, once ColourPop has invited the partner account |
| O9 | Snapchat: does the shared user's token read ad accounts shared into our organization from ColourPop's? Check with `/v1/me/source_organizations` on the first shared account. | Builder |
| O10 | AppLovin: does an agency or multi-account report key exist, or is it one key per client account? | Paul with the AppLovin account team |

## 13. Left to the builder

The exact connector request shapes and pagination; dbt model names beyond the marts in section 6; the component split inside
the channel tab; chart choices within the existing chart set; caching (follow `lib/bq` and `lib/cache.ts`); and the
migration number for `paid_media_goals` (check `MIGRATIONS-PENDING.md` for order).

## Appendix A. Coverage against the product brief

Key: ✅ in the pilot · ⚠️ in the pilot, with a difference · ⏭ later phase or another client · ➕ not in the brief.

**Tabs**

| Brief | Spec |
|---|---|
| Executive Summary, Meta, Snapchat, AXON, Creative Analysis | ✅ |
| TikTok | ✅ Built; empty until ColourPop restarts TikTok |
| LinkedIn | ⏭ ColourPop doesn't run it; the connector already exists |
| TikTok Shop, Blitz Reporting | ⏭ With a client that uses them (O7 for Blitz) |
| — | ➕ Google Ads (D5) |

**Data sources**

| Brief | Spec |
|---|---|
| Meta, Snapchat, AXON, Triple Whale | ✅ |
| TikTok Ads | ⏭ Phase 3 |
| LinkedIn, TikTok Shop / GMV Max, Affiliate Blitz sheet | ⏭ With their tabs |
| Shopify | ⏭ Triple Whale covers shop totals for ColourPop |

**Executive Summary**

| Brief | Spec |
|---|---|
| KPI cards incl. MER, new customers, pacing | ✅ 7.1 |
| Current, previous period, YoY, % change | ⚠️ YoY shows "—" until 13 months of history exist (D8, D15) |
| Trends; channel table with status; budget pacing | ✅ 7.1 |
| Key insights: what changed, attention, next action | ⚠️ Rules plus staff notes, no AI (D9) |

**Channel tabs**

| Brief | Spec |
|---|---|
| Spend, revenue, orders, CPA, AOV, ROAS/MER, delivery metrics, ATC, checkouts, CVR | ✅ 7.2, where the platform reports them |
| Reach | ⚠️ Preset ranges only (section 6) |
| Daily trends vs prior period | ✅ |
| By campaign, ad set, ad, creative | ✅ with drill-down |
| By market | ⚠️ Outcomes are platform-reported (D12) |
| By product | ⚠️ Needs the mapping in O1 |
| Channel insights and actions | ⚠️ Rules (section 8) |
| TikTok DTC separate from TikTok Shop | ✅ By design |

**TikTok Shop, Blitz:** ⏭ entirely.

**Creative Analysis**

| Brief | Spec |
|---|---|
| Top creatives, sortable table, all listed metrics | ✅ 7.3 |
| Best creative by product | ⚠️ Waits on O1 |
| Fatigue and refresh; winners, losers, needs data | ✅ Rules (section 8) |
| Preview per creative | ✅ Thumbnails, Meta first (phase 2) |
| Hook score, hold rate | ⚠️ Only where the platform reports video metrics |
| Qualitative "why it works" | ⚠️ Staff note, not AI (D9) |

**Shared requirements**

| Brief | Spec |
|---|---|
| Date range and comparison; daily, weekly, monthly, custom | ✅ New pages only (D13) |
| Drill-down exec → channel → campaign → ad → creative | ✅ 7.1, 7.2 |
| Configurable goals and benchmarks | ⚠️ `paid_media_goals`, entered through Drizzle Studio; no settings screen (D11) |
| Metric definitions and attribution source | ✅ Section 8 drawer |
| Export | ✅ CSV and PDF (7.4) |

**Reference reports.** The brief's reference reports are other clients' (Kind Patches for the holistic and creative
reports, Eskiin for TikTok Shop). ColourPop's metric vocabulary in this spec (new-customer ROAS and CPA, the
spend-to-revenue guardrail) comes from ColourPop's own 2026 lookback deck.
