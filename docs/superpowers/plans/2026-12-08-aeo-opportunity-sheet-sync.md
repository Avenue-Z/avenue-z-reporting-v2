# AEO Opportunity Model sheet link Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The tool reads its four rates, default lifts and guidance text live from the model workbook, watches the
rest of the workbook for changes it can't follow, and posts every change and problem to `#automation-alerts`.

**Architecture:** A read-only sheet client feeds a pure parser (values) and a pure fingerprint (structure). One check
function decides the outcome against a single state row in Postgres and posts to Slack. The model functions take the
rates as an argument, the page passes the accepted config to the browser, and a save carries the model id it was
reviewed on.

**Tech Stack:** Next.js 16 (App Router, `after()`), TypeScript strict, zod 4, Drizzle on Neon (PGlite in tests),
Vitest, `google-auth-library` (already a dependency, used by `lib/organic-social/ytd-sheet.ts`).

**Spec:** `docs/superpowers/specs/2026-12-08-aeo-opportunity-sheet-sync-design.md` (approved 2026-12-08). Review
minors: `docs/superpowers/specs/2026-12-08-aeo-opportunity-sheet-sync-review-log.md`.

## Global Constraints

- Start only after PR #710 has merged to `dev`. Cut `feat/aeo-opportunity-sheet-sync` from `dev`. One PR into `dev`.
- **Read-only, always (D3).** Scope `https://www.googleapis.com/auth/spreadsheets.readonly` only. `GET` only, to
  `https://sheets.googleapis.com/v4/spreadsheets/{id}/values/{range}` and `https://sheets.googleapis.com/v4/spreadsheets/{id}`
  only. No task, script or test ever writes to, formats, shares or protects the sheet.
- **No new math (D3).** `projectScenario`, `allocateDemand` and `baseTopicPriority` keep their formulas exactly. Only
  where the four rates come from changes. The Renaissance and Now Sports tests in `model.test.ts` must pass unchanged
  in their expected values.
- Sheet ID `1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w`, from env `AEO_MODEL_SHEET_ID`. Slack channel from env
  `AEO_MODEL_SLACK_CHANNEL_ID` (production: `C0C0RTD0RHA`). Bot token `SLACK_BOT_TOKEN`. Kill switch
  `AEO_MODEL_SHEET_SYNC=off`.
- Built-in rates: growth 0.475, Ahrefs factor 0.2, visit rate 0.064, conversion rate 0.114. Built-in lifts 10/20/30.
- Bounds: lifts 0 to 1 each (fractions in the sheet), Low ≤ Base ≤ High, stored as points ×100 rounded to 2
  decimals. Growth 0 to 2. Ahrefs factor, visit rate, conversion rate above 0 and up to 1. Guidance 1 to 600
  characters after the prefix `Note to new biz team:` is removed (case-insensitive). Rates rounded to 6 decimals on
  accept.
- Horizon (`Forecast Horizon (months)`, column B) must be the number 12. Market (`Market / Country`, column B) must be
  the text `US` after trimming.
- Model id: SHA-256 hex of `JSON.stringify([growth, ahrefsFactor, visitRate, conversionRate])`, rounded rates, in
  that order.
- Never in Slack, a log line or a committed file: the service account key, tokens, prospect data, or formula and cell
  text. Slack carries labels, model values and places (`Monthly Model column D`, `Inputs!C16`).
- Timeouts: each sheet read 15 s including the token, one retry on 429 or 5xx after `min(Retry-After, 5)` s (2 s if
  absent). Reads together under 60 s. Slack 10 s. Lease 2 minutes.
- Copy, exact: save refusals "Couldn't read the model settings. Try again." and "The model was updated from the
  sheet while this page was open. Reload to see the new numbers." Page fallback "Couldn't read the latest model
  settings. Showing the built-in values." Saved version "The model has changed since this version was saved." Staff
  notice "The model sheet changed on {Mon D} in a way the tool can't follow yet. Results still use the model checked
  on {Mon D}."
- Writing in code comments and copy: no em or en dashes, no semicolons in prose, straight quotes in new strings.
- Run tests with `PATH=$HOME/.nvm/versions/node/v20.20.1/bin:$PATH npx vitest run <file>`. Typecheck with
  `npx tsc --noEmit`, lint with `npx eslint <files>`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Stage files by name.

## Rulings made while planning (from measurement or the review log)

- **Typed values watched on the calculation tabs (minor 24).** Measured 2026-12-08: Model Data's typed cells hold
  prospect text (column T "Notes", column H "Profound Head Term", per row). So on Model Data, Monthly Model and Topic
  View only rows 1 to 4 are watched by value, plus Monthly Model columns A and B from row 5 (the month numbers the
  formulas read as `$B5`). The pin and Slack never hold prospect rows.
