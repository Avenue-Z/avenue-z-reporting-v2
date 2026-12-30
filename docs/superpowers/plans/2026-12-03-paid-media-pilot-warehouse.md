# Paid Media pilot, phase 1: warehouse Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land every number phase 1's pages read: Meta and Google Ads outcome columns, a Google Ads country table, a
Triple Whale connector, and the paid media marts in BigQuery, for ColourPop first and any client after it.

**Architecture:** All work is in the `data-warehouse` repo (private), not this one. Connectors follow
`src/app/connectors/_shared` (one `RawTable` list and one `pull()` per source, the idempotent writer, `call()` retry),
write to BigQuery `raw`, and dbt builds direct staging views and the marts in `marts`. The new marts read our
connectors' rows directly, never `connector_switch_union`. The app plan
(`2026-12-03-paid-media-pilot-app.md`) reads the marts this plan produces; its Task A5 depends on Task 10 here.

**Tech Stack:** Python 3 (connectors, pytest), BigQuery, dbt (BigQuery adapter, `unit_tests:` blocks), Cloud Run jobs
and Cloud Scheduler (`scripts/deploy_connector_jobs.sh`), Secret Manager.

**Spec:** `docs/superpowers/specs/2026-12-03-paid-media-dashboard-product-design.md` (P1 to P12, wins on conflict) and
`docs/superpowers/specs/2026-12-03-colourpop-paid-media-dashboard-design.md` (D1 to D17; sections 5, 6, 10). Read both.

## Global Constraints

