# Meta rolling presets keep their length (PR #739): Code Review Record

**Scope.** PR #739 (`fix(meta-bq): a rolling preset keeps its length, so reach is served before the nightly
lands`), branch `fix/meta-rolling-reach` into `dev`. The diff under review is exactly `4f05c2c1..8e34f03c`
(`git diff 4f05c2c1 8e34f03c`), where `4f05c2c1` is the merge-base on `dev`, and has no unrelated code. Two commits:
- `10017145`, the fix as first reviewed;
- `8e34f03c`, Thomas's review on 2026-12-10: a rolling selection the marts end before stays empty (finding 7).

The files changed:
- `lib/bq/meta-window.ts`
- `lib/bq/window.ts` (one export)
- `lib/meta/kpis.ts`
- `components/report-sections/meta-ads/index.tsx`
- their tests: `lib/bq/meta-window.test.ts`, `lib/meta/kpis.reach.test.ts`,
  `components/report-sections/meta-ads/index.bq.test.tsx` and `lib/paid-media/overview-window.test.ts`.

It fixes finding 10 of `docs/qa/2026-11-24-reach-by-range-code-review.md`, the one item on that record's "Before the
Meta flag" list. Tracker C8. Off by default: nothing changes until `DATA_BACKEND_META=bq` is set and the slug is in
`BQ_CLIENTS`.

**This document changes no code.** Follow-ups are in §5.

---

## 1. How it works

### 1.1 What was wrong

Reach counts distinct people, so it is never summed from days. The Meta connector pulls Meta's own reach every day
for the 14 presets, and the page serves reach only when a stored row has exactly the window's dates
(`lib/bq/reach.ts`, the lookup at `:81-94`).

`metaWindow` cuts the page's range to what the daily marts hold. Every night, from 00:00 UTC until the 08:00 dbt
build, the marts end the day before yesterday. A Last N Days range ends yesterday, so its end was moved back a day
and its start was not. At 02:00 UTC on Dec 8 (Thomas's run), Last 30 Days became Nov 8 to Dec 6, 29 days.

The stored row from the Dec 7 pull is Nov 7 to Dec 6, so the lookup found nothing and returned `preset-only`. All
five rolling presets read "—" for eight hours a day, and Last 30 Days is the page default. The tooltip, "shown for
the preset date ranges only", blamed the reader's choice of dates.

### 1.2 What the warehouse stores (read-only, `bq`, 2026-12-10)

- **The table.** It is `marts.mart_fbads_reach_by_range` (plus the per-ad `mart_fbads_ad_reach_by_range`). There is
  no `mart_meta_reach_by_range`.
- **Latest pull only.** The mart keeps only the latest pull per range key. On 2026-12-10 every row was
  `pulled_on = 2026-12-10`, including the 14 new `__prior` rows from the reach-prior-period work.
- **Pull time.** `raw.meta_reach_by_range` shows one account-level pull a day at about 05:25 UTC on every day from
  Nov 25 to Dec 9 (`meta-pull-trigger`, Cloud Scheduler `15 5 * * *` UTC). Dec 10 was re-pulled at 16:35.
  `meta-pull-refresh` (11:00 UTC Mon–Sat) and `meta-pull-deep` (11:00 Sun) do not write new `pulled_on` days.
- **When it reaches the mart.** dbt runs at 00:45, 08:00, 12:45, 15:00 (Mon–Sat refresh and Sunday deep) and
  18:45 UTC. The 05:25 pull reaches the mart at 08:00, which is the 10:00 UTC grace clock in `snapshotStale` and
  `isLate`.
- **Rolling rows.** Every pull stores Last N Days as N days ending the day before the pull: the Dec 7 pull's
  `last_30_days` is Nov 7 to Dec 6 and its `last_7_days` Nov 30 to Dec 6, on every day checked.
- **The daily marts.** `mart_fbads_creative_performance` held account 1480350426850960 through Dec 9 at 17:20 UTC
  Dec 10, the day before the pull, as expected.

So between 00:00 UTC and the 08:00 build, the newest day the daily marts hold is the newest day the stored rolling
rows end on. A rolling window that keeps its length while ending on that day is exactly yesterday's stored row.

### 1.3 The rule now

| Window on screen | Reach and Frequency | Page notice |
|---|---|---|
| A preset the marts hold whole | the stored row, as before | none |
| **A rolling preset cut at its end** (00:00 to 08:00 UTC every night) | the stored row: the window keeps its N days, so it is that row exactly | the existing "Showing data through …" line |
| **A preset cut at its end that still has no stored row** (Last Month on the 1st, Last Quarter on a quarter's 1st, Last Year on Jan 1, before 08:00 UTC; or a day the snapshot and the daily marts are out of step) | "—", tooltip "waiting on today's snapshot" | "Data delayed — Meta reach and frequency are waiting on today's snapshot…" |
| A custom range, cut or not | "—", "shown for the preset date ranges only", as before | none |
| Stale snapshot, failed read | as before | as before |

- **The window** (`lib/bq/meta-window.ts:44-47`). For `last_N_days` with the end moved, and only while the marts reach
  the selection (`through` on or after its first day), the start becomes `through` minus N−1 days (`daysBefore`, now
  exported from `lib/bq/window.ts`). The result is handed to `clipTo` as the start, so the history floor still clamps
  it and still reports `from`. Only the end's clip makes a notice. The page's sums, the reach lookup, the creative
  table, the geo section and the prior period all use this one `custom:` window, so every number on the page covers
  the same days.
- **The prior period** is derived from what is shown (`clipTo`'s comment), so a kept-length 30-day window gets a
  30-day prior. That is the stored `last_30_days__prior` row (`prior_window` in the connector), so the arrow can be
  served overnight too.
- **`presetCut`** (`:55-57`) is true when the page range is a preset (no `,` or `:`), the notice is `clipped` at its
  end, the floor did not move, and something is left to show. The Meta page passes it to `getMetaKpis`
  (`components/report-sections/meta-ads/index.tsx:46`). `transformMetaKpis` then turns a `preset-only` state into
  `delayed` (`lib/meta/kpis.ts:28-30`), so the tile gets the delayed tooltip and `reachNotice` the page notice. The
  tooltip and notice wording is unchanged, as decided on 2026-11-24.
- **What did not change.** The reach lookup itself (`lib/bq/reach.ts`) and Google Ads (it shares `clipTo`, not the
  shift). The Overview is unchanged too: `overviewWindow` starts from the page's start and only moves it later
  (`lib/paid-media/overview-window.ts:23-30`), so Meta's earlier start never widens it. The Overview does not show
  reach.

### 1.4 A behaviour change worth knowing

When the daily marts are late but still reach the selection, a rolling preset shows N days ending on the newest day
held. Before, it showed fewer days. When the marts end before the selection starts, nothing moves: the page shows "so
this range has no data yet" and reads nothing, as before #739 (finding 7). Example: data through Nov 13 on Nov 17 now
gives Oct 15 to Nov 13 instead of Oct 18 to Nov 13, under the same "Data delayed — showing through Nov 13" notice. Two
existing expectations moved with this rule (`lib/bq/meta-window.test.ts`,
`components/report-sections/meta-ads/index.bq.test.tsx`). The choice was between that and special-casing a one-day
gap. One rule ("Last N Days is N days ending on the newest day held") is simpler to explain to a client.

---

## 2. Verification method

- **Reproduced first.** The test was written before the fix: `lib/meta/kpis.reach.test.ts`, "a rolling preset
  before the nightly lands (finding 10)". It sets `TZ=UTC` (checked through `Intl`, as `lib/organic-social/frozen.test.ts`
  does), 02:00 UTC Dec 8, and a fake of the marts with the Dec 7 pull's real dates. Only BigQuery's query call and
  Supermetrics are doubles. Before the fix all five rolling presets failed: `custom:2026-11-08,2026-12-06` against
  the stored `2026-11-07`, the window Thomas saw, and likewise for 7, 14, 60 and 90 days. After the fix each is served,
  and the test asserts the sums query and the reach lookup were asked for the same dates.
- **Mutations.** Each change was undone in turn and the suite rerun:
  - restoring `10017145`'s window (no overlap check) fails the disjoint test and the Overview test (finding 7);
  - dropping the `preset-only` → `delayed` conversion fails the Last Month test;
  - dropping `!notice.empty` fails the `presetCut` table;
  - dropping the page's `presetCut` argument fails the new page test.
- **Checks.** `npm run typecheck`, `npm test` and `npm run build` pass at both commits, and eslint passes on the
  touched files (counts in the PR). `check:rsc` skips paths under `/.claude/`, so it scans nothing in a worktree; CI runs it.
  The PR's CI result is on #739.
- **Real data.** `bq-shadow-compare` (below) ran against live Supermetrics and production BigQuery. It calls the
  fetchers with the raw preset and never goes through `metaWindow`, so it checks the read path this fix feeds, not the
  window itself. A real-BigQuery run of the window at a faked 02:00 is not possible locally: the service account's
  token is signed with the real clock. The chain test uses the warehouse's real dates instead (§1.2).

### 2.1 `bq-shadow-compare renaissance meta`, 2026-12-10 (17:31 UTC, rerun at 18:52 UTC on `8e34f03c`)

`TZ=UTC CACHE_DISABLE=1 npx tsx --env-file=.env.local scripts/bq-shadow-compare.ts renaissance meta`: 5,730
compared, **113 MISMATCH, 19 TIE, 0 ORDER, 0 NOT RUN**, the same at both commits. Every line, by group (the repo
is public, so the figures themselves stay in the private notes):

| Range | Lines | What differs | Why |
|---|---|---|---|
| `2026-04-01,2026-06-30` (custom) | 5 KPI | reach and frequency "—" with the preset-only tooltip; live has a value | expected: no stored row for a custom range |
| `2026-02-27,2026-04-30` (custom) | 5 KPI | the same; live reports 0 | expected, as above |
| `2026-04-01,2026-06-30` | 98 creative | campaign, ad set and ad reach and frequency `null` | expected: per-ad reach is served for presets only |
| `2026-04-01,2026-06-30` | 4 creative MISMATCH, 3 TIE | impressions 1–2 apart (one campaign and its ad set +2, two ads +1), spend 1 cent apart | expected: Q2 creative impressions differ by 1–2 |
| `last_90_days` | 1 | `geo.prevTotalRegions` 15 live, 14 BigQuery | the prior period (Jun 13 to Sep 10) has an `Unknown` region with one cent of spend live and no row in the warehouse. Confirmed by running that window alone: `geo.rows{region=Unknown}` present live, absent on BigQuery, and nothing else differs. The same one-cent `Unknown` row shows in Q2 |
| all | 16 TIE | geo spend within 3 cents | rounding |

**The reach arrow.** None is missing in UTC. Run in the host's EST zone, the same script also reports Last 30 Days'
reach and frequency `delta` as missing on BigQuery (115 MISMATCH). There `deriveCompareRange('last_30_days',
'previous_period')` gives Oct 10 to Nov 9, which is 31 days. It is the open `toISO` follow-up in `CLAUDE.md`: local
midnight across the Nov 1 DST change. That window is not a stored `__prior` row. In UTC it is Oct 11 to Nov 9, the
stored row, and the arrow is served. Vercel runs in UTC. So "no reach arrow" on the expected list now applies only to
custom ranges and ranges whose prior period is not stored.

---

## 3. Findings

Sev: **●** correctness, **○** cleanup/convention. Status: CONFIRMED (proven in-tree) / PLAUSIBLE (code assumption
confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED | `lib/bq/meta-window.ts:44-47` | Resolved by this PR: the five rolling presets are served from 00:00 UTC to the 08:00 build, with the sums and reach on the same days |
| 2 | ● | CONFIRMED | `lib/bq/meta-window.ts:55-57`, `lib/meta/kpis.ts:28-30` | Resolved by this PR: a preset cut at its end with no stored row now says "waiting on today's snapshot" instead of blaming the date choice |
| 3 | ○ | PLAUSIBLE | `lib/bq/reach.ts:37-41` | Snapshot late, daily marts on time, between 08:00 and 10:00 UTC: the window is not cut, so the tile still says preset-only until `snapshotStale`'s 10:00 clock turns it into delayed |
| 4 | ○ | CONFIRMED | `lib/bq/meta-window.ts:56` | A URL-only preset the connector never stores (say `last_45_days`) cut overnight says "waiting" until 08:00, then preset-only |
| 5 | ○ | CONFIRMED | `scripts/bq-shadow-compare.ts:131` | The shadow compare never goes through `metaWindow` (or `googleAdsWindow`), so a window rule is invisible to it |
| 6 | ○ | CONFIRMED | `lib/date-range.ts:7-9` | Run on a machine east or west of UTC, the shadow compare reports a missing Last 30 reach arrow that Vercel does not have (the open `toISO` follow-up) |
| 7 | ● | CONFIRMED | `lib/bq/meta-window.ts:44-46` | Thomas, #739 review: at `10017145` a rolling selection the marts end before was moved back onto days wholly outside it. With the clock at Dec 18 UTC and both marts through Dec 1, Last 7 Days (Dec 11 to 17) served Nov 25 to Dec 1 with `empty: false`. The base returned `null`, `empty: true`. On the Overview the same window shared no day with the page and blanked every channel. **Fixed in `8e34f03c`** |

---

## 4. Detail

1. **Rolling presets.** See §1.1 to §1.3. The rule depends on the connector storing Last N Days as N days ending the
   day before the pull, and on the daily marts ending on that same day until 08:00. Both were read from the
   warehouse (§1.2). If the connector's rolling definition ever changes, the chain test's dates are the place to
   update.
2. **The page says so.** The wording is the agreed "waiting on today's snapshot". In the out-of-step case (daily
   marts late, snapshot on time) it is the marts that are waiting, not the snapshot. The page's other notice ("Data
   delayed — showing through …") says so, and the reach line is still true in effect: both clear together once
   the day's data lands.
3. **08:00 to 10:00 on a missed snapshot.** The window is not cut, so `presetCut` is false and the tile keeps the
   preset-only tooltip for up to two hours on a day the snapshot pull failed. After 10:00 it is "delayed", as
   before. *Fix:* treat any preset (not only a cut one) with no row as delayed. That needs the list of presets
   the connector stores, which finding 3 of the C4 record declined to mirror in TypeScript. Low value; cleanup.
4. **URL-only presets.** The picker offers only stored presets. *Fix:* none, unless a non-stored preset is ever
   added to the picker.
5. **The shadow compare and windows.** *Fix:* an optional `SHADOW_WINDOWED=1` that passes each range through
   `metaWindow` and `googleAdsWindow` first. Cleanup; it only matters while the windows can differ from the preset,
   which is from 00:00 to 08:00 UTC.
6. **The local time zone.** Run `bq-shadow-compare` with `TZ=UTC`. The real fix is the `toISO` follow-up already in
   `CLAUDE.md`.
7. **A selection the marts do not reach** (Thomas, #739). `10017145` shifted the start whenever the end moved, so
   a selection lying wholly after the marts' newest day became N days ending on that day: spend and impressions from
   before the selection, shown under its label, with no "no data yet" notice. It takes a load outage longer than the
   preset (7 days and more for Last 7 Days). On the Overview that window shared no day with the page, so every channel
   blanked. *Fix (`8e34f03c`):* shift only while `through` is on or after the selection's first day
   (`lib/bq/meta-window.ts:44-46`); otherwise `clipTo` leaves it empty, as before #739, and the Overview leaves Meta
   out. Pinned by `lib/bq/meta-window.test.ts` "a rolling preset the marts end before is empty, never moved back onto
   days outside it" and "on the Overview that empty Meta window is left out, so Paid Search and LinkedIn keep the
   whole selection", by `components/report-sections/meta-ads/index.bq.test.tsx` "a rolling preset the marts end before
   (Thomas, #739): no data yet, and nothing outside the selection is read", and on the boundary by "a rolling preset
   the marts reach only on its first day still keeps its N days". All but the boundary test fail at `10017145`. The
   overnight tests are unchanged and still pass.

---

## 5. Follow-ups (none applied in this PR)

**Blocks the Meta flag:** finding 7. Until #739 includes `8e34f03c`, a rolling selection the marts end before serves
days outside it. It is fixed and pinned in `8e34f03c` (§4, item 7), so the gate clears when #739 merges with that commit.
Finding 10 of the C4 record was the only other item on its "Before the Meta flag" list.

**Cleanup:**
- Finding 3: a missed snapshot between 08:00 and 10:00 UTC reads preset-only.
- Finding 5: a windowed mode for `bq-shadow-compare`.
- Finding 6: run `bq-shadow-compare` under `TZ=UTC` (or fix `toISO`), so the run matches Vercel.

**Decide together:** §1.4. When the marts are late, rolling presets keep N days rather than showing fewer.