- **A formula typed over is still caught (Paul, #712).** On those three tabs, any typed non-empty value below row 4 in
  a column that holds a formula below row 4 is recorded by **address only, never its value**. Today there are none, so
  the pin's list is empty. Typing a number over one Model Data formula adds an address and raises an alert, which keeps
  spec section 11's "Model Data formulas overwritten with values" row true. Columns with no formulas (T, H) stay
  unwatched.
- **Inputs exclusions follow the labels, not fixed cells (Paul, #712, blocking).** The parser finds rows by label, so
  the cells left out of the watch are found the same way. After a row insert, the prospect's cells stay excluded, a
  re-pin holds no prospect data, and a new prospect never alerts.
- **`baseTopicPriority` takes no rates.** It reads none (`model.ts:120-122`), so it is not changed.
- **`ytd-sheet.ts` is not touched (minor 20).** It is on live Organic Social client paths. The new client has its own
  `GoogleAuth` with the same scope.
- **Rates are a required argument (minor 14),** not a default, so no caller can silently fall back to built-in.
- **Page-load check (minor 17).** The page reads the config, then schedules the check in `after()`. If that check
  accepts new rates, that page's next save gets the reload message. That is the intended guard, so no change.
- **LTV and CPC fault claim (minor 21).** B20:B21 are per-prospect and unwatched, so spec section 6's "and LTV and CPC
  hold text" sentence is wrong. Task 10 removes it.

## Review Focus

1. A rate cell formatted as a percent: Sheets' `UNFORMATTED_VALUE` returns 0.475, which must be accepted. Text
   "47.5%" must be refused. Pinned in Task 3.
2. A label with a non-breaking space or trailing colon pasted from a doc: labels match after replacing ` ` with a
   space, trimming, and removing one trailing `:`. Pinned in Task 3.
3. The migration not yet applied where the code runs (table missing): the page shows the built-in fallback notice and
   never crashes, and the check logs `reason=state-read` and stops. Pinned in Tasks 7 and 9.
4. Two clicks on **Check the sheet now** in a row: the second shows "A check is already running." Pinned in Task 8.
5. Staging, where `AEO_MODEL_SLACK_CHANNEL_ID` is unset: the check runs, nothing posts, and the posted markers stay
   unchanged so production behaviour is unaffected. Pinned in Task 7.

---

### Task 1: Rates become an argument of the model

**Files:**
- Modify: `lib/aeo-opportunity-model/model.ts`, `lib/aeo-opportunity-model/presentation.ts` (`savedSource`,
  `buildReport`), `components/aeo-opportunity-model/preview.tsx`, `app/actions/aeo-opportunity-model.ts`
- Test: `lib/aeo-opportunity-model/model.test.ts`, plus every caller listed below

**Interfaces:**
- Produces: `export interface ModelRates { annualDemandGrowth: number; ahrefsDemandFactor: number; visitRate: number; conversionRate: number }`
  in `model.ts`. `MODEL_RATES: ModelRates` stays as the built-in rates.
  `allocateDemand(groups: readonly DemandGroup[], rates: ModelRates)`,
  `projectScenario(args: { ...existing, rates: ModelRates })`,
  `buildReport(source: ReportSource, inputs: ..., rates: ModelRates)`,
  `savedSource(evidence: Evidence, rates: ModelRates)`.

- [ ] **Step 1: Write the failing test** in `model.test.ts`:

```ts
it('uses the rates it is given', () => {
  const base = { baseline: 0.311845, monthlyDemand: 1652, liftPoints: 10, lifetimeRevenue: 1000, costPerClick: 4 }
  const builtIn = projectScenario({ ...base, rates: MODEL_RATES })
  expect(builtIn.customers).toBeCloseTo(10.307131934210094, 9)
  const doubled = projectScenario({ ...base, rates: { ...MODEL_RATES, visitRate: 0.128 } })
  expect(doubled.visits).toBeCloseTo(builtIn.visits! * 2, 9)
  expect(allocateDemand([group('B', 1, null, 500)], { ...MODEL_RATES, ahrefsDemandFactor: 0.5 }).monthlyDemand).toBe(250)
})
```

- [ ] **Step 2: Run it.** Expected: FAIL (`rates` is ignored, so `doubled.visits` equals `builtIn.visits`).
- [ ] **Step 3: Replace every `MODEL_RATES.` read inside `allocateDemand`, `projectScenario` and the methodology
  sentences of `buildReport` with the `rates` argument.** Methodology text keeps its fixed source names. Pass
  `MODEL_RATES` at every existing caller for now: `presentation.ts:75` (via `savedSource`), `preview.tsx:239,259`,
  `app/actions/aeo-opportunity-model.ts:86`, `app/actions/aeo-opportunity-model.test.ts:57,99,183,197,239`,
  `components/aeo-opportunity-model/evidence-step.test.tsx:209`, `components/aeo-opportunity-model/preview.test.tsx:115,117`,
  `lib/aeo-opportunity-model/model.test.ts`, `evidence.test.ts:33,35,50`, `vendors/adapters.test.ts:285`,
  `presentation.test.ts:11,13`. (Line numbers as of `0756f653`, re-find them after #710.)
- [ ] **Step 4: Run** `npx vitest run lib/aeo-opportunity-model components/aeo-opportunity-model app/actions` and
  `npx tsc --noEmit`. Expected: all pass, with every existing expected value unchanged.
- [ ] **Step 5: Commit** `refactor(aeo-opportunity-model): pass the model rates in instead of importing them`.

### Task 2: Model config and model id

**Files:**
- Create: `lib/aeo-opportunity-model/sheet/config.ts`, `lib/aeo-opportunity-model/sheet/model-id.ts`
- Test: `lib/aeo-opportunity-model/sheet/config.test.ts`

**Interfaces:**
- Produces (`config.ts`, browser-safe): `modelConfigSchema` (zod) for
  `ModelConfig = { rates: ModelRates; lifts: Record<Scenario, number>; guidance: { lift: string; ltv: string; cpc: string } }`.
  `BUILTIN_CONFIG: ModelConfig` (rates `MODEL_RATES`, lifts `DEFAULT_LIFTS`, guidance = the three hint strings from
  #710 as they are in `preview.tsx` at the time, moved here). `roundRate(n: number): number` (6 decimals),
  `liftPoints(fraction: number): number` (×100, 2 decimals).
- Produces (`model-id.ts`, server only, `node:crypto`): `modelId(rates: ModelRates): string`, `BUILTIN_MODEL_ID: string`.

- [ ] **Step 1: Write the failing tests:**

```ts
expect(modelId({ conversionRate: 0.114, visitRate: 0.064, ahrefsDemandFactor: 0.2, annualDemandGrowth: 0.475 })).toBe(BUILTIN_MODEL_ID)
expect(modelId({ ...MODEL_RATES, visitRate: 0.0640000001 })).toBe(modelId({ ...MODEL_RATES, visitRate: roundRate(0.0640000001) }))
expect(modelId({ ...MODEL_RATES, visitRate: 0.07 })).not.toBe(BUILTIN_MODEL_ID)
expect(BUILTIN_MODEL_ID).toMatch(/^[a-f0-9]{64}$/)
expect(liftPoints(0.07)).toBe(7)
expect(liftPoints(0.29)).toBe(29)
expect(modelConfigSchema.parse(BUILTIN_CONFIG)).toEqual(BUILTIN_CONFIG)
```

- [ ] **Step 2: Run.** Expected: FAIL, modules missing.
- [ ] **Step 3: Implement.** `modelId` hashes `JSON.stringify([g, f, v, c].map(roundRate))`. Move the three hint
  strings from `preview.tsx` into `BUILTIN_CONFIG.guidance` and import them back so the page reads the same today.
- [ ] **Step 4: Run** the test file and `preview.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): model config and a model id from the four rates`.

### Task 3: Inputs parser

**Files:**
- Create: `lib/aeo-opportunity-model/sheet/parse-inputs.ts`, `lib/aeo-opportunity-model/sheet/problems.ts`,
  `lib/aeo-opportunity-model/sheet/fixtures/inputs-2026-12-08.json`
- Test: `lib/aeo-opportunity-model/sheet/parse-inputs.test.ts`

**Interfaces:**
- Produces (`problems.ts`): `type SheetProblem = { kind: 'value' | 'structure' | 'range' | 'unreadable'; key: string; message: string; detail?: string }`.
  `message` is Slack-safe (labels, model values, places). `detail` is developer-only and never posted or logged.
- Produces: `parseInputs(rows: unknown[][]): { ok: true; config: ModelConfig } | { ok: false; problems: SheetProblem[] }`.
  `rows` is the `values` array of `GET .../values/'Inputs'!A1:E1000?valueRenderOption=UNFORMATTED_VALUE`.

Label rule: column A of each row, ` ` replaced by a space, trimmed, one trailing `:` removed, compared
case-insensitively to: `Visibility lift to target (percentage points)` (B, C, D numbers, E guidance),
`Annual AI demand growth` (B), `Ahrefs-to-AI demand factor` (B), `AI recommendation visit rate` (B),
`AI referral traffic conversion rate` (B), `Revenue per converted customer ($)` (E guidance),
`Equivalent search value per visit ($)` (E guidance), `Forecast Horizon (months)` (B), `Market / Country` (B). Every
problem is collected (not just the first), so one Slack message lists them all. Problem `key` is the label, so the
same problem keeps the same key across checks.

- [ ] **Step 1: Save the fixture.** One read-only `values.get` of `'Inputs'!A1:E1000` with `UNFORMATTED_VALUE`. Blank
  B4, B5, B6, B8, B10, B20 and B21 (prospect details) before saving. Commit nothing else from the sheet.
- [ ] **Step 2: Write the failing tests:** today's fixture gives `rates` equal to `MODEL_RATES`, lifts 10/20/30, guidance
  without the `Note to new biz team:` prefix. Then one test per value row of spec section 11, each built by editing
  the fixture: label renamed (missing), label twice (ambiguous), 47.5 growth (out of range), `"47.5%"` (not a number),
  Base below Low, blank cell, `"#VALUE!"`, `"#REF!"`, horizon 6, market `"UK"`, guidance of 601 characters, empty
  guidance. Plus Review Focus 1 (`0.475` accepted) and 2 (`"Annual AI demand growth: "` matched). Every refusal
  asserts `ok: false` and the exact `key`, and a fixture with two bad values returns two problems.
- [ ] **Step 3: Run.** Expected: FAIL, module missing.
- [ ] **Step 4: Implement `parseInputs`** with one zod schema for the assembled values. Rates through `roundRate`,
  lifts through `liftPoints`.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(aeo-opportunity-model): parse the model values from the sheet by label`.

### Task 4: Structure fingerprint

**Files:**
- Create: `lib/aeo-opportunity-model/sheet/structure.ts`, `lib/aeo-opportunity-model/sheet/structure.json` (committed as
  `null` until the pin can be generated in Task 10, the build's ruling R2)
- Modify: `lib/aeo-opportunity-model/sheet/parse-inputs.ts` (export the label table and row finder below, and have
  `parseInputs` use them, so the parser and the watch can never disagree about which row is which)
- Test: `lib/aeo-opportunity-model/sheet/structure.test.ts`, `lib/aeo-opportunity-model/sheet/parse-inputs.test.ts`

**Interfaces:**
- Produces: `type SheetGrid` (the subset of a `spreadsheets.get` answer with
  `fields=namedRanges(name,range),sheets(properties(title,gridProperties(columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue))))`).
  `normalizeFormula(formula: string): string` given the formula's own row and column,
  `fingerprint(grid: SheetGrid): Structure`, `structureHash(s: Structure): string`,
  `diffStructure(pinned: Structure, current: Structure): { places: string[]; total: number; problems: SheetProblem[] }`
  (at most 20 places, `total` counts all).
- `Structure` = `{ tabs: { title: string; columns: number }[]; namedRanges: string[]; formulas: Record<string, string[]>; values: Record<string, unknown>; overwritten: string[] }`,
  `formulas` keyed `Tab!D` (sorted distinct normalized formulas), `values` keyed `Tab!A1`, `overwritten` a sorted list
  of addresses only.
- Produces (`parse-inputs.ts`): `normalizeLabel(raw: unknown): string` (the Task 3 label rule),
  `INPUT_ROWS: readonly { label: string; excluded: 'B:Z' | 'B' | 'B:E' | 'B,E' }[]` and
  `findInputRows(columnA: unknown[]): Map<string, number[]>` (normalized label to the 1-based rows it appears on).

Watched typed values on `Inputs`: every cell in A:Z except, on each row found by its label:

| Label | Left out | Why |
|---|---|---|
| Project Name, Brand Name, Brand Domain, Selected Scenario, Peec Snapshot Date | B:Z | per prospect |
| Market / Country, Forecast Horizon (months) | B | checked by the parser |
| Visibility lift to target (percentage points) | B:E | read live |
| Annual AI demand growth, Ahrefs-to-AI demand factor, AI recommendation visit rate, AI referral traffic conversion rate | B | read live (C:D and the E source note stay watched) |
| Revenue per converted customer ($), Equivalent search value per visit ($) | B and E | B per prospect, E read live |

Column A is always watched, so a renamed label is an alert as well as a parser refusal.

Other tabs: Model Data, Monthly Model and Topic View rows 1 to 4 by value, Monthly Model A5:B1000 by value, and
`overwritten` (the ruling above). Peec Snapshot, Profound Demand and Ahrefs Context: row 4. Formulas on every tab.

Normalization: in each A1 reference (optional `Tab!` or `'Tab'!` prefix, then `$?COL$?ROW`, also each end of a range),
a part without `$` becomes `C[n]` or `R[n]`, the offset from the formula's own cell, and a `$` part is kept as
written. Text inside double quotes is never touched. Bare numbers are never touched. **A token followed by `(` is a
function name, not a reference** (`LOG10`, `ATAN2`, `DAYS360`, `DEC2BIN`), and a column past `XFD` is never a
reference (Paul, #712).

- [ ] **Step 1: Write the failing tests:**

```ts
expect(normalizeFormula("='Peec Snapshot'!A5", 5, 'A')).toBe(normalizeFormula("='Peec Snapshot'!A6", 6, 'A'))
expect(normalizeFormula("=SUM('Model Data'!$Q$5:$Q$104)*(1+Inputs!$B$16)^($B16/Inputs!$B$9)", 16, 'C'))
  .toContain('Inputs!$B$16')
expect(normalizeFormula('=D15*2+16', 16, 'E')).toBe('=R[-1]C[-1]*2+16')
expect(normalizeFormula('=IF(A5="B16","Low","")', 5, 'C')).toContain('"B16"')
expect(normalizeFormula('=LOG10(A5)', 5, 'B')).toBe(normalizeFormula('=LOG10(A6)', 6, 'B'))
expect(normalizeFormula('=ATAN2(A5,B5)+DAYS360(C5,D5)', 5, 'E')).toContain('ATAN2(')
```

  Label exclusions, on a grid fixture with today's Inputs labels and a fake prospect in B4:B6, B8, B10, B20 and B21:
  no fake prospect value appears in `fingerprint(grid).values`. Then insert one row above row 4 (every Inputs row moves
  down one): `diffStructure` reports changes (expected), and `fingerprint` of the moved grid still holds no fake
  prospect value. Then change only the fake prospect values in the moved grid: no change. `parseInputs` on the moved
  values still returns today's rates. A label renamed is a change at its column A address.

  Overwritten formulas: a number typed into `Model Data!E12` (a formula column) adds `Model Data!E12` to `overwritten`
  and the diff names it as `Model Data!E12 (typed over a formula)`, with no value in the message or the pin. Text in
  `Model Data!T12` and `Model Data!H12` changes nothing.

  Then, on a small hand-built `SheetGrid`: identical grids diff to nothing. A changed formula in one cell, an added tab,
  a renamed tab, a changed header, a typed value in `Inputs!C16`, a new named range and a wider tab each produce the
  right place. A Model Data formula dragged to row 300 and new evidence rows below row 4 produce nothing. A typed value
  in `Model Data!T7` produces nothing. 25 changed places give 20 `places` and `total` 25. No `message` contains a
  formula or cell text (`detail` may).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** with one tokenizer pass that skips quoted text. `structureHash` is SHA-256 of
  `JSON.stringify` with sorted keys.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): fingerprint the sheet's formulas and labels`.

### Task 5: Read-only sheet client

**Files:**
- Create: `lib/aeo-opportunity-model/sheet/read.ts`
- Test: `lib/aeo-opportunity-model/sheet/read.test.ts`

**Interfaces:**
- Produces: `class SheetReadError extends Error { reason: 'range' | 'auth' | 'no-key' | 'bad-key' | '403' | '404' | 'rate' | 'server' | 'timeout' | 'network' | 'malformed' }`.
  `readModelSheet(sheetId: string, deps?: { fetch?: typeof fetch; token?: (signal: AbortSignal) => Promise<string>; sleep?: (ms: number) => Promise<void>; now?: () => number }): Promise<{ inputs: unknown[][]; grid: SheetGrid }>`.
  Both reads start together. If either throws, the whole call throws that read's error (a `range` error wins over
  others).
- HTTP 400 gives `range`. 401 gives `auth`. 429 and 5xx retry once, then `rate` or `server`.

- [ ] **Step 1: Write the failing tests** with a fake `fetch` that records every call:
  - D3: every call is `GET`, no body, URL starts with `https://sheets.googleapis.com/v4/spreadsheets/<id>/values/`
    or equals `https://sheets.googleapis.com/v4/spreadsheets/<id>?fields=...`. The `GoogleAuth` is built with
    exactly `['https://www.googleapis.com/auth/spreadsheets.readonly']` (assert through a spy on the constructor).
  - 429 with `Retry-After: 30` sleeps 5000 ms, then succeeds. 503 with no header sleeps 2000 ms. A second 503 throws
    `server`. 400 throws `range` with no retry. A body that is not JSON throws `malformed`.
  - A token that never resolves throws `timeout` at 15 s (fake timers). Values read ok and structure read times out
    throws `timeout`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Each read under its own 15 s `AbortController` that also covers the token. Key from
  `GOOGLE_SERVICE_ACCOUNT_KEY` (base64 JSON, as `ytd-sheet.ts:79-85` reads it). `cache: 'no-store'`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): read-only Sheets client for the model workbook`.

### Task 6: Slack poster

**Files:**
- Create: `lib/aeo-opportunity-model/sheet/slack.ts`
- Test: `lib/aeo-opportunity-model/sheet/slack.test.ts`

**Interfaces:**
- Produces: `postSlack(text: string, deps?: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv }): Promise<'ok' | 'failed' | 'off'>`.
  `'off'` when `AEO_MODEL_SLACK_CHANNEL_ID` or `SLACK_BOT_TOKEN` is unset (logs `[aeo-model-sheet] slack off`).
  Failures log one line with `reason=slack-http-<status>`, `slack-<error>` or `slack-timeout`, never the text or token.

- [ ] **Step 1: Failing tests:** ok body gives `'ok'`, `{ ok: false, error: 'not_in_channel' }` gives `'failed'` and
  logs `reason=slack-not_in_channel`, a hang gives `'failed'` at 10 s, missing channel gives `'off'` with no fetch.
- [ ] **Step 2: Run.** FAIL. **Step 3: Implement.** **Step 4: Run.** PASS.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): Slack poster that reports whether the post landed`.

### Task 7: State table, store and the check

**Files:**
- Create: `drizzle/0037_aeo_model_sheet_state.sql` (via `npm run db:generate`, renamed to this tag, journal entry 37),
  `lib/aeo-opportunity-model/sheet/state-store.ts`, `lib/aeo-opportunity-model/sheet/check.ts`,
  `lib/aeo-opportunity-model/sheet/messages.ts`
- Modify: `lib/db/schema.ts` (after `aeoOpportunityPitchSetups`)
- Test: `lib/aeo-opportunity-model/sheet/state-store.test.ts` (PGlite, as `setup-store.test.ts`),
  `lib/aeo-opportunity-model/sheet/check.test.ts`

**Interfaces:**
- Table `aeo_model_sheet_state`: `id integer primary key check (id = 1)`, `config jsonb`, `model_id text`,
  `accepted_at timestamptz`, `checked_at timestamptz`, `ok_at timestamptz`, `consecutive_failures integer not null default 0`,
  `lease_until timestamptz`, `structure_hash text`, `problems jsonb not null default '[]'`, `posted_problems_hash text`,
  `posted_config jsonb`. No row until the first check.
- Store: `readSheetState(): Promise<SheetState | null>`, `takeLease(now: Date): Promise<Date | null>` (upsert, succeeds
  only when no row or `lease_until < now`, returns the new `lease_until`), `releaseLease(own: Date)` (only
  `where lease_until = own`, minor 22), `writeCheck(next: Omit<SheetState, 'leaseUntil' | 'postedProblemsHash' | 'postedConfig'>)`,
  `markPosted(fields: { postedProblemsHash?: string; postedConfig?: ModelConfig })`.
- Check: `runSheetCheck(deps: CheckDeps, now: Date): Promise<CheckReport>` with
  `CheckDeps = { env, read: typeof readModelSheet, pinned: Structure, store, post: typeof postSlack, log }` and
  `CheckReport = { outcome: 'skipped-off' | 'skipped-lease' | 'state-read-failed' | 'unchanged' | 'accepted' | 'refused' | 'frozen' | 'range' | 'unreadable'; problems: number; posted: 'ok' | 'failed' | 'off' | 'none' }`.
- Messages (`messages.ts`): `problemsMessage(problems: SheetProblem[], keptSince: Date): string`,
  `changesMessage(from: ModelConfig, to: ModelConfig): string`, `resolvedMessage(): string`. Copy follows spec
  section 8's examples. Guidance edits read "Lift guidance changed", "LTV guidance changed", "CPC guidance changed",
  never the text.

Order inside `runSheetCheck`: kill switch (`AEO_MODEL_SHEET_SYNC=off`: log `[aeo-model-sheet] sync off`, return
`skipped-off`, no Google call, minor 19) → take lease (null: `skipped-lease`) → read state (throws: log
`reason=state-read`, release, return) → `read` under 60 s for the reads only (minor 23) → parse and fingerprint →
outcome per spec section 7 (structure problem freezes values, both reads must succeed, `range` posts at once, other
failures post on the third in a row) → `writeCheck` → post problems if their hash differs from
`posted_problems_hash`, post changes if `config` differs from `posted_config` (fill `posted_config` silently when it is
null) → `markPosted` only on `'ok'` → `releaseLease` in `finally`.

- [ ] **Step 1: Store tests (PGlite):** lease taken once, a second `takeLease` before expiry gets null, after expiry
  gets a lease, `releaseLease` with a stale value leaves the newer lease, `writeCheck` then `readSheetState` round
  trips, a missing table makes `readSheetState` throw (Review Focus 3).
- [ ] **Step 2: Check tests** with fakes, one per row of spec section 7 and the value and read rows of section 11,
  plus: a valid change with an open structure problem stays frozen. Values ok and structure read `timeout` keeps the
  config and counts one failure. A `range` error posts at once. Two failures post nothing and the third posts. The same
  open problem on the next check posts nothing. A lift-only and a guidance-only edit each post. A failed post leaves
  `posted_*` unchanged and the next check posts the same old → new. First accepted check with `posted_config` null
  posts nothing. `post` returning `'off'` leaves markers unchanged (Review Focus 5). A revert to earlier rates gives the
  old model id and `accepted_at` = now. Kill switch calls neither `read` nor `takeLease`. A thrown `read` still releases
  the lease. Message tests: no message contains a value from any `detail`.
- [ ] **Step 3: Run.** FAIL. **Step 4: Generate the migration, implement store, messages and check.**
- [ ] **Step 5: Run** both files. PASS. Also `npx drizzle-kit check`.
- [ ] **Step 6: Commit** `feat(aeo-opportunity-model): sheet check with state, lease and change posts`.

### Task 8: Ways the check runs

**Files:**
- Create: `app/api/aeo-opportunity-model/sheet-check/route.ts`, `lib/aeo-opportunity-model/sheet/run.ts`,
  `components/aeo-opportunity-model/sheet-check-button.tsx`
- Modify: `vercel.json` (cron `{ "path": "/api/aeo-opportunity-model/sheet-check", "schedule": "50 * * * *" }`),
  `app/actions/aeo-opportunity-model.ts` (new action), `app/tools/new-business/settings/page.tsx`
- Test: `app/api/aeo-opportunity-model/sheet-check/route.test.ts`, `app/actions/aeo-opportunity-model.test.ts`,
  `app/tools/new-business/settings/page.test.tsx`

**Interfaces:**
- `run.ts`: `checkModelSheet(now?: Date): Promise<CheckReport>` wires the real deps (pin from `structure.json`).
  `checkIfStale(checkedAt: Date | null, now: Date): boolean` (true when null or older than 1 hour).
- Route: `GET`, `dynamic = 'force-dynamic'`, `maxDuration = 120`, `CRON_SECRET` exactly as
  `app/api/tech-audit/sweep/route.ts:20-25`. Returns the report as JSON, fixed text on a throw.
- Action: `checkModelSheetNowAction(): Promise<{ ok: true; outcome: CheckReport['outcome'] } | { ok: false; error: string }>`.
  `authorizeWrite()` plus `access.admin` (re-read through `outboundAccess`), refused "Access denied." for non-admins.
  `skipped-lease` returns `{ ok: false, error: 'A check is already running.' }`.
- Button: shows the last checked time, the open problems' messages, and the action's result. Rendered on the Settings
  page for admins only.

- [ ] **Step 1: Failing tests:** route refuses a missing and a wrong `CRON_SECRET` (401) and returns 500 when it is
  unset. Action refuses a non-admin, returns the outcome for an admin, and returns the lease message when the lease is
  held (Review Focus 4). Settings page renders the button with the stored problem messages.
- [ ] **Step 2: Run.** FAIL. **Step 3: Implement.** **Step 4: Run.** PASS.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): hourly cron and an admin button to check the sheet`.

### Task 9: The tool uses the accepted config

**Files:**
- Create: `lib/aeo-opportunity-model/sheet/current.ts`
- Modify: `lib/aeo-opportunity-model/presentation.ts`, `app/tools/new-business/aeo-opportunity-model/page.tsx`,
  `components/aeo-opportunity-model/preview.tsx`, `app/actions/aeo-opportunity-model.ts`
- Test: `lib/aeo-opportunity-model/sheet/current.test.ts`, `lib/aeo-opportunity-model/presentation.test.ts`,
  `app/actions/aeo-opportunity-model.test.ts`, `components/aeo-opportunity-model/preview.test.tsx`,
  `components/aeo-opportunity-model/evidence-step.test.tsx`, `app/tools/new-business/aeo-opportunity-model/page.test.tsx` (create)

**Interfaces:**
- `current.ts`: `readCurrentModel(): Promise<{ ok: true; config: ModelConfig; id: string; notice: string | null; checkedAt: Date | null } | { ok: false }>`.
  No row gives `BUILTIN_CONFIG` and `BUILTIN_MODEL_ID`. `notice` is the staff notice when a `structure`, `range` or
  `unreadable` problem is open, or "Model sync is switched off. Results use the model checked on {Mon D}." when the kill
  switch is on (minor 19).
- `presentation.ts`: `modelRatesSchema = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/), rates: <four numbers> })`,
  added as `modelRates: modelRatesSchema.optional()` to both version objects. `makePresentation(prospect, inputs, report, source, modelRates)`
  (`source` may be `undefined`). `saveVersionSchema` gains `modelId: z.string().regex(/^[a-f0-9]{64}$/)`.
- Page passes `model: { config, id, notice, fallback: boolean }` to `OpportunityModelPreview` as plain data, and after
  rendering calls `after(() => checkIfStale(checkedAt, new Date()) && checkModelSheet())` (on a failed read too, with `checkedAt` null) with errors logged, never thrown.
- Preview: rates from `model.config.rates` in `buildReport`, `savedSource` and `makePresentation(..., { id: model.id, rates })`.
  Lift defaults and the Reset button from `model.config.lifts`. Hints from `model.config.guidance`. Sends `modelId`
  with the save. Shows `notice`, the fallback line, and on a reopened version "The model has changed since this version
  was saved." when its `modelRates?.id ?? BUILTIN_MODEL_ID` differs from `model.id`.
- Action: reads `readCurrentModel()` before the pitch check. `{ ok: false }` returns "Couldn't read the model
  settings. Try again." An id different from `modelId` returns the reload message. Otherwise it builds with the
  current rates and writes `modelRates`.

- [ ] **Step 1: Failing tests:**
  - Save parity: for the sample and for a live evidence fixture, on `BUILTIN_CONFIG` and on rates with
    `visitRate: 0.07`, the browser's fingerprint (`evidence-step.test.tsx:209` pattern) equals the server's.
  - Action: read fails gives the read message, id mismatch gives the reload message, page on built-in fallback with
    stored rates equal to built-in saves, a version 2 saved with `modelRates` reopens on its pitch and passes the
    "Prepare another version" pitch check, a stored version without `modelRates` still parses.
  - Preview: hints and lift defaults come from a non-built-in config, Reset uses its lifts, the notice and the fallback
    line render, "The model has changed" shows only when the rate ids differ.
  - Page: `readCurrentModel` failing renders the fallback line (Review Focus 3), a stale state schedules one `after()`.
- [ ] **Step 2: Run.** FAIL. **Step 3: Implement.** **Step 4: Run** the whole AEO suite and `npx tsc --noEmit`. PASS.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): results use the model accepted from the sheet`.

