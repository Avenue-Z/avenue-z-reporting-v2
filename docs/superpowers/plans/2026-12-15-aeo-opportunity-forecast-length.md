# AEO Opportunity Model Forecast Length Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff pick a 6, 12, 18 or 24 month forecast on Assumptions, and everything built on 12 months stays exactly as it is.

**Architecture:** The length is one optional field on the assumptions, `horizonMonths`, and a stored 12 is dropped so today's bytes never move. `horizonOf` is the only reader. The model functions take the length as a required argument, and the gate recounts with it.

**Tech Stack:** Next.js 16, React 19, TypeScript, Zod 4, Drizzle (JSON columns), Vitest, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-15-aeo-opportunity-horizon-market-design.md`, sections 1 to 3, 5, 5.1 and 6 (PR 1 only). PR 2 (country) gets its own plan after this merges. MINOR items m4, m5, m6 (length), m7, m10 (length), m12, m13 and m14 from the review log are handled here.

## Global Constraints

- Lengths are exactly 6, 12, 18 and 24. The default is 12. A 12 is stored as no field.
- Growth is annual for every length: `(1 + rate) ** (month / 12)`. The ramp reaches the full lift in the last month.
- A U.S. 12 month opportunity keeps every number, label, fingerprint, draft and saved version. The picker is the only new thing on that page.
- The sheet sync and the sheet comparison stay at 12 months. The Google Sheet is never edited.
- No migration, no vendor call, no change to country, rates or evidence.
- No em dash, en dash or curly quote in new text. First person in anything published.
- Never put client data, emails or secrets in the repo, which is public. Stage files by name.
- Merge to `dev` only on my go. Nothing from this goes to staging until Tina finishes her round.

## Review Focus

1. A very large or fractional length reaching the gate from a hand-made request: refused with a contract error, never a long loop. (Task 3)
2. Picking a length while a lift is blank or invalid: the length still saves, and See results stays off. (Task 4)
3. A tab that opened the draft before another tab picked 24: its next save is a conflict, so it can't erase the 24. (Task 2)
4. Changing 24 back to 12 and saving a new version: the new version is stored like any 12 month one and the hub drops the length. (Tasks 2 and 5)
5. A lift that reaches 100% well before month 24: the line stays at 100% and the cap note shows. (Task 1)

## File map

| File | Change |
|---|---|
| `lib/aeo-opportunity-model/model.ts` | `HORIZONS`, `horizonOf`, the length in the math |
| `lib/aeo-opportunity-model/horizon.ts` (new) | `horizonSchema`, the one stored-length rule |
| `lib/aeo-opportunity-model/{topics,presentation,drafts-store,inputs}.ts` | carry the length |
| `lib/aeo-opportunity-model/{contract,gate}.ts`, `docs/contracts/aeo-opportunity-model/` | check the length |
| `lib/aeo-opportunity-model/{store.ts,sheet/parity.ts}` | hub length, and 12 passed explicitly |
| `components/aeo-opportunity-model/` | picker, labels, panel, hub row |

## Setup

- [ ] Cut `feat/aeo-opportunity-forecast-length` from `docs/aeo-opportunity-market-horizon-spec` in this worktree (it holds only docs on top of `dev`, so the spec and plan ship with this PR). Run `git fetch origin && git merge origin/dev` first, and `npm ci`.
- [ ] Push the branch after the first commit, and after every task.
- [ ] Baseline: `npx vitest run lib/aeo-opportunity-model components/aeo-opportunity-model app/actions/aeo-opportunity-model.test.ts app/tools/new-business/aeo-opportunity-model`. Expected: all pass. Write the count down for the PR.

---

### Task 1: The math takes a length

**Files:**
- Modify: `lib/aeo-opportunity-model/model.ts`, `topics.ts`, `presentation.ts`, `gate.ts`, `contract.ts`, `sheet/parity.ts`, `components/aeo-opportunity-model/step-prospect.tsx`
- Test: `lib/aeo-opportunity-model/model.test.ts`, `presentation.test.ts`, and the call sites in `topics.test.ts`, `gate.test.ts`, `contract.test.ts`, `evidence.test.ts`, `sheet-cells.test.ts`

**Interfaces, produces:**
```ts
export const HORIZONS = [6, 12, 18, 24] as const
export type Horizon = (typeof HORIZONS)[number]
export const DEFAULT_HORIZON: Horizon = 12
export const horizonOf = (inputs: { horizonMonths?: Horizon } | null): Horizon => inputs?.horizonMonths ?? DEFAULT_HORIZON
export function projectScenario(i: { /* as today */ horizon: Horizon })
export function baseTopicPriority(monthlyDemand: number | null, baseLiftPoints: number, horizon: Horizon): number | null
export function buildTopics(prompts, baseLiftPoints, rates, ltv, horizon: Horizon): TopicRow[]
```

- [ ] **Step 1: Pin today's live bytes before touching any code.** In `presentation.test.ts`, beside the sample pin at `:22`, add `keeps a live 12 month presentation byte-identical`. It builds `evidenceTopics()` with `inputs`, `reportInputs` and `MODEL_RATES` (as the test at `:193` does), and compares `presentationFingerprint` to a literal. Run it once with a placeholder, paste the hash it prints, and run again. Expected: PASS on unchanged code. This literal never changes in this PR. Commit it alone: `test(aeo-opportunity-model): Pin a live 12 month presentation`.

- [ ] **Step 2: Write the failing math tests** in `model.test.ts`:

```ts
// Worked out in Python, apart from the app (spec 3.2). Renaissance totals, $1,000 LTV, $4 CPC.
const REFERENCE: [Horizon, Scenario, number, number, number, number, number][] = [
  // months, scenario, exposure, visits, customers, commercial value, search value
  [6, 'Low', 666.09, 42.63, 4.86, 4859.78, 170.52], [6, 'Base', 1332.18, 85.26, 9.72, 9719.57, 341.04], [6, 'High', 1998.27, 127.89, 14.58, 14579.35, 511.56],
  [12, 'Low', 1412.71, 90.41, 10.31, 10307.13, 361.65], [12, 'Base', 2825.42, 180.83, 20.61, 20614.26, 723.31], [12, 'High', 4238.13, 271.24, 30.92, 30921.40, 1084.96],
  [18, 'Low', 2362.65, 151.21, 17.24, 17237.86, 604.84], [18, 'Base', 4725.29, 302.42, 34.48, 34475.72, 1209.67], [18, 'High', 7087.94, 453.63, 51.71, 51713.58, 1814.51],
  [24, 'Low', 3564.13, 228.10, 26.00, 26003.93, 912.42], [24, 'Base', 7128.27, 456.21, 52.01, 52007.85, 1824.84], [24, 'High', 10692.40, 684.31, 78.01, 78011.78, 2737.26],
]
it.each(REFERENCE)('%i months, %s: matches the separate calculation', (horizon, scenario, exposure, visits, customers, value, search) => {
  const r = projectScenario({ ...workbook, liftPoints: DEFAULT_LIFTS[scenario], lifetimeRevenue: 1000, costPerClick: 4, rates: MODEL_RATES, horizon })
  expect(r.ramp).toHaveLength(horizon + 1)
  expect(r.finalVisibility).toBeCloseTo(workbook.baseline + DEFAULT_LIFTS[scenario] / 100, 6)
  for (const [got, want] of [[r.exposure, exposure], [r.visits, visits], [r.customers, customers], [r.commercialValue, value], [r.equivalentSearchValue, search]]) expect(got).toBeCloseTo(want!, 1)
})
it.each([[6, 0.583333], [12, 0.541667], [18, 0.527778], [24, 0.520833]] as const)('%i months: the topic factor', (horizon, factor) => {
  expect(baseTopicPriority(1000, 100, horizon)).toBeCloseTo(1000 * factor, 2)
})
it('a lift that reaches 100% early stays there to the last month', () => {
  const r = projectScenario({ ...workbook, baseline: 0.8, liftPoints: 60, rates: MODEL_RATES, horizon: 24 })
  expect(r.ramp[8].visibility).toBeCloseTo(1, 9); expect(r.ramp[24].visibility).toBe(1); expect(r.visibilityCapped).toBe(true)
})
it.each([0, 7, 12.5, 36, 1e9, NaN])('refuses a length of %s', (horizon) => {
  expect(() => projectScenario({ ...workbook, liftPoints: 20, rates: MODEL_RATES, horizon: horizon as Horizon })).toThrow(RangeError)
  expect(() => baseTopicPriority(1, 1, horizon as Horizon)).toThrow(RangeError)
})
it('no inputs, or no length on them, is 12 months', () => { expect(horizonOf(null)).toBe(12); expect(horizonOf({})).toBe(12); expect(horizonOf({ horizonMonths: 24 })).toBe(24) })
```
`workbook` is the object inside the test at `model.test.ts:49` (baseline 0.311845, demand 1,652, LTV 1,000, CPC 4). Move it to the top of the file so both tests share it.

- [ ] **Step 3: Run** `npx vitest run lib/aeo-opportunity-model/model.test.ts`. Expected: FAIL, `horizon` has no effect and `horizonOf` is undefined.

- [ ] **Step 4: Implement.** In `model.ts` remove `MODEL_MONTHS`, add the exports above and a private `MONTHS_PER_YEAR = 12` used only by `demandGrowth`. `projectScenario` and `baseTopicPriority` throw `RangeError` when the length isn't in `HORIZONS`, before building any array. In the ramp and the topic factor, `horizon` takes the place of `MODEL_MONTHS` in the same order of operations, so 12 gives bit-identical floats.

- [ ] **Step 5: Keep every caller at 12 for now.** `presentation.ts`, `gate.ts`, `contract.ts`, `sheet/parity.ts` and `step-prospect.tsx` pass or print `DEFAULT_HORIZON`. `parity.ts` keeps it for good. Existing tests add `horizon: 12` or a trailing `12`. No expected value in any existing test changes.

- [ ] **Step 6: Run** the baseline command and `npm run typecheck`. Expected: PASS, with both fingerprint pins untouched.

- [ ] **Step 7: Commit** `feat(aeo-opportunity-model): Let the model run 6, 12, 18 or 24 months`.

---

### Task 2: The length is stored, reported and saved

**Files:**
- Create: `lib/aeo-opportunity-model/horizon.ts`
- Modify: `presentation.ts:27,37,57,86,218-227,230-283`, `drafts-store.ts:13,25-30`, `inputs.ts:34-41`, `components/aeo-opportunity-model/sources-panel.tsx:23-43`, `messages.ts`
- Test: `presentation.test.ts`, `drafts-store.test.ts`, `sources-panel.test.tsx`, `app/actions/aeo-opportunity-model.test.ts`, `app/tools/new-business/aeo-opportunity-model/page.test.tsx`

**Interfaces, produces:**
```ts
// horizon.ts. The optional() goes last: with it first, zod's inferred type makes the key required and every fixture fails to typecheck.
export const horizonSchema = z.literal([...HORIZONS]).transform((v): Horizon | undefined => (v === DEFAULT_HORIZON ? undefined : v)).optional()
// DraftInputs and Assumptions both gain:  horizonMonths?: Horizon   (last key in both schemas)
export const FORECAST_LENGTH = 'Forecast length'          // messages.ts
export const monthsLabel = (months: number) => `${months} months`
```

- [ ] **Step 1: Write the failing tests.**
  - `presentation.test.ts`, `a 12 is stored as no field`: the fingerprint of a presentation built with `horizonMonths: 12` equals the live pin from Task 1, and its JSON has no `horizonMonths`.
  - `presentation.test.ts`, `each length saves its own points` for 6, 18 and 24: `report.months` is the length, every scenario has `length + 1` points ending `M{length}`, and methodology line 3 contains `across {length} months`.
  - `presentation.test.ts`, `refuses a version whose months, points or inputs disagree`: start from a 24 month presentation and parse copies with `report.months = 12`, with one point removed, and with `inputs.horizonMonths` deleted. All three fail. An old 12 month version with no field parses.
  - `presentation.test.ts` and `drafts-store.test.ts`: `0, 7, 12.5, 36, '24', null` are refused by `saveVersionSchema` and by `inputsSchema`.
  - `drafts-store.test.ts`: a draft saved at 24 reads back 24, one saved at 12 reads back with no length, a row stored before this reads back with none, and after one writer saves 24 a write at the older revision returns `conflict` and the row still says 24.
  - `sources-panel.test.tsx`: at 12 the entries equal today's. At 24 there is one more, `{ group: 'entered', label: 'Forecast length', value: '24 months', source: 'You entered' }`, after the three lifts.
  - `aeo-opportunity-model.test.ts`: for 6, 18 and 24, `saveOpportunityVersionAction(await request({ ...initial, horizonMonths }))` is ok and reopens equal to a fresh `makePresentation`. The same for one `liveRequest` at 24. A request built at 24 but sent with the length removed from `inputs` is refused and stores nothing. A 12 month new version of a 24 month one stores no length.
  - `page.test.tsx`: `?from=` a 24 month version creates a draft whose inputs carry `horizonMonths: 24`. The existing R17 test stays as written.

- [ ] **Step 2: Run** those five files. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Both schemas take `horizonMonths: horizonSchema`. `draftInputsOf` adds the key only when the version has one.
  - `buildReport` and `reportTopics` read `horizonOf(inputs)` once and pass it down. `months` is that value.
  - `savedReport.months` becomes `z.literal([...HORIZONS])` and points become `.min(7).max(25)`. `presentationSchema` gains a `superRefine` with two issues: `report.months` must equal `horizonOf(inputs)`, and each scenario must have `months + 1` points.
  - `panelEntries` adds its line only when `horizonOf(inputs)` isn't 12.

- [ ] **Step 4: Run** the baseline command and typecheck. Expected: PASS, pins untouched.

- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): Store the forecast length with the assumptions`, with this list in the body:

