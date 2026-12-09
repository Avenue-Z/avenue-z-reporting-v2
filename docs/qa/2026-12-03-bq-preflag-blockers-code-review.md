# BigQuery Read Path, Fixes Before the Flags Go On: Code Review Record

**Scope.** PR #643, branch `fix/bq-preflag-blockers`. Feature diff `27ddc8a4..7d967750`
(`git diff 27ddc8a4...7d967750`): two commits, 28 files, +906 / -228, under `lib/bq/`, `lib/paid-media/`,
`lib/linkedin/base.bq.test.ts`, the Paid Media Overview, the Paid Search and Meta page tests, the delayed
notice, and `scripts/bq-shadow-compare.ts`. No unrelated code. The first commit, `acfe9f5d`, is the fix;
the second, `7d967750`, applies Thomas's three patches from his review of 2026-12-08 (§3, findings 7 to 9).

**This document changes no code.** It records the fixes for Thomas's post-merge reviews of 2026-11-25:
#459 (C1, Google Ads and LinkedIn), #461 (C3, the data-delayed window), #465 (C3a, the per-account floor) and
#466 (C2, Meta). Their review records are #460, #462 and #467. What is left is in §5.

Context: Supermetrics ends for every client on 2027-01-20. Checkpoint G2 (Dec 18) needs Renaissance's
dashboard off live Supermetrics. Every flag stays off by default (`DATA_BACKEND_GOOGLEADS`, `_META`,
`_LINKEDIN`, plus `BQ_CLIENTS`). With them off, no line of this diff runs a BigQuery query, and every
range reaches every fetcher unchanged and unparsed (§2), a malformed one included (finding 8).

---

## 1. How it works

### 1.1 Freshness is per account and per table (Thomas: #459 findings 1 and 2, #461 finding 2, #466 finding 3)

`freshThrough(table, account)` (`lib/bq/freshness.ts:55`) answers "through which day are this account's
rows in this mart complete". It is the **older** of two days:

- **The table's own newest day**, `max(event_date)` over the whole mart. This is #459's query. It catches a
  dbt build that stopped for that mart.
- **The account's newest day**: `max(event_date) ... where cast(ACCOUNT_ID as string) = @account`. The
  account id is a named parameter. This catches the case Thomas describes: Renaissance's connector pull
  fails one night while the Supermetrics loads for every other account succeed, so the mart is current and
  Renaissance's rows are not.

**The sparse marts.** Google Ads writes no conversion row for a day with no conversions. A read-only probe of
prod `marts` found (rerun 2026-12-08 with the row dates bounded to the window; the 2026-12-03 run counted one
day past it and miscounted the last two rows, as Thomas found):

| Mart | Renaissance days with rows, 2026-05-01..12-01 (215 days) | Days without |
|---|---|---|
| campaign, keyword, geo | 215 | 0 |
| conversion_action, keyword_conversion, geo_conversion | 135 | 80 |
| fbads creative, fbads geo | 212 | 3 (May 8–10) |
| linkedin campaign, linkedin creative | 213 | 2 (Sep 2–3) |

A per-account `max(event_date)` on a conversion mart would therefore clip Paid Search about one day in
three. That is Thomas's warning that filtering by account "is not the fix by itself". So for the three
conversion marts, the account's day is read from the **dense mart pulled with it** (`ACCOUNT_DAY_FROM`,
`freshness.ts:38`):

- conversion_action → campaign
- keyword_conversion → keyword
- geo_conversion → geo

Each pair queries the same Google Ads resource (`_RESOURCE_BY_TABLE` in the warehouse's
`src/app/connectors/googleads/__init__.py`). The connector's one `pull()` per account and window queries
all seven raw tables before writing any of them, so a failed pull writes none. The sparse mart's own
table-wide day still counts.