### Task 10: Pin, setup notes and verification

**Files:**
- Create: `scripts/aeo-model-sheet-pin.mts` (read-only: calls `readModelSheet` and writes `structure.json`, refuses to
  run without `AEO_MODEL_SHEET_ID`), `lib/aeo-opportunity-model/sheet/structure.json`
- Modify: `.env.example` (`AEO_MODEL_SHEET_ID`, `AEO_MODEL_SLACK_CHANNEL_ID`, `AEO_MODEL_SHEET_SYNC`), `CLAUDE.md` known follow-ups (one short entry: the pin needs
  re-running when the team fixes the workbook's own Base and High formulas)
- Test: `lib/aeo-opportunity-model/sheet/structure.test.ts` (pin test)

- [ ] **Step 1: Pin test** (no recorded grid is committed, it would carry prospect rows): `structure.json` is `null` or
  a valid `Structure` that holds no
  Model Data, Monthly Model or Topic View value below row 4 apart from Monthly Model A:B (scan its keys), and no
  `Inputs` cell that `findInputRows` and `INPUT_ROWS` leave out (scan its keys against the labels in its own `Inputs!A` entries, which are always watched).
  `overwritten` is empty. The pin script refuses to write when `parseInputs` on the same read is not `ok`, so a pin is
  never taken while a label is missing and its row's prospect cells would be watched.
- [ ] **Step 2: Generate the pin** once the service account can read the sheet (setup step 1, my action). If
  it can't yet, stop here and report: everything else ships with `structure.json` as `null`, the check logs
  `reason=403` while the read fails, and once it reads, the missing pin is an open structure problem (spec section 11).
- [ ] **Step 3: Run** the full suite, `npx tsc --noEmit`, `npx eslint` on every changed file, and scan new files for
  dashes, semicolons in prose and curly quotes.
- [ ] **Step 4: Dev check**, only after my written go to apply `0037` on dev: run `checkModelSheet()` through `npx tsx --env-file=.env.local`
  with `AEO_MODEL_SLACK_CHANNEL_ID` unset. Expected: outcome `accepted`, no post, rates equal built-in, structure
  matches. Then open the tool on dev and confirm the numbers are unchanged from staging's 14.39% example.
- [ ] **Step 5: Commit, push, open the PR** into `dev` titled `feat(aeo-opportunity-model): live sheet link and change alerts → dev`.
