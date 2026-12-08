# AEO Opportunity Model live evidence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff pick a finished Peec pitch, save prompt-to-term matches per pitch, load live Peec, Profound and Ahrefs evidence, and run, save and reopen the model on it.

**Architecture:** Matches live in one new table keyed by Peec project ID. Evidence is loaded on demand by a server action, signed with an HMAC, held in the browser, and rebuilt and verified on Save. `buildReport` takes a `ReportSource` built either from the sample or from live evidence, so the sample's output stays byte-identical.

**Tech Stack:** Next.js 16 server actions, Drizzle on Neon (PGlite in tests), zod 4, Vitest, Testing Library, Web Crypto.

**Spec:** `docs/superpowers/specs/2026-12-08-aeo-opportunity-live-evidence-design.md` (cited as "spec §N"). Review log with the MINOR items this plan absorbs: `docs/superpowers/specs/2026-12-08-aeo-opportunity-live-evidence-review-log.md`.

## Global Constraints

- Branch `feat/aeo-opportunity-live-evidence` off `dev`. One PR into `dev`. Push after the first commit and after every task.
- Node 20. The gate is `make check` (typecheck, `npm test`, `check:rsc`, build). Don't run it by hand before a push: the pre-push hook runs it.
- U.S. only, ChatGPT demand, phrase match, 12 months, Low/Base/High (spec M2).
- Access on every new action: the origin and `outboundAccess` check in `authorizeWrite` (`app/actions/aeo-opportunity-model.ts:13-19`).
- Prompt text never goes into the setup table, a saved version, the signed evidence, the Save body or a log line (spec M9).
- Caps: 500 prompt rows, 500 matches, 200 distinct Profound terms, 200 distinct Ahrefs keywords, 8 Ahrefs requests, 20 engines, terms 1-200 characters, Ahrefs keywords without commas, topic cut to 200 characters, prompt text cut to 2,000 code points.
- Deadline: 180 s from the start of a load. The page exports `maxDuration = 300`.
- Every user-facing message is copied exactly from the Messages table below. No em dashes, en dashes or curly quotes in new copy.
- Never hand-number a migration. Use `npm run db:generate`.

### Messages (exact copy)

| Key | Text |
| --- | --- |
| `configuration` | `{Source} isn't set up on this server. Tell engineering.` |
| `rate_limited` | `{Source} is busy. Try again in {n} seconds.`, or `{Source} is busy. Try again in a minute.` without a usable `retryAfter` |
| `timeout` | `{Source} took too long. Try again.` |
| `invalid_scope` | `That {Source} scope isn't valid for this pitch. Check the dates, engines and terms.` |
| `incomplete`, `invalid_response`, `request_failed` | `{Source} returned something we can't use. Try again, then tell engineering.` |
| unknown error on load | `Could not load the evidence. Try again.` |
| signing secret missing | `Evidence signing isn't set up on this server. Tell engineering.` |
| setup conflict | `Someone else changed these matches. Reload them before saving.` |
| setup read failed | `Could not read the saved matches. Try again.` |
| setup write failed | `Could not save the matches. Try again.` |
| Ahrefs-only row | `Add a Profound term, or remove the Ahrefs keyword.` |
| setup missing or stale on load | `These matches changed. Reload them.` |
| no observed prompts | `This pitch has no observed prompts for that scope.` |
| over 500 rows | `This pitch has more than 500 prompts for that scope, which is more than this build can load.` |
| over 200 terms | `This pitch has more than 200 Profound terms. Narrow it before loading.` and the same with `Ahrefs keywords` |
| over 8 Ahrefs requests | `These Ahrefs keywords need too many requests. Shorten or remove some, then load again.` |
| evidence over 24 h | `This evidence is more than a day old. Load it again.` |
| different source | `This version was built on a different pitch. Start a new opportunity instead.` |
| bad token | today's `The reviewed result has changed. Reload and review it again before saving.` |

`{Source}` is `Peec`, `Profound` or `Ahrefs`.

## Review Focus