- No Supermetrics call anywhere (D2). Nothing new reads Supermetrics rows in phase 1 (D15's fallback is phase 2).
- A metric a source lacks is NULL, never 0 (product spec section 8). Staging and marts keep NULLs; no `coalesce(x, 0)`
  on a metric column.
- Marts are keyed by the platform's own ids (ad account, Triple Whale shop), never a client slug (pilot section 6).
- Every money column carries its currency column (D14). Mixed currencies across ColourPop's sources stop the build (D14).
- New raw columns are appended after the existing last column (the writer inserts positionally).
- Spend comes from the platforms; Triple Whale's spend is a mirror for parity and channels without a connector (D7, D16).
- Triple Whale outcomes use `model = 'Triple Attribution'` and `attribution_window = '7_days'` until the paid team
  answers O3; both are stored as columns so a change is visible.
- No client figures, account ids, shop ids or keys in the reporting repo (public). The warehouse repo is private and
  already pins account ids in the deploy script; follow that.
- Secrets come from env vars mounted from Secret Manager. Never print a key or token, including in test output or logs.
  Paul creates secret values himself.
- Every connector failure names the client account and table it was on (product spec 12, "names its record").
- Process: one GitHub issue per task in `Avenue-Z/data-warehouse`; its number is the task's `DW-<n>`, with
  `specs/DW-<n>.md` (acceptance criteria, as `specs/DW-181.md`) and tests in `tests/acceptance/DW-<n>/`. Branch off
  `dev`, PR into `dev`, `./scripts/local-ci.sh` green before push. Commit messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- **Meta reports an action type only when it happened.** A row with no `omni_purchase` in `actions` is 0 purchases,
  not missing; a purchase count with no matching `action_values` entry is a NULL value, not 0. Tests in Task 1.
- **Performance Max has no ad rows.** Its spend exists only at campaign level, so a mart built from `ad_group_ad`
  alone undercounts Google spend. The mart adds a campaign-level remainder row. Tests in Task 10.
- **A Triple Whale re-run or overlapping window must not double rows**, and an empty window must fail loudly the way
  the other connectors do. Tests in Task 7.
- **Triple Whale returns numbers as strings or nulls.** Parse to numbers and keep nulls; never coerce to 0. Tests in
  Task 7.
- **A Triple Whale channel the map doesn't know** (Rokt, a new platform) must still reach the spend mirror under its
  own name, or D16's blended spend silently drops it. Tests in Task 10.

---

**Not in this plan (phase 2, with Creative Analysis, Snapchat and AXON):** the Meta `/adcreatives` pull, the video job's
3-second views, ThruPlays and completions, `mart_paid_creative`, and the Snapchat and AXON connectors.

## File structure

| Path (in `data-warehouse`) | Responsibility |
|---|---|
| `src/app/connectors/meta/__init__.py` | Append outcome columns to ad daily and geo; request `action_values` |
| `src/app/connectors/googleads/__init__.py` | Append clicks and conversions to the ad table; new country geo table |
| `src/app/connectors/triplewhale/__init__.py` | New: `TABLES`, `pull()`, the three SQL queries, row parsing |
| `src/app/connectors/triplewhale/FIELDS.md` | New: each raw column and the Triple Whale column it comes from |
| `src/app/connectors/_shared/accounts.py` | Add the `triplewhale` extractor and `triplewhale_shop_id` to `CLIENTS_QUERY` |
| `scripts/probes/triplewhale_probe.py` | New: read-only checks for 10.1, D14, O5 (output stays local) |
| `scripts/deploy_connector_jobs.sh` and its tests, alert policy, runbook | Triple Whale job; ColourPop's accounts |
| `dbt/models/sources/_triplewhale_api__sources.yml` | New source with freshness |
| `dbt/models/staging/triplewhale/`, `dbt/models/staging/paid_media/` | New direct staging views |
| `dbt/seeds/paid_channel_map.csv` | Triple Whale channel name → sub-tab channel id |
| `dbt/models/marts/paid_media/` | The seven marts and their unit tests |
| `docs/notes/2026-12-xx-colourpop-paid-media-parity.md` | Parity note (Task 11) |

---

### Task 1: Meta ad daily outcome columns

**Files:**
- Modify: `src/app/connectors/meta/__init__.py` (`_AD_DAILY_COLUMNS` :121, ad daily job fields, `_build_ad_daily_row` :633)
- Modify: `src/app/connectors/meta/FIELDS.md`
- Create: `specs/DW-<n>.md`, `tests/acceptance/DW-<n>/test_meta_ad_daily_outcomes.py`

**Interfaces:**
- Produces: raw `meta_api_ad_daily` gains, after `_pulled_at`: `purchases INT64`, `add_to_cart INT64`,
  `initiate_checkout INT64`, `purchase_value FLOAT64`. Task 9 reads them.

- [ ] **Step 1: Write the failing tests** with the existing `FakeTransport`, one insights row per case:

```python
def test_counts_come_from_omni_action_types():
    row = build(actions=[{"action_type": "omni_purchase", "value": "3"},
                         {"action_type": "omni_add_to_cart", "value": "9"},
                         {"action_type": "omni_initiated_checkout", "value": "5"}],
                action_values=[{"action_type": "omni_purchase", "value": "120.50"}])
    assert (row["purchases"], row["add_to_cart"], row["initiate_checkout"], row["purchase_value"]) == (3, 9, 5, 120.5)

def test_absent_action_type_is_zero():
    row = build(actions=[{"action_type": "link_click", "value": "4"}], action_values=None)
    assert (row["purchases"], row["add_to_cart"], row["initiate_checkout"], row["purchase_value"]) == (0, 0, 0, 0.0)

def test_purchases_without_a_value_keep_value_null():
    row = build(actions=[{"action_type": "omni_purchase", "value": "2"}], action_values=[])
    assert row["purchases"] == 2 and row["purchase_value"] is None

def test_ad_daily_request_asks_for_action_values():
    assert "action_values" in requested_fields(job="meta_api_ad_daily")

def test_new_columns_are_appended_after_pulled_at():
    names = [c[0] for c in AD_DAILY_TABLE.columns]
    assert names[-4:] == ["purchases", "add_to_cart", "initiate_checkout", "purchase_value"]
```

- [ ] **Step 2: Run them and see them fail**

Run: `pytest -q tests/acceptance/DW-<n>`
Expected: FAIL (`KeyError: 'purchases'`, `action_values` not requested).

- [ ] **Step 3: Implement.** Append the four columns; add `action_values` to the ad daily job's `fields`; in
  `_build_ad_daily_row` read counts the way `landing_page_views` is read today. Value rule: the `omni_purchase` entry of
  `action_values` if present; else `0.0` when purchases is 0; else `None`. Do not add `action_attribution_windows`:
  platform figures use the account's own setting, and they are the labelled secondary number (D6). Add the four
  rows to `FIELDS.md` (`test_fields_md.py` checks it).

- [ ] **Step 4: Run the tests and the suite**

Run: `pytest -q tests/acceptance/DW-<n> && pytest -q`
Expected: PASS, including `test_fields_md.py`.

- [ ] **Step 5: Commit**

```bash
git add src/app/connectors/meta specs/DW-<n>.md tests/acceptance/DW-<n>
git commit -m "feat(meta): purchases, add to cart, checkouts and purchase value on ad daily (DW-<n>)"
```

### Task 2: Meta geo outcome columns

**Files:**
- Modify: `src/app/connectors/meta/__init__.py` (`_GEO_COLUMNS`, the geo job's fields and row builder), `FIELDS.md`
- Create: `specs/DW-<n>.md`, `tests/acceptance/DW-<n>/test_meta_geo_outcomes.py`

**Interfaces:**
- Produces: raw `meta_api_geo` gains, after its current last column: `purchases INT64`, `purchase_value FLOAT64`.

- [ ] **Step 1: Write the failing tests:** the same three value rules as Task 1 for a geo row
  (`test_geo_purchases_and_value`, `test_geo_absent_purchase_is_zero`, `test_geo_purchases_without_value_keep_null`),
  plus `test_geo_request_asks_for_action_values` and the append-order test for the two columns.
- [ ] **Step 2: Run them and see them fail.** `pytest -q tests/acceptance/DW-<n>`: FAIL.
- [ ] **Step 3: Implement** by reusing Task 1's value rule as one helper
  (`_purchase_value(actions, action_values) -> float | None` in the same module), not a copy.
- [ ] **Step 4: Run** `pytest -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(meta): purchases and purchase value on geo rows (DW-<n>)`.

### Task 3: Google Ads ad table clicks and conversions

**Files:**
- Modify: `src/app/connectors/googleads/__init__.py` (`_AD_COLUMNS` :63-76), `FIELDS.md`
- Create: `specs/DW-<n>.md`, `tests/acceptance/DW-<n>/test_googleads_ad_outcomes.py`

**Interfaces:**
- Produces: raw `googleads_api_ad` gains, after `_pulled_at`: `clicks INT64` (`metrics.clicks`), `conversions FLOAT64`
  (`metrics.conversions`), `conversion_value FLOAT64` (`metrics.conversions_value`).

- [ ] **Step 1: Write the failing tests:** the GAQL sent for the ad table selects the three metrics; a fake
  `searchStream` row maps them (`clicks == 7`, `conversions == 1.5`, `conversion_value == 42.0`); a row the API
  returns without `conversionsValue` stores `None`, not 0; the three names are the last three columns.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** by appending the three `Column` tuples; the query builder already derives the select list
  from `api_field`.
- [ ] **Step 4: Run** `pytest -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(googleads): clicks and conversions on the ad table (DW-<n>)`.

### Task 4: Google Ads country table

The existing geo tables are region and metro only, with no impressions, so the market breakdown (D12) has no Google
country rows without this.

**Files:**
- Modify: `src/app/connectors/googleads/__init__.py` (new columns, `RawTable`, entry in `TABLES`), `FIELDS.md`
- Create: `specs/DW-<n>.md`, `tests/acceptance/DW-<n>/test_googleads_geo_country.py`

**Interfaces:**
- Produces: raw `googleads_api_geo_country`, account column `account_id`, date column `date`, kind `daily`. Columns:
  `account_id`, `campaign_id`, `date`, `country_criterion_id`, `country_code`, `currency`, `impressions`, `clicks`,
  `cost`, `cost_usd`, `conversions`, `conversion_value`, `_pulled_at`.

- [ ] **Step 1: Write the failing tests:**
  - the GAQL is `FROM geographic_view` with `geographic_view.country_criterion_id` and
    `WHERE geographic_view.location_type = 'LOCATION_OF_PRESENCE'` (counting both location types double counts);
  - `country_code` comes from one `geo_target_constant` lookup per run
    (`SELECT geo_target_constant.id, geo_target_constant.country_code FROM geo_target_constant WHERE geo_target_constant.target_type = 'Country'`),
    asserted by counting fake transport calls across two accounts: one lookup;
  - an id the lookup lacks stores `country_code = None` and logs the account and id;
  - `cost` converts from micros as the other tables do.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** following the existing geo table's job shape.
- [ ] **Step 4: Run** `pytest -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(googleads): campaign by country table (DW-<n>)`.

### Task 5: ColourPop's accounts on the Meta and Google Ads jobs, and their backfill

**Files:**
- Modify: `scripts/deploy_connector_jobs.sh` (`META_ARGS`, `GOOGLEADS_ARGS`), `tests/test_deploy_connector_jobs_script.py`

**Interfaces:**
- Consumes: Tasks 1 to 4 deployed. ColourPop's Meta ad account and Google Ads customer id, read from its Neon `clients`
  row (`meta_config`, `paid_search_config`); never pasted into the reporting repo.

- [ ] **Step 1: Update the test** that pins each job's args so it expects ColourPop's account beside Renaissance's.
- [ ] **Step 2: Run it and see it fail.** `pytest -q tests/test_deploy_connector_jobs_script.py`: FAIL.
- [ ] **Step 3: Add the accounts** to the two `--accounts` lists.
- [ ] **Step 4: Run** `pytest -q`. Expected: PASS. Commit
  `chore(connectors): pull ColourPop's Meta and Google Ads accounts`.
- [ ] **Step 5: After the PR merges and deploys, backfill** ColourPop from 2024-11-01 to yesterday for Meta and Google
  Ads, per the backfill steps in `docs/runbooks/connector-jobs.md` (the CLI splits it into 31-day chunks). Renaissance's
  older rows keep NULL in the new columns; nothing reads them. This runs over 5 minutes: send Paul a push notification
  when it finishes or stops.
- [ ] **Step 6: Verify** in BigQuery that ColourPop's account has rows for every day from 2024-11-01 in
  `meta_api_ad_daily`, `meta_api_geo`, `googleads_api_ad`, `googleads_api_campaign` and `googleads_api_geo_country`,
  and that `currency` is one value across them (D14). A second currency stops the plan and goes to Paul.

> Note for Paul, not a task: the deploy pins `--accounts`, so each new client is a deploy-script change, while the
> spec says onboarding is a `clients` row only. Dropping `--accounts` (the jobs then read Neon) closes that gap but
> changes how Renaissance's jobs pick accounts. Decide before the second client.

### Task 6: Triple Whale probe (10.1, D14, O5)

**Gate:** ColourPop has invited Avenue Z's Triple Whale partner account, and a key reads its shop (O8). Until then,
skip to Task 9's Meta and Google parts.

**Files:**
- Create: `scripts/probes/triplewhale_probe.py` (read-only; prints to the terminal, writes nothing)
- Create: `src/app/connectors/triplewhale/FIELDS.md`

**Interfaces:**
- Produces: `FIELDS.md` naming, for each raw column in Task 7, the Triple Whale table and column it comes from. Task 7
  builds from that file, so nothing in Task 7 guesses a column name.

- [ ] **Step 1: Write the probe.** It reads `TRIPLE_WHALE_API_KEY` and a shop id from env, POSTs to
  `https://api.triplewhale.com/api/v2/orcabase/api/sql` with `x-api-key` and body `{shopId, query, period}`, and prints:
  1. the columns of `pixel_joined_tvf(subscription_filter = NULL, include_custom_ad_spend = true, sales_platform_filter = NULL, use_click_date = false)` (one `SELECT * ... LIMIT 1`);
  2. over the last 90 days, by `channel`, with `model = 'Triple Attribution'` and `attribution_window = '7_days'`:
     summed pixel revenue and orders, their new-customer equivalents, `spend`, and `channel_reported_conversion_value`;
  3. distinct `channel` values;
  4. the shop's currency and time zone, and its earliest `event_date` (O5);
  5. for shop totals, the columns of the orders and sessions tables (`orders_table` has `event_date`, `order_revenue`,
     `is_new_customer`, `currency`, `cancelled_at`, `refund_money`), and whether a sessions source exists;
  6. ten `campaign_id`s and `ad_id`s for Meta and Google, to compare with the platform raw tables (pilot section 6,
     "Joins").
  It never prints the key.
- [ ] **Step 2: Run it** with ColourPop's shop. Keep the output local; nothing with figures is committed.
- [ ] **Step 3: Apply the stop rules.**
  - Pixel revenue or orders are empty or zero for a channel with spend: stop, report to Paul (10.1). Never fall back to
    `channel_reported_*` silently.
  - The currency differs from Task 5's: stop, report to Paul (D14).
  - Ids don't match a platform's ids: note the channel; the app joins it at campaign level only (app plan A7,
    `TW_JOIN_LEVEL`).
- [ ] **Step 4: Write `FIELDS.md`** from the output (column names only), and commit it with the probe:
  `chore(triplewhale): read-only probe and field map`.

### Task 7: Triple Whale connector

**Files:**
- Create: `src/app/connectors/triplewhale/__init__.py`
- Modify: `src/app/connectors/_shared/accounts.py` (`CLIENTS_QUERY`, `_EXTRACTORS` :53-57), the CLI source registry if
  sources are listed there
- Modify: `contract.yaml` (use the `data-contract:authoring-data-contracts` skill)
- Create: `specs/DW-<n>.md`, `tests/acceptance/DW-<n>/test_triplewhale_connector.py`, `dw<n>_fakes.py`

**Interfaces:**
- Consumes: `FIELDS.md` from Task 6; `RawTable`, `Column`, `write`, `call`, `urllib_transport`, `log_work_finished`.
- Produces: three raw tables, account column `shop_id`, date column `date`, kind `daily`:
  - `triplewhale_api_attribution`: `shop_id`, `date`, `channel`, `campaign_id`, `ad_set_id`, `ad_id`,
    `attribution_model`, `attribution_window`, `currency`, `revenue`, `orders`, `new_customer_revenue`,
    `new_customer_orders`, `_pulled_at`
  - `triplewhale_api_spend`: `shop_id`, `date`, `channel`, `currency`, `spend`, `_pulled_at`
  - `triplewhale_api_shop_daily`: `shop_id`, `date`, `currency`, `total_sales`, `orders`, `new_customers`,
    `returning_customers`, `sessions`, `_pulled_at`
- Produces: `pull(account: str, start: date, end: date, *, transport=None) -> dict[str, list[dict]]` and
  `TABLES: list[RawTable]`, as every source; `accounts()` returns a `triplewhale` key from `triplewhale_shop_id`.

- [ ] **Step 1: Write the failing tests**, with a fake transport answering the three queries:
  - `test_pull_returns_three_tables_keyed_by_shop`
  - `test_numbers_arrive_as_strings_and_parse` (`"123.40"` → `123.4`)
  - `test_null_stays_null` (a `null` new-customer revenue stays `None`)
  - `test_attribution_rows_carry_model_and_window` (`'Triple Attribution'`, `'7_days'`)
  - `test_rerun_same_window_does_not_double` (pull and write twice with `ApplyingBigQueryClient`; row count unchanged)
  - `test_empty_window_exits_1` (the CLI's existing empty-window path)
  - `test_429_then_200_retries` and `test_401_is_not_retried_and_names_the_shop` (the error message has the shop id and
    table; it never has the key)
  - `test_accounts_reads_triplewhale_shop_id` (a client row with `triplewhale_shop_id` gives `{"triplewhale": [...]}`;
    a NULL column gives no entry)
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.** Each table is one SQL query with `@startDate` and `@endDate` from `period`. Attribution
  groups by `event_date, channel, campaign_id, adset_id, ad_id`; spend groups by `event_date, channel`; shop daily by
  `event_date`, excluding cancelled orders. Key from env `TRIPLE_WHALE_API_KEY`. If O8 says each shop needs its own
  key, stop and come back to Paul: that changes this interface. Call `log_work_finished` once per run, as the other
  connectors do.
- [ ] **Step 4: Run** `pytest -q && ./scripts/local-ci.sh`. Expected: PASS, including the contract gate.
- [ ] **Step 5: Commit** `feat(triplewhale): connector for attribution, spend and shop totals (DW-<n>)`.

### Task 8: Triple Whale job, schedule and alerts

**Files:**
- Modify: `scripts/deploy_connector_jobs.sh` (`JOBS`, `SECRETS`, `TRIPLEWHALE_ARGS`, `ensure_trigger`)
- Modify: `tests/test_deploy_connector_jobs_script.py` (`JOBS` :26, alert policy list :194)
- Create: `scripts/alert_policy_connector_triplewhale.yaml`; Modify: `tests/test_connector_alert_policies.py:12`
- Modify: `docs/runbooks/connector-jobs.md`

**Interfaces:**
- Consumes: Task 7. The Secret Manager secret `TRIPLE_WHALE_API_KEY`, whose value Paul adds.

- [ ] **Step 1: Update the two tests** to expect the `triplewhale` job, its secret, a paused trigger at 05:50 UTC (after
  the 05:00 to 05:45 jobs, before dbt at 08:00) and its alert policy.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** by copying the Meta job's shape. Pin ColourPop's shop id in `TRIPLEWHALE_ARGS`. Add a
  runbook section: what the job pulls, the secret, the O8 note, the stop rules from Task 6.
- [ ] **Step 4: Run** `pytest -q`. Expected: PASS. Commit `chore(triplewhale): job, schedule and alert policy`.
- [ ] **Step 5: After merge,** Paul adds the secret value; deploy; run once for yesterday; backfill from the earliest
  date Task 6 found, or 2024-11-01 if later (push notification when done); then unpause the trigger. A new job inside
  the existing connectors automation is not a yield sheet Stage move; check its Setup row with the
  `keeping-the-yield-sheet` skill once.

### Task 9: dbt sources, direct staging views and the channel map

**Files:**
- Create: `dbt/models/sources/_triplewhale_api__sources.yml` (`loaded_at_field: _pulled_at`, warn after 2 days, error
  after 4, as `_meta_api__sources.yml`)
- Modify: the Google Ads and Meta source yml files to declare `googleads_api_geo_country` and the new columns
- Create: `dbt/models/staging/triplewhale/stg_tw_attribution.sql`, `stg_tw_spend.sql`, `stg_tw_shop_daily.sql`
- Create: `dbt/models/staging/paid_media/stg_paid_meta_ad.sql`, `stg_paid_meta_geo.sql`, `stg_paid_googleads_ad.sql`,
  `stg_paid_googleads_campaign.sql`, `stg_paid_googleads_geo_country.sql`, with a `_paid_media__models.yml`
- Create: `dbt/seeds/paid_channel_map.csv` (`source`, `source_channel`, `channel`) and its `_seeds__models.yml` entry

**Interfaces:**
- Produces: views, one row per source row, typed and renamed to the mart vocabulary (`event_date`, `account_id`,
  `campaign_id`, `ad_set_id`, `ad_id`, `spend`, ...). Each reads exactly one `source(...)`, never
  `connector_switch_union` (as `stg_meta_ad_detail.sql` does). Google's ad view sums over `network`, `device` and
  `slot` to one row per ad per day.
- Produces: `paid_channel_map` rows mapping each Triple Whale `channel` value seen in Task 6 to a sub-tab id (`meta`,
  `google-ads`, `snapchat`, `axon`, `tiktok`, `linkedin`). Values only, no client data.

- [ ] **Step 1: Write the `unit_tests:`** blocks: Google's ad view collapses three device rows into one with summed
  spend; a NULL `conversion_value` stays NULL through the sum when every input is NULL; `stg_tw_attribution` keeps a
  NULL `new_customer_revenue`.
- [ ] **Step 2: Run** `dbt build --project-dir dbt --profiles-dir dbt --target dev --select staging.paid_media staging.triplewhale`.
  Expected: FAIL (models missing).
- [ ] **Step 3: Write the views, sources and seed.** If Task 6 is still gated, build the Meta and Google views now and
  the Triple Whale ones when Task 7 lands.
- [ ] **Step 4: Run the same build.** Expected: PASS, with source freshness passing for every new source.
- [ ] **Step 5: Commit** `feat(dbt): paid media staging views and Triple Whale sources`.

### Task 10: Paid media marts

**Files:**
- Create in `dbt/models/marts/paid_media/`: `mart_paid_channel_daily.sql`, `mart_paid_geo_daily.sql`,
  `mart_tw_attribution_daily.sql`, `mart_tw_spend_daily.sql`, `mart_tw_shop_daily.sql`, `mart_paid_outcomes_daily.sql`,
  `mart_shop_daily.sql`, `_paid_media__models.yml`, `_paid_media__unit_tests.yml`

**Interfaces:**
- Consumes: Task 9's views and seed.
- Produces (the app's Task A5 reads exactly these columns; `event_date DATE` partitions every table; tables are
  materialized `table`, rebuilt daily, so no lookback window and no `SPEC_WINDOWS` entry):
  - `mart_paid_channel_daily`: `event_date`, `channel`, `account_id`, `campaign_id`, `campaign_name`, `ad_set_id`,
    `ad_set_name`, `ad_id`, `ad_name`, `currency`, `spend`, `impressions`, `clicks`, `link_clicks`,
    `landing_page_views`, `add_to_cart`, `checkouts`, `platform_purchases`, `platform_revenue`. Clustered by
    `account_id`. Google rows have NULL `link_clicks`, `landing_page_views`, `add_to_cart`, `checkouts`.
  - `mart_paid_geo_daily`: `event_date`, `channel`, `account_id`, `campaign_id`, `country_code`, `currency`, `spend`,
    `impressions`, `clicks`, `platform_purchases`, `platform_revenue`. Meta's region rows are summed to country.
  - `mart_tw_attribution_daily`: `event_date`, `shop_id`, `channel`, `source_channel`, `campaign_id`, `ad_set_id`,
    `ad_id`, `attribution_model`, `attribution_window`, `currency`, `revenue`, `purchases`, `new_customer_revenue`,
    `new_customer_purchases`. Clustered by `shop_id`.
  - `mart_tw_spend_daily`: `event_date`, `shop_id`, `channel`, `source_channel`, `currency`, `spend`.
  - `mart_tw_shop_daily`: `event_date`, `shop_id`, `currency`, `total_sales`, `orders`, `new_customers`,
    `returning_customers`, `sessions`.
  - `mart_paid_outcomes_daily` (view): `source` (`triple_whale` or `platform`), `event_date`, `channel`, `shop_id`
    (Triple Whale rows), `account_id` (platform rows), `campaign_id`, `ad_set_id`, `ad_id`, `currency`, `revenue`,
    `purchases`, `new_customer_revenue`, `new_customer_purchases` (NULL on platform rows).
  - `mart_shop_daily` (view): `source` (`triple_whale`), `event_date`, `shop_id`, `currency`, `total_sales`, `orders`,
    `new_customers`, `returning_customers`, `sessions`.

- [ ] **Step 1: Write the unit tests** in `_paid_media__unit_tests.yml`, every date a fixed literal:
  - `pmax_remainder`: a Google campaign with spend 100 and ad rows summing to 60 gives one extra row with spend 40 and
    NULL `ad_set_id` and `ad_id`; a campaign with no ad rows gives one row with its whole spend; a remainder of 0 gives
    no row. Then mart spend per (date, campaign) equals the campaign view's.
  - `google_nulls_stay_null`: a Google row's `landing_page_views` is NULL, not 0.
  - `meta_geo_sums_regions`: two region rows in one country give one country row.
  - `tw_unmapped_channel`: a `source_channel` of `rokt` with no seed row gives `channel = 'other:rokt'` in
    `mart_tw_spend_daily`, and still counts.
  - `outcomes_union`: one Triple Whale row and one platform row come out with `source` set and the other key NULL.
- [ ] **Step 2: Run** `dbt build --project-dir dbt --profiles-dir dbt --target dev --select marts.paid_media`.
  Expected: FAIL.
- [ ] **Step 3: Write the marts.** The remainder for a Google campaign is campaign spend, impressions, clicks,
  conversions and value minus the sums of its ad rows that day, emitted when any part is non-zero, with
  `ad_name = '(campaign level)'`.
- [ ] **Step 4: Run** the build and `pytest -q tests/test_model_lookback_windows.py`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(dbt): paid media marts and outcome views`.

### Task 11: Parity on a closed week (10.2)

**Files:**
- Create: `docs/notes/2026-12-xx-colourpop-paid-media-parity.md` (warehouse repo, private: figures are allowed here)

- [ ] **Step 1: Pick a closed week** the paid team reported. From the marts, for ColourPop: spend, impressions and
  clicks per channel (`mart_paid_channel_daily`), revenue, purchases, new-customer revenue and purchases per channel
  (`mart_tw_attribution_daily`), shop totals (`mart_tw_shop_daily`), and Triple Whale's spend per channel
  (`mart_tw_spend_daily`).
- [ ] **Step 2: Compare** spend and delivery with the Meta and Google Ads UIs (Paul or the paid team reads them),
  outcomes with Triple Whale's own dashboard, and platform spend with the spend mirror.
- [ ] **Step 3: Write the note:** each figure, its reference, the difference, a reason for any difference over 1%, as
  `docs/notes/2026-08-19-parity-methodology.md` describes. A difference with no reason blocks the app's tabs from use.
- [ ] **Step 4: Commit** `docs(notes): ColourPop paid media parity`.
