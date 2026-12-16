# Code Review Record: `fix/aeo-v2-kpi-followups` (PR #656)

**Feature under review:** PR #656, `fix(aeo-v2): KPI follow-ups from the #642 review (#651-#654)`.

**Diff range reviewed:** `80dbdcd4..9e4a6083`, three commits on `fix/aeo-v2-kpi-followups`, branched from `dev` at `80dbdcd4` (the #642 merge), with no unrelated code:

- `a7cd07ca`: the four fixes;
- `09d053bf`: review round 1 (below);
- `9e4a6083`: review round 2, the rank tile's wait chosen from the layout (below).

**Origin:** Thomas's four non-blocking follow-ups from his review of #642, the AEO Overview v2 integration:

| Issue | Follow-up |
|---|---|
| #651 | Rank tile ties |
| #652 | The report blocks on section 02's fetch |
| #653 | Exact vs substring client matching |
| #654 | Profound fallback spelling |

Paul approved one PR closing all four.

**Reviewers:** Paul and Thomas, on PR #656. Paul's review of `a7cd07ca` (round 1, 4 Dec) found:

- four important issues: the export printing the rank placeholder; ties broken by name; an empty client slot; and the 60 s deadline outlasting the export;
- three small ones: the Profound trend lines, case in the tie order, and a non-transitive epsilon;
- one item to file: the Profound deadline.

`09d053bf` fixes the first seven and files the last as #658. Findings 1, 7, 8, 9 and 10 below are updated to match, and finding 13 is new.

Thomas's reviews of `09d053bf` (4 and 7 Dec) found one problem with round 1: the rank tile's 30 s limit cannot get a PDF out in the full v2 layout, because section 02 and section 04 await the same pull and the export waits for every part. With a 35 s pull it dropped the rank (or all of section 01 for a rank-only client) from a PDF that did come out. `9e4a6083` applies his tested fix: the wait is chosen from the layout. Findings 7 and 10 describe the new rule. His non-blocking items are filed as #668, #669 and #670.

**This document changes no code.**

| Area | Files |
|---|---|
| Ranking rule | `lib/aeo/v2/rank.ts` (new: `rankValue`, `byVisibility`, `competitionRank`, `rankBrands`), `lib/peec/visibility-v2.ts`, `lib/profound/visibility-v2.ts`, `components/report-sections/peec-ai/v2/kpi-values.ts` |
| Client-name rule | `lib/aeo/client-match.ts` (new), `lib/aeo/v2/you.ts`, `lib/peec/client.ts` (`getPeecOverview`), `lib/profound/client.ts` (`markClient`, the trend lines) |
| Streaming | `components/report-sections/peec-ai/index.tsx` (`RANK_TILE_WAIT_MS`, `rankTileWaitMs`, `SettledProviderSection`), `ctx.ts`, `parts/kpi-cards.v2.tsx` (`RankKpiTile`, `SettledClientStrip`, `kpiStripWaitsOnRank`) |
| Deadline | `lib/peec/visibility-v2.ts` (`PeecDeadlineError`, `PEEC_V2_DEADLINE_MS`, `untilAborted`), `lib/peec/client.ts` (`signal` on `peecPost`, `peecGet`, `fetchAllRows`) |
| Profound filters | `lib/profound/client.ts` (`modelReport`, `promptReport`) |
| Cache versions | Peec overview v13, visibility v2 v6, models v5, topics v5; Profound overview v11, visibility v4, models v3, topics v5 |
| Tests | 5 new files: `client-match.test.ts`, `overview-client-match.test.ts`, `rank-tile-table-parity.test.tsx`, `lib/aeo/v2/rank.test.ts`, plus the deadline cases in `visibility-v2.test.ts`. 5 modified: `you.test.ts`, `kpi-values.test.ts`, `kpi-cards-v2.test.tsx`, `report-compare.test.tsx`, `overview-named-columns.test.ts`. `vitest.config.ts` gains 2 include entries. |

---

## §1 How it works

### Where the rank comes from (#651)

The AI visibility rank tile and section 02's table now read one number. Both v2 builders (`buildPeecBrandRows`, Profound's `buildProfoundBrandRows`) rank the selected window's tracked brands with `rankBrands` (`lib/aeo/v2/rank.ts`). It uses **competition ranking** ("1, 1, 3"):

