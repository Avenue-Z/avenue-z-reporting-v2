# Code Review Record: `fix/aeo-v2-kpi-followups` (PR #656)

**Feature under review:** PR #656, `fix(aeo-v2): KPI follow-ups from the #642 review (#651-#654)`.

**Diff range reviewed:** `80dbdcd4..a7cd07ca`. That is one commit on `fix/aeo-v2-kpi-followups`, branched from `dev` at `80dbdcd4` (the #642 merge), with no unrelated code.

**Origin:** Thomas's four non-blocking follow-ups from his review of #642, the AEO Overview v2 integration:

| Issue | Follow-up |
|---|---|
| #651 | Rank tile ties |
| #652 | The report blocks on section 02's fetch |
| #653 | Exact vs substring client matching |
| #654 | Profound fallback spelling |

Paul approved one PR closing all four.

**Reviewers:** Paul and Thomas, on PR #656.

**This document changes no code.**

| Area | Files |
|---|---|
| Ranking rule | `lib/aeo/v2/rank.ts` (new), `lib/peec/visibility-v2.ts`, `lib/profound/visibility-v2.ts`, `components/report-sections/peec-ai/v2/kpi-values.ts` |
| Client-name rule | `lib/aeo/client-match.ts` (new), `lib/aeo/v2/you.ts`, `lib/peec/client.ts` (`getPeecOverview`), `lib/profound/client.ts` (`markClient`) |
| Streaming | `components/report-sections/peec-ai/index.tsx`, `ctx.ts`, `parts/kpi-cards.v2.tsx` |
| Deadline | `lib/peec/visibility-v2.ts` (`PeecDeadlineError`, `PEEC_V2_DEADLINE_MS`, `untilAborted`), `lib/peec/client.ts` (`signal` on `peecPost`, `peecGet`, `fetchAllRows`) |
| Profound filters | `lib/profound/client.ts` (`modelReport`, `promptReport`) |
| Cache versions | Peec overview v13, visibility v2 v5, models v5, topics v5; Profound overview v10, visibility v3, models v3, topics v5 |
| Tests | 4 new files: `client-match.test.ts`, `overview-client-match.test.ts`, `rank-tile-table-parity.test.tsx`, plus the deadline cases in `visibility-v2.test.ts`. 5 modified: `you.test.ts`, `kpi-values.test.ts`, `kpi-cards-v2.test.tsx`, `report-compare.test.tsx`, `overview-named-columns.test.ts`. `vitest.config.ts` gains 2 include entries. |

---

## §1 How it works

### Where the rank comes from (#651)

The AI visibility rank tile and section 02's table now read one number. Both v2 builders (`buildPeecBrandRows`, Profound's `buildProfoundBrandRows`) sort the selected window's tracked brands with `byVisibility` and number them 1..n:

- higher AI visibility first;
- two visibilities within 1e-6 count as a tie, and the tie goes to the brand name in code-point order.

The table prints that `rank`. The tile prints the client row's `rank` (`trackedRank`, `kpi-values.ts:48`), so the two cannot differ.

**The change in places.** The tile compares that rank with the client's rank in the comparison window. That prior rank is computed with the same comparator over:

- every tracked brand's measured prior visibility;
- Peec's `priorOnly` brands: brands with a row in the comparison window but none in the selected one.

A brand with no prior row is left out of the prior ranking. That way a brand that is new this window does not push the client down retroactively.

Before this PR the tile had its own tie rule, which counted brands strictly above the client. So for Thomas's case (one brand at 30%, two at 0%, the client one of the two), the table and the tile could show different ranks.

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
- Every other tile and every other section renders at once.
- When the fetch lands, the tile is computed by the same `computeKpiTile` as before.
- A failed fetch is logged (`[aeo-kpis] <provider> tracked brands failed slug=… range=… error=<name>`) and settles to `{ status: 'error' }`. The tile then reads "Tracked brands unavailable": staff see it dimmed, a client sees nothing.
- Under a model filter nothing is fetched, and the tile is blank at once.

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
- the rank tile shows its unavailable state, and section 02 its error card.

The timer is cleared in `finally`.

Live timings (4 Dec, read-only, cold cache) were 15 to 16 s for `renaissance` and 26 to 35 s for `avenue-z`. So 60 s ends a hang without cutting off a slow but healthy pull.

### Profound's model and prompt filters (#654)

The Profound overview filters its per-model and per-prompt reports by the client's asset name. The client is the ranking row `matchClientName` picks, which may be spelled differently from the configuration (configured `brand`, ranked `Brand`). Profound's filter is case-sensitive, so the reports came back empty.

The reports are still sent alongside the rankings with the configured spelling. When the matched row's name differs, both are sent again with that name and those answers are used. A correctly spelled configuration costs no extra request.

---

## §2 Verification method

- **Every finding is anchored at `a7cd07ca`.** Each `file:line` was opened at the stated line.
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
- **#653 read-only probe** before switching (scratch script, not committed). It read the dev database's `clients` rows (SELECT only), and for each client with a Peec project, the live `GET /brands` and a 30-day `POST /reports/brands` (a read). It compared the old substring rule, the old `resolveYou`, and the new rule. Nothing was written to any vendor or database.

  Only two clients have a Peec project:

  | Client | Before (overview / v2) | After |
  |---|---|---|
  | `renaissance` | identified, one brand / identified | identified, same brand |
  | `avenue-z` | identified, one brand / identified | identified, same brand |

  No client changes identification.