| Category | What could break | Mark |
|---|---|---|
| External failure | None added, no vendor call | decline |
| Operator visibility | A refused length shows as the existing input line and gate code | fix, tested |
| Bounds | The ramp loop is sized by user input | fix: only four lengths get past `projectScenario` |
| Input boundary | A typed or old value in stored JSON | fix: schema on read and write |
| State | Two tabs, one on the old length | fix: existing revision check, tested |
| Security | Nothing new is logged | decline |

---

### Task 3: The gate and the contract check the length

**Files:**
- Modify: `contract.ts:11,56,63,139,141`, `gate.ts:6,45,89-103,146,194-235`, `docs/contracts/aeo-opportunity-model/README.md`
- Regenerate: `docs/contracts/aeo-opportunity-model/`
- Test: `contract.test.ts:42`, `gate.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - `contract.test.ts`: the version is `1.1.0`, `horizonMonths` allows exactly `[6, 12, 18, 24]`, and a ramp month allows 0 to 24.
  - `gate.test.ts`: the local `build` passes `horizon: horizonOf(assumptions)`. Add `each length passes` (sample and live at 6, 12, 18 and 24 give `[]`), and these to the `ramp_points` mutations, all on a 24 month base: last point removed, one point added, and the three ramps swapped for 12 month ones.
  - `gate.test.ts`, `a length that isn't offered is a contract error and returns at once`: 7 and 1e9 placed on `inputs.horizonMonths` both report `{ code: 'contract_field', where: 'project.horizonMonths' }` as an error (`gate.ts:144-147`), through `resultGateInput` and through `runGate` alone.

- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/gate.test.ts lib/aeo-opportunity-model/contract.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.** `gate.ts` reads `horizonOf(inputs)` once, without correcting it, and uses it for `horizonMonths`, the recount, the ramp length, each expected point and the last point. `resultGateInput` already catches a model that throws. Rule text: "Each scenario's ramp has one point per month plus today, from today's visibility to today's plus the lift, capped at 100%, and final visibility is its last point." Contract notes: "the forecast length in months" at `:56`, and "One point per month plus today, month 0 to the last month of the forecast length, ..." at `:139`.

- [ ] **Step 4: Regenerate the contract.** `git rm docs/contracts/aeo-opportunity-model/schemas/aeo_opportunity/*/1.0.0.yaml`, then `npx tsx scripts/gen-aeo-opportunity-contract.ts`. In the README replace "the 13 point ramp" with "the ramp (one point per month plus today)".

- [ ] **Step 5: Run** the baseline command. Expected: PASS, `contract-yaml.test.ts` included.

- [ ] **Step 6: Commit** `feat(aeo-opportunity-model): Check the forecast length on every result`.

---

### Task 4: The picker and the labels

**Files:**
- Modify: `components/aeo-opportunity-model/messages.ts:85,190,196-201`, `guidance.tsx`, `step-assumptions.tsx:286-291,323`, `step-results.tsx:52-58,357,386`, `preview.tsx:65-73,143,269`, `topics-table.tsx:38,51`, `step-prospect.tsx:13,260`
- Test: the matching `*.test.tsx` files