1. **A saved match whose prompt was archived or deleted after Save matches.** Load ignores it and reports `droppedMatches`. Test in Task 6.
2. **The same term typed with different case or spacing on two prompts** (`Protein Powder ` and `protein powder`). One group, labeled with the first spelling in sort order. Test in Task 4.
3. **Double-clicking Load.** The button is disabled while a load is running, so one click makes one charged load. Test in Task 9.
4. **Prompt text with emoji or other astral characters cut at 2,000.** Cut on code points, never splitting a surrogate pair. Test in Task 4.
5. **A pitch's first domain that fails the prospect domain regex** (`presentation.ts:9`). The prefill leaves Domain blank instead of blocking the form. Test in Task 9.

---

### Task 1: `ReportSource`, with the sample pinned byte-identical

**Files:**
- Modify: `lib/aeo-opportunity-model/presentation.ts:65-114`, `lib/aeo-opportunity-model/preview-example.ts`
- Modify callers: `app/actions/aeo-opportunity-model.ts:30`, `app/tools/new-business/aeo-opportunity-model/page.tsx:22,32`, `components/aeo-opportunity-model/preview.tsx` (`example` prop), `components/aeo-opportunity-model/preview.test.tsx`, `app/actions/aeo-opportunity-model.test.ts:44`
- Create: `lib/aeo-opportunity-model/presentation.test.ts`

**Interfaces:**
- Produces:
  - `interface ReportSource { label: string; market: string; subject: 'this example' | 'this pitch'; sourcePeriods: { label: string; date: string; scope: string }[]; observed: { promptCount: number; zeroCount: number; meanVisibility: number; visibleChats: number; totalChats: number }; groups: DemandGroup[] }`
  - `sampleReportSource(example: PreviewExample): ReportSource` in `presentation.ts`
  - `SAMPLE_SOURCE: ReportSource` exported from `preview-example.ts`
  - `buildReport(source: ReportSource, inputs: Omit<Assumptions,'scenario'> | null)`, with today's return shape

- [ ] **Step 1: Write the pin test against today's API.** In `presentation.test.ts`, `it('keeps the sample presentation byte-identical')` builds `makePresentation(prospect, inputs, buildReport(PREVIEW_EXAMPLE, inputs))` for `{ scenario: 'High', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 }` and for `inputs = null` (report only). It asserts `presentationFingerprint(...)` equals a literal hex and `JSON.stringify(buildReport(PREVIEW_EXAMPLE, null))` equals a literal SHA-256.
- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/presentation.test.ts`. It fails and prints the real hashes. Paste them into the test, then run again: PASS. Commit this pin on its own (`test: pin the sample presentation`) so the refactor is checked against code that hasn't changed yet.
- [ ] **Step 3: Refactor.** `buildReport` reads `source.*` where it read `example.*`. `sampleReportSource` maps `peecDate`, `peecEngines`, `profoundPeriod` and `ahrefsDate` into the three `sourcePeriods` rows exactly as `presentation.ts:92-96` writes them today. Methodology line 2 says `Profound measures ChatGPT demand for ${source.subject}.` Switch every caller and test to `SAMPLE_SOURCE`.
- [ ] **Step 4: Run** `npx vitest run lib/aeo-opportunity-model app/actions/aeo-opportunity-model.test.ts components/aeo-opportunity-model`. Expect PASS with the hashes from step 2 unchanged.
- [ ] **Step 5: Commit** `refactor: build the opportunity report from a ReportSource` and push with `-u`.

### Task 2: Adapter hooks for the load

**Files:**
- Modify: `lib/aeo-opportunity-model/vendors/request.ts:3` (export `EvidenceSource`), `vendors/ahrefs.ts:40,58-84`, `vendors/demand.ts:19-39`, `vendors/peec.ts`
- Test: `lib/aeo-opportunity-model/vendors/adapters.test.ts`

**Interfaces:**
- Produces:
  - `export function batches(terms: readonly string[]): string[][]` (now exported, unchanged)
  - `readAhrefsVolumes(terms, { key?, fetcher?, deadline?: number, now?: () => number })`. It throws `EvidenceError('Ahrefs','timeout')` before starting a batch when `now() >= deadline`.
  - `readMappedDemand(mappings, scope, clients?, limits?: { deadline?: number; now?: () => number })`. It throws `EvidenceError('Profound','timeout')` before a lookup past the deadline, and passes `{ deadline, now }` to `clients.ahrefs`.
  - `peecEvidenceClient(opts: { deadline?: number; fetch?: typeof fetch }): PeecClient` in `vendors/peec.ts`. It wraps `peecFromEnv` and turns its missing-token `PeecError` into `EvidenceError('Peec','configuration')` (review log, round 1 item 10).

- [ ] **Step 1: Write failing tests:**
  - `it('stops before the next Ahrefs batch once the deadline passes')`: 120 keywords, a `now` that jumps past the deadline after the first request. Expect one fetch, then the `timeout` code.
  - `it('stops before the next Profound lookup once the deadline passes')`: concurrency 4, 10 terms, expect at most 4 started.
  - `it('reports a missing Peec token as configuration')`: unset `PEEC_AI_CUSTOMER_TOKEN`, expect `EvidenceError` `{ source: 'Peec', code: 'configuration' }`.
  - `it('exports the batching the reader uses')`: `batches` on three `'語'.repeat(200)` keywords returns 1 batch, and on nine of them returns 3.
- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/vendors`. Expect the 4 new tests to FAIL.
- [ ] **Step 3: Implement the hooks above.** Default `now` is `Date.now`. No deadline means today's behavior.
- [ ] **Step 4: Run the same command.** Expect PASS, including all existing adapter tests.
- [ ] **Step 5: Commit** `feat: deadline and configuration hooks on the evidence adapters` and push.

