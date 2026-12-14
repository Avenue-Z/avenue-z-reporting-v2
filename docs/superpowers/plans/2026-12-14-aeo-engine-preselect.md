# Engine pre-select Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pitch with no saved scope opens with the Peec engines that have answers ticked and tagged "Has answers".

**Architecture:** One new Peec read (`/reports/brands` by `model_channel_id`) feeds the server's default scope and the
picker. The default is still built by the pure `defaultScope`. The client keeps the list, sorts the picker by it, and
saves the shown scope before suggest when the pitch has no setup.

**Tech Stack:** Next.js 16 server actions, TypeScript, zod, vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-14-aeo-engine-preselect-design.md`. Review log with MINOR items:
`docs/superpowers/specs/2026-12-14-aeo-evidence-hardening-review-log.md` (items 1 to 6, 14, 15 belong here).

**Branch:** `feat/aeo-engine-preselect` off `dev`, worktree `~/code/worktrees/aeo-opportunity-model-feat-aeo-engine-preselect`.
PR into `dev`, title ending "→ dev". It must stand alone (no dependency on the Profound cache PR).

## Global Constraints

- `MAX_CHANNELS = 20` is unchanged (`lib/aeo-opportunity-model/setup.ts:16`).
- `ENGINES_BUDGET_MS = 10_000`. The read uses `client.limited(ENGINES_BUDGET_MS, MAX_ROWS)`.
- Tag text, exact: `Has answers` (spec 7, D1). Engines without answers are listed after, never hidden (D2).
- The order of `channelIds` sent or saved is always `pitch.channels` order, whatever the display order.
- A saved scope is never re-read or changed by this work. Opening a saved pitch makes no new Peec call.
- `setup.ts` keeps no server imports (`setup.ts:3`).
- Log lines carry a fixed code and the pitch id, never prompt text, a token or a raw error message.
- Copy: no em or en dashes, no semicolons in user-facing strings.

## Review Focus

1. A Peec row whose `model_channel` is null or missing: skipped, as the outbound snapshot does (`lib/aeo-outbound/pull.ts:152`), not a refusal (review log item 1). Test in Task 1.
2. An engine with answers that is not in `pitch.channels` (Peec changed between reads): `invalid_response`, and the open falls back to today's rule. Tests in Tasks 1 and 3.
3. A colleague saved a scope after this tab opened: the save-before-suggest sends `expectedRevision: null` and gets the conflict message, never overwrites (item 14). Test in Task 5.
4. Second Get evidence after the first one saved: no second save (item 15). Test in Task 5.
5. Peec slow on the engines read with no outer deadline: the open gives up at 10 s and shows today's default. Test in Task 3.

---

### Task 1: Peec read of the engines with answers

**Files:**
- Modify: `lib/aeo-opportunity-model/vendors/peec.ts` (add after `readPeecDataWindow`, `:101-119`)
- Test: `lib/aeo-opportunity-model/vendors/adapters.test.ts` (in `describe('Peec evidence')`, next to the data window tests at `:122-143`)

**Interfaces:**
- Produces: `export const ENGINES_BUDGET_MS = 10_000` and
  `export async function readPeecEnginesWithData(client: PeecClient, pitch: PeecPitch, window: { startDate: string; endDate: string }): Promise<string[]>`

- [ ] **Step 1: Write the failing tests**

```ts
it('reads the engines the own brand has answers on, in the pitch order, in one report', async () => {
  const row = (id: string | null, total: number) => ({ brand: { id: brand.id }, model_channel: id === null ? null : { id }, visibility_total: total })
  // peecFixture serves one engine, 'engine-a'. Give its model-channels answer 'engine-a' and 'engine-b' for this test.
  // Report rows: row('engine-b', 5), row('engine-a', 3), row(null, 4).
  expect(await readPeecEnginesWithData(client, pitch, { startDate: '2026-09-17', endDate: '2026-09-29' })).toEqual(['engine-a', 'engine-b'])
  expect(reportBodies(fetcher).at(-1)).toEqual({
    project_id: 'pitch', start_date: '2026-09-17', end_date: '2026-09-29', dimensions: ['model_channel_id'],
    filters: [{ field: 'country_code', operator: 'in', values: ['US'] }],
    having: [{ field: 'brand_id', operator: 'in', values: [brand.id] }], limit: 500, offset: 0,
  })
})
it('leaves out engines with no answers and rows with no engine, and returns [] when none has answers', ...)
  // engine-a total 0 and a null-channel row → []
it('refuses a row for another brand or an engine the pitch does not have', ...)
  // rejects.toMatchObject({ code: 'invalid_response' }) for brand 'rival-a', and for model_channel 'engine-z'
it('gives up after ENGINES_BUDGET_MS on a client with no deadline', ...)
  // fake timers; a fetcher that never answers; rejects.toMatchObject({ code: 'timeout' }); elapsed <= 10_000 + slack