**Interfaces, produces:**
```ts
export const liftHeading = (months: number) => `Visibility lift by month ${months}`   // replaces LIFT_HEADING
// COMPARE_HEAD is replaced by Task 2's monthsLabel(months)
export const topicsNote = (months: number) => `Directional, to rank topics, not a replacement for the ${months}-month totals. Each figure is an average month of the Base case, so the rows do not add up to those totals.`
export const guidanceFor = (text: string, months: number) => months === DEFAULT_HORIZON ? text : text.replace(/\bmonth 12\b/g, `month ${months}`)   // guidance.tsx
// TopicsTable and Comparison take a required `months: number`
```

- [ ] **Step 1: Write the failing tests.**
  - `step-assumptions.test.tsx`:
    - The group `Forecast length` holds four radios, `6 months` to `24 months`. A draft with no length has `12 months` checked, the heading `Visibility lift by month 12`, and the guidance text exactly as the config holds it.
    - Picking `24 months` changes the heading to `Visibility lift by month 24` and, after `wait(800)`, sends `inputs` with `horizonMonths: 24`. Going back to `12 months` sends 12, which the server drops.
    - Picking a length with a blank Low lift still saves it, and See results stays disabled.
    - The radios are disabled whenever the lift fields are read only.
    - Built-in guidance at 24 shows "month 24" and never "month 12". Guidance with no "month 12" in it is unchanged.
  - `step-results.test.tsx`, with `inputs: { ...INPUTS, horizonMonths: 24 }`: the chart gets 25 points ending `M24`, the comparison's first column head is `24 months`, the topics note says `24-month totals`, the panel shows `Forecast length`, and the save sends `horizonMonths: 24` with the fingerprint a server rebuild gives. The same checks with `INPUTS` give today's text and no `Forecast length`.
  - `preview.test.tsx`: a saved 24 month live version shows `24-month model`, the `24 months` column, the 24 month note and the panel line. The existing 12 month tests stay as written.
  - `step-prospect.test.tsx`: an existing 24 month draft shows `24-month model.`. The new-opportunity test at `:126` stays as written.
  - `topics-table.test.tsx` and `guidance.test.tsx`: pass `months`, plus one direct test of `guidanceFor`.