### Task 3: Saved setup per pitch (table, migration, store)

**Files:**
- Create: `lib/aeo-opportunity-model/setup.ts`, `lib/aeo-opportunity-model/setup-store.ts`, `lib/aeo-opportunity-model/setup-store.test.ts`
- Modify: `lib/db/schema.ts` (after `aeoOpportunityVersions`, `:1035`), `MIGRATIONS-PENDING.md`
- Generate: `drizzle/00NN_aeo_opportunity_pitch_setups.sql` plus its snapshot and journal entry

**Interfaces:**
- Produces in `setup.ts` (no server imports, so the client can use it):
  - `type SetupScope = { startDate: string; endDate: string; channelIds: string[]; profoundMonth: string }`
  - `scopeSchema(now?: Date)`: ISO dates, start <= end, end <= today UTC, 1-20 unique channel IDs, `profoundMonth` `YYYY-MM` before the current UTC month
  - `type Match = { promptId: string; profoundTerm: string | null; ahrefsKeyword: string | null }`
  - `matchesSchema`: at most 500, unique `promptId`, term rules from `vendors/demand.ts:8-13`. A row with `ahrefsKeyword` and no `profoundTerm` fails with the Ahrefs-only message.
  - `defaultScope(channelIds: string[], now?: Date): SetupScope`: last 30 days ending yesterday UTC, previous UTC month
  - `keepCurrentMatches(matches: Match[], promptIds: ReadonlySet<string>): { kept: Match[]; dropped: number }`
- Produces in `setup-store.ts`:
  - `type PitchSetup = { projectId: string; scope: SetupScope; matches: Match[]; revision: number; updatedBy: string; updatedAt: string }`
  - `readSetup(projectId: string): Promise<PitchSetup | null>`
  - `saveSetup(input: { projectId: string; expectedRevision: number | null; scope: SetupScope; matches: Match[]; staff: string }): Promise<{ revision: number } | null>`. `null` means conflict: zero rows updated, or a primary-key violation on insert (`isConstraintViolation`, `lib/aeo-outbound/store.ts:277`).
- Table `aeo_opportunity_pitch_setups` (Drizzle `aeoOpportunityPitchSetups`): `peec_project_id text primary key`, `scope jsonb not null`, `matches jsonb not null`, `revision integer not null`, `updated_by text not null`, `updated_at timestamptz not null`.

- [ ] **Step 1: Write failing tests.** In `setup-store.test.ts`, use the PGlite pattern from `app/actions/aeo-opportunity-model.test.ts:12-57`, loading the generated SQL file. Cover spec §11 test 1:
  - Insert returns revision 1.
  - Update at revision 1 returns 2.
  - A stale revision returns `null`, and the row is unchanged.
  - A second insert returns `null`.
  - `readSetup` on an unknown ID returns `null`.

  In a `setup.test.ts` block in the same file, add:
  - The schema refuses an Ahrefs-only row with the exact message.
  - The schema refuses 501 matches and duplicate `promptId`s.
  - `keepCurrentMatches` drops 2 of 5 for a set of 3.
  - `defaultScope([...], new Date('2027-01-01T02:00:00Z'))` gives `profoundMonth: '2026-12'` and `endDate: '2026-12-31'`.
  - `scopeSchema` refuses an end date after today and the current month.
- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/setup-store.test.ts`. Expect FAIL (no module).
- [ ] **Step 3: Add the table to `schema.ts`, then `npm run db:generate`.** If #646's migration has merged into `dev`, this one takes the number after it. Check the generated SQL creates only this table. Implement `setup.ts` and `setup-store.ts`. The store parses `scope` and `matches` with the schemas on read and throws on a malformed row.
- [ ] **Step 4: Run the same command.** Expect PASS.
- [ ] **Step 5: Add a `MIGRATIONS-PENDING.md` section** in the 0035 section's format: what the migration adds, "not yet applied on dev, staging or production", and that it must be applied to an environment before this build reaches that branch.
- [ ] **Step 6: Commit** `feat: save prompt matches per Peec pitch` and push.

### Task 4: Evidence, grouping and the live report source

**Files:**
- Create: `lib/aeo-opportunity-model/evidence.ts`, `lib/aeo-opportunity-model/evidence.test.ts`

**Interfaces:**
- Consumes: `ReportSource` (Task 1), `Match` (Task 3), the return types of `readPeecPitch`, `readPeecVisibility`, `readMappedDemand` (`vendors/peec.ts:69,88`, `vendors/demand.ts:19`).
- Produces:
  - `type EvidenceRow = { promptId: string; topic: string | null; visibility: number | null; profoundTerm: string | null; profoundVolume: number | null; ahrefsKeyword: string | null; ahrefsVolume: number | null; ahrefsQueried: boolean }`
  - `evidenceSchema` and `type Evidence = { version: 1; pitch: { id: string; name: string }; brandName: string; setupRevision: number; loadedAt: string; peec: { startDate: string; endDate: string; engines: string[] }; profound: { month: string; region: 'USA'; platform: 'chatgpt.com'; matchType: 'phrase_match' }; ahrefs: { retrievedAt: string | null; units: number | null; requests: { units: number | null; cache: string | null }[] }; observed: ReportSource['observed']; rows: EvidenceRow[] }`. Every field is required, `rows` max 500, `engines` max 20, `ahrefs.requests` max 8, `meanVisibility` 0-1.
  - `buildEvidence(input: { pitch; visibility; demand; setupRevision: number; loadedAt: string }): { evidence: Evidence; promptText: Record<string, string> }`. It parses through `evidenceSchema`. Topic is cut to 200 code points and prompt text to 2,000 code points (`Array.from(text).slice(0, n).join('')`). `observed.promptCount` is `observedCount`, and `visibleChats` and `totalChats` are sums over observed rows.
  - `groupEvidence(rows: EvidenceRow[]): DemandGroup[]`
  - `liveReportSource(evidence: Evidence): ReportSource`
  - `evidenceSourceKey(evidence: Evidence | null): string`, which is `'sample'` or the pitch ID

**Grouping rule** (spec §7, review log items R1-12 and R2-7). Groups are keyed by `keywordKey(profoundTerm ?? '')` plus `keywordKey(ahrefsKeyword ?? '')`, and rows with neither term form `Not matched`.

Labels, in order:
- The base label is the Profound term as typed on the first row in `promptId` order.
- When two groups share a base label (compared with `keywordKey`), each becomes `{term} / {Ahrefs keyword}`, or `{term} / no Ahrefs keyword` when that group has none.
- A label still repeated, or equal to `not matched` under `keywordKey`, gets ` (2)`, ` (3)` and so on, in sort order.

Groups sort by label (`localeCompare` with `'en'`), then by Ahrefs key, and `Not matched` comes last. A group's `profound` and `ahrefs` are `{ keyword: term ?? '', volume }`.

Live `sourcePeriods` (spec §7 table): dates are long en-US in UTC (`November 24, 2026`), a single date when start equals end, engine names joined by `, `. Ahrefs reads `Checked {date}`, or `Not needed` when `retrievedAt` is null.

- [ ] **Step 1: Write failing tests:**
  - **Spec §11 test 2.** Build 20 synthetic rows (`p01`..`p20`) matched into the nine plan §9 groups with prompt counts 1, 6, 4, 1, 2, 1, 3, 1, 1. Profound volumes come from `PREVIEW_EXAMPLE.groups`. The certification group has `profoundVolume: null`, `ahrefsQueried: true` and `ahrefsVolume: 1100`. `allocateDemand(groupEvidence(rows)).monthlyDemand` is `557556`. `projectScenario` with baseline `0.14386106549899652` gives Low/Base/High exposure `476794.75`, `953589.49` and `1430384.24` to 2 decimals.
  - **Test 3.** One Profound term shared across two Ahrefs keywords pools once. Unmatched rows form `Not matched` with an empty keyword and `volume: null`. Shuffling the input rows gives a deep-equal output.
  - **Test 13 and Review Focus 2.** `Protein Powder ` and `protein powder` form one group. The two-pair case gets `x / a` and `x / b`. A typed term `Not Matched` becomes `Not Matched (2)`.
  - **Review Focus 4.** A prompt of 1,999 ASCII characters followed by an emoji is cut to 2,000 code points, and the result contains no lone surrogate.
  - **The 3 MB bound.** 500 rows with 200-character CJK topic and terms serialize under 1.5 MB.
  - **M9.** `JSON.stringify(evidence)` contains none of the prompt texts.
  - **The live sources.** `liveReportSource` gives the three source rows for a one-day scope, `Not needed`, and `subject: 'this pitch'`.
- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/evidence.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement `evidence.ts`.** No server imports.
- [ ] **Step 4: Run the same command.** Expect PASS.
- [ ] **Step 5: Commit** `feat: turn loaded evidence into report groups` and push.

### Task 5: Evidence token

**Files:**
- Create: `lib/aeo-opportunity-model/evidence-token.ts`, `lib/aeo-opportunity-model/evidence-token.test.ts`

**Interfaces:**
- Consumes: `Evidence` (Task 4).
- Produces:
  - `canonicalJson(value: unknown): string`, with keys sorted at every level.
  - `signEvidence(evidence: Evidence, secret?: string): Promise<string>`, which returns 64 hex characters. The secret defaults to `process.env.AUTH_SECRET`. It throws `EvidenceSigningError` when the secret is empty.
  - `verifyEvidence(evidence: Evidence, token: string, secret?: string): Promise<boolean>`, which compares in constant time.
  - The HMAC-SHA-256 input is `canonicalJson({ purpose: 'aeo-opportunity-evidence', version: 1, evidence })`, keyed through Web Crypto as `lib/auth/log-id.ts:9-10` does.

- [ ] **Step 1: Write failing tests (spec §11 test 6):**
  - A round trip verifies.
  - One changed volume fails.
  - The same object with its keys reordered verifies.
  - `JSON.parse(JSON.stringify(evidence))` then `evidenceSchema.parse` still verifies (review log item R2 round trip).
  - A missing secret throws `EvidenceSigningError`.
  - A token of the wrong length returns false without throwing.
- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/evidence-token.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run the same command.** Expect PASS.
- [ ] **Step 5: Commit** `feat: sign loaded evidence` and push.

### Task 6: The load

**Files:**
- Create: `lib/aeo-opportunity-model/load.ts`, `lib/aeo-opportunity-model/load.test.ts`

**Interfaces:**
- Consumes: Tasks 2 to 4.
- Produces:
  - `evidenceMessage(error: unknown): string`, which maps an `EvidenceError` to the Messages table and anything else to `Could not load the evidence. Try again.`
  - `type LoadDeps = { readSetup: typeof readSetup; peec: (deadline: number) => PeecClient; readPeecPitch: typeof readPeecPitch; readPeecVisibility: typeof readPeecVisibility; readMappedDemand: typeof readMappedDemand; now: () => number; log: (line: string) => void }`
  - `loadEvidence(input: { projectId: string; revision: number }, deps: LoadDeps): Promise<{ ok: true; evidence: Evidence; promptText: Record<string, string>; droppedMatches: number } | { ok: false; error: string }>`
  - `readPitchPrompts(input: { projectId: string; scope: SetupScope }, deps: Pick<LoadDeps, 'peec' | 'readPeecPitch' | 'readPeecVisibility' | 'now'>)`, which returns the Peec rows for Edit matches and Save matches and applies the 500-row cap. It makes Peec calls only, with `deadline = now() + 60_000`.

**Order inside `loadEvidence`** (spec §6, with review log item R2-4: the caps go before any paid call):
1. Setup missing or revision differs: return the stale message.
2. Set `deadline = now() + 180_000`. Call `readPeecPitch(deps.peec(deadline), projectId)`, then `readPeecVisibility`.
3. Over 500 rows: refuse. `observedCount === 0`: refuse.
4. Keep the matches whose `promptId` is in the rows, and count the rest as `droppedMatches`.
5. Count distinct Profound terms and Ahrefs keywords with `keywordKey`. Refuse over 200 of either. Refuse when `batches(distinct Ahrefs keywords).length > 8`. The Ahrefs keywords counted are the full set, because which ones become fallbacks isn't known until Profound answers.
6. Call `readMappedDemand(kept, { month }, undefined, { deadline, now })`.
7. `buildEvidence`.

Log exactly one line, on success and on failure, in the spec §6 format. `result` is `ok` or `{source}:{code}`, and `unknown` for a non-evidence error.

- [ ] **Step 1: Write failing tests with fake deps (spec §11 tests 5, 9, 12, and Review Focus 1):**
  - Success returns evidence and `droppedMatches: 1` for one match whose prompt isn't in the rows.
  - Each of the seven codes for each source maps to its exact message, including `retryAfter: '30'` giving `Peec is busy. Try again in 30 seconds.`
  - A missing setup and a stale revision each return `These matches changed. Reload them.`
  - Zero observed prompts are refused.
  - 501 rows, 201 Profound terms, 201 Ahrefs keywords and 9 long CJK Ahrefs keywords are each refused with `readMappedDemand` never called.
  - A deadline that passes during Profound returns the Profound timeout message.
  - For the log line, a prompt text `SECRET-PROMPT-TEXT`, a term `secret-term` and an email are absent from every logged line, and exactly one line is logged per call.
- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/load.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement `load.ts`.**
- [ ] **Step 4: Run the same command.** Expect PASS.
- [ ] **Step 5: Commit** `feat: load live evidence for a pitch` and push.

### Task 7: Version 2 payloads and a live save

**Files:**
- Modify: `lib/aeo-opportunity-model/presentation.ts:43-55,116-118`, `app/actions/aeo-opportunity-model.ts:21-41`, `lib/aeo-opportunity-model/store.ts:32-37` (only the parse, if needed)
- Test: `app/actions/aeo-opportunity-model.test.ts`

**Interfaces:**
- Consumes: Tasks 4 and 5.
- Produces:
  - `savedSource(evidence: Evidence)`, which returns `{ pitch, setupRevision, loadedAt, peec, profound, ahrefs: { retrievedAt, units, requestCount }, observed, groups: { label, promptCount, profoundTerm, profoundVolume, ahrefsKeyword, ahrefsVolume }[] }` from `groupEvidence` and `allocateDemand` (spec §9). No prompt text.
  - `presentationSchema` becomes a union on `version`: `1` is `{ model: 'sample-v1', ... }` as today, and `2` is `{ model: 'live-v1', ..., source }`.
  - `makePresentation(prospect, inputs, report, source?: ReturnType<typeof savedSource>)` returns version 2 when `source` is given.
  - `presentationSourceKey(p: Presentation): string`, which is `'sample'` or `source.pitch.id`.
  - `saveVersionSchema` gains optional `evidence: evidenceSchema` and `token: /^[a-f0-9]{64}$/`. Both or neither, otherwise the existing "Check the prospect details" message.

**Save rules, in order** (spec §8, §9):
1. If evidence is present: a missing secret gives the signing message. A bad token gives the bad-token message. `Date.now() - Date.parse(loadedAt) > 24 h` gives the evidence-age message.
2. If `previousVersionId` is set, `presentationSourceKey(previous)` must equal `evidenceSourceKey(evidence ?? null)`, otherwise the different-source message.
3. Build with `liveReportSource(evidence)` or `SAMPLE_SOURCE`, then check the fingerprint as today.

- [ ] **Step 1: Write failing tests (spec §11 tests 7, 14, and review log item R1-13):**
  - A live save stores `version: 2` whose stored JSON contains no prompt text.
  - A tampered volume with the old token is refused with the bad-token message.
  - Evidence 25 h old is refused.
  - A live save on a sample run, a sample save on a live run, and a save from another pitch are each refused with the different-source message.
  - A `version: 1` row inserted as raw JSON still parses with `getSavedVersion` and lists with `listSavedVersions` with its headline.
  - A `version: 2` row lists with its headline.
- [ ] **Step 2: Run** `npx vitest run app/actions/aeo-opportunity-model.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement it.** Set `AUTH_SECRET` with `vi.stubEnv` in the test file's `beforeEach`.
- [ ] **Step 4: Run** the same command plus `components/aeo-opportunity-model`. Expect PASS.
- [ ] **Step 5: Commit** `feat: save and reopen versions built on live evidence` and push.

