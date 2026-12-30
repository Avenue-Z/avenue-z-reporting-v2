# Shared Shopify App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One free Shopify app that any client installs from a link, after which its daily sales, orders, and new and
returning customers reach the Paid Media dashboard, with no per-client app, secret or stored token.

**Architecture:** This app (Vercel) hosts the screen Shopify shows inside a store's admin, records each install in Neon,
and answers Shopify's webhooks. It never calls the Shopify Admin API. The warehouse gains a Shopify connector that reads
the linked stores from Neon, asks Shopify for a one-hour key per store by signing with the app's private key, and writes
daily totals to BigQuery from one fixed address.

**Tech Stack:** Next.js 16 route handlers, TypeScript strict, Drizzle on neon-http, `jose`, Vitest; Python 3.13, Cloud Run
Jobs, Cloud NAT, BigQuery, dbt, pytest; Shopify App Bridge, Polaris 2 and Analytics UI 1 from Shopify's CDN.

**Spec:** `docs/superpowers/specs/2026-12-03-colourpop-paid-media-dashboard-design.md` section 5.2, and
`docs/superpowers/specs/2026-12-03-paid-media-dashboard-product-design.md` (P2, P6, 6.2, section 8, O21 to O25). The
product spec wins on conflict.

**Repos and branches:** Part A is this repo, branch `feat/shopify-app` off `dev`. Part B is `data-warehouse`, branch
`feat/shopify-connector` off `feat/paid-media-marts` (it extends `mart_shop_daily`, which is not on that repo's base yet).
A1 to A4 and B1 to B3 can start in either order; B4 needs A1 applied.

## Global Constraints

- One scope: `read_reports`. No customer-level field is ever requested, stored or logged.
- The app is free: no billing API, no plans, and no mention of fees, retainers or agency services on the screen or listing.
- No per-store token is stored anywhere. The private key lives only in Secret Manager. The client secret lives only in
  Vercel env vars, entered by Paul. Neither is ever printed, logged or committed.
- Vercel never calls the Shopify Admin API for this app. Every such call leaves from the fixed address (B4).
- An install with no `client_id` is never pulled.
- Shopify Admin API version `2026-10`.
- A missing number is NULL, never 0 (product spec 8).
- No client figures, shop domains, account ids or keys in either repo. Tests use made-up stores such as
  `test-store.myshopify.com`.
- The existing Kind Patches code (`app/api/shopify/*`, `lib/shopify/*`, `lib/dashboard/adapters/shopify.ts`) is not
  changed (O24). `isValidShop` from `lib/shopify/oauth.ts` is reused as is.
- This repo: `make check` green before every push. Migrations are applied to an environment before code that reads them
  merges there. Warehouse: its own CI commands green. Every commit ends with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Nothing merges, deploys or is submitted before the 2026-12-18 offboarding gate, or before Paul writes "merge #N".
- **Only Paul does these:** choosing the distribution method, entering secrets, requesting data access, paying the
  registration fee, accepting terms, submitting for review. Deploying a job, reserving the address and applying a
  migration outside dev need his go-ahead each time.

## Review Focus

- **A forged, expired or wrong-app ID token** must record nothing. Tests in A2.
- **Webhooks arriving late or twice:** an old "uninstalled" that lands after the merchant reinstalled must not switch the
  store off, and an old deletion request must not delete a store that came back. Tests in A3.
- **One store uninstalling** must not stop the other clients' nightly pull, and the log must name the store that failed.
  Tests in B2.
- **Shopify answers 200 with an error inside** (no data approval, a query it can't parse): the run must fail for that
  store and write nothing, not write zeros. Tests in B2.
- **The screen opened outside Shopify, or with a made-up `shop` value,** shows a plain "open this from your Shopify
  admin" page, and the value never reaches the HTML or a header unescaped. Tests in A4.

## File structure

| Path | Responsibility |
|---|---|
| `lib/db/schema.ts`, `drizzle/00NN_*.sql` | `shopify_installs` table |
| `lib/shopify-app/installs.ts` | The only reader and writer of `shopify_installs` |
| `lib/shopify-app/id-token.ts` | Checks Shopify's signed ID token |
| `lib/shopify-app/webhook.ts` | Checks a webhook's signature and reads its headers |
| `lib/shopify-app/screen.ts` | Builds the screen's HTML and its frame header |
| `app/api/shopify-app/session/route.ts` | Records an install when the screen opens |
| `app/api/shopify-app/webhooks/route.ts` | All four webhook topics |
| `app/api/shopify-app/purge/route.ts` | Daily: removes install rows whose deletion is done |
| `app/shopify-app/route.ts` | Serves the screen |
| `app/shopify-app/privacy/page.tsx` | Public privacy policy |
| `shopify.app.toml`, `docs/runbooks/shopify-app.md` | App settings; onboarding, testing and submission steps |
| warehouse `src/app/connectors/shopify/{__init__,auth}.py`, `FIELDS.md` | Connector; the one-hour key |
| warehouse `src/app/connectors/__main__.py`, `_shared/accounts.py` | Per-store failures; linked stores |
| warehouse `dbt/models/staging/shopify/`, `marts/paid_media/mart_shop_daily.sql` | Shopify rows in the shop mart |
| warehouse `scripts/deploy_connector_jobs.sh`, `scripts/shopify_app_key.sh`, runbook | The job, its address, its key |

The screen is a route handler returning HTML, not a page: App Bridge must be the first script in the document and the
frame header differs per store, and the root layout allows neither.

---

# Part A: this repo

### Task A1: Install record

**Files:**
- Modify: `lib/db/schema.ts`, `MIGRATIONS-PENDING.md`, `vitest.config.ts` (add `lib/shopify-app/**/*.test.ts` and
  `app/api/shopify-app/**/*.test.ts`, `app/shopify-app/**/*.test.ts`)
- Create: `lib/shopify-app/installs.ts`, `lib/shopify-app/installs.test.ts`, the generated migration

**Interfaces:**
- Produces:
  - table `shopify_installs`: `shop_domain text primary key`, `client_id uuid unique references clients(id) on delete set
    null`, `installed_at timestamptz not null`, `last_opened_at timestamptz not null`, `uninstalled_at timestamptz`,
    `redact_requested_at timestamptz`
  - `recordOpen(shop: string, now: Date): Promise<{ linked: boolean }>`
  - `markUninstalled(shop: string, triggeredAt: Date): Promise<void>`
  - `requestRedact(shop: string, triggeredAt: Date): Promise<void>`
  - `purgeRedacted(now: Date): Promise<number>`
  - `shopForClient(clientId: string): Promise<string | null>` (used by A5)

`client_id` is unique: one store per client, which is what the Executive Summary reads. Each write is one SQL statement,
because the neon-http driver holds no lock between statements.

- [ ] **Step 1: Write the failing tests** against the in-memory Postgres the repo's other store tests use.

```ts
const T = (h: number) => new Date(Date.UTC(2026, 11, 20, 0) + h * 3_600_000)
const SHOP = 'test-store.myshopify.com'

test('opening twice keeps the first install date and moves last_opened_at')      // installed_at T(0), last_opened_at T(5)
test('opening reports linked only when client_id is set')                         // false, then true after an update
test('uninstall then reopen clears uninstalled_at and sets a new installed_at')   // open T0, uninstall T1, open T2 → installed_at T2
test('a late uninstall from before the last open is ignored')                     // open T5, markUninstalled T1 → uninstalled_at null
test('redact 48h after an uninstall is recorded, even if the uninstall webhook never came')
  // open T0, requestRedact T(49) → redact_requested_at T(49)
test('redact is ignored when the store reopened after uninstalling')              // open T0, uninstall T1, open T10, requestRedact T(49) → null
test('reopening after a redact request clears it')
test('purge removes rows whose request is over 14 days old and no others')        // returns 1
test('deleting a client keeps the install and unlinks it')
```

- [ ] **Step 2: Run** `npx vitest run lib/shopify-app/installs.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Add the table, run `npm run db:generate`, and implement the five functions.** The two ordering rules:
  `markUninstalled` applies only where `last_opened_at < triggeredAt`; `requestRedact` applies only where
  `last_opened_at < triggeredAt - 47 hours` (Shopify sends it 48 hours after the uninstall) and also sets
  `uninstalled_at` if it is null.
- [ ] **Step 4: Run the tests.** Expected: PASS. Add the `MIGRATIONS-PENDING.md` entry, including
  `grant select on shopify_installs to <the connectors' read-only role>`, which B2 needs.
- [ ] **Step 5: Commit** `feat(shopify-app): record which stores have the app installed`.

### Task A2: Check Shopify's ID token and record the open

**Files:**
- Create: `lib/shopify-app/id-token.ts` and test, `app/api/shopify-app/session/route.ts` and test
- Modify: `package.json` (`jose` `^6.2.12`, already in the lock file through Auth.js), `.env.example`
  (`SHOPIFY_APP_CLIENT_ID`, `SHOPIFY_APP_CLIENT_SECRET`, shared, beside the Kind Patches lines),
  `lib/auth/api-routes.test.ts` (add the route with a one-line note on how it is checked)

**Interfaces:**
- Consumes: `recordOpen` (A1), `isValidShop` (`lib/shopify/oauth.ts`)
- Produces: `shopFromIdToken(token: string, env: { clientId: string; secret: string }, now?: Date): Promise<string | null>`;
  `POST /api/shopify-app/session` with `Authorization: Bearer <ID token>` → `200 {"linked": boolean}`

- [ ] **Step 1: Write the failing tests.** Sign tokens in the test with `SignJWT` and a made-up secret.

```ts
test('a valid token returns its shop')                      // → 'test-store.myshopify.com'
test.each([
  'signed with another secret', 'expired', 'not yet valid', 'aud is another app', 'alg none',
  'iss and dest name different shops', 'dest is not a myshopify.com host',
])('%s → null')
// route
test('no or bad token: 401, X-Shopify-Retry-Invalid-Session-Request: 1, nothing recorded')
test('valid token: records the shop from the token, ignoring any shop in the body or query')
test('database down: 500 and one log line with the shop, never the token')
test('missing env vars: 500 and a log line naming the variable')
```

- [ ] **Step 2: Run them.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `jwtVerify` with `algorithms: ['HS256']`, `audience: clientId`, `clockTolerance: 5`, then
  require `iss === https://<shop>/admin` and `dest === https://<shop>` for one valid shop.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(shopify-app): record an install from Shopify's signed ID token`.

### Task A3: Webhooks and deletion

**Files:**
- Create: `lib/shopify-app/webhook.ts` and test, `app/api/shopify-app/webhooks/route.ts` and test,
  `app/api/shopify-app/purge/route.ts` and test
- Modify: `vercel.json` (`/api/shopify-app/purge`, `40 6 * * *`), `lib/auth/api-routes.test.ts` (both routes)

**Interfaces:**
- Consumes: `markUninstalled`, `requestRedact`, `purgeRedacted` (A1); `cronAuthError` (`lib/cache-warm/run`)
- Produces: `readWebhook(headers: Headers, rawBody: string, secret: string): { topic: string; shop: string; triggeredAt:
  Date } | null` (null when the signature, shop or date is invalid)

- [ ] **Step 1: Write the failing tests.**

```ts
test('a correct X-Shopify-Hmac-Sha256 over the raw body is accepted')
test.each(['wrong secret', 'body changed by one byte', 'header missing', 'signature of another length'])('%s → null')
// webhooks route
test('bad signature: 401 and no database call')
test('app/uninstalled calls markUninstalled(shop, X-Shopify-Triggered-At)')
test('shop/redact calls requestRedact(shop, X-Shopify-Triggered-At)')
test.each(['customers/data_request', 'customers/redact'])('%s: 200, logs topic and shop, and no part of the body')
test('an unknown topic: 200 and a log line')
test('database down: 500, so Shopify retries')
// purge route
test('no CRON_SECRET bearer: 401'); test('returns the number of rows purged')
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Read the body with `req.text()` before anything else, sign it with HMAC-SHA256 and the client
  secret in base64, and compare with `timingSafeEqual` after a length check. Delivery ids are not stored, because every
  handler gives the same result when run twice.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(shopify-app): answer uninstall and privacy webhooks`.

### Task A4: The screen, privacy policy and app settings

**Files:**
- Create: `lib/shopify-app/screen.ts` and test, `app/shopify-app/route.ts` and test, `app/shopify-app/privacy/page.tsx`,
  `shopify.app.toml`, `docs/runbooks/shopify-app.md`
- Modify: `lib/auth/api-routes.test.ts` (`shopify-app`)

**Interfaces:**
- Consumes: `POST /api/shopify-app/session` (A2), `isValidShop`
- Produces: `screenResponse(shop: string | null, clientId: string): { status: number; html: string; headers: Record<string,
  string> }`

- [ ] **Step 1: Write the failing tests.**

```ts
test('frame header names this store and the Shopify admin only')
  // content-security-policy === 'frame-ancestors https://test-store.myshopify.com https://admin.shopify.com;'
test('App Bridge is the first script, then Polaris 2, then Analytics UI 1')
test.each([null, '', 'evil.com', 'a.myshopify.com.evil.com', '"><script>'])('shop %s: 400, frame-ancestors none, value not in the HTML')
test('four metric cards: total sales, orders, new customers, returning customers, last 30 days')
test('the visible text has none of: $, fee, retainer, agency, pricing')
test('cache-control is no-store')
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement the screen.** Head: `<meta name="shopify-api-key">`, then
  `https://cdn.shopify.com/shopifycloud/app-bridge.js`, `polaris-2.js` and `analytics-ui-1.js`. Body, in an `s-page` headed
  "Avenue Z Reporting": a status line, four `s-shopifyql-metric-card`s
  (`FROM sales SHOW <metric> TIMESERIES day SINCE -30d UNTIL today`), a "What is shared" section, and a link to the privacy
  policy. One inline script calls `shopify.idToken()`, posts it to the session route, and sets the status line. Exact copy:
  - linked: "Connected. Your daily totals are included in your Avenue Z reports."
  - not linked: "Installed. Your Avenue Z team will finish connecting this store."
  - request failed: "We couldn't confirm the connection. Reload this page to try again."
  - What is shared: "Daily totals only: total sales, orders, new customers and returning customers. This app doesn't
    request or store names, emails, phone numbers, addresses or individual orders, and it can't change anything in your
    store." It says "doesn't request", not "can't see": Shopify's approval for analytics queries technically covers those
    fields.
- [ ] **Step 4: Write the privacy page** (public, server component, existing styles): what is read, why, where it is kept
  (Google Cloud and Neon), that it is never sold, how long it is kept, deletion after uninstall, contact address. Retention,
  access and contact come from O23; until Paul supplies them, the page shows "Draft" at the top and the app is not submitted.
- [ ] **Step 5: Write `shopify.app.toml`.**

```toml
name = "Avenue Z Reporting"
client_id = "<from the Dev Dashboard; public, but Paul confirms it>"
application_url = "https://reporting.avenuez.com/shopify-app"
embedded = true

[access_scopes]
scopes = "read_reports"

[access.admin]
embedded_app_direct_api_access = true
direct_api_mode = "online"

[webhooks]
api_version = "2026-10"

[[webhooks.subscriptions]]
topics = ["app/uninstalled"]
compliance_topics = ["customers/data_request", "customers/redact", "shop/redact"]
uri = "https://reporting.avenuez.com/api/shopify-app/webhooks"
```

- [ ] **Step 6: Write the runbook.** Sections: link a new store to a client (set `client_id` in Drizzle Studio, then run the
  backfill in B4); a store stopped pulling; a deletion request; rotating the key and secret; testing on a development
  store; submitting (Part C).
- [ ] **Step 7: Run** `make check`. Expected: green.
- [ ] **Step 8: Commit** `feat(shopify-app): screen inside Shopify, privacy policy and app settings`.

### Task A5: Shop totals from Shopify in Paid Media

**Gate:** PR #646 (the Paid Media pages) is on `dev`, and B3 is deployed. Until then skip this task; the rest ships without it.

**Files:**
- Modify: `lib/bq/paid-media.ts` (`readShopDaily`), `lib/paid-media/v2/data.ts` (`getExecSummary`), their tests

**Interfaces:**
- Consumes: `shopForClient` (A1); `mart_shop_daily` rows with `source = 'shopify'` and `shop_id` = the store's domain (B3)
- Produces: `readShopDaily(source: 'triple_whale' | 'shopify', shopId: string, span: Span)`

- [ ] **Step 1: Write the failing tests** in `lib/paid-media/v2/data.test.ts`, replacing the "not connected yet" test.

```ts
test('shopify shop totals: MER, AOV and new customers come from the linked store')
test('no linked store: "No Shopify store linked for this client", never 0')
test('a store with no rows yet: "No data for this range yet"')
test('attribution from Triple Whale with shop totals from Shopify: each uses its own freshness date')
test('a Triple Whale client sends exactly the queries it sends today')
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Shop totals get their own shop id, freshness and first date, chosen by `shopTotalsSource`;
  attribution and mirror spend keep using the Triple Whale shop. Freshness must be read for that store alone, because
  `martFreshThrough('mart_shop_daily')` covers every store and both sources.
- [ ] **Step 4: Run** `make check`. Expected: green.
- [ ] **Step 5: Commit** `feat(paid-media): shop totals from Shopify`.

---

# Part B: data-warehouse

### Task B1: The one-hour key

**Files:**
- Create: `src/app/connectors/shopify/auth.py`, `tests/test_shopify_auth.py`

**Interfaces:**
- Produces: `access_token(shop: str, *, transport: Transport, sign: Callable[[dict[str, Any]], str], now: datetime) -> str`;
  `rs256_signer(private_key_pem: str, key_id: str) -> Callable[[dict[str, Any]], str]`; `class ShopifyStoreError(Exception)`
  for a store Shopify refuses

- [ ] **Step 1: Write the failing tests.**

```python
def test_claims():  # iss == sub == client id; aud == "https://test-store.myshopify.com/admin/oauth/access_token"
                    # exp - iat == 60; jti differs between two calls
def test_request_is_client_credentials_with_the_assertion_and_no_client_secret_or_scope(): ...
def test_5xx_retries_with_a_new_jti_each_time(): ...          # Shopify accepts a jti once
def test_4xx_raises_store_error_naming_the_shop_without_retry(): ...
def test_shop_must_be_a_myshopify_domain(): ...               # "evil.com" raises before any request
def test_no_error_text_contains_the_assertion_or_the_token(): ...
```

- [ ] **Step 2: Run** `pytest tests/test_shopify_auth.py`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** POST form fields: `grant_type=client_credentials`, `client_id`,
  `client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer`, `client_assertion`. Reuse
  `_shared.http` and `_shared.retry`, signing inside the retried call so each attempt is new. `rs256_signer` uses
  `google.auth.crypt.RSASigner` and `google.auth.jwt.encode`, already installed with the BigQuery client and imported inside
  the function, so there is no new dependency.
- [ ] **Step 4: Run the tests.** Expected: PASS. Also run one signing check in the `.[connectors]` environment with a
  throwaway key: the header is `{"alg": "RS256", "kid": "<key id>"}` and the signature verifies.
- [ ] **Step 5: Commit** `feat(shopify): one-hour store key signed with the app's private key`.

### Task B2: The connector

**Files:**
- Create: `src/app/connectors/shopify/__init__.py`, `FIELDS.md`, `tests/test_shopify_connector.py`. Mark the
  boundaries as the Google Ads connector does: `@runtime.raw("shopify_api_raw")`, `@runtime.output("shopify_api_shop_daily_rows")`
- Modify: `src/app/connectors/__main__.py`, `src/app/connectors/_shared/accounts.py`, their tests

**Interfaces:**
- Consumes: `access_token`, `ShopifyStoreError` (B1); `shopify_installs` (A1)
- Produces: raw table `shopify_api_shop_daily`: `shop_domain STRING, date DATE, currency STRING, total_sales FLOAT64, orders
  INT64, new_customers INT64, returning_customers INT64, _pulled_at TIMESTAMP`; `pull(account, start, end, transport=None)`;
  two optional hooks in `__main__`: `ACCOUNT_ERRORS: tuple[type[Exception], ...]` and `purge(client, query) -> None`

- [ ] **Step 1: Write the failing tests.**

```python
# the query, exactly
"FROM sales SHOW total_sales, orders, new_customers, returning_customers TIMESERIES day SINCE 2026-12-01 UNTIL 2026-12-02"
def test_rows_carry_the_stores_currency_and_parse_number_strings(): ...
def test_a_null_metric_stays_null(): ...
def test_a_day_with_zero_sales_is_a_row_of_zeros(): ...       # only when Shopify returns that day
def test_graphql_errors_parse_errors_or_missing_table_data_raise_and_return_no_rows(): ...  # one case each
def test_throttled_is_retried_then_raises(): ...
# accounts
def test_only_linked_installed_stores_are_listed(): ...       # unlinked, uninstalled and redact-requested are left out
def test_the_other_platforms_still_run_only_the_clients_query(): ...
# __main__
def test_one_store_failing_logs_its_name_and_the_others_are_written_then_exit_1(): ...
def test_a_source_without_ACCOUNT_ERRORS_stops_on_the_first_error_as_today(): ...
def test_purge_deletes_rows_of_redact_requested_stores_and_is_skipped_on_dry_run(): ...
def test_purge_with_no_requests_runs_no_delete(): ...
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** One GraphQL POST to `/admin/api/2026-10/graphql.json` asks for `shop { currencyCode }` and
  `shopifyqlQuery(query: $q) { parseErrors tableData { columns { name } rows } }`. Stores come from
  `select s.shop_domain, c.slug from shopify_installs s join clients c on c.id = s.client_id where s.uninstalled_at is null
  and s.redact_requested_at is null`, run only for `--source shopify`. `purge` deletes by `shop_domain` from
  `raw.shopify_api_shop_daily` for stores with `redact_requested_at` set; it runs before the pulls.
- [ ] **Step 4: Run the full warehouse test suite.** Expected: PASS, with the existing connectors' tests unchanged.
- [ ] **Step 5: Commit** `feat(shopify): daily shop totals connector`.

`FIELDS.md` records: days are the store's own time zone; new customers add up across days; **returning customers do not**
(someone who orders on two days counts on both), so they are never summed over a range.

### Task B3: Shopify rows in the shop mart

**Files:**
- Create: `dbt/models/staging/shopify/stg_shopify_api_shop_daily.sql`, its source and tests
- Modify: `dbt/models/marts/paid_media/mart_shop_daily.sql`, `dbt/dbt_project.yml` (`shopify_enabled: false`)

**Interfaces:**
- Produces: `mart_shop_daily` rows with `source = 'shopify'`, `shop_id` = the store's domain, `sessions` NULL, and the
  columns the app reads today in the same order

- [ ] **Step 1: Write the failing dbt unit test** `shop_daily_union`: one Triple Whale row and one Shopify row come out with
  their own `source`, and the Shopify row's `sessions` is NULL.
- [ ] **Step 2: Run** `dbt test --select mart_shop_daily`. Expected: FAIL.
- [ ] **Step 3: Implement.** Follow the `{% if var(...) %}` union in `mart_paid_outcomes_daily.sql`. The model is enabled
  when either variable is true and compiles with each alone. Add a uniqueness test on `source, shop_id, event_date`.
- [ ] **Step 4: Run** the unit test and `dbt parse` with the variables set to each of the four combinations. Expected: PASS.
- [ ] **Step 5: Commit** `feat(dbt): Shopify shop totals in mart_shop_daily`.

### Task B4: The job, its address and its key

**Gate:** A1's migration is applied where the job reads, with the read-only grant. Creating cloud resources and deploying
need Paul's go-ahead. The address and gateway carry a monthly Google Cloud charge; give Paul the current price when asking.

**Files:**
- Create: `scripts/shopify_app_key.sh`
- Modify: `scripts/deploy_connector_jobs.sh` and its tests, `docs/runbooks/connector-jobs.md`

**Interfaces:**
- Produces: job `shopify-pull`, daily at `45 5 * * *`; secret `shopify-app-private-key` (plus the existing `neon-connector-readonly-url`);
  env vars `SHOPIFY_APP_CLIENT_ID`, `SHOPIFY_APP_KEY_ID`; one reserved address `connectors-shopify-egress` in `us-east4`

- [ ] **Step 1: Write the failing deploy-script tests:** `shopify-pull` is deployed without `--accounts` (it is the first
  job to use the Neon list, so a newly linked store needs no redeploy), with `--network`, `--subnet` and
  `--vpc-egress=all-traffic`; the other jobs' flags are unchanged.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the deploy changes, the job-failure alert as the other jobs have it, and the runbook's commands
  for the network, subnet, router, reserved address and NAT gateway.
- [ ] **Step 4: Write `shopify_app_key.sh`.** It generates an RSA 3072 key, pipes it straight into Secret Manager, and prints
  only the public JWK (`kty, n, e, kid, alg: RS256, use: sig`) for Paul to paste into the app's **Settings → Public keys**.
  The private key never touches disk or the screen. Test: the output has none of `d, p, q, dp, dq, qi`.
- [ ] **Step 5: Run the tests.** Expected: PASS. **Commit** `feat(shopify): nightly job from one fixed address`.
- [ ] **Step 6: With Paul's go-ahead,** create the network and address, deploy, and check the address: run the image once with
  a command that prints its public address. Expected: the reserved address.

Backfill after linking a store (runbook): run `shopify-pull` with `--accounts <store>` and `--start-date` 13 months back.

---

# Part C: prove it, then submit

### Task C1: Development store, end to end

- [ ] **Step 1 (Paul):** create a development store; enter the client id and secret in Vercel; paste the public key; request
  Level 2 customer data access, which works on a development store before any review. Do not choose a distribution method.
- [ ] **Step 2:** with the code on staging, deploy the app settings with Shopify's CLI (`shopify app deploy`), pointing
  `application_url` and the webhook `uri` at the staging domain for this test. Both must open without a Vercel login. Install
  on the store and place test orders.
- [ ] **Step 3: Check each, and record the result in the PR:**
  - The screen opens inside Shopify with no login and shows "Installed"; after linking, "Connected".
  - The metric cards match the store's own Analytics page for the same 30 days.
  - `shopify-pull` writes one row per day, and the totals match the same page.
  - With the fixed address on the allowlist, the pull still works, a call from anywhere else is refused, and the cards still
    load (O21). If the cards are blocked, replace them with the connection state and the dates pulled, and rerun A4's tests.
  - Uninstalling stops the next pull without failing it; reinstalling brings it back.
  - A test `shop/redact` delivery leads to the store's rows being deleted on the next run.
  - How far back the history goes, and what a no-sales day returns (O25).
- [ ] **Step 4:** run Shopify's AI self-review and its automated checks, and fix what they find.

### Task C2: Submission

- [ ] **Step 1 (Paul with Thomas):** answer O23 (how long data is kept, who can see it, access logging, incident plan) and
  approve the privacy policy and the "What is shared" text. Check O22: no app Avenue Z has on the App Store has under 10
  paid installs.
- [ ] **Step 2:** draft for Paul: listing text (a reporting tool, free, no agency pitch), a 1200 × 1200 icon, screenshots, a
  short English screencast of install to connected, testing notes ("no separate login; install on a store and open the
  app"), and the reasons for each customer data field.
- [ ] **Step 3:** once the code is on `main` (Thomas's go-ahead, as always), point the app settings at
  `reporting.avenuez.com`, deploy them, and install once more on the development store. Reviewers test production.
- [ ] **Step 4 (Paul):** once the older apps' allowlists are done, choose public distribution (permanent), pay the one-time
  registration fee, add the emergency contact, set limited visibility, and submit.
- [ ] **Step 5:** after approval, send the first client the listing link and follow the runbook's "link a new store" steps.

## Not in this plan

- Moving Kind Patches and removing the old install routes (O24).
- The 16 older Shopify apps' allowlists, due 2027-01-01. Their owners act; this plan only depends on it.
- Products, channels or orders from Shopify. Adding one later uses the same scope and a new raw table.
- A staff screen for linking stores. Drizzle Studio is how client settings are entered today.