**Cost and caching.** Each lookup is cached for an hour and keyed by day, as #459's was. There are two
wrappers per query over one cache entry (same vendor, name and version), differing only in
`healthCritical` (§1.5). The Paid Search page asks for 6 table-wide days and 3 account days (the conversion
marts share their dense marts' account entries). Each query reads only `event_date` and `ACCOUNT_ID`.

### 1.2 Every read checks the table it reads

- **Google Ads.** `readAwMart` checks `pickAwMart(fields).table` for the account (`lib/bq/googleads.ts:116`).
  It used to check the campaign mart for every read.
- **LinkedIn.** `readLinkedInMarts` checks every mart in the plan (`lib/bq/linkedin.ts:91`). KPI totals
  read campaign and creative, so both are checked.
- **Meta.** `readMetaMarts` checks the table its query reads, on the bare account id, without `act_`
  (`lib/bq/meta.ts:150`).

### 1.3 Each page's window checks the marts that page reads (Thomas: #466 finding 1)

`googleAdsWindow` and `metaWindow` take `tables`. The clip, the late rule and the account step now live in
`lib/bq/window.ts`, so the two windows cannot drift apart.

| Caller | Google Ads tables | Meta tables |
|---|---|---|
| Paid Search page / Meta page (default) | all six (`AW_PAGE_TABLES`) | creative, geo |
| Paid Media Overview | campaign, conversion_action (`AW_OVERVIEW_TABLES`: its KPIs and trend) | creative only |

A geo job that stops no longer cuts Meta's spend on the Overview, which shows no geo. The client row is now
read **before** BigQuery is asked, because freshness needs the account id. A client with no account is
refused without a query.

### 1.4 The Overview blends one window (Thomas: #461 finding 1, #466 finding 2)

`overviewWindow` (`lib/paid-media/overview-window.ts`) takes the latest start and the earliest end across
the channels' windows. LinkedIn's window is the page range. Then every channel's KPIs, its prior period and
the trend are fetched over that shared range (`overview/index.tsx:58-64`). Every channel's prior period is
derived from the same `custom:` range, so they have equal lengths too.

- **No channel clipped (every flag off):** the page's own range string reaches every fetcher, unchanged.
  `overviewWindow` hands it back before parsing it, so a malformed range that `dev` renders
  (`custom:2026-11-01`, `custom:`) still renders (finding 8).
- **A channel with nothing to fetch** (an empty or unavailable window) is left out of the intersection. It
  does not report, so the blend shows "—" under the existing missing-channel rule, as on `dev`.
- **Channels sharing no day:** nothing is fetched, and the note says so.
- **The note:** when the shared days are fewer than the page's, a muted note above the tiles reads "Every
  channel is shown for Nov 10, 2026 to Nov 12, 2026, the days all of them have data for, so the totals add
  up."
- **The channel notices** (finding 9). A channel's own notice names its own newest day. When the shared window
  stops earlier, that sentence is not true of the Overview, so it is dropped there (`onOverview`,
  `overview/index.tsx`): the history sentence stays if the channel has one, otherwise the notice goes. A
  channel whose newest day is the shared end (the one holding everyone back) keeps its notice. On Thomas's
  probe (This Month at 2026-11-17 12:00 UTC, Google through Nov 16, Meta through Nov 13) the page now says
  only "Every channel is shown for Nov 1, 2026 to Nov 13, 2026 …" and "Meta data delayed — showing through
  Nov 13, 2026."; nothing names Nov 16.

Thomas's two cases, rerun as a test (`overview/index.window.test.tsx`) at $100 a day fetched:

| Case | `dev` (Thomas's run) | This branch |
|---|---|---|
| Last 7 days, Meta 4 days behind | Paid Search 7, Meta 3, LinkedIn 7 days → $1,700 | every channel Nov 10–12 → $900, each channel $300 |
| Year to Date, an account on the Apr 1 floor | Paid Search 233, Meta 324, LinkedIn 324 days → $88,100 | every channel Apr 1–Nov 16 → $69,000 |

**The rule's costs** are findings 3 and 4.

### 1.5 Notices and health

- **"Delayed" only when the marts are late** (#461 finding 3). `AdsNotice.clipped` carries `late`, set by
  the same rule that writes the `stale` log (`window.ts:46`): two days behind, or one day behind from
  10:00 UTC.

  | Window | Text | Tone |
  |---|---|---|
  | End moved, marts on schedule (a range reaching today; This Week on a Monday) | "Showing data through Nov 16, 2026, the latest day available." | muted |
  | End moved, marts late | "Data delayed — showing through Nov 12, 2026." (unchanged) | yellow |
  | Start moved / BigQuery failed | unchanged | yellow for a failure |

- **LinkedIn's misses no longer mark the page down** (#459 finding 3). LinkedIn's mart reads and freshness
  lookups are `healthCritical: false`, because `linkedinQuery` serves a miss live. The `bq_fallback` line
  still logs it. Google Ads and Meta have no fallback and stay critical.
- **The stale log names the account and the table behind:** `mart_googleads_keyword_performance holds
  account 4136001852 through 2026-11-12`.

### 1.6 Shadow compare (Thomas: #465 finding 1)

`scripts/bq-shadow-compare.ts` reads the client's floor with `awHistoryFrom(accountId)`. Paid Search KPIs
are compared with their prior period only when that period starts on or after the floor (`awShadowCompare`,
`lib/bq/shadow-prior.ts`), since BigQuery refuses a read before it (finding 7). Renaissance's default
`2026-04-01,2026-06-30` asks for a prior of `2025-12-31,2026-03-31`, so it is compared without one, as on
`dev`; a range merely starting on the floor was not enough. With no `SHADOW_RANGES`,
an account whose floor is earlier than the default also gets `<floor>,2026-04-30` compared. For Renaissance
that is `2026-02-27,2026-04-30`, the days #465 opened.

---

## 2. Verification method

**Gates after the review fixes, local, at `7d967750`** (CI's placeholder `DATABASE_URL`): typecheck clean;
vitest **576 files, 7,561 tests passed**; `check:rsc` passed. `next build` was not run locally: Turbopack
refuses the worktree's symlinked `node_modules`. Thomas ran it on `dev` plus `acfe9f5d` (pass), and CI runs
it on #643. Each of the three patches has a test that fails without it (§3).

**Gates, local, at the feature commit** (CI's placeholder `DATABASE_URL=postgresql://ci:ci@db.invalid/ci`):
typecheck clean; vitest **575 files, 7,549 tests passed**; `check:rsc` passed (it skips paths under
`/.claude/`, so in a worktree it scans nothing: CI's run is the real one). `npm test` exited non-zero on one
Vitest worker RPC timeout (`Timeout calling "onTaskUpdate"`, no test attached) on a loaded machine, in both
full runs, so `make` stopped before the build. `next build` was not run locally (1.8 GB free disk, symlinked
`node_modules`, which Turbopack refuses); CI runs it on #643.

**Mutation pass, 24 mutants against the new tests:** 23 killed, 0 survived. One was untestable then: the
shadow script has no tests. Its prior-period rule now lives in `lib/bq/shadow-prior.ts` with tests (finding 7).
Among those killed are Thomas's four (#459 finding 4):

- `assertCovers` removed from `readLinkedInMarts`;
- `assertCovers` removed from `readAwMart`;
- LinkedIn's account filter removed;
- Supermetrics filters let through to BigQuery.

The others are listed by what they break:

- **Freshness:** table-wide only (the old behaviour), account-only, no dense-mart lookup for the conversion
  marts, account filter dropped.
- **Readers:** only the first LinkedIn mart checked; LinkedIn reads or lookups made health-critical again;
  the campaign mart vouching for every Google Ads read; Meta asking with `act_`.
- **Windows and notice:** `late` never or always set; only the first table checked; the Paid Search page
  checking the campaign mart only; "delayed" while on time.
- **Overview:** Meta's geo mart checked there; LinkedIn kept on the page range; each channel on its own
  window (the old behaviour); the start ignored; a shared window with no common day served anyway.

**The acceptance test for blocker 1** is in `components/report-sections/paid-search/index.bq.test.tsx`. It
renders the real Paid Search page through every fetcher, `awQuery`, `readAwMart` and `freshThrough`. Only
`bqRows` and `smQuery` are doubles, and the double answers the table-wide day with Nov 16 and Renaissance's
own day with Nov 13. The page shows "Data delayed — showing through Nov 13, 2026.", every read ends by Nov 13,
and Supermetrics is never called. With the old table-wide check it shows Nov 16 and no notice (mutant
"table-wide only").

**Flags off:** `overview/index.window.test.tsx` "every source off BigQuery" and the existing
"switched off" window tests show the page range reaching every fetcher unchanged and no BigQuery call.

**Warehouse facts, read-only.**

- **BigQuery:** the probe table in §1.1 ran on prod `marts` as Paul, 2026-12-03, and again on 2026-12-08 with
  the row dates bounded to the window (the counts in §1.1 are the second run).
- **Renaissance's first days, read-only on prod `marts`, 2026-12-08:** `mart_fbads_campaign_performance`
  (1480350426850960) starts 2026-05-01; `mart_googleads_campaign_performance` (4136001852) starts 2026-02-27;
  `mart_linkedin_campaign_performance` (503368877) has no rows from 2026-01-01 to 2026-02-26 and starts
  2025-06-30. So finding 3 costs Renaissance nothing in 2026.
- **Code, from `data-warehouse` `dev` via `gh api`:** the connector's `pull()`, `_write_tables` and
  `writer.write`, and the absence of any per-account load record.

**Not verified:**

- the pages in a browser;
- the dashboard's reader (`dashboard-reader@`) running these queries against prod;
- the shadow compare;
- the cost of the new queries on BigQuery's bill.

---

## 3. Findings

Sev: **●** correctness · **○** cleanup/convention. Status: CONFIRMED (proven in-tree) / PLAUSIBLE
(code assumption confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | PLAUSIBLE | `lib/bq/freshness.ts:62` | An account with nothing to report on its newest days (paused) reads as behind: its page is clipped to its last active day, and `stale` is logged. Never short-served as complete, but a false alarm, and on the Overview it clips every channel. Renaissance's dense marts have had a row every day since September. **Decide together:** accept it, or ask the warehouse for a load record (§5). |
| 2 | ● | PLAUSIBLE | `lib/bq/freshness.ts:38` | Reading a conversion mart's account day from its dense mart assumes one pull writes both. A BigQuery write failure on the conversion table alone, after its dense sibling wrote, is not caught here; the run stops and the job alert fires. Nor does the assumption hold for an account still on Supermetrics raw (no one on `BQ_CLIENTS` today). |
| 3 | ● | CONFIRMED | `components/report-sections/paid-media/overview/index.tsx:58` | Renaissance's Paid Search floor, Feb 27, is its first day of spend. Any Overview range starting earlier now cuts Meta's and LinkedIn's days before Feb 27 from the Overview; their own pages keep them. For Renaissance that is $0 in 2026: Meta starts May 1 and LinkedIn has no rows from Jan 1 to Feb 26 (§2). It bites only on ranges reaching into 2025. **Decide together** (§4.3). |
| 4 | ○ | CONFIRMED | `components/report-sections/paid-media/overview/index.tsx:58` | On a range reaching today, the Overview ends on yesterday for LinkedIn too, while LinkedIn's own page shows today live (until 2027-01-20). Intended: it is what makes the totals add up. |
| 5 | ○ | CONFIRMED | `lib/bq/googleads-window.ts`, `lib/bq/meta-window.ts` | The window and the reads still look the freshness up separately (#462 finding 9). Unchanged: a reload moving the day back between the two fails the parts into the notice, never live. |
| 6 | ○ | CONFIRMED | §6 | Overlaps open PR #513 (C4 reach): textual conflicts in two files and one #513 test that this change breaks; listed in §6. |
| 7 | ● | CONFIRMED, fixed in `7d967750` | `scripts/bq-shadow-compare.ts:121` | Thomas, 2026-12-08. The shadow compare dropped the prior only for a range starting on the floor. With Renaissance's floor at Feb 27, its default `2026-04-01,2026-06-30` asked for a prior starting 2025-12-31, which BigQuery refuses: the run printed SHADOW DIFFERS and exited 1 for a reason that is not a data problem. Now the prior is asked only when it starts on or after the floor (`lib/bq/shadow-prior.ts`, tested). |
| 8 | ● | CONFIRMED, fixed in `7d967750` | `lib/paid-media/overview-window.ts:19` | Thomas, 2026-12-08. With every flag off, `overviewWindow` still parsed the page range, so `custom:2026-11-01` or `custom:` threw a `TypeError` from the Overview, which `dev` renders. It now returns before parsing when nothing was narrowed. Tested at the function and on the page. |
| 9 | ● | CONFIRMED, fixed in `7d967750` | `components/report-sections/paid-media/overview/index.tsx:58` | Thomas, 2026-12-08. When channels are cut to different days, the Paid Search notice named its own newest day (Nov 16) beside the shared note saying Nov 1 to Nov 13. A channel's notice now drops a newest day the shared window does not reach (§1.4). Tested on Thomas's probe. |

**Review round 2 (Thomas, 2026-12-08).** Findings 7 to 9 are his, each with a patch, applied in `7d967750`:
patches 2 and 3 as written; patch 1's rule as written, moved from the script into `lib/bq/shadow-prior.ts` so
it can be tested (the script is outside Vitest). Each went test-first, and each new test failed before its
patch: finding 7 on the old rule, moved unchanged into the helper (Renaissance's default range, and a prior
starting one day before the floor); finding 8 with `TypeError: Cannot read properties of undefined (reading
'trim')`, at the function and on the page; finding 9 with "Nov 16, 2026" on the page. He also corrected this record: the probe counts in §1.1 (rerun), the "unchanged" claim (finding
8), "each channel's own notice still says why" (finding 9), "as Apr 1 already did" (finding 7) and §6.

---

## 4. Detail

### 4.1 Finding 1: a paused account reads as behind

`freshThrough` cannot tell "no pull" from "nothing to pull". The marts carry no load metadata per account:
the connector stamps `_pulled_at` on raw rows only, and `dashboard-reader@` reads `marts` only. The failure
goes the safe way: shown short with a notice, never short as complete. **Suggested fix:** the one Thomas
named, a "loaded through" day per account and table, written by the load. It would be a
`raw.connector_loads` row per `write()` window, exposed by a small mart, then read by `freshThrough` in
place of the account's `max(event_date)`. Only the impl changes, not the callers. It is a `data-warehouse`
change, so it needs its own PR.

### 4.2 Finding 2: the dense mart vouches for its conversion mart

Two cases it does not cover:

- **Order of writes.** `_write_tables` writes the tables in order: campaign, keyword, ad, conversion,
  keyword_conversion, geo, geo_conversions. Any write error other than an empty window stops the run, so a
  conversion table that failed to write after campaign wrote leaves campaign current and conversions
  behind. The job then fails and alerts, but the page is not told. The load record in §4.1 removes this case.
- **An account on Supermetrics raw.** Its tables load separately. That is not the case for anyone on
  `BQ_CLIENTS` today.

### 4.3 Finding 3: the Feb 27 floor narrows Renaissance's Overview

Paul's choice. Options:

| Rule | This Month (any day) | Meta 4 days behind | YTD, before Feb 27 for Renaissance |
|---|---|---|---|
| **Shared window (this branch)** | blend through yesterday for all channels | blend over Meta's days, all channels | all channels from Feb 27 (loses Meta/LI Jan 1–Feb 26 on the Overview) |
| Blank the blend when windows differ | "—" all day, every day (LinkedIn reaches today) | "—" | "—" |
| Shared window, but a floor that is the account's **first day** does not narrow it | as this branch | as this branch | full range; needs Paid Search fetched over the whole range with zeros before Feb 27, or its prior period is shorter than the others' |

The third row is the right end state if Feb 27 is truly Renaissance's first day of spend. It changes C3a's
floor semantics ("history starts" vs "account started", already a decide-together item on #465), so it is
not built here.

---

## 5. Follow-ups

- **Decide together (Paul and Thomas):**
  - finding 1: accept it, or request the warehouse load record;
  - finding 3: which Overview rule.
- **Before any flag goes on in Production:**
  - run `bq-shadow-compare` for Renaissance (now includes `2026-02-27,2026-04-30`, and compares the default
    April to June range without its prior, as `dev` did);
  - check the Overview and both pages in a browser on staging with the flags on;
  - confirm `dashboard-reader@` can run the per-account queries.
- **Needs a live call first:** BigQuery bytes billed for the per-account queries, from
  `INFORMATION_SCHEMA.JOBS_BY_PROJECT`, after a day on staging.
- **Merge order:** with #513 (§6).

## 6. Overlap with open PR #513 (C4 reach)

Corrected after Thomas's review of 2026-12-08, who put both onto `dev`. The 2026-12-03 version of this
section said five files conflict and no logic in #513 depends on this change. Neither held:

- **Textual conflicts in two files:** `lib/bq/meta.ts` and `lib/bq/linkedin.ts`, both at the `assertCovers`
  line in the mart reader. Resolution: #513's bodies, with this change's `assertCovers` lines.
- **One #513 test fails on logic:** `lib/bq/reach.cache.test.ts` asserted that `readLinkedInMarts` stays
  health-critical, and §1.5 makes it `healthCritical: false` on purpose, because a LinkedIn miss is served
  live. Replaced, as Thomas wrote it, by a test that Meta's sums stay critical and LinkedIn's do not.

#513 was rebased onto this branch with both on 2026-12-08 (see #513).
