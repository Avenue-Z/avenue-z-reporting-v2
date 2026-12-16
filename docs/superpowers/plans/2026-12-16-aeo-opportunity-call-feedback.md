# AEO Opportunity Model: the three call changes, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pre-fill the three lifts from the pitch's own data, rename the dollar value to "Incremental modeled value", and let Assumptions and sources open and close.

**Architecture:** Three PRs, each cut from `dev` and complete on its own. A adds one pure function and starts the Assumptions fields from it. B changes words in one
place and translates the old stored name when it is shown. C turns the panel into a native `<details>` and takes it off the PDF. No formula, schema, migration,
gate rule or vendor call changes.

**Tech stack:** Next.js 16, React 19, TypeScript, Zod 4, Vitest with Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-16-aeo-opportunity-call-feedback-design.md` (approved, PR 819). Section numbers below are the spec's. Line numbers are
`dev` at `eec8ffef`.

## Global constraints

- Copy, word for word: `Incremental modeled value` / `Added value on top of today's visibility, using the entered industry average LTV.` /
  `Added value on top of today's visibility, using an industry average LTV of $220.` (PDF only, with the version's own amount) /
  `Base incremental modeled value (monthly, directional)` / `Incremental modeled value uses the industry average LTV.`
- Copy for the lifts: `Suggested from this pitch: Low 11.9, Base 23.7, High 35.6. High matches the top tracked competitor.` /
  `Suggested from the model: Low 10, Base 20, High 30.` / `Suggested from the model, kept to the room to grow: Low 10, Base 15, High 15.`
- Straight quotes, and no em or en dashes, in copy, comments and docs. This repo is public: no client name, email or call text anywhere.
- No stored byte of an existing version changes. `contract.ts`, `gate.ts`, `model.ts`, the sheet code, `evidence.ts` and every migration stay untouched.
- Test first: each test of new behavior is seen failing for the stated reason before its code is written. Tests marked (guard) pass before and after: they hold something still. Tests write their copy out, never by importing the constant.
- Paths below are short for `components/aeo-opportunity-model/` (components) and `lib/aeo-opportunity-model/` (lib).

## Review focus

Cases most likely to bite that the spec only implies. Each has a test in the task named.

- The brand is at 80% today, where `1 - 0.8` is not exactly 0.2 in code: the room is 20, not 19.9, and no cap warning shows (Task 1).
- Today is so high that the whole room is under a tenth of a point: all three lifts are 0, in order, and never negative (Task 1).
- The step restarts on a newer draft row, as after the browser's Back: lifts already in that row win over the suggestion (Task 2).
- A version whose project or topic is itself called "Modeled commercial value": only the headline is translated (Task 3).
- The heading is clicked with the panel closed, then "How it's calculated" inside it: each opens on its own (Task 5).

## Order

A (Tasks 1 and 2) any time. B (Tasks 3 and 4) merges before C (Task 5), so the PDF never names an LTV it doesn't show. All three can be built and reviewed at once.
B and C both edit `report-pdf.tsx` and `preview.tsx`, on different lines. Whichever merges second takes `dev` into its branch and runs the suite again.

Build in the worktree that already has dependencies, `~/code/worktrees/aeo-opportunity-model-market-horizon-spec`, one branch at a time, after
`npm install` for the vite fix. A second copy of the dependencies would take another 1 GB.

---

## PR A: `feat/aeo-opportunity-suggested-lifts`

### Task 1: The suggested lifts

**Files:** create lib `suggested-lifts.ts` and `suggested-lifts.test.ts`.

**Produces:**

```ts
export type SuggestedLifts = { from: 'pitch' | 'model'; capped: boolean; lifts: Record<Scenario, number> }
export function suggestedLifts(rival: CompetitorRoom | null, today: number, modelLifts: Record<Scenario, number>): SuggestedLifts
```

- [ ] **Step 1: Write the failing tests**, with `MODEL = { Low: 10, Base: 20, High: 30 }` and `gap = (points) => ({ status: 'observed', top: 1, points }) as const`:

```ts
it('a competitor ahead: High is the gap, Base two thirds, Low one third', () => {
  expect(suggestedLifts(gap(35.6), 0.1439, MODEL)).toEqual({ from: 'pitch', capped: false, lifts: { Low: 11.9, Base: 23.7, High: 35.6 } })
  expect(suggestedLifts(gap(0.1), 0.4, MODEL).lifts).toEqual({ Low: 0, Base: 0.1, High: 0.1 })
  expect(suggestedLifts(gap(100), 0, MODEL).lifts).toEqual({ Low: 33.3, Base: 66.7, High: 100 })
})
it.each([['the sample', null], ['none tracked', { status: 'none-tracked' }], ['unavailable', { status: 'unavailable' }],
  ['none seen', { status: 'observed', top: null, points: null }], ['level or ahead', gap(0)]] as const)('%s: the model lifts', (_, rival) => {
  expect(suggestedLifts(rival, 0.1439, MODEL)).toEqual({ from: 'model', capped: false, lifts: MODEL })
})
it.each([[0.7, false, 10, 20, 30], [0.8, true, 10, 20, 20], [0.85, true, 10, 15, 15], [0.9, true, 10, 10, 10], [0.9996, true, 0, 0, 0], [1, true, 0, 0, 0]])(
  'at %s today no lift is past the room to grow', (today, capped, Low, Base, High) => {
    expect(suggestedLifts(null, today, MODEL)).toEqual({ from: 'model', capped, lifts: { Low, Base, High } })
  })
it('keeps Low, Base, High order and at most one decimal for every gap', () => {
  for (let i = 1; i <= 1000; i += 1) {
    const { Low, Base, High } = suggestedLifts(gap(i / 10), 0, MODEL).lifts
    expect(Low <= Base && Base <= High).toBe(true)
    for (const lift of [Low, Base, High]) expect(Number(lift.toFixed(1))).toBe(lift)
  }
})
it('never sets off the 100% cap, for any visibility', () => {
  for (let i = 0; i <= 10_000; i += 1) {
    const today = i / 10_000
    expect(today + suggestedLifts(gap(100), today, MODEL).lifts.High / 100).toBeLessThanOrEqual(1)
  }
})
```

- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/suggested-lifts.test.ts`. Expected: FAIL, the module does not exist.
- [ ] **Step 3: Write `suggestedLifts`.** The one part the tests don't settle is the room, rounded down with a nudge for decimals that code can't hold exactly:
  `Math.floor(Math.max(0, 1 - today) * 1000 + 1e-9) / 10`. In the `pitch` case High is the smaller of `rival.points` and that room, and the thirds are taken from High. I ran this rule on
  the numbers above first: 0 order breaks in 1,000 gaps and 0 cap warnings in 100,001 visibilities.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): Work out suggested lifts from the competitor gap`.

### Task 2: The fields open filled in

**Files:** modify `step-assumptions.tsx:174-240,333` and `messages.ts:109-114`. Tests `step-assumptions.test.tsx`. Doc `docs/qa/aeo-opportunity-model-traceability.md:93`.

**Consumes:** `suggestedLifts` from Task 1. **Produces:** in `messages.ts`, `liftSuggestion(suggested: { from, capped }, low: string, base: string, high: string): string`
with the three lines in Global constraints (`capped` is read only for `model`).

**What already breaks here:** a failed or late save (kept on screen and sent again, `step-assumptions.test.tsx:424`), two people on one draft (the conflict line, `:350`), a draft
changed in another tab (held and restarted, `:631`). Nothing new reaches the server: the filled lifts go through the same save and the same checks as typed ones. Disposition: no change.

- [ ] **Step 1: Write the failing tests**, with `BLANK_LIFTS` moved up and a new `shownLifts()` reading the three fields (`lifts` is taken, `:629`):
  - Pitch, `evidence({ top: 0.5 })`, `BLANK_LIFTS`: `['11.9', '23.7', '35.6']` and the pitch line. The same with each lift stored as `' '`.
  - `none-tracked`, `unavailable`, none seen, `evidence({ mean: 0.5, top: 0.2 })` and the sample: `['10', '20', '30']` and the model line. `evidence({ mean: 0.85 })`: `['10', '15', '15']` and the "kept to the room to grow" line.
  - (guard) `evidence: null` on a pitch: three blank fields and the model line.
  - (guard) `lifts: { Low: '5', Base: '', High: '' }` stays as it is. So does a full set copied from a version.
  - Open with `BLANK_LIFTS` and unmount: `updateDraftAction` not called (guard). Type LTV, `wait(800)`: called once with `inputs` holding the three filled lifts and the LTV.
    With LTV and CPC stored, click See results: the call carries the filled lifts and `step: 'results'`.
  - Leading brand (`mean: 0.5, top: 0.2`): no field has `data-mark` and no "more than the room" line. Type High `60`: marked `room` (guard).
  - Restart (Review focus), built like the held test at `:750-762`: `recordDraftRevision(ID, 5)`, a blank row at revision 3 shows the suggestion and is held, then the row at revision 5 storing `1, 2, 3` shows those.
- [ ] **Step 2: Replace the tests that said the opposite:** `:277-284`, `:301-306` and `:308-314` go. At `:588` clear Base first (`type('Base', '')`, then `leave('Base')`) and expect the same lines. `:578` and `:600` pass as they are. Leave `:286-299`, `:610-616` and `:618-624` alone.
- [ ] **Step 3: Run** `npx vitest run components/aeo-opportunity-model/step-assumptions.test.tsx`. Expected: the new tests FAIL on blank fields, the kept ones pass.
- [ ] **Step 4: Change `AssumptionsBody`.** Move `source`, `today` and `rival` (`:217-226`) above the `inputs` state. `const suggested = today === null ? null : suggestedLifts(rival, today, config.lifts)`.
  The state starts from the suggestion, through `numberInput`, only when `suggested` exists and all three stored lifts are empty after `trim()`. `markOf` gives the
  `competitor` mark only when `rival.points > 0`. The line shows `suggested`, or the model's own lifts when it is null. Rewrite the two comments that say the suggestion is never filled in (`:175`, `messages.ts:113`).
- [ ] **Step 5: Run** the file, then `npx vitest run components/aeo-opportunity-model lib/aeo-opportunity-model app/actions/aeo-opportunity-model.test.ts`. Expected: PASS.
- [ ] **Step 6: Update the traceability row** with the new file and its test, and commit `feat(aeo-opportunity-model): Open the lifts filled in from the pitch`.

---

## PR B: `feat/aeo-opportunity-incremental-value`

### Task 3: The new words, and the old name in saved versions

**Files:** modify `messages.ts:218,267`, lib `presentation.ts:12,266,297`, `preview.tsx:202`, `step-results.tsx` (the third figure of the projection), `hub.tsx:40-43`.
Tests: `messages`, `preview`, `step-results`, `hub`, lib `presentation` and `markets-unchanged`.

**Produces:** in `messages.ts`:

```ts
export const COMMERCIAL_VALUE = 'Incremental modeled value'
export const COMMERCIAL_VALUE_LINE = "Added value on top of today's visibility, using the entered industry average LTV."
/** A headline as shown. Versions saved before 2026-12-16 store the old name: they show the new name and line, and keep their bytes. */
export function shownHeadline(headline: { label: string; detail?: string }): { label: string; detail?: string }
```

- [ ] **Step 1: Write the failing tests.**
  - `messages.test.ts`: `shownHeadline` gives the new name and line for `Modeled commercial value` with each stored line (`Scenario estimate using the entered lifetime revenue.`, `Scenario estimate using the entered industry average LTV.`) and with none. `Equivalent search value` with its line, `Modeled visits` with none, and the new name come back equal. A frozen input does not throw.
  - `preview.test.tsx`: an old version (a built one with its headlines set back to the old words) shows the new name and line in the projection, `Modeled commercial value` is nowhere, and the object passed in still equals its copy. One whose project is called `Modeled commercial value` keeps that title. (guard) An old search value version shows as stored.
  - `hub.test.tsx`: the stored old name reads `$412K incremental modeled value` (`:94-115`), a stored new name reads the same, `Equivalent search value` and `Modeled visits` read as stored.
  - `step-results.test.tsx`: the projection card shows the new line. (guard) With no monthly demand it shows `Modeled visits` with no line.
- [ ] **Step 2: Prove that only words move.** In `presentation.test.ts` and `markets-unchanged.test.ts`, keep all eight old hashes and check each one this way (`:25`, `:27`, `:28`, `:71`, `:207`, `:319` and the two at `markets-unchanged.test.ts:56-57`):

```ts
/** A new version with the words used before 2026-12-16 put back, so an old hash proves nothing but those words moved. */
const oldText = (json: string) => json
  .replaceAll('Incremental modeled value uses the industry average LTV.', 'Commercial value uses the industry average LTV.')
  .replaceAll('"label":"Incremental modeled value"', '"label":"Modeled commercial value"')
  .replaceAll("Added value on top of today's visibility, using the entered industry average LTV.", 'Scenario estimate using the entered industry average LTV.')
const oldWords = (p: Presentation): Presentation => presentationSchema.parse(JSON.parse(oldText(JSON.stringify(p))))
```

  `expect(await presentationFingerprint(oldWords(built))).toBe(<the old hash>)`. `:27` hashes a bare report, so it goes through `oldText` alone. I tried this in a throwaway copy with the new words in: all eight old hashes matched. It also reads an old version back through `presentationSchema` with its hash unchanged, which is what a saved version goes through.
- [ ] **Step 3: Run** `npx vitest run components/aeo-opportunity-model lib/aeo-opportunity-model`. Expected: the new word tests FAIL. The old-hash checks pass already, since nothing has moved yet.
- [ ] **Step 4: Change the words.** `presentation.ts` reads both constants from `messages.ts`, keeping the key order label, value, detail. `preview.tsx` spreads `shownHeadline(selected.headline)` over the stored one. `headlineParts` takes its label from it. Results shows `selected.headline.detail` under the figure when there is one, in `text-xs text-text-muted`.
- [ ] **Step 5: Update the tests that pin the old words:** `presentation.test.ts:50,265`, `preview.test.tsx:98,104,125,272`, `step-results.test.tsx:74,168,225,241`. Then add the new hashes beside the old ones, taken from the run **only after** every old-hash check passes, and rewrite the comments at `presentation.test.ts:14-16,201` and `markets-unchanged.test.ts:8-10`. The evidence and signature hashes (`:46-48`) must pass untouched. If an old-hash check fails, something other than words moved: stop and find it.
- [ ] **Step 6: Run** the same command plus `app/actions/aeo-opportunity-model.test.ts`, which compares the browser's and the server's hash. Expected: PASS.
- [ ] **Step 7: Commit** `feat(aeo-opportunity-model): Call the dollar value Incremental modeled value`.

### Task 4: The LTV in the PDF's line

**Files:** modify lib `presentation.ts` (beside `showDollars`, `:149`), `messages.ts`, `preview.tsx:188-203`, `report-pdf.tsx:40`. Tests: `report-pdf`, `preview`, lib `presentation`. Doc: the traceability rows for the value (`:102`) and the PDF (`:106`).

**Produces:** `showEntered(value: number): string` in `presentation.ts` (`showDollars`, with a trailing `.00` dropped). `pdfValueLine(ltv: string): string` in `messages.ts`. `Projection` takes an optional `ltv?: number | null`.

- [ ] **Step 1: Write the failing tests.**
  - `showEntered`: 220 is `$220`, 220.5 is `$220.50`, 1250 is `$1,250`, 0 is `$0`, 0.05 is `$0.05`.
  - PDF: a live version at 220, 220.5 and 1250, an old version with the old words, and a sample, each show `Added value on top of today's visibility, using an industry average LTV of $X.` in the projection and never `the entered industry average LTV` there.
  - PDF: an old version with a null LTV and a CPC shows `Equivalent search value` with its stored line.
  - PDF: `Modeled commercial value` and `Base commercial value (monthly, directional)` are nowhere. Do not check "How it's calculated" here: C removes it.
  - Saved page: the line has no amount.
- [ ] **Step 2: Run** `npx vitest run components/aeo-opportunity-model/report-pdf.test.tsx`. Expected: FAIL, the line has no amount.
- [ ] **Step 3: Add the prop.** `Projection` uses `pdfValueLine(showEntered(ltv))` as the detail when `ltv` is a number and the shown label is `COMMERCIAL_VALUE`. Only `report-pdf.tsx` passes it, from `inputs.lifetimeRevenue`.
- [ ] **Step 4: Run** the tool's tests as in Task 3, Step 6. Expected: PASS. Update the traceability rows and commit `feat(aeo-opportunity-model): Print the LTV under the value in the PDF`.

---

## PR C: `feat/aeo-opportunity-sources-toggle`

### Task 5: The panel opens and closes, and leaves the PDF

**Files:** modify `sources-panel.tsx:52-99`, `report-pdf.tsx:6-8,17,48-58`, `preview.tsx:224,228` (`savedPanel` and `SavedAssumptions` are no longer exported), `messages.ts:227-228` (`ENTERED_BY_US` goes).
Tests: `sources-panel`, `step-results`, `preview`, `report-pdf`. Docs: the traceability rows `:104`, `:106` and `:154`, and a note in `2026-12-16-aeo-opportunity-pdf-design.md` at `:32`, `:36-37`, `:39-43`, `:91` and `:93-94` that the call feedback spec replaces them.

**Produces:** `SourcesPanel({ entries, methodology })`, with no `print`.

- [ ] **Step 1: Write the failing tests.** A shared `openPanel()` clicks the text `Assumptions and sources`.
  - On Results and on the saved page: the region `Assumptions and sources` is there, its `details` has no `open`, `Observed` is not visible. After `openPanel()` the three groups and every line are visible. `How it's calculated` is still closed, and opens on its own click (Review focus).
  - PDF, for a live version, one saved without its rates, and a sample: no `Assumptions and sources`, `Saved assumptions`, `Methodology`, `How it's calculated` or `Entered by Avenue Z`. The summary, projection with its caveat and evidence note, comparison and topics are all there.
- [ ] **Step 2: Update the tests this changes.** Call `openPanel()` first in `sources-panel.test.tsx:64-74`, `step-results.test.tsx:250-252,274-281,606-617` and `preview.test.tsx:310-319,344-346,374-376`. In `report-pdf.test.tsx`, `:133-154` goes, `:162`, the panel in `:168` and the level 3 heading check at `:178` (only the panel had any) go, and `:78` becomes
  `expect(within(region('Scenario comparison')).getAllByRole('columnheader')[0]).toHaveTextContent('24 months')`.
- [ ] **Step 3: Run** `npx vitest run components/aeo-opportunity-model`. Expected: the new tests FAIL, since the panel is always open and still on the PDF.
- [ ] **Step 4: Change the panel.** The `<section>` keeps its name and card. Inside it, one `<details className="group">` with a `<summary>` holding the `h2` and lucide's `ChevronDown` (`group-open:rotate-180`, hidden from screen readers), styled as `Details` in `preview.tsx:48-61`. The groups and "How it's calculated" go inside, unchanged, in one `<div className="space-y-4 pt-4">`. The section's `space-y-4` goes, since it only spaces direct children. Remove `print`, `PRINT`, `shown` and the unused `cn` import. The file keeps no `'use client'`, because the save action imports `panelEntries` from it (`app/actions/aeo-opportunity-model.ts:32`).
- [ ] **Step 5: Take the last block off the PDF** (`report-pdf.tsx:48-58`) with its unused imports.
- [ ] **Step 6: Run** the tool's tests as in Task 3, Step 6. Expected: PASS. Update the docs and commit `feat(aeo-opportunity-model): Let Assumptions and sources open and close`.

---

## For each PR, before review

- [ ] `npm run type-check` and `npm run build` (the build proves the panel still loads on the server). The full test suite runs once, in the push.
- [ ] A look at the result on a local build with the dev database, changing nothing that is already there. A: a new sample draft and one with a competitor ahead. B and C: a saved version, a sample, and
  each one's PDF, with the longer topics heading checked for wrapping. Desktop and a 375 px phone.
- [ ] One fresh reviewer on Opus reads the whole branch against the spec and this plan's Review focus.
- [ ] Open the PR into `dev` with screenshots of sample data only. My own review comment and the `self-reviewed` label follow, then Paul reviews.
- [ ] Merging to `dev`, going to `staging` and going to `main` each wait for my go. Versions saved on staging before the release are opened again after it and must show the same figures.

## Scale

The new work per page is fixed: `suggestedLifts` reads three numbers however many prompts a pitch has (500 at most, `evidence.ts:13`), and the hub adds one text
comparison per row (50 a page, `store.ts:89`). No new query, request or stored field. The longest method line becomes 414 characters against a limit of 750.

## Spec coverage

| Spec | Task |
|---|---|
| 3.1 rule, 6 small and large gaps | 1 |
| 3.2 when it fills, 3.3 lines and the mark, 3.4 | 2 |
| 4.1 words, 4.2 saved versions, 4.3 (no code) | 3 |
| 4.1 the PDF's amount | 4 |
| 5 panel and PDF | 5 |
| 6 the other edge cases | 2 (new evidence, copied versions, one or all cleared, held), 3 (no LTV, visits). Results opened by link and an unreadable sheet have no code change |
| 7 tests and docs | each task |
