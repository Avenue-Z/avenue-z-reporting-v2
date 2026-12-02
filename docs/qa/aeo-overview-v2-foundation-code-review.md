# Code Review Record — `feat/aeo-overview-v2-foundation` (PR #532)

**Feature under review:** PR #532, `feat(aeo-v2): slice 1 foundation: compare range, sortable deltas, section shell`

**Diff range reviewed:** `3edb02d7..143a57e0`, six commits on `feat/aeo-overview-v2-foundation`, branched from `dev` at `3edb02d7`. No unrelated code.

**Design and plan:** PR #531 (`docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md`, `docs/superpowers/plans/2026-11-25-aeo-overview-v2-slice-1-foundation.md`).

**Reviewers:** Paul wrote this record. Thomas reviewed PR #532 and this record on GitHub on 30 Nov 2026, after it was first committed; his corrections are folded in below (findings 8–14, and the corrected §1, §4 C1, finding 1 and §5).

**This document changes no code.**

| Area | Files |
|---|---|
| v2 helpers and shell | `components/report-sections/peec-ai/v2/` (`compare.ts`, `delta.ts`, `delta-columns.tsx`, `sections.ts`, `overview-body.tsx`, `section-nav.tsx`, `deltas-switch.tsx`) |
| Section wiring | `components/report-sections/peec-ai/index.tsx`, `ctx.ts`, `parts/__fixtures__/peec-ctx.ts`, `sortable-table.tsx` |
| Fetchers | `lib/peec/client.ts`, `lib/profound/client.ts` (one optional parameter each) |
| Pages, picker, export | `app/dashboard/[clientSlug]/reports/page.tsx`, `app/portal/[clientSlug]/reports/page.tsx`, `components/report-sections/ga4/date-picker.tsx`, `components/export-pdf-button.tsx`, `lib/export/request.ts`, `app/export/[clientSlug]/[section]/page.tsx`, `components/export/report-element.tsx` |
| Docs | `components/report-sections/peec-ai/MAINTAINING.md` (staging v2 recipe) |
| Tests | 8 new test files under `v2/`, a new `ga4/date-picker.test.tsx`, and an extended `lib/export/request.test.ts` |

---

## §1 How it works

Slice 1 is plumbing. It ships **no v2 parts**, so no client's data, cache key or numbers change when it merges. As reviewed at `143a57e0` it did change the AEO Overview **date picker** for every client, and No Comparison leaked out of AEO (findings 8 and 9); see §6 for the fix. It adds three things the next slices build on.

**1. A per-client "v2 layout" switch.** The AEO Overview renders from versioned parts, resolved from the `section_templates` row for `peec-ai` plus the client's `report_section_config['peec-ai']`. `V2_PART_SECTIONS` (`v2/sections.ts`) maps a part `id@version` to one of the five numbered sections. It is empty in this slice.

- A client is **on v2** when its resolved part list contains any mapped part (`isV2Layout`).
- `PeecAIReport` now looks the template up *before* fetching, so it knows this before any data call.
- Not on v2 (every client today): the parts, data and cache keys are as before. At `143a57e0` the picker above them was not (finding 9).
- On v2:
  - `ProviderSection` drops the old single header;
  - it groups parts into numbered sections (`groupParts`, `OverviewBody`), each with eyebrow, headline and description;
  - it shows a side menu (`OverviewSectionNav`) and a **Show deltas** switch.

**2. Compare to and Show deltas, from the URL to the numbers.** Where a value comes from:

| Value | Source | Rule |
|---|---|---|
| Comparison | `?compareRange=` | `previous_period` (default, also when missing or unrecognized), `previous_year`, or `none` (`parseAeoCompare`). |
| Deltas hidden | `?deltas=off` | Anything else, or missing, means shown. Always hidden when the comparison is `none` (`parseShowDeltas`). |
| Fetch window | `fetchCompareMode` | `previous_year` fetches the same period last year. `previous_period` and `none` fetch the previous period. For `none` the UI hides every delta. |