```

- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/vendors/adapters.test.ts` and see the 4 new tests fail (not exported).
- [ ] **Step 3: Implement `readPeecEnginesWithData`.** Same request shape as `readPeecDataWindow` with
  `dimensions: ['model_channel_id']`, through `pages(client.limited(ENGINES_BUDGET_MS, MAX_ROWS), row, key, '/reports/brands', body, 'POST')`.
  Row schema: `{ brand: identifier, model_channel: identifier.nullish(), visibility_total: z.number().int().nonnegative() }`.
  Natural key: `${brand.id}:${model_channel?.id ?? ''}`. Skip a row with no `model_channel`. Throw
  `EvidenceError(SOURCE, 'invalid_response')` for another brand or an unknown engine id. Return
  `pitch.channels.map(c => c.id).filter(id => withAnswers.has(id))`.
- [ ] **Step 4: Run the same command.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): read which Peec engines have answers for a pitch`.

### Task 2: `defaultScope` takes the engines with answers

**Files:**
- Modify: `lib/aeo-opportunity-model/setup.ts:58-69`
- Test: `lib/aeo-opportunity-model/setup-store.test.ts` (next to `:108-113`)

**Interfaces:**
- Produces: `defaultScope(channelIds: string[], now?: Date, window?: { startDate: string; endDate: string } | null, withData?: string[] | null): SetupScope`

- [ ] **Step 1: Write the failing test**

```ts
it('ticks the engines with answers when 1 to 20 have them, and today's rule otherwise', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `ch-${i}`)
  expect(defaultScope(ids(27), now, null, ['ch-3', 'ch-1']).channelIds).toEqual(['ch-1', 'ch-3'])   // pitch order
  expect(defaultScope(ids(27), now, null, ['ch-1', 'gone']).channelIds).toEqual(['ch-1'])          // unknown id dropped
  expect(defaultScope(ids(27), now, null, []).channelIds).toEqual([])
  expect(defaultScope(ids(3), now, null, []).channelIds).toEqual(ids(3))
  expect(defaultScope(ids(27), now, null, ids(21)).channelIds).toEqual([])
  for (const n of [3, 20, 27]) expect(defaultScope(ids(n), now, null, null)).toEqual(defaultScope(ids(n), now))
})
```

- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/setup-store.test.ts`. Expected: the new test fails.
- [ ] **Step 3: Implement.** Keep only `withData` ids present in `channelIds`, in `channelIds` order. When that list has
  1 to `MAX_CHANNELS` ids use it. Otherwise today's rule. Update the doc comment.
- [ ] **Step 4: Run again.** Expected: pass, and the existing `:108-113` test unchanged and passing.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): default scope ticks the engines with answers`.

### Task 3: The actions read and return the list

**Files:**
- Modify: `app/actions/aeo-opportunity-model.ts:262-308` (`pitchDefaultScope`, `openPitchAction`), `:446-449` (suggest action)
- Test: `app/actions/aeo-opportunity-model.test.ts` (mock at `:35-41`, `vendorCalls` at `:378`)

**Interfaces:**
- Consumes: Task 1 `readPeecEnginesWithData`, Task 2 `defaultScope(..., withData)`.
- Produces: `pitchDefaultScope(client, pitch): Promise<{ scope: SetupScope; enginesWithData: string[] | null }>`.
  `openPitchAction` success gains `pitch.enginesWithData: string[] | null`. The suggest action uses `.scope` and ignores the list.

- [ ] **Step 1: Add `readPeecEnginesWithData: vi.fn()` to the vendor mock and to `vendorCalls`.**
- [ ] **Step 2: Write the failing tests**

```ts
it('a pitch with no setup opens with the engines that have answers', ...)
  // readPeecDataWindow → window; readPeecEnginesWithData → ['ch-b']; pitch has 27 channels
  // expect(result).toMatchObject({ ok: true, defaultScope: { channelIds: ['ch-b'] }, pitch: { enginesWithData: ['ch-b'] } })
it('a saved scope makes no engines read and returns enginesWithData null', ...)
  // expect(readPeecEnginesWithData).not.toHaveBeenCalled(); pitch.enginesWithData === null