- a brand's rank is one more than the number of brands with strictly higher AI visibility;
- visibility is rounded to 1e-6 points before comparing (`rankValue`), so two brands level in a period are an exact tie, and the tie is transitive;
- tied brands share a rank, so neither the client's name nor the order a provider returned its rows can decide one;
- tied rows are listed by name (case and spacing ignored, `localeCompare('en')`, then the raw name). That decides only which tied row is drawn first.

The table prints that `rank`. The tile prints the client row's `rank` (`trackedRank`, `kpi-values.ts:49`), so the two cannot differ.

**The change in places.** The tile compares that rank with the client's competition rank in the comparison window (`competitionRank`), computed over:

- every tracked brand's measured prior visibility;
- Peec's `priorOnly` brands: brands with a row in the comparison window but none in the selected one.

A brand with no prior row is left out of the prior ranking. That way a brand that is new this window does not push the client down retroactively.

A steady tie therefore never reads as a move (the #583 round 2 rule).

**Before this PR**, the tile already counted brands strictly above the client, but the table numbered rows by position. So in Thomas's case (one brand at 30%, two at 0%, the client one of the two), the tile said #2 and the table could say #3.

**Why not name order.** `a7cd07ca` first made both follow a name-ordered position. Paul's round 1 showed that this lets the client's name decide its rank: the same data read "#1 of 2" for "Acme" and "#2 of 2" for "You". It also undid the #583 rule, since a tie broken by name reads as a move. Competition ranking keeps one number in both places without either problem.

### How the client is identified (#653)

Every Peec and Profound tile, the Peec and Profound overviews, and the v2 sections use one rule, `matchClientName` (`lib/aeo/client-match.ts`):

1. The brand spelled exactly as configured (`peec_your_brand` or the Profound equivalent) is the client.
2. If none is, the one brand whose name matches ignoring case and runs of spaces (NFC, trimmed) is the client.
3. Otherwise there is no client.

It is never a substring match. Before this PR, the Peec overview treated every brand whose name contained the configured name as the client, at eight sites:

- the KPI figures;
- the per-model breakdown;
- competitor averages;
- the trend lines.

So a tracked brand "<client> Benefits" was counted as the client.

With no configured name, the v2 sections still use the provider's own-brand flag (`resolveYou`). The overview has no such fallback and shows no client.

### When the report renders (#652)

`PeecAIReport` used to await each provider's tracked-brand fetch (`getVisibilityV2`, the same request section 02 makes) before returning. That held the whole report on section 02's pull. It now starts the fetch and passes the pending promise in `kpi.tracked`:

- `kpi-cards.v2.tsx` puts the rank tile behind its own `<Suspense>` with a placeholder tile (`data-kpi-pending="visibility-rank"`).
- For staff, every other tile and every other section renders at once. For clients the KPI grid waits for the rank (below); the other sections still render at once.
- When the fetch lands, the tile is computed by the same `computeKpiTile` as before.
- A failed fetch is logged (`[aeo-kpis] <provider> tracked brands failed slug=… range=… error=<name>`) and settles to `{ status: 'error' }`. The tile then reads "Tracked brands unavailable": staff see it dimmed, a client sees nothing.
- Under a model filter nothing is fetched, and the tile is blank at once.
- **Staff only:** the rank tile alone waits behind its own `<Suspense>`, as described above.
- **Clients** never see a tile that is not ok, so a client's grid is laid out only once the rank is in (`SettledClientStrip`): a failed rank never leaves an empty column. When the rank is a client's only tile, whether section 01 shows at all depends on it, so that provider's section waits for it (`kpiStripWaitsOnRank`, `SettledProviderSection`). Either way the rest of the page streams.
- **How long the tile waits (`rankTileWaitMs`, round 2).** The PDF export waits for every part (`lib/export/render-pdf.ts`), and section 02's brand table and trend chart (`brand-rankings@2`, `visibility-chart@2`) and section 04's topic matrix await the same `getVisibilityV2` pull as the tile. So the wait is chosen from the resolved layout:
  - **One of those parts is in the layout** (the full v2 layout): the tile follows the pull, up to the Peec pull's 60 s deadline (`PEEC_V2_DEADLINE_MS`). Giving up sooner could not get the PDF out sooner; it would only drop the rank from a PDF that does come out. A hung pull produces no PDF within the export's 40 s ready budget, as on `dev`: the export is held by section 02, not by the tile.
  - **None of them:** the tile gives up after `RANK_TILE_WAIT_MS` (30 s), inside the export's 40 s budget, so a hung pull still lets that layout export, without the tile.
  - On giving up, the tile shows its unavailable state and logs `[aeo-kpis] <provider> tracked brands not in after <wait>ms slug=… range=…`, with the wait actually used. The fetch itself runs on, for section 02 and the cache.
  - **Profound** has no pull deadline yet (#658), so for Profound the same wait is the tile's only cap.
- **Export marker.** Every new fallback carries `data-export-pending`, so the PDF export's readiness check (`lib/export/readiness.ts`) waits for it instead of printing a grey box.

### The Peec v2 deadline (#652)

One Peec v2 pull (`getPeecVisibilityV2`) makes several kinds of call:

- two brand reports;
- the YTD trend pages;
- the domain pages for "used as a source";
- the cached roster.

Peec calls had no timeout of their own (`peecPost` and `peecGet` called `fetch` with no signal), so one hung request, a slow page loop or a hung roster could hold the pull with no limit.

The pull now has one 60 s deadline. An `AbortController` signal goes to every `peecPost`, `peecGet` and `fetchAllRows` call. Each checks the signal before sending and hands it to `fetch`, and the cached roster is raced against it. When the timer fires:

- the pull logs `[peec] visibility v2 deadline passed slug=… range=… after=60000ms`;
- it rejects with `PeecDeadlineError`, and nothing is cached;
- section 02 shows its error card, and the rank tile settles to unavailable at the same moment (with section 02 or 04 in the layout) or has already given up at 30 s (without).

The timer is cleared in `finally`.

Live timings (4 Dec, read-only, cold cache) were 15 to 16 s for `renaissance` and 26 to 35 s for `avenue-z`. So 60 s ends a hang without cutting off a slow but healthy pull.

**Why not 30 s (round 1).** The deadline is not lowered to the export's budget. This pull is shared with section 02 on the live page, and a rejected pull is not cached. A cold `avenue-z` pull that takes 35 s would then be cut at 30 s on every view, and section 02 would never load for that client. The export cannot be rescued by the tile either: in the full v2 layout it waits on section 02 whatever the tile does, so the tile follows the pull there (`rankTileWaitMs`, above).

### Profound's model and prompt filters (#654)

The Profound overview filters its per-model and per-prompt reports by the client's asset name. The client is the ranking row `matchClientName` picks, which may be spelled differently from the configuration (configured `brand`, ranked `Brand`). Profound's filter is case-sensitive, so the reports came back empty.

The reports are still sent alongside the rankings with the configured spelling. When the matched row's name differs, both are sent again with that name and those answers are used. A correctly spelled configuration costs no extra request.

---

## §2 Verification method

- **Anchors.** Findings 2 to 6, 11 and 12 are anchored at `a7cd07ca`; findings 1, 8, 9 and 13 at `09d053bf`; findings 7 and 10 at `9e4a6083`. Each `file:line` was opened at the stated line.
- **Round 1, run on the old code first.** Dev's three #583 tie tests, run against a detached checkout of `a7cd07ca`, all fail. At `09d053bf` they pass unchanged from dev.

  | Test | Expected | At `a7cd07ca` |
  |---|---|---|
  | Tied for 2nd | #2 of 3 | #3 of 3 |
  | Floating-point prior tie | no move | ↑ 1 place |
  | Tied at 30 with "Other" | #1 of 2 | #2 of 2 |

  *Precision (Thomas):* the test bodies are unchanged from `dev`, but the `trackedOf` helper they use now ranks with `rankBrands`. `dev`'s test file run as is against the branch fails three tests (tied for 2nd, many tied at 0%, tied at 30), because `dev`'s helper numbers rows by position. That is expected now that the tile reads the table's rank. At `a7cd07ca` that file fails four: the three in the table plus the 0% one.
- **Tests that fail on `dev` and pass on the branch:**
  - `overview-client-match.test.ts`, three cases: Thomas's "<client> Benefits" case; the exact name beside a longer one; one variant vs two.
  - `overview-named-columns.test.ts`, the `brand`/`Brand` case: dev sends `['brand']` for both reports and gets empty tables.
  - `rank-tile-table-parity.test.tsx`, Thomas's tie, for both builders and with the provider rows shuffled.
- **The deadline, with fake timers.** `visibility-v2.test.ts` stalls each kind of call in turn: a brands report, a YTD page, a domains page, the roster. The stalled mocks reject only when the signal aborts. Advancing `PEEC_V2_DEADLINE_MS` must reject with `PeecDeadlineError` and print the log line. A pull that answers in time must leave `vi.getTimerCount() === 0`.
- **Streaming.**
  - `report-compare.test.tsx` makes `getVisibilityV2` hang. The report must still return, with a pending promise in each provider's `kpi.tracked` that resolves when the fetch does.
  - `kpi-cards-v2.test.tsx` renders the part inside an awaited `act`:
    - a placeholder first, then `#1 of 2` when the promise resolves;
    - "Tracked brands unavailable" for staff on failure;
    - nothing for a client on failure;
    - no placeholder under a model filter.
- **The layout rule (round 2), with fake timers.** `report-compare.test.tsx` tests both branches of `rankTileWaitMs`: a full v2 layout, and each of `brand-rankings@2`, `visibility-chart@2` and `topic-matrix@1` alone, wait for `PEEC_V2_DEADLINE_MS`; a layout with none of them, or with only the v1 chart and table, waits 30 s. Through the report: with `brand-rankings@2` in the layout, a pull answering at 35 s fills the tile with nothing logged, and a hung pull settles the Profound tile at exactly the deadline with the log naming that wait. Both of those fail when the wait is forced back to a fixed 30 s. The PDF export cases (35 s and hung pulls, full and rank-only layouts, Peec and Profound) are Thomas's runs of the real `renderPdf`, recorded in his #656 reviews; they were not re-run for this record.
- **#653 read-only probe** before switching (scratch script, not committed). It read the dev database's `clients` rows (SELECT only), and for each client with a Peec project, the live `GET /brands` and a 30-day `POST /reports/brands` (a read). It compared the old substring rule, the old `resolveYou`, and the new rule. Nothing was written to any vendor or database.

  Only two clients have a Peec project:

  | Client | Before (overview / v2) | After |
  |---|---|---|
  | `renaissance` | identified, one brand / identified | identified, same brand |
  | `avenue-z` | identified, one brand / identified | identified, same brand |

  No client in the dev database changes identification. Production rows to be checked before `main`.
- **Whole suite.** `make check` in a real checkout ran typecheck, `check:rsc` (passed) and `next build`, with 625 files and 8399 tests at `a7cd07ca`, 626 files and 8417 tests at `09d053bf`, and 626 files and 8424 tests at `9e4a6083`. Changed files lint clean.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree or live) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED | `components/report-sections/peec-ai/v2/kpi-values.ts:49-60`, `lib/aeo/v2/rank.ts:6-33` | The tile and section 02 ranked ties differently (#651). **Fixed:** competition ranking in both, and the tile reads the table's rank. Round 1 replaced `a7cd07ca`'s name order, which let the client's name decide its rank. |
| 2 | ● | CONFIRMED | `components/report-sections/peec-ai/index.tsx:171-184`, `parts/kpi-cards.v2.tsx:17-24`, `:75-78` | The whole report waited on section 02's fetch (#652). **Fixed:** the fetch is passed pending, and the tile has its own Suspense boundary. |
| 3 | ● | CONFIRMED | `lib/peec/visibility-v2.ts:144-201` | A Peec v2 pull had no overall deadline (#652). **Fixed:** 60 s; every request, page loop and the roster honour it. |
| 4 | ● | CONFIRMED | `lib/peec/client.ts:547-556`, `lib/aeo/client-match.ts` | Substring client matching in the Peec overview (#653). **Fixed:** one exact-then-unique-variant rule everywhere. No client in the dev database changes identification (§2); production rows to be checked before `main`. |
| 5 | ● | CONFIRMED | `lib/profound/client.ts:507`, `:537-540` | Profound's model and prompt filters used the configured spelling (#654). **Fixed:** they use the matched row's name. |
| 6 | ● | CONFIRMED | `lib/aeo/v2/you.ts:9-17` | Behaviour change: several case/spacing variants with none spelled as configured now give no client. Before, the first was taken (the earlier security-review ruling). This follows Paul's #653 decision. Not reachable for any configured client today (§2). |
| 7 | ● | CONFIRMED | `parts/kpi-cards.v2.tsx:50-52`, `index.tsx:145-150`, `:210`, `:227` | At `a7cd07ca` the export could print the rank placeholder: it had no `data-export-pending`. **Round 1** added the marker to every fallback and capped the tile at 30 s, which in the full v2 layout dropped the rank from a PDF that still waited on section 02 (Thomas). **Fixed in round 2:** the tile follows the pull up to its 60 s deadline when section 02 or 04 shares it, and gives up at 30 s otherwise. A hung pull in the full layout still produces no PDF within 40 s, as on `dev`. |
| 8 | ● | CONFIRMED | `parts/kpi-cards.v2.tsx:45`, `:78`, `index.tsx:76` | At `a7cd07ca` a client's failed rank left an empty grid column, or a Snapshot KPIs heading over nothing. **Fixed in round 1:** the client strip and, for a rank-only client, the provider section wait for the rank before laying out. |
| 9 | ● | CONFIRMED | `lib/profound/client.ts:545` | Profound's weekly and YTD trend lines picked the client by substring. **Fixed in round 1:** `matchClientName` over the trend rows' asset names. |
| 10 | ● | PLAUSIBLE | `lib/aeo/v2/visibility.ts` (Profound branch) | Profound's v2 pull has no deadline of its own. The tile's wait (`rankTileWaitMs`: 30 s, or 60 s when section 02 or 04 shares the pull) is the Profound rank tile's only cap; section 02's Profound tables, and so the export, still wait on the pull. Filed as #658. |
| 11 | ○ | CONFIRMED | `lib/peec/visibility-v2.ts:161`, `:201` | When the deadline wins the race against the roster, `getPeecRoster` keeps running and fills its own cache. Harmless: it warms the next request, and the pull has already rejected. |
| 12 | ○ | CONFIRMED | `lib/aeo/v2/you.ts:19-23` | With no configured name, the v2 sections take the provider's own-brand flag, while the overview shows no client. Unchanged from #642. |
| 13 | ● | CONFIRMED | `components/report-sections/peec-ai/parts/{brand-rankings,llm-breakdown,visibility-chart}.v2.tsx:16` | Section 02's own loading placeholders have no `data-export-pending`, so a cold export can print their grey boxes. Dates from #642; not changed here. **Fixed separately in #660**, with section 04's two placeholders. |

---

## §4 Detail

**1. Rank tile ties.**
- *Mechanism.* The tile computed rank as one plus the number of brands strictly above the client, with its own epsilon, so equal visibilities shared a rank. The table numbered rows in its builder sort order, which broke ties by the provider's row order. With two brands at 0%, the tile said #2 and the table could say #3.
- *Fix (applied, round 1).* Competition ranking (`rankBrands`, `competitionRank`) in both builders and in the prior ranking. The tile reads `you.rank`.
  - The parity test renders `BrandTableV2` and compares its `#N` cell with the tile, under several client names.
  - The #583 tie tests are back unchanged from dev, with name variants ("Acme", "You", "Zed", "iPullRank") that must read the same tile.
  - `rank.test.ts` proves the rounding is transitive (50, 50 + 0.4e-6, 50 + 0.8e-6).

**2. The report waited on section 02.**
- *Mechanism.* Round 5 of #642 had `PeecAIReport` await `getVisibilityV2` for both providers before returning, so every section waited on the slowest tracked-brand pull. For `avenue-z` that pull is up to 35 s cold.
- *Fix (applied).* The fetch is started and passed pending. The part renders a Suspense-wrapped `RankKpiTile`, which uses `use(pending)`. The fetch's `.then` settles a failure to `{ status: 'error' }` and logs it, so nothing can be an unhandled rejection.

**3. No overall deadline on the Peec pull.**
- *Mechanism.* No Peec request had a timeout, and `fetchAllRows` and the domain page loops make up to dozens of sequential requests. One hung request could hold a pull indefinitely, and with it the tile and section 02.
- *Fix (applied).* One `AbortController` per pull, with the signal threaded through every request. `untilAborted` races the cached roster. On timeout the pull rejects with `PeecDeadlineError` and logs once. The timer is cleared in `finally`.

**4. Substring client matching.**
- *Mechanism.* `getPeecOverview` decided "is this the client" at eight sites with `name.toLowerCase().includes(yourBrand.toLowerCase())`. Two failures followed:
  - A tracked competitor whose name contains the client's was counted as the client in the KPI figures, the per-model breakdown and the competitor average.
  - A competitor named exactly like the client's longer variant was dropped from the competitor set.
- *Fix (applied).* One name is chosen up front with `matchClientName`, over every brand name the overview saw: current, prior and YTD rows. Every site then compares by equality.

**5. Profound fallback spelling.**
- *Mechanism.* `markClient` already matched case-insensitively (#624), but the model and prompt reports filtered `asset_name` with the configured string. Profound's filter is exact, so a case mismatch returned empty tables while the rankings showed the client.
- *Fix (applied).* The reports are re-sent with the matched row's name, only when it differs.

**6. Several variants now give no client.**
- *Mechanism.* `resolveYou` used to pick the first of several case/spacing variants (and warn). Paul's #653 decision is the one rule everywhere: "exactly one variant, otherwise unidentified". The warning now names the variants and says none is the client.
- *Suggested follow-up.* None. Fix the configured spelling if the warning appears.

**7. PDF export and the rank placeholder.**
- *Mechanism.* The export's readiness check (`lib/export/readiness.ts`, `isDocumentReady`) waits only while an element carries `data-export-pending`. The rank placeholder had none, so on a cold pull the export printed it.
- *Round 1.* The placeholder, the client strip placeholder and the provider-section placeholder carry `data-export-pending`, and the tile settled to unavailable at `RANK_TILE_WAIT_MS` (30 s) in every layout.
- *What round 1 missed (Thomas).* The export's navigation completes only once every part has resolved on the server, and section 02's table and chart and section 04's matrix await the same pull. In his runs of the real `renderPdf` with a 35 s pull, `dev` printed `#2 of 3`; round 1 printed the PDF without the tile, or without all of section 01 for a rank-only client. A hung pull gave no PDF at 40 s on both.
- *Fix (applied, round 2, his tested rule).* `rankTileWaitMs(resolvedLayout)`: `PEEC_V2_DEADLINE_MS` when `brand-rankings@2`, `visibility-chart@2` or `topic-matrix` is in the layout, else 30 s. In his export runs of this rule, a 35 s pull printed the rank for Peec (full and rank-only layouts) and Profound, and a hung pull without section 02 or 04 exported at 30.8 s without the tile. The trade-off: on the live page a client's KPI grid now waits up to the pull's deadline when the pull is slow.
  - Tests: both branches of the rule; a 35 s pull with section 02 fills the tile; a hung pull settles it at the deadline with the log naming that wait; without section 02 or 04 the tile still settles at exactly 30 s.

**8. A client's failed rank.**
- *Mechanism.* `kpiStripHidden` ran before the fetch landed and counted the pending tile as shown, then the tile returned null for a client.
- *Fix (applied, round 1).* A client's strip renders through `SettledClientStrip`, which re-renders the part with the settled state, so the grid's column count is the client's real tile count. When the rank is the only tile left, `kpiStripWaitsOnRank` makes the provider section wait for it, so section 01 and its nav entry are dropped as before. Tests: three KPIs with a failed rank give two columns; the rank-only case gives no section 01 when it fails, and the section when it lands.

**9. Profound trend lines.**
- *Fix (applied, round 1).* One name with `matchClientName` over the trend rows' asset names, compared by equality. Test: a tracked "Brand Labs" on the trend lines is a competitor, not the client.

**10. Profound v2 deadline.** Filed as #658: 60 s on the pull, and the tile keeps `rankTileWaitMs`. Until then a hung Profound pull holds section 02's Profound tables and the export, as on `dev`.

**13. Section 02's placeholders in the export.** The three v2 parts of section 02 wrap their tables in `<Suspense>` fallbacks without `data-export-pending`. *Fix:* #660 adds the attribute to them and to section 04's `topic-matrix` and `prompt-performance`, which had the same gap, with a test. Independent of #656.

**11 and 12.** Recorded for completeness; no action.

---

## §5 Follow-ups

Tracked separately, not applied here. None blocks #656.

| Bucket | Item | Priority |
|---|---|---|
| Correctness | (13) Section 02's and 04's placeholders carry `data-export-pending`: #660 | Highest value: a cold export can print them today |
| Correctness | #670: the report generator multiplies Peec visibility and share of voice by 100 twice (already on `main`) | A 30% client reads 3000 |
| Needs a live call first | (10) A Profound v2 deadline, #658 | Time a cold Profound pull first |
| Needs a live call first | #668: the Peec models and topics pulls have no deadline | Time each cold pull first |
| Needs a live call first | #669: the Profound Sentiment tile sends the configured spelling | Confirm whether Profound's sentiment filter ignores case |
| Before `main` | (4) Run the #653 read-only probe on the production client rows | A partial name would blank that client on every page that reads the Peec overview |
| Done | (7), (8), (9) | (8), (9) in `09d053bf`; (7) in `9e4a6083` |
| Cleanup | (11), (12) | None |