### Task 8: The pitch and setup actions

**Files:**
- Modify: `app/actions/aeo-opportunity-model.ts`
- Test: `app/actions/aeo-opportunity-model.test.ts`, with `vendors/peec` and `vendors/demand` mocked through `vi.mock`

**Interfaces:**
- Consumes: Tasks 3 and 6.
- Produces, each returning `{ ok: true, ... } | { ok: false; error: string }` after `authorizeWrite`:
  - `listPitchesAction(): { pitches: { id: string; name: string }[] }`, sorted by name with `localeCompare('en')`.
  - `openPitchAction(projectId: unknown): { pitch: { id; name; brand: { name; domains }; channels: { id; description }[] }; setup: PitchSetup | null }`. A setup read failure gives the setup-read message.
  - `readPromptsAction(request: unknown): { rows: { promptId; text; topic; visibility }[] }`. The input is `{ projectId, scope }`.
  - `saveMatchesAction(request: unknown): { revision: number; dropped: number }`. The input is `{ projectId, expectedRevision: number | null, scope, matches }`. The server reads the prompt IDs itself through `readPitchPrompts`. A Peec failure writes nothing. A database error gives the setup-write message (review log R2-6). A conflict gives the conflict message.
  - `loadOpportunityEvidenceAction(request: unknown): { evidence; token; promptText; droppedMatches }`. The input is `{ projectId, revision }`. A missing secret gives the signing message before any vendor call.
