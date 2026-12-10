# LinkedIn: No Live Fallback on BigQuery (C10): Code Review Record

**Scope.** PR #741, branch `fix/linkedin-no-live-fallback`, cut from `dev` at `4f05c2c1`. C10 is one commit,
`4f05c2c1..54da5379` (`git diff 4f05c2c1 54da5379`), and its body carries the edge-case table. C12 (finding 3) is three
more commits, `54da5379..39eaa7e5`: `56f467b4` keeps a rolling preset's length, `3bc2b9f4` leaves a disjoint
selection unshifted (Thomas's review), each with its own table, and `39eaa7e5` adds his #739 case as a test. C10 touches 16 files:
- `lib/linkedin/base.ts`;
- `lib/bq/linkedin.ts`, `lib/bq/linkedin-window.ts` (new), `lib/bq/freshness.ts`, and one comment in `lib/bq/backend.ts`;
- the LinkedIn page (`components/report-sections/linkedin-ads/index.tsx`) and the Paid Media Overview
  (`components/report-sections/paid-media/overview/index.tsx`);
- their tests.

No unrelated code. No warehouse change: the marts it reads have been in prod `marts` since C1. Line numbers below are
on the feature branch.

**This document changes no code.** What is left is in §5.

Context: tracker item C10, finding 6 of `docs/qa/2026-11-24-reach-by-range-code-review.md`. It must be in Thomas's
release around Dec 15, before Paul sets `DATA_BACKEND_LINKEDIN=bq`. The goal is checkpoint G2 (Dec 18): no live
Supermetrics dependency for Renaissance. **Off by default:** nothing changes until `DATA_BACKEND_LINKEDIN=bq` is
set and the slug is in `BQ_CLIENTS`.

---

## 1. How it works

### 1.1 What was wrong

`linkedinQuery` (`lib/linkedin/base.ts`) read the marts and, on **any** throw, logged `bq_fallback served=live` and
called live Supermetrics. The marts throw `stale` for every range that ends after their newest day, which is yesterday
after the 08:00 UTC nightly. So This Week, This Month, This Quarter and This Year always came from Supermetrics, and so
did a range before the backfill and every BigQuery error, with nothing on screen saying so. Once the licence ends on
2027-01-20, those reads fail.

Meta (C2) and Google Ads (C3) solved this already: the page asks first what the marts hold, clips its range to that,
says so in a notice, and never goes live. C10 gives LinkedIn the same three pieces.

### 1.2 The window (`lib/bq/linkedin-window.ts`)

`linkedinWindow(slug, dateRange)` is `metaWindow` with LinkedIn's marts and floor:

- **Off, off the allowlist, or no LinkedIn account on the client row:** the range comes back untouched and nothing is
  asked or logged. The Overview calls it for every client.
- **The newest day** is the older of the two marts' newest days for the account (`oldestThrough(LI_TABLES, account)`;
  `LI_TABLES` is the campaign and creative marts, `lib/bq/linkedin.ts:15`). Both are read by the KPIs: landing page
  clicks come from the creative mart. Each mart's day is the older of the table's newest day and the account's
  (`freshThrough`, #643), so one account's failed pull is not hidden by another's.
- **The floor** is per account (`linkedinHistoryFrom`, `:25`). Only Renaissance's `503368877` is listed, from
  2025-06-30 (§2.2). An unlisted account is `unavailable`, never zeros.
- **The clip** is the shared `clipTo` (`lib/bq/window.ts:55`). An untouched range keeps its own string, and a clipped
  one becomes `custom:start,end`, so the previous period is derived from what is shown. The notice says either
  "Showing data through {day}, the latest day available", "Data delayed — showing through {day}" (when the marts are
  behind schedule, `isLate`), or "LinkedIn history starts Jun 30, 2025, so this range is shown from then".
- **Any failure** (a malformed `custom:` range from the URL, the client lookup, a freshness read, a mart with no
  readable day for the account) is logged `bq_fallback served=none` and returns `{ dateRange: null, notice:
  unavailable }`. It never returns an unclipped range.
- **A late mart** (before 10:00 UTC a mart through the day before yesterday is normal; later, or older, is a missed
  nightly) is logged `reason=stale` the same morning.

### 1.3 The read (`lib/linkedin/base.ts`, `lib/bq/linkedin.ts`)

- On BigQuery, `linkedinQuery` raises `BqUnavailable('unsupported')` for `opts.filters` or `opts.settings`, which the
  marts would silently ignore, and reads the marts otherwise. A throw is logged `served=none` and rethrown, as in
  `metaQuery`. The part shows its error card.
- `readLinkedInMarts` now refuses a non-`YYYY-MM-DD` date (the floor and freshness checks compare dates as text), an
  unlisted account, and a start before the floor, all before any BigQuery call. Then it checks coverage, as before.
- **Geography (`memberRegion`) is unchanged.** It is still a declared gap served live on BigQuery, until #721 moves it
  to the region-by-range mart (§1.6).
- **Off BigQuery the live path is byte-for-byte the old one**, filters and settings included. That covers every
  other client, including the other LinkedIn client's Overview trend (`lib/paid-media/trend.ts`).

### 1.4 The pages

- **LinkedIn page** (`linkedin-ads/index.tsx:36`): the window comes first. With nothing to fetch (`dateRange: null`:
  unavailable, or the range lies wholly outside the marts, such as This Week on a Monday) the page shows the notice
  alone. Otherwise all three parts, Geography included, get the clipped range, so every part shows the same days.
  When the KPI or creative part fails on BigQuery, the page adds "LinkedIn data can't be loaded right now" (`:53`).
  Geography is left out of that, because on #721 it reports its own state.
- **Paid Media Overview** (`overview/index.tsx`): LinkedIn joins the shared window as a third channel. Before C10 it
  was passed the page range, because live covered whatever the other two could not. So every channel is cut to the
  days all of them hold. A LinkedIn window with nothing to fetch leaves LinkedIn out and the blend blanks, as for the
  others (`:69`). LinkedIn gets its own clip notice, trimmed to the shared window like the others (`onOverview`), and
  its own "can't be loaded" notice when its KPIs fail on BigQuery (`:79`).

### 1.5 Reach and the clip, together

The connector pulls reach for 14 presets, and its rolling ranges end the day before the pull. The prod mart on
2026-12-10 holds `this_week` 12-07..12-09, `this_month` 12-01..12-09, `this_quarter` 10-01..12-09 and `this_year`
01-01..12-09, plus a `__prior` row for each. A clipped This Month is `custom:2026-12-01,2026-12-09`, which is exactly
that snapshot, and its previous period, 11-22..11-30, is `this_month__prior`. So **This Month's reach, which read "—"
on BigQuery before C10, is served now**, and so is its arrow. The same holds for #721's Geography snapshots, which
use the same windows.

### 1.6 How it fits with #721

Both PRs edit the same `if` in `linkedinQuery`, the imports of `lib/bq/linkedin.ts`, and the Geography test in
`lib/linkedin/base.bq.test.ts`. Whichever merges second gets three textual conflicts. Resolved on a throwaway merge of
`origin/feat/linkedin-geo-bq` into this branch:

1. `base.ts`: `if (bqEnabled('linkedin', slug)) {`. This drops C10's `!fields.includes('memberRegion')` and keeps
   C10's filters/settings throw inside the `try`.
2. `lib/bq/linkedin.ts`: `import { ISO_DATE, toSmRows }` and `import { REACH_STATE_KEY, WINDOW, accountReach,
   snapshotLookup }`.
3. `base.bq.test.ts`: #721's Geography test.

On that combined build, typecheck is clean and the 35 LinkedIn, BigQuery and Paid Media test files (378 tests) pass.
#721's region branch sits above C10's floor check in `readLinkedInMarts`, so Geography is not held to the floor. That
is right: the snapshots are pulled per preset from LinkedIn's API, not built from the daily backfill. #721's open item
("this_month / this_year Geography reads — because the dashboard's dates end today") goes away once both are in
(§1.5).

### 1.7 Health beacon

LinkedIn's mart reads (`readLinkedInMarts`) and its freshness lookups are health-critical again, as Meta's and Google
Ads' are. They were not only because a miss was served live (#643). The `quiet` variant of `freshThrough` existed only
for LinkedIn and is removed; the cache keys are unchanged (same vendor, function and version). Reach stays
non-critical (C4 decision, `reach.ts`).

---

## 2. Verification method

### 2.1 Tests, written first

Every test below failed before the code existed (module missing, or the live fallback taken) and passes after.

- `lib/bq/linkedin-window.test.ts` (new): the four to-date presets clipped to yesterday; the older of the two marts;
  quiet before 10:00 UTC; the floor (Last Year, a range wholly before it); This Week on a Monday; an unlisted account;
  no LinkedIn account; a malformed range; three lookup failures, each `unavailable`.
- `lib/bq/linkedin.read.test.ts`: the floor, an on-floor read, an unlisted account, and non-ISO dates, all refused with
  no BigQuery call.
- `lib/linkedin/base.bq.test.ts`: a BigQuery error, a stale range and reach-with-a-dimension now throw with
  `served=none`, and Supermetrics is never called. Filters and settings are refused on BigQuery and still passed live
  when off. Geography is still live.
- `lib/bq/linkedin.freshness.test.ts`, `lib/bq/reach.cache.test.ts`: the reads are health-critical.
- **Outer test** `components/report-sections/linkedin-ads/index.bq.test.tsx`: the real page, `linkedinWindow`,
  `getLinkedInKpis`, `linkedinQuery` and the mart reader, with only BigQuery's query call and Supermetrics' `smQuery`
  doubled. It covers This Month clipped (every part gets the clipped range, and the reach snapshot is looked up for
  exactly 11-01..11-23), stale marts, Last Year from the floor, BigQuery down, a failing read after the window, This
  Week on a Monday, and switched off. Supermetrics is never called on BigQuery.
- `components/report-sections/paid-media/overview/index.window.test.tsx`: LinkedIn through yesterday cuts every channel
  and trend to it, with LinkedIn's notice; LinkedIn unavailable is not fetched and is named; a failed LinkedIn read is
  named.
- Two C4 tests used `last_year` (2025) for "a year-long preset's NULL reach". That year now starts before the floor,
  so they use `this_year`, with the same intent.

Gate, run locally on `54da5379`:
- `npm run typecheck`: clean.
- `npm test`: 709 files, 10,040 tests.
- `check:rsc`: run as a copy with the `/.claude/` skip removed, because the stock script scans nothing inside a
  worktree. It passes.
- `npm run build` with the CI placeholder `DATABASE_URL`: exit 0.

### 2.2 The floor (read-only `bq`, prod `marts`, 2026-12-10)

- `mart_linkedin_campaign_performance` and `mart_linkedin_creative_performance` both start Renaissance (`503368877`)
  on **2025-06-30** and end on 2026-12-09, with equal totals.
- Live Supermetrics for 2025-06-30..2025-07-31 equals the marts to the cent, Jun 30 included.
- Live Supermetrics also has rows on 77 days between 2024-08-29 and 2025-06-29 that the marts do not. So the floor is
  the first day the marts hold, not the account's first day (§3, finding 2).
- The other LinkedIn account in the marts starts 2025-10-08. It is not in `BQ_CLIENTS` and is not listed, so it is
  never served from BigQuery.

### 2.3 Shadow compare (prod marts, read-only)

Run exactly as asked: `CACHE_DISABLE=1 npx tsx --env-file=.env.local scripts/bq-shadow-compare.ts renaissance linkedin`
gave **6,416 compared, 12 MISMATCH, 1 TIE, 0 ORDER, 0 NOT RUN**.
- **10 mismatches:** reach and frequency on the two custom ranges in the default set. They read "—" with the
  "preset only" tooltip where live has a number, and no arrow. This is C4's rule, as expected.
- **2 mismatches:** `last_30_days` reach and frequency arrows. This is a clock artifact of the run (finding 8): on
  `TZ=UTC` the prior window equals the stored `last_30_days__prior` row.
- **1 tie:** a CPC one cent apart, the known rounding tie.

The default ranges never end today. A second run with `TZ=UTC` used `this_month` and the ranges `linkedinWindow`
returned for this week, month, quarter, year and Last Year:

| Range | Result |
|---|---|
| `this_month`, unclipped | NOT RUN: BigQuery refuses it (`stale`, `served=none`). Before C10 this went live. The page no longer asks for it. |
| This Week, This Month, This Quarter, clipped | Equal to live, reach included. Two CPC rounding ties. |
| This Year, clipped (01-01..12-09) | Sums equal. The comparison values and arrows are missing on BigQuery: the prior period starts 2025-01-23, before the floor (finding 1). |
| Last Year, from the floor (2025-06-30..12-31) | Sums equal. Reach shows the "preset only" tooltip, not live's "~90 days" one, because the clipped window is not a preset. The prior period is before the floor, so there are no compare values (live's are 0 there). One creative row is keyed differently (finding 4). |