- [ ] **Step 2: Run** `npx vitest run components/aeo-opportunity-model`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - The picker sits first under "You set these", as a `fieldset` with a visible `legend` and the radio pills Results uses for its scenario switch (`step-results.tsx`, `SCENARIO_LEGEND`). It calls `change({ ...inputs, horizonMonths })`, so it uses the same queue as the lifts, and it's disabled on `locked`.
  - `valuesOf` carries `horizonMonths` only when the draft has one. This is the place that would otherwise save 24 as 12.
  - Results reads the length from `view.report.months`, the saved page from `report.months`, and the prospect line from `horizonOf(draft?.inputs ?? null)`.
  - Only the lift guidance goes through `guidanceFor`. Update the comment at the top of `guidance.tsx` to name that one exception.

- [ ] **Step 4: Check for leftovers:** `git grep -nE "12[- ]month|month 12|12 months|MODEL_MONTHS" -- components/aeo-opportunity-model lib/aeo-opportunity-model ':!*.test.*'`. Every hit must be the sheet code, the built-in copy of the sheet's guidance, the pre-topics fallback in `preview.tsx` or a comment that is still true.

- [ ] **Step 5: Run** the baseline command and typecheck. Expected: PASS.

- [ ] **Step 6: Commit** `feat(aeo-opportunity-model): Pick the forecast length on Assumptions`.

