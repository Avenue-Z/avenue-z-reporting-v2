# Code Review Record — `fix/profound-rankings-order-by` (PR #624)

**Feature under review:** PR #624, `fix(profound): rank brands by visibility so the client is in its own rankings`

**Diff range reviewed:** `be5b856d..628959be`, one commit on `fix/profound-rankings-order-by`. The branch is cut from #606's head (`be5b856d`) because both change the same request lines, so it lands after #606. Until #606 merges, the PR's diff against `dev` also shows #606's commits; this record reviews only `be5b856d..628959be`. No unrelated code.

**Origin:** finding 2 of the #606 record (PR #607). Thomas, round 2 on #606 (3 Dec 2026): after #606 the rankings table shows believable numbers for the wrong brands, and the synopsis prompt is built from it; "I would take the `order_by` follow-up very soon."

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| Overview fetcher | `lib/profound/client.ts` (the two brand-rankings requests, the cache version) |
| Tests | `lib/profound/overview-named-columns.test.ts` (one new case) |

---

## §1 How it works

`getProfoundOverview` (the v1 Profound Overview, and slice 6's Profound KPI tiles) builds its brand rankings from two `/v1/reports/visibility` requests, one per window, with metrics `visibility_score, share_of_voice, average_position` by `asset_name` and `pagination: { limit: 2000 }`.

- **Before:** no `order_by`. Profound then sorts by `average_position` descending (its `info.query` says so), so the 2,000-row page held the worst-positioned of about 4,427 mentioned brands. The client was not in its own rankings ("Brand not identified"), and the table, the competitor averages and the synopsis prompt were drawn from tail brands.
- **After:** both requests send `order_by: { visibility_score: 'desc' }`, so the page is the 2,000 most visible brands, the client included. Nothing else in the request changes, and every other request is unchanged.
- **Where each number comes from:** unchanged from #606. `visibility` = `visibility_score × 100`, `sov` = `share_of_voice × 100`, `position` = `average_position`, read by name; deltas against the same brand's row in the comparison window (also ordered by visibility). Rank = position in the current list sorted by visibility.
- **Cache:** version `v6` → `v7`, so a v6 entry (the tail brands) is never served.

---

## §2 Verification method

- **Unit, executed:** the new case runs the real `getProfoundOverview` with only `fetch` faked and asserts that both `asset_name` requests (current and prior window) send `order_by: { visibility_score: 'desc' }` and that no other request sends any `order_by`. `lib/profound` 45 tests passed, `tsc` clean, at `628959be`.
- **Live, read-only, executed** (avenue-z, last 30 days, report POSTs only, nothing written):
  - before (probe on #606, 2 Dec): without `order_by`, Avenue Z is not among the 2,000 rows; with `order_by: { visibility_score: 'desc' }` it is the 6th row, and `info.query.order_by` echoes the order;
  - after (`getProfoundOverview` on this branch): 2,000 rankings, Avenue Z identified at rank 6, visibility 19.13%, share of voice 2.18%, position 4.89, change +1.72 pts. Top 5: iPullRank 42.0%, First Page Sage 31.8%, Siege Media 31.6%, OMNISCIENT 23.8%, NoGood 23.7%.
- **`make check`** in a real checkout: exits 0 at `4a8bfefd` (this branch with #606 and `dev` at `49e135b8` merged in): typecheck, 563 files / 7,319 tests, `check:rsc`, `next build`.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED | `lib/profound/client.ts` (rankings), live | The rankings are the top 2,000 of **every** brand Profound saw mentioned, not the category's tracked brands (Avenue Z tracks 4: Avenue Z, First Page Sage, iPullRank, OMNISCIENT). So a rank reads "#6 of 2000" (spec 6: rank "among tracked brands", e.g. "#9 of 29" on Peec), and `competitorAverages` is averaged over 1,999 brands: visibility 0.4% live, against the tracked competitors' 23.8% to 42.0%. This is visible on slice 6's Profound rank tile and on the v1 Overview's competitor averages. |
| 2 | ● | CONFIRMED | `lib/profound/client.ts:474` (prior window) | The prior window is also the top 2,000 by visibility, so a brand in today's top 2,000 that was below it before has no prior row. `buildBrandRankings` then uses the current value as the prior, so its changes read 0: a measured-looking flat result for an unknown change. **Re-ranked ○ → ● and fixed in round 3 (§6)**; this row first called the 0 "the honest reading", which Thomas rightly rejected. |
| 3 | ○ | CONFIRMED | `lib/profound/client.ts` (trend requests) | The weekly and YTD trend requests keep their 2,000-row cap and default order (#607, finding 3), so a trend line can still start late. Out of scope here. |

---

## §4 Detail

**1. All mentioned brands, not tracked brands.**
- *Mechanism:* the request has no asset filter, and Profound's visibility report covers every brand mentioned in the category's answers.
- *Fix:* scope the rankings to the category's tracked assets (`GET /v1/org/categories/{id}/assets`; slice 2 (#587) adds `lib/profound/assets.ts` for this). Either filter the request to those names or filter the 2,000 rows, and compute rank and competitor averages over them. **Decide with Paul**: it changes the v1 Overview's table and averages for every Profound client, and slice 6's Profound rank tile. Until then this PR still fixes the worst of it (the client is in its rankings, with its true numbers).

**2. Prior window ordering.** Fixed on the branch in round 3: see §6.

**3. Trend cap.** Track with #607 finding 3.

---

## §5 Follow-ups

Fixes are tracked separately. None are applied here.

| Bucket | Items | Note |
|---|---|---|
| Blocks the ship | none | This PR is itself the fix for #607 finding 2; it lands after #606. |
| Decide together (Paul) | 1 | Highest value: tracked-brand scoping decides what "rank" and "competitor average" mean on Profound. |
| Track elsewhere | 3 | With #607 finding 3. |
| Fixed in round 3 | 2 | §6: on the branch, not a follow-up. |

---

## §6 Round 3 (Thomas, 3 Dec 2026): a capped prior window is not a flat result

**Finding** (`lib/profound/client.ts:474`, finding 2 above, now ●): each window is its own top 2,000 by visibility, so a brand can be in the current page and below the cap in the prior one. `buildBrandRankings` then used the current value as the prior, so all three of its changes read 0, which looks measured. Every v1 surface that shows one passed that 0 on.

**Fix** (on the feature branch, `4a8bfefd..27b245fa`: `29a370cb`, `04f77514`, then `origin/dev` at `9c5f2d2b` merged in, so the PR's diff no longer carries #606):
- `BrandRanking.hasPrior` is `false` exactly when the prior window has no row for the brand (the same field and rule as slice 2, #587, so the two merge cleanly). An older cache entry without it reads as "has a prior", the previous behavior. v7 has never been on dev, so there is no cache bump.
- Every place that shows one of those changes shows `–` with "No comparison data" instead:
  - the Profound brand rankings table (all three columns);
  - the AEO Overview v1 Visibility card;
  - the Profound report's Visibility, Share of Voice and Position cards.

  The synopsis prompt gives the change as `n/a`, not `+0.0pp`. Winners and losers already skipped a brand with no prior row.
- Not here: slice 6's Profound tiles (#583) also read `visibilityDelta`. They switch to the dash once #587 is in dev, which is already tracked on #583.

**Verification, executed:**
- The new data case (prior answer without the client's row) failed before the fix and passes after. A brand present in both windows stays `hasPrior: true` with its measured change.
- The four render and prompt cases for a missing prior failed with those four files restored from before the fix, and pass with it. Their measured-change and Show-deltas-off controls pass both ways.
- `make check` in a real checkout exits 0 at `27b245fa`: typecheck, 571 files / 7,470 tests, `check:rsc`, `next build`.