---

## 3. Findings

Legend: **●** correctness, **○** cleanup or convention. CONFIRMED is proven in-tree or against the prod marts.
PLAUSIBLE means the code path is confirmed but the trigger is not.

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED | `lib/linkedin/kpis.ts:104`, `lib/bq/linkedin.ts:115` | On BigQuery, This Year has no comparison arrows until Jan 1, 2027: its prior period starts before the floor and is refused. |
| 2 | ● | CONFIRMED | `lib/bq/linkedin.ts:23` | The floor is 2025-06-30, but live holds 77 earlier LinkedIn days. Last Year is shown from Jun 30 with the notice. |
| 3 | ○ | RESOLVED in `56f467b4`..`39eaa7e5` | `lib/bq/window.ts:57`, `lib/bq/linkedin-window.ts:36` | From 00:00 UTC until the nightly lands, a rolling preset's end moves back a day but its start does not, so reach reads "—" with the "preset only" tooltip. |
| 4 | ○ | CONFIRMED | `lib/bq/linkedin.ts:35`, `lib/linkedin/creative.ts:16` | An unnamed creative (a Nov 2025 boosted post) reads "—" on BigQuery, where live shows its id. Pre-existing. |
| 5 | ○ | CONFIRMED | `lib/linkedin/base.ts:40` | Conflicts with #721 in three places; resolution in §1.6. |
| 6 | ○ | CONFIRMED | `lib/bq/backend.ts:24` | `logBqFallback`'s `served: 'live'` (and its default) has no caller left. |
| 7 | ○ | PLAUSIBLE | `lib/bq/freshness.ts:22`, `lib/bq/linkedin.ts:97` | With LinkedIn critical again, a LinkedIn mart that is missing or unreadable raises the page-down alert, where it was quiet before. |
| 8 | ○ | CONFIRMED | `lib/ga4/client.ts:78` | `deriveCompareRange` parses dates as UTC but steps days in local time, so off UTC a step across a DST change lands a day early. Pre-existing. |