- **Whole suite.** `make check` in a real checkout ran typecheck, 625 files and 8399 tests, `check:rsc` (passed), and `next build`. Changed files lint clean.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree or live) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED | `components/report-sections/peec-ai/v2/kpi-values.ts:48-59`, `lib/aeo/v2/rank.ts` | The tile and section 02 ranked ties differently (#651). **Fixed:** one comparator, and the tile reads the table's rank. |
| 2 | ● | CONFIRMED | `components/report-sections/peec-ai/index.tsx:171-184`, `parts/kpi-cards.v2.tsx:17-24`, `:75-78` | The whole report waited on section 02's fetch (#652). **Fixed:** the fetch is passed pending, and the tile has its own Suspense boundary. |
| 3 | ● | CONFIRMED | `lib/peec/visibility-v2.ts:144-201` | A Peec v2 pull had no overall deadline (#652). **Fixed:** 60 s; every request, page loop and the roster honour it. |
| 4 | ● | CONFIRMED | `lib/peec/client.ts:547-556`, `lib/aeo/client-match.ts` | Substring client matching in the Peec overview (#653). **Fixed:** one exact-then-unique-variant rule everywhere. No configured client changes identification (§2). |
| 5 | ● | CONFIRMED | `lib/profound/client.ts:507`, `:537-540` | Profound's model and prompt filters used the configured spelling (#654). **Fixed:** they use the matched row's name. |
| 6 | ● | CONFIRMED | `lib/aeo/v2/you.ts:9-17` | Behaviour change: several case/spacing variants with none spelled as configured now give no client. Before, the first was taken (the earlier security-review ruling). This follows Paul's #653 decision. Not reachable for any configured client today (§2). |
| 7 | ● | PLAUSIBLE | `lib/export/render-pdf.ts:16`, `lib/peec/visibility-v2.ts:158` | The PDF export waits for the whole stream inside a 40 s ready budget, and the Peec deadline is 60 s. A pull between 40 and 60 s still times the export out, as it did before this PR (the report used to await the same fetch). The `avenue-z` cold pull measured up to 35 s. |
| 8 | ● | CONFIRMED | `parts/kpi-cards.v2.tsx:24` | A pending rank tile counts as shown, so `kpiStripHidden` cannot know it will fail. If it then fails for a client, its grid slot is left empty; if it was the only KPI, the strip heading shows with no tile. Before, a failed rank was known up front and dropped. |
| 9 | ● | CONFIRMED | `lib/profound/client.ts:543-544` | Profound's weekly and YTD trend lines still pick the client by substring (`isYou`). So a tracked "<client> Something" asset is still drawn as the client on those lines, while every tile uses `matchClientName`. Filed before this PR; out of scope. |
| 10 | ● | PLAUSIBLE | `lib/aeo/v2/visibility.ts` (Profound branch) | Profound's v2 pull has no deadline of its own, so a hung Profound call still holds the Profound rank tile. Since #652 that holds only the tile, not the report. #652 asked for Peec's. |
| 11 | ○ | CONFIRMED | `lib/peec/visibility-v2.ts:161`, `:201` | When the deadline wins the race against the roster, `getPeecRoster` keeps running and fills its own cache. Harmless: it warms the next request, and the pull has already rejected. |
| 12 | ○ | CONFIRMED | `lib/aeo/v2/you.ts:19-23` | With no configured name, the v2 sections take the provider's own-brand flag, while the overview shows no client. Unchanged from #642. |

---

## §4 Detail

**1. Rank tile ties.**
- *Mechanism.* The tile computed rank as one plus the number of brands strictly above the client, with its own epsilon, so equal visibilities shared a rank. The table numbered rows in its builder sort order, which broke ties by the provider's row order. With two brands at 0%, the tile said #2 and the table could say #3.
- *Fix (applied).* `byVisibility` is used by both builders and by the prior ranking. The tile reads `you.rank`. The parity test renders `BrandTableV2` and compares its `#N` cell with the tile.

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

**7. PDF export and the deadline.**
- *Mechanism.* `render-pdf.ts` navigates with `domcontentloaded`, and the export page streams, so the PDF waits until every Suspense boundary resolves, inside 40 s. The rank tile's boundary resolves when the Peec pull does: at most 60 s, or sooner on failure.
- *Suggested fix.* Either an export-only deadline under the ready budget (for example 30 s, as the AEO tab's export uses), or have the export page print the rank tile's unavailable state when it is still pending. Not a regression: before this PR the export waited on the same fetch with no deadline at all.

**8. A pending rank tile and an empty client strip.**
- *Mechanism.* `kpiStripHidden` runs before the fetch lands, so it must treat the pending tile as visible. When it fails, `RankKpiTile` returns null for a client.
- *Suggested fix.* Have the tile render a client-safe placeholder rather than null, or accept the gap. The common case (rank plus at least one other tile) leaves only an empty column at the end of the grid.

**9. Profound trend lines.**
- *Mechanism.* `isYou` at `client.ts:543` is the last substring rule.
- *Suggested fix.* Use the same `you` name `markClient` chose. That changes what the trend chart draws, so it needs its own PR with a live check.

**10. Profound v2 deadline.**
- *Suggested fix.* The same pattern as Peec, if a live Profound pull is ever seen to hang.

**11 and 12.** Recorded for completeness; no action.

---

## §5 Follow-ups

Tracked separately, not applied here. None blocks #656.

| Bucket | Item | Priority |
|---|---|---|
| Correctness | (7) Bound the PDF export's wait on the rank tile under its 40 s budget | Highest value: an `avenue-z` export is within about 5 s of the budget cold |
| Correctness | (9) Profound trend lines: use the matched client name | Its own PR with a live check |
| Decide together | (8) Empty slot when a client's pending rank tile fails: placeholder or accept | Low |
| Needs a live call first | (10) A Profound v2 deadline | Only if a hang is ever seen |
| Cleanup | (11), (12) | None |