it('a failed engines read keeps today's default, returns null, and logs one line with the pitch id', ...)
  // mockRejectedValue(new EvidenceError('Peec', 'timeout')); defaultScope.channelIds === [] for 27 channels
  // console.error called once with '[aeo-opportunity-model] engines with data failed reason=' + containing 'project=proj'
it('no window found means no engines read', ...)
it('suggest with no saved setup uses the same default engines', ...)
  // suggestMatches receives scope.channelIds ['ch-b']
```

- [ ] **Step 3: Run** `npx vitest run app/actions/aeo-opportunity-model.test.ts`. Expected: the new tests fail.
- [ ] **Step 4: Implement.** Read engines only when the window is found. On error:
  `refused('engines with data', \`${errorLabel(error)} project=${pitch.id}\`)` and `enginesWithData = null`.
- [ ] **Step 5: Run again.** Expected: all pass.
- [ ] **Step 6: Commit** `feat(aeo-opportunity-model): open a pitch with the engines that have answers`.

### Task 4: The picker tags and sorts them

**Files:**
- Modify: `components/aeo-opportunity-model/scope-editor.tsx:20-60`, `components/aeo-opportunity-model/messages.ts` (add `HAS_ANSWERS = 'Has answers'`),
  `components/aeo-opportunity-model/step-evidence.tsx` (new state, open handler `:120-140`, `ScopeEditor` at `:381-386`)
- Test: `components/aeo-opportunity-model/step-evidence.test.tsx`

**Interfaces:**
- Consumes: Task 3 `pitch.enginesWithData`.
- Produces: `ScopeEditor` prop `withData: string[] | null`. StepEvidence state
  `const [enginesWithData, setEnginesWithData] = useState<string[] | null>(null)`, set only by the step's first open.
  Check matches' fresh open does not replace it (review log item 3).

- [ ] **Step 1: Write the failing tests**

```ts
test('the picker lists engines with answers first, tagged Has answers, and the rest after', ...)
  // openPitchAction → channels [a, b, c], enginesWithData ['c']; open "Change what's included"
  // labels in order: c (with 'Has answers'), a, b; getAllByText('Has answers').length === 1
test('ticking an engine sends ids in the pitch order, whatever the display order', ...)
  // tick a with c already ticked → onChange scope.channelIds ['a', 'c']
test('with no list the picker is as today: pitch order, no tags', ...)
```

- [ ] **Step 2: Run** `npx vitest run components/aeo-opportunity-model/step-evidence.test.tsx`. Expected: new tests fail.
- [ ] **Step 3: Implement.** Display order: tagged ids in pitch order, then the rest in pitch order. Tag as a small
  muted span after the description. `onChange` keeps building `channelIds` from `channels` (pitch order), `:52`.
- [ ] **Step 4: Run again.** Expected: pass.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): tag the engines that have answers in the picker`.

### Task 5: Check matches with no engines, and save the shown scope before suggest

**Files:**
- Modify: `components/aeo-opportunity-model/step-evidence.tsx:171-191` (Get evidence), `:249-277` (`openMatches`)
- Test: `components/aeo-opportunity-model/step-evidence.test.tsx`

**Interfaces:**
- Consumes: `saveMatchesAction` (returns `{ ok: false, error: 'Someone else changed these matches. Reload them before saving.' }` on conflict, `app/actions/aeo-opportunity-model.ts:37`, `:361`).

- [ ] **Step 1: Write the failing tests**

```ts
test('Check matches with no engine shows the pick-engines line, opens the scope section, and reads no prompts', ...)
  // default channelIds []; click Check matches → getByText(PICK_ENGINES); readPromptsAction not called
test('Get evidence on a pitch with no setup saves the shown scope first, with expectedRevision null and no matches', ...)
  // saveMatchesAction called once with { projectId, expectedRevision: null, scope: shown, matches: [], confirmedPromptIds: [] }
  // before suggestMatchesAction; openPitchAction called once (the step's open only)
test('a second Get evidence after that save makes no save', ...)
test('when another tab saved first, the conflict message shows and suggest is not called', ...)
test('a saved pitch with an unchanged scope makes no save, as today', ...)
```

- [ ] **Step 2: Run** the step-evidence tests. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
  - `openMatches`: compute `tableScope` as today. If `tableScope.channelIds.length === 0`: `setAskEngines(true)`,
    unlock, return before `readPromptsAction`.
  - Get evidence: a new branch before today's changed-scope branch. When `setupRevision === null` and
    `scope.channelIds.length > 0`, call `saveMatchesAction({ projectId: pitchId, expectedRevision: null, scope, matches: [], confirmedPromptIds: [] })`
    with no `openPitchAction`. On failure `stop(saved.error)`. On success set base scope, revision and dropped as the
    existing branch does (`:184-187`). Today's changed-scope branch stays for a pitch that has a setup.
- [ ] **Step 4: Run** the step-evidence tests, then the whole suite: `npx vitest run` and `npx tsc --noEmit`. Expected: all pass, no type errors.
- [ ] **Step 5: Commit** `fix(aeo-opportunity-model): pick-engines line on Check matches, save the shown scope before suggest`.

### Task 6: Live check and PR

- [ ] **Step 1:** Read-only probe in the scratchpad (never in the repo): `openPitchAction`'s helpers against pitches #0 and #40 with local keys.
  Expected: `enginesWithData` is the 3 engines (ChatGPT UI, Gemini UI, Google AI Overview) and the default scope holds them.
- [ ] **Step 2:** Push the branch, open the PR into `dev` with the spec, the probe output and the edge-case list in the body.