## 4. Detail

1. **This Year's arrows.** `getLinkedInKpis` asks for the previous period of the clipped range and drops it with
   `.catch(() => null)` when it fails. The refusal is logged as `bq_fallback`. In December 2026, This Year
   (2026-01-01..12-09) compares with 2025-01-23..2025-12-31, which starts before the floor. Google Ads has the same rule
   (C3: "Last Year and Previous Year comparisons empty on BigQuery"). It ends on Jan 1, 2027, when This Year's prior is
   in 2026. Previous-year comparisons for any 2026 range starting before Jun 30 also have no arrows.
   *Fix:* none in code. Backfilling the connector (finding 2) fixes it, or accept it for three weeks.
2. **The floor.** The marts start on the connector's backfill date. The 77 earlier days are real LinkedIn spend that
   live shows and BigQuery cannot.
   *Fix, decide together:* accept it, or backfill the LinkedIn connector from 2024-08-29 in the data-warehouse, re-run
   dbt, re-probe, and move `LI_HISTORY_FROM_BY_ACCOUNT` back, which is one line.
3. **Rolling presets before the nightly.** This is LinkedIn's twin of C4 finding 10. Before C10 it affected only
   ranges ending yesterday; now the to-date presets meet it too. This Month, This Quarter and This Year keep a fixed
   start, so the window is still a snapshot's for that day only after the nightly lands. Sums are right and the clip
   notice is shown; only reach is a dash, for part of the night.
   *Fix:* follow #739 (C8, Meta), which keeps a rolling preset's length when its end is clipped. `clipTo` is shared,
   so take #739's shape rather than a second one.
   *Resolved (C12, `56f467b4`, `3bc2b9f4`, `39eaa7e5`).* The real gap, from a read-only `bq` probe on 2026-12-10:
   `linkedin-pull-trigger` runs at 05:30 UTC and `dbt-nightly-trigger` at 08:00. Snapshot-only pulls run at 11:30,
   17:30 and 23:30, and the reach mart is rebuilt at 00:45, 12:45 and 18:45. The reach mart holds only the newest
   pull, and a pull's rolling ranges end the day before it. So from 00:00 UTC until the 08:00 build, both daily marts
   and the reach mart's rows end the day before yesterday. A Last N Days preset cut at its end now keeps its N days
   (`lib/bq/linkedin-window.ts`), so it is the stored row: at 02:00 UTC on Dec 10, Last 30 Days is Nov 9–Dec 8, the
   Dec 9 pull's `last_30_days`. A selection wholly after the newest day held is not shifted (Thomas's review): the start moves only while the
   newest day is on or after the range's start, so with the marts stopping Dec 1, Last 7 Days on Dec 18 stays empty
   rather than showing Nov 25–Dec 1. A
   preset cut at its end with no stored row says "waiting on today's snapshot" (`presetCut`), not preset-only.
   Custom ranges keep preset-only. With late marts, a Last N Days preset now keeps its length too, which is a
   behaviour change. The Overview's intersection keeps its shared window. `lib/bq/window.ts` is untouched, so #739
   and #741 merge in either order and can share one helper afterwards. Evidence: the five Last N Days rows of the
   Dec 9 pull in `raw.linkedin_reach_by_range` equal live Supermetrics reach exactly. The `TZ=UTC` shadow compare at
   18:45 UTC gave sums equal on those windows (reach is a dash there, because the mart had moved on to the Dec 10
   pull) and 10 mismatches on the default ranges, all the custom-range dash. Finding 8's two arrows are gone.
   Left open: if the 05:30 pull is late while the marts are on time, an unclipped preset with no row reads
   preset-only until `snapshotStale` flags it at 10:00 UTC. That is the C4 path (§5).