- `projectId` is `z.string().trim().min(1).max(200)`. Catch-all failures log `[aeo-opportunity-model] <action> failed reason=${errorLabel(error)}` and return the action's generic message.

- [ ] **Step 1: Write failing tests (spec §11 tests 8, 11, and review log item R1-13):**
  - Every new action refuses a signed-out user, `CLIENT_VIEWER`, `CLIENT_ADMIN`, staff not on the list, and a foreign origin, with no vendor mock called.
  - Malformed input is refused.
  - `saveMatchesAction` writes nothing when its Peec read throws `timeout`, and drops IDs that aren't in the server's own read (`dropped: 2`).
  - `saveMatchesAction` refuses 501 rows from Peec.
  - `openPitchAction` returns `setup: null` for a new pitch.
  - `readPromptsAction` maps a Peec `invalid_scope` to its message.
  - `loadOpportunityEvidenceAction` returns a token that `verifyEvidence` accepts.
- [ ] **Step 2: Run** `npx vitest run app/actions/aeo-opportunity-model.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement the actions as thin wrappers over Tasks 3 and 6.** Real deps: `peecEvidenceClient({ deadline })` and `Date.now`, and `log` uses `console.info` for `ok` and `console.error` otherwise.
- [ ] **Step 4: Run the same command.** Expect PASS.
- [ ] **Step 5: Commit** `feat: pitch, matches and load actions` and push.

### Task 9: The Evidence step on the page

**Files:**
- Create: `components/aeo-opportunity-model/evidence-step.tsx`, `components/aeo-opportunity-model/evidence-step.test.tsx`
- Modify: `components/aeo-opportunity-model/preview.tsx:198-305`, `components/aeo-opportunity-model/preview.test.tsx:11` (add the new action mocks), `app/tools/new-business/aeo-opportunity-model/page.tsx`

**Interfaces:**
- Consumes: Task 8's actions, and `liveReportSource`, `savedSource`, `SAMPLE_SOURCE` and `defaultScope`.
- Produces:
  - `type LoadedEvidence = { evidence: Evidence; token: string; promptText: Record<string, string> }`
  - `type EvidenceState = { kind: 'sample' } | { kind: 'pitch'; pitch: { id: string; name: string; brand: { name: string; domains: string[] } }; loaded: LoadedEvidence | null; stale: boolean; error: string }`
  - `EvidenceStep({ lockedTo, onChange }: { lockedTo?: 'sample' | { pitchId: string }; onChange: (state: EvidenceState) => void })`
  - `OpportunityModelPreview({ previous })` drops the `example` prop. `previous` gains `source: 'sample' | { pitchId: string }`.
  - `page.tsx` exports `maxDuration = 300`. For `from`, it passes `source: 'sample'` for version 1 and `{ pitchId: presentation.source.pitch.id }` for version 2.

**Behavior (spec §4, §9):**
- The source select shows the sample first, then pitches. A failed pitch list shows its message and keeps the sample usable.
- The scope fields come from the setup, or from `defaultScope` when there is none.
- Edit matches opens a table: prompt text, topic, visibility, Profound term, Ahrefs keyword.
- Load is enabled only when the scope and matches on screen equal the saved setup, and is disabled while a load runs.
- A failed load keeps `loaded` and shows the error.
- Editing the scope or matches after a load sets `stale: true`.

The preview renders the report from `SAMPLE_SOURCE`, or from `liveReportSource(loaded.evidence)` when the evidence is loaded and not stale. Otherwise it shows `Load evidence to see results.` and disables Save version.

- A live save sends `{ evidence, token }` and fingerprints with `savedSource`.
- The header line reads `Staff screenshare preview · Live evidence` for a pitch, and stays as today for the sample.
- When a pitch opens and there is no `previous`, brand defaults to `brand.name`. Domain defaults to the first domain that passes `prospectSchema.shape.domain`, or stays blank.
- With `lockedTo` set, the source select is disabled.
- If the locked pitch fails to open, the Peec message shows, assumptions and prospect stay, and Save stays disabled.

- [ ] **Step 1: Write failing tests (spec §11 tests 10, 14, and Review Focus 3 and 5):**
  - Load is disabled while there are unsaved match edits.
  - Two quick clicks on Load call the action once.
  - A scope edit after a load shows the evidence is out of date and disables Save version.
  - A failed load keeps the earlier evidence on screen.
  - A pitch whose first domain is `bad domain` leaves Domain blank and its brand filled in.
  - `lockedTo: { pitchId }` with a failing `openPitchAction` shows the Peec message and keeps Save disabled.
  - The existing sample tests in `preview.test.tsx` still pass unchanged.
- [ ] **Step 2: Run** `npx vitest run components/aeo-opportunity-model`. Expect FAIL.
- [ ] **Step 3: Implement it.** Keep `preview.tsx` focused on the report, and put all pitch, scope and match state in `evidence-step.tsx`.
- [ ] **Step 4: Run the same command.** Expect PASS.
- [ ] **Step 5: Check it in the browser.** Use the local production build, with the `.claude/launch.json` entry and Node 20, against the dev database.
  - The sample flow still works end to end.
  - Picking a pitch prefills the prospect, Edit matches lists its prompts, Save matches then Load evidence shows live numbers, and Save then reopen matches.
  - Take a screenshot of the Evidence step.
- [ ] **Step 6: Commit** `feat: evidence step for live pitches` and push.

### Task 10: Gate, PR and self-review

**Files:**
- Modify: none, unless the gate finds something.

- [ ] **Step 1: Push.** The pre-push hook runs `make check`. Expect typecheck, the full Vitest suite, `check:rsc` and the build all passing. Keep the push output as the PR evidence.
- [ ] **Step 2: Open the PR into `dev`** with `gh pr create --base dev`, titled `feat: live evidence in the AEO Opportunity Model → dev`. The body links the spec, the plan and the review log. It lists the migration as pending on dev, staging and production, and notes the #646 numbering if both are open. It names D3, D4 and D5 as still open. It ends with the gate output and the Claude Code line.
- [ ] **Step 3: Post my self-review comment** on how the evidence, grouping, token and source check work. Then add the `self-reviewed` label. Don't ask Paul for review until I say so.

## Not in this plan (spec §12, after review and promotion)

- Applying the migration on dev, then staging through `npm run db:migrate:staging`.
- The Now Sports staging run, which needs D5's per-prompt mapping.
- Recording latency, request counts, units and bytes in `docs/findings/`, and confirming `maxDuration` reaches the action.
- Checking Tina's access (D3), and adding `AHREFS_API_KEY` to production before `main` (D4).