- `overviewCompare(isV2, …)` returns the defaults for non-v2 clients, so the URL only changes a v2 client's **numbers**. It does not stop the picker writing the URL: at `143a57e0` every client's AEO Overview picker could write `compareRange=none`, and that value reached other sections (finding 8).
- `getPeecOverview` and `getProfoundOverview` take an optional third argument, `compareMode`. The page passes it **only** for `previous_year`. A v1 call is therefore still `(clientSlug, dateRange)`, and the cache key (`lib/cache.ts`, `JSON.stringify(args)`) is unchanged. There is no cache version bump and no cold cache.
- The GA4 AI-sessions prior window uses the same `fetchMode`, so every prior figure on a v2 page follows one comparison.

**3. A shared way to show change figures.**

- `formatDelta` shows rates in **points** (`+1.2 pts`), counts in **percent** (`+114.6%`) and ranks in **places** (`↑ 2 places`, positive means the client moved up).
- No comparison value shows `–` (hover text "No comparison data"); a new row shows `New`.
- `deltaTone` colors from the same rounded value the text shows: green better, red worse, muted for no change.
- `deltaColumn` turns that into a sortable, right-aligned Δ column in the existing `SortableTable`. Missing and `New` rows sink to the bottom in both sort directions.
- If deltas are hidden while the table is sorted by a Δ column, the table falls back to its default sort.

**Picker and export.**

- **AEO Overview picker.**
  - It shows "vs Previous Period" when the URL has no `compareRange` (display-only `defaultCompare`).
  - It writes `compareRange=none` for No Comparison (`explicitNone`).
  - It changes `compareRange` **only when the user clicks a Compare to option**. A date-only change leaves the param exactly as it was.
  - The AEO subsection pickers and every other section's picker keep today's props.
  - At `143a57e0` these props are passed for **every** client, not just v2 ones (finding 9).
- **Single-page PDF export.**
  - It carries `compareRange` to `PeecAIReport`, which it didn't before.
  - It also carries `deltas=off`, only from the AEO Overview.
  - `parseExportRequest` rejects any `deltas` other than `off`.
- **Bulk export** does not carry `deltas`; bulk PDFs show deltas (finding 14). It **does** carry `compareRange`, including `none` (finding 8).

---

## §2 Verification method

- **Process:** built task by task with a fresh implementer per task. Each task had a spec-and-quality review. Then came a whole-branch review on the most capable model, one fix wave (`47eeae59..143a57e0`), and a scoped re-review of that wave. The whole-branch review found the C1 leak described in §4. It was fixed in the wave and confirmed fixed by the re-review.
- **Unit, executed:**
  - `v2/report-compare.test.tsx` calls the real `PeecAIReport` with mocked fetchers. It asserts the v1 call is exactly `['renaissance','last_30_days']` even with `compareRange=previous_year&deltas=off` in the URL. It asserts a v2 client gets the third argument, and that the GA4 prior window follows.
  - `v2/provider-section.test.tsx` renders `ProviderSection` both ways. v1 has the old header and no shell. v2 has no old header, `#aeo-section-05`, and a switch that is `aria-disabled` when the comparison is `none`. The `data-export-block` count is equal in both.
  - `ga4/date-picker.test.tsx` covers four cases:
    - a date-only Apply leaves `compareRange` absent, with and without `explicitNone`;
    - `previous_year` survives a date-only Apply;
    - No Comparison writes `none` only with `explicitNone`.
  - `lib/export/request.test.ts` accepts `deltas: 'off'` and `compareRange: 'none'`, and rejects `deltas: 'on' | true | 1`.