4. **Unnamed creative.** In the mart this boosted post has `creative_dsc_name` NULL and `CREATIVE_ID` set. Live
   returns the id as its name, so its rows group under different keys. The totals are equal.
   *Fix:* `coalesce(creative_dsc_name, cast(CREATIVE_ID as string), '')` in `DIMS.creativeDscName`, or the same in
   the dbt model, after checking which other creatives have no name.
5. **#721.** See §1.6. Nothing to fix. Whichever lands second takes the stated resolution.
6. **`served: 'live'`.** The comment now says no caller serves live. Dropping the option changes `logBqFallback`'s
   signature and its test, which is cleanup for when Supermetrics is removed in January.
7. **Beacon.** This is the intended severity: nothing degrades a failed LinkedIn read now. It matches Meta. It is
   noted because it is louder than before for the same event. Before Paul sets the flag, confirm both marts can be
   read as `dashboard-reader@`.
8. **DST.** `new Date('YYYY-MM-DD')` is UTC midnight, while `setDate` and the local-date `toISO` step in local time.
   West of UTC, a 30-day step across Nov 1 gives a 31-day prior. Production runs on UTC, where it is right. Only local
   runs of the page or of `bq-shadow-compare` see it. This is the same family as the open `toISO` follow-up in
   CLAUDE.md (#282). Run `bq-shadow-compare` with `TZ=UTC`.

## 5. Follow-ups (none applied in this record)

**Decide together (Paul, Thomas), before the flag:**
- Finding 2 (and with it finding 1): accept the 2025-06-30 floor, or backfill LinkedIn from 2024-08-29 first.

**Done on #741 (C12):**
- Finding 3: LinkedIn's rolling presets keep their length (`56f467b4`, `3bc2b9f4`, `39eaa7e5`). Once #739 and #741 are both in,
  move the length-keeping step, `presetCut` and `daysBefore` into `lib/bq/window.ts` as one helper, and give #739
  the disjoint-selection guard.
- C4 path, its own PR: a late 05:30 snapshot pull while the marts are on time reads preset-only, not delayed, until
  10:00 UTC (`lib/bq/reach.ts:40`).

**Cleanup:**
- Finding 4: an unnamed creative falls back to its id.
- Finding 6: remove `served: 'live'` with the Supermetrics code in January.
- Finding 8: run the shadow compare with `TZ=UTC` (or fix `deriveCompareRange` with the `toISO` follow-up).

**Highest value:** none blocks the merge. Finding 2 is the one to settle before `DATA_BACKEND_LINKEDIN=bq`.