---

### Task 5: The hub names a length that isn't 12

**Files:**
- Modify: `lib/aeo-opportunity-model/store.ts:84-160,166-215`, `components/aeo-opportunity-model/hub.tsx:34-37,259`
- Test: `store.test.ts`, `hub.test.tsx`

**Interfaces, produces:** `HubRow.headline` becomes `{ scenario: string; label: string; value: string; months: number } | null`.

- [ ] **Step 1: Write the failing tests.**
  - `store.test.ts`: a run whose newest version is 24 months reads `months: 24`. Adding a newer 12 month version reads 12. A payload with no `report.months` reads 12. The existing "never selects the whole payload" test stays as written.
  - `hub.test.tsx`: at 24 the row reads `Base, 24 months: ` then the figure. At 12 it reads `Base: `, as today.

- [ ] **Step 2: Run** both files. Expected: FAIL.

- [ ] **Step 3: Implement.** `latest` reads `v.payload #>> '{report,months}' as headline_months`, draft rows select `null::text`, and the mapper turns it into a number with 12 when it's null. `headlineParts` adds `, ${monthsLabel(months)}` only when it isn't 12. A draft row shows no length, since it shows no headline.

- [ ] **Step 4: Run** the baseline command and typecheck. Expected: PASS.

- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): Name the forecast length on hub rows`.

---

### Task 6: See it work, then open the PR

- [ ] **Step 1: Run it locally.** Before starting, confirm the database host in `.env.local` is the dev one, not staging or production (compare hosts, print neither). Start the dev server and open a new sample opportunity.
- [ ] **Step 2: Walk each length** on the sample at desktop width and at 375 px. On Assumptions and Results check the heading, the guidance, the chart's month labels (no overlap at 25 points), the column head, the note and the panel line. Take screenshots at 12 and 24. If labels overlap at 24, fix it with the chart's own tick spacing from this page only: `LineChart` is shared with client reports.
- [ ] **Step 3: Compare 12 months with staging.** The same sample and inputs must show the same figures on every card and table. Then delete the local draft.
- [ ] **Step 4: Sheet check.** `scripts/aeo-model-sheet-parity.mts`, read only. Expected: 115 passed, 0 failed, 21 not comparable, as before.
- [ ] **Step 5: Full gate,** `make check`. Expected: typecheck, tests, the RSC check and the build all pass. Keep the raw output.
- [ ] **Step 6: Whole-branch review** by one fresh reviewer (opus). Fix every real finding test-first.
- [ ] **Step 7: Open the PR** with base `dev`. The body says what it does and why, where each number comes from, the test output, the screenshots, and these rollback steps:
  1. List drafts with a length other than 12 (read only, ids only).
  2. Send staff those draft links. Ask them to close any open tab on one, and not to open or delete it.
  3. Roll back, fix, roll forward, tell staff they're clear. Until then, don't quote the hub's figure for a saved version that isn't 12 months: the old hub doesn't name the length.
- [ ] **Step 8: Self-review comment, then the `self-reviewed` label.** Stop there. Paul reviews and I merge.

**After Tina's round, on staging:** save one version at each length and check it against a separate calculation, at desktop and 375 px. Tina confirms the second-year growth before an 18 or 24 month forecast is shown to a prospect (D3).