- **v1 unchanged:** `parity.golden.test.tsx` and every `parts/*.golden.test.tsx` pass with **no snapshot updated** (none appear in the diff).
- **Suite:** `npm test` 467 files / 6030 tests. `tsc --noEmit` clean, `check:rsc` passes, run on `143a57e0`.
- **Lint:** `npm run lint` reports 71 errors on `dev` and on this branch alike. All are pre-existing (e.g. `scripts/probe-*.ts`), and CI does not run lint (`make check` = typecheck, test, check:rsc, build). The changed files lint clean.
- **Probe, executed:** finding 2's rounding was checked with a throwaway `tsx` call: `formatDelta(±1.5 / ±0.5, 'places')`. Output is in §4.
- **Not run locally:** `next build` (runs in CI on #532), and a live staging render. There is no v2 part yet to render.
- **Missed by this method, caught by Thomas:** no probe followed `compareRange=none` past the AEO page (sidebar, bulk export, the paid sections), and no test fails if either fetcher ignores `compareMode`. Thomas ran the real picker, sidebar, `bulkRequest`, `parseExportRequest` and paid sections with only vendor, database and presentational edges faked, and a 37-mutation pass (27 caught). Both results are in findings 8–13.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 8 | ● **Blocker** | CONFIRMED | `components/report-sections/ga4/date-picker.tsx:109`, `components/layout/sidebar.tsx:354-357`, `lib/export/bulk.ts:41` | No Comparison on the AEO Overview writes `compareRange=none`. The staff sidebar carries it to Paid Media and Organic Social, and bulk export applies it to every page, dashboard and **client portal**. Those sections read `compareRange ?? 'previous_period'`, so `none` passes through and their comparisons disappear on the page and in PDFs. Live for every client, v1 included. (Thomas) |
| 9 | ● | CONFIRMED | `app/dashboard/[clientSlug]/reports/page.tsx:279`, `app/portal/[clientSlug]/reports/page.tsx:304` | `defaultCompare` and `explicitNone` are passed for every client's AEO Overview. A v1 client's picker now reads "vs Previous Period", and after No Comparison "vs No Comparison" while its v1 cards still say "vs previous period". (Thomas) |
| 10 | ● | CONFIRMED | `components/report-sections/peec-ai/index.tsx:133` | One overview fetch feeds every part, so on a v2 layout the remaining v1 parts get the selected window (e.g. last year) under fixed "vs previous period" text (`kpi-cards.tsx:28`, `:59`, `:70`, `:79`; `winners-losers-cards.tsx:17`), and they ignore `showDeltas`. Bites on staging while slices 2–6 replace parts. (Thomas) |
| 11 | ● | CONFIRMED | `components/report-sections/peec-ai/v2/report-compare.test.tsx:24` | Intermittent: each case resets modules and re-imports the report (~1 s cold vs a 5 s limit). A timed-out case keeps running and its calls land in the next case's mocks. Failed in Thomas's first `make check`. (Thomas) |
| 12 | ○ | CONFIRMED | `lib/peec/client.ts:403` (and the Profound equivalent) | Test gap: hard-coding `'previous_period'` in either fetcher passes every test; so do eight other mutations (Profound not passed Previous Year, parts not given `compare`/`showDeltas`, nav and switch printing in the PDF, export page not reading `deltas`, export bodies dropping it, dashboard picker losing its props). (Thomas) |
| 13 | ○ | CONFIRMED | `components/report-sections/peec-ai/MAINTAINING.md:56` | `order` lists ids first and keeps the rest in base order (`lib/report-sections/resolve.ts`), so the recipe's `order: ["<new-part-id>"]` puts the new part above Insights. Hiding `domains-row` from the start removes the sources table from staging until slice 4. (Thomas) |
| 14 | ○ | CONFIRMED | `lib/export/bulk.ts` | Bulk export drops `deltas`, so a bulk PDF started from a deltas-off Overview prints deltas. Found while building slice 2. |
| 1 | ● | CONFIRMED | `components/report-sections/ga4/date-picker.tsx:107` | Clicking a Compare to option sets `compareTouched` even when the click lands on the value already in effect. Apply then writes that value explicitly, e.g. `compareRange=previous_period` on the Overview, where it was absent. The AEO tab links carry it (`sidebar.tsx:540`) to Content Impact, which reads a missing param as no comparison, so Content Impact starts comparing. (Corrected by Thomas: the sidebar never carries `compareRange` to GA4, and GA4 is not a bulk-export section.) |
| 2 | ● | CONFIRMED | `components/report-sections/peec-ai/v2/delta.ts:15` | `roundForUnit` rounds .5 toward +∞. Places: +1.5 shows `↑ 2 places`, −1.5 shows `↓ 1 place`. Points too (Thomas): `0.25` shows `+0.3 pts`, `-0.25` shows `-0.2 pts`. Average-rank deltas can be fractional. No part shows rank deltas yet; slice 2 is the first. |
| 3 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/delta.ts:49` | `deltaTone`'s `unit` is optional. A caller that leaves it out colors from the raw value and can show a green `0.0 pts`. The only caller today (`deltaColumn`) passes it. |
| 4 | ○ | CONFIRMED | `lib/peec/client.ts:172` | The `priorPositionByModel` JSDoc still says "IMMEDIATELY-PRECEDING period". It now follows `compareMode`. |
| 5 | ○ | CONFIRMED | `components/report-sections/peec-ai/index.tsx:131` | The comment says the two-argument call is "for previous_period"; it also runs for `none`. |
| 6 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/provider-section.test.tsx:55-76` | The v2 export-block check reads `v1Blocks` set by the previous test, so the tests depend on run order. If run alone it fails loudly (`toBeGreaterThan(0)`), never silently. |
| 7 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/compare.test.ts:31-32` | The Content Impact `'none'` test re-implements the `!== 'previous_period'` check locally, so that half doesn't exercise `content-impact.tsx:292`. The `deriveCompareRange('none') === null` half is real. |

---

## §4 Detail

**8. No Comparison leaks out of AEO (blocker).** Thomas's probe at `143a57e0`, real picker, sidebar, bulk export and paid sections:

| Step | Before #532 | At `143a57e0` |
|---|---|---|
| Pick No Comparison | `compareRange` removed | `compareRange=none` |
| Sidebar links to Paid Media and Organic Social | no `compareRange` | `compareRange=none` |
| Paid Search, Meta, LinkedIn windows requested | current and Oct 1–30 | current only |
| Organic Social compare window | Oct 1–30 | none |

A bulk export started from the AEO Overview then gives every Paid Media page `compareRange=none`, and the export route accepts it. Organic Social is spared only for clients with locked months (`carriesRange`).
- *Fix:* `none` never leaves AEO. The sidebar `carry` and `bulkRequest` drop `compareRange=none` for any non-AEO target and carry every other value as before, with tests both ways. (Giving AEO its own parameter would be sturdier; the guard is what Thomas tried and verified against 279 layout and export tests.) Finding 9's fix also stops v1 clients writing `none` at all.

**9. v1 picker changes.** *Fix:* pass `defaultCompare` and `explicitNone` only when the client's resolved AEO layout is v2, using the same template-and-override check `PeecAIReport` makes (one shared helper).

**10. v1 parts on a v2 layout.** *Fix (decided 30 Nov):* the v1 parts follow `ctx.compare` (same comparison suffix as the v2 parts) and `ctx.showDeltas`. No second previous-period fetch. On a v1 layout the defaults keep their output byte-identical.

**11. Intermittent test.** *Fix:* import once per layout in `beforeAll` with a longer limit, or explicit per-test timeouts, so a slow case can't leak into the next one's mocks.

**12. Test gap.** *Fix:* one test per fetcher, faking only `fetch`, asserting the prior requests use last year's dates for `previous_year` (and the YTD request is unchanged), plus tests for the other mutations where cheap.

**13. Staging recipe.** *Fix:* list every id from the top of the page down to the last one that has to move; hide `domains-row` in slice 4, when the URL table ships.

**14. Bulk export drops `deltas`.** *Fix:* carry `deltas=off` to AEO pages in bulk export.

**C1 (fixed in this PR, for the record).** The whole-branch review caught this before the PR opened.

*The bug.*
- The first version of the AEO picker seeded Compare to from `compareRange ?? 'previous_period'` (Overview) and used `explicitNone` on every AEO page.
- Apply always wrote the param. So changing **only the date** wrote `compareRange=previous_period` on the Overview, or `compareRange=none` on Content Impact, PR Influence and Technical Audit.

*Why it mattered.*
- The dashboard sidebar carries `compareRange` into Paid Media and Organic Social (`components/layout/sidebar.tsx:354-357`). Bulk export copies it into every exported page (`lib/export/bulk.ts:41`).
- Content Impact would have started comparing, and Paid Search, Meta, LinkedIn and Organic Social would have lost their comparison. That would hit every client, on the page and in bulk PDFs.

*The fix* (`143a57e0`):
- `explicitNone` only on the Overview;
- a display-only `defaultCompare`;
- Apply leaves `compareRange` alone unless Compare to was clicked.

This fixed the **date-only** path only. A deliberate No Comparison click still causes the same harm (finding 8, the larger of the two), so C1 was not closed at `143a57e0`. The design doc's 5.1 claim that "no other section's URLs change" was corrected in PR #531 to require that `none` never leaves AEO.

**1. Compare to re-click writes the param.**
- *Mechanism:* `handleApply` checks `compareTouched`, not whether the selection changed.
- *Fix:* write only when `norm(pendingCompare) !== norm(effectiveCompare)`, with `norm = v => v === 'none' ? null : v`. This stops the re-click only. It does not stop finding 8: No Comparison over Previous Period is a real change, so it still writes `none`.
- *Plus a test:* open the picker, click the highlighted Previous Period, Apply; `compareRange` stays absent.

**2. Places rounding.** Probe output from `npx tsx -e` on `143a57e0`:

```
formatDelta(1.5,'places')  → "↑ 2 places"
formatDelta(-1.5,'places') → "↓ 1 place"
formatDelta(0.5,'places')  → "↑ 1 place"
formatDelta(-0.5,'places') → "0 places"
```

*Fix:* `Math.sign(v) * Math.round(Math.abs(v))` for places, plus tests for ±1.5 and ±0.5. It is assigned to slice 2, the first slice that shows rank deltas (Track A plan).

**3. Optional unit.** *Fix:* make `unit` required, or default it per caller. It is low risk while `deltaColumn` is the only caller. Do it when slice 6 (KPI tiles) adds the second caller.

**4–5. Comments.**
- *4:* "previous period, or the same period last year when `compareMode` is `previous_year`".
- *5:* "for previous_period and none".

**6. Order-dependent test.** Count the v1 blocks inside the v2 test with a fresh render, or move both counts into one `describe` with a `beforeAll`.

**7. Tautological half.** Drop the local `walks` lambda. Either import the real condition, if it's extracted, or keep only the `deriveCompareRange` assertions and say so in the test name.

---

## §5 Follow-ups

Fixes are tracked separately. None are applied here.

| Bucket | Items | Note |
|---|---|---|
| **Blocks the ship** | **8** | Highest value. Fixed on #532 in `c5fc4b04` (§6). |
| Correctness | 9, 10, 11, 1, 2 | Fixed on #532 with 8 (§6). |
| Tests and docs | 12, 13, 15, 16 | Fixed on #532 (§6; from round 2, 15 in `8c3993a9`, 16 closed in `84ad957b`). |
| Correctness, later slice | 14 | Fixed in slice 2 (`d58591c1`, branch `feat/aeo-v2-slice2-visibility`). |
| Cleanup | 3, 4, 5, 6, 7 | 4 and 5 fixed on #532 (§6). 3 goes with slice 6; 6 and 7 can ride with any later slice. |

**Blocks the ship:** finding 8. At `143a57e0` export bodies and client pages **do** change when #532 merges: after No Comparison on the AEO Overview, bulk export sends `compareRange=none` for Paid Media pages, the AEO picker label differs for every client, and the staff sidebar opens Paid Media and Organic Social without comparisons. (The earlier conclusion here, "nothing blocks", was wrong; corrected after Thomas's review.)

---

## §6 Resolution on #532

Fix range `143a57e0..d10fa5af` on `feat/aeo-overview-v2-foundation`. `origin/dev` was merged in first (`bb2512ee`, a merge, not a rebase, so the SHAs above still resolve).

| Finding | Commit | Change |
|---|---|---|
| merge | `bb2512ee` | 7 conflicts resolved keeping both sides. `getReportComponent(…, sl, slPreview, slCols, slSort, deltas)`: dev's arguments first, `deltas` last, all three call sites checked by hand. |
| 8 | `c5fc4b04` | `carriedCompareRange(compareRange, target)` (`lib/organic-social/section-range.ts`) drops `none` for any target other than `peec-ai` (all AEO tabs, Content Impact included). Used by the sidebar `carry` and `bulkRequest`; every other value carries as before, and the locked-months rule runs first. The portal sidebar never carried `compareRange`, so the portal leak was bulk export only. |
| 9 | `5ed71641` | `resolveAeoOverviewLayout(client)` (`peec-ai/v2/layout.ts`) is the one layout check, used by `PeecAIReport` and both pages. The pages pass `defaultCompare`/`explicitNone` only on v2. |
| 10 | `39c6ee0b` | v1 KPI cards, Winners/Losers and the brand and domain tables follow `compare` (shared suffix) and `showDeltas`. No second fetch. All snapshots unchanged; `parts/v1-compare.test.tsx` pins the default strings. |
| 11 | `c3458e8d` | One import per layout in `beforeAll`, own client slug per case. 5/5 at `--testTimeout=400` (3 of 6 cases failed there before). |
| 12 | `5065f0ca` | `lib/peec/overview-compare.test.ts` and `lib/profound/overview-compare.test.ts` run the real fetchers with only `fetch` faked. Plus tests for the other listed mutations; each fails on its planted mutation. |
| 13, 2, 4, 5 | `6a900263` | Recipe lists every id down to the last that moves, `domains-row` hidden in slice 4. Rounding half away from zero for places and points. Comments fixed. |
| 1 | `d10fa5af` | Apply writes `compareRange` only when the normalised choice changes (`compareTouched` removed). |

**Verification at `d10fa5af`:** `make check` exits 0 (typecheck, 496 files / 6,431 tests, check:rsc, `next build`); a second full vitest run passed 6,431 of 6,431.

**Round 2 (Thomas, 1 Dec 2026, at `d10fa5af`).** All round 1 findings confirmed fixed. He planted 42 bugs: 40 failed a test, and these two passed the full suite (6,431 of 6,431):

| # | Sev | Status | Location | Finding | Fix |
|---|---|---|---|---|---|
| 15 | ○ | CONFIRMED | `components/report-sections/peec-ai/v2/layout.ts:14` | Nothing fails if `resolveAeoOverviewLayout` ignores the client's `reportSectionConfig['peec-ai']`, the only way the staging recipe turns v2 on. | `8c3993a9`: `v2/layout.test.ts`, override pins a mapped part → v2; none or unmapped → v1. |
| 16 | ○ | CONFIRMED | `components/report-sections/profound-ai/brand-rankings-table.tsx:23` | Nothing fails if the Profound brand table ignores `showDeltas` (the Peec brand and Profound domain tables are covered). | `8c3993a9`: case in `parts/v1-compare.test.tsx`, no change figures with `showDeltas={false}`. Only partly closed there: it checked visibility and share of voice but not position (Thomas, round 3: position alone ignoring the switch passed 6,434 of 6,434). Closed in `84ad957b`: the case also asserts the position changes (`-0.6`, `+0.4`) on and off, and fails with that bug planted. |

At `8c3993a9`, both new tests fail with the bug named in finding 15 or 16 planted and pass without it; the finding 16 test did not yet catch the position bug (see its row). `84ad957b` only edits assertions in that existing case, so the full suite is 497 files / 6,434 tests at both commits.

Noted, no action: after a v2 user picks No Comparison, opens Paid Media from the sidebar and comes back, the AEO page is on its default comparison again (the guard drops `none` on the way out). Merging (rechecked 2 Dec 2026, #532 at `6be93ac8`): `dev` is merged into the branch, and a dry merge with current `dev` (`08a66970`) is clean. A dry merge with PR #534 (`1d4701ce`) conflicts in four files: both report pages, the export page and `report-element.tsx`. When round 2 was written, the commentary `index.test.tsx` conflicted too, but it no longer does now that #534 has merged `dev`. Whichever of #532 and #534 lands second needs a hand merge and a fresh run.

**Still open, not blocking:** finding 14 is fixed in slice 2, not here. Thomas's sturdier option for 8 (AEO's own parameter) is not taken. The disabled AI synopsis prompt still says "vs prior period" (switched off today).
