# AEO Opportunity Model hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the AEO Opportunity Model into a hub plus a four-step guided flow with saved drafts, auto-suggested search
terms, competitor headroom, topic grouping, one assumptions panel and a runtime data contract, and fix the three staging bugs.

**Architecture:** Model math stays in `lib/aeo-opportunity-model/model.ts` (with #716's `rates` argument). New pure modules
(`suggest.ts`, `overlap.ts`, `topics.ts`, `contract.ts`, `gate.ts`) sit beside it, a new `drafts-store.ts` owns the new
table, and the UI splits the one long `preview.tsx` into a hub and four step components under
`components/aeo-opportunity-model/`. Server actions stay in `app/actions/aeo-opportunity-model.ts`.

**Tech Stack:** Next.js 16 App Router, React server actions, Drizzle on Neon (HTTP batch), zod 4, vitest +
Testing Library, Recharts through `components/charts/line-chart.tsx`, OpenAI through `lib/openai/chat.ts`.

**Spec:** `docs/superpowers/specs/2026-12-08-aeo-opportunity-hub-design.md` (approved at `e65a4e10`). MINOR list:
`docs/superpowers/specs/2026-12-08-aeo-opportunity-hub-review-log.md` (items 2 to 10 are folded into tasks below).
Map: `docs/qa/aeo-opportunity-model-traceability.md`.

## Global Constraints

- PR #716 is merged into `feat/aeo-opportunity-model-v2` at `c2c6450b` (spec O2). Every file #716 touched is edited as it is
  there, not as on `dev`: `buildReport(source, inputs, rates)`, `savedSource(evidence, rates)`,
  `makePresentation(..., modelRates?)`, `saveVersionSchema` with `modelId`, `OpportunityModelPreview({ model, previous })`.
- The PR targets `feat/aeo-opportunity-model-v2`; title ends "→ feat/aeo-opportunity-model-v2". Never `dev`, never `main`.
- Migration: next number after the last entry in `drizzle/meta/_journal.json` on `feat/aeo-opportunity-model-v2` (0037,
  `0037_aeo_model_sheet_state`, so this work takes 0038). Written and committed, never applied. Applying needs Thomas's written go per environment.
- No live OpenAI call until the 6.5 gate is passed (Thomas confirms the account's Data controls and the date is in the spec).
  Every test stubs `chatJson`.
- Where spec 9 says `updatedAt` as the compare token, read `revision` (integer, review log item 7). `updated_at` stays for
  display and sort.
- Every "What to do" line, button label and message is the spec's exact copy (sections 5, 6.3, 9).
- Logs carry project id, counts and codes only. Never prompt text, terms, emails or keys.
- A missing number is null and shows "Not available" (or the existing dash in tables), never 0 (Brief p.5).
- Reuse `components/aeo-outbound/ui.ts` classes. Brand gradient only on the 2px top accent of the three KPI cards, inline CSS.
- No em or en dashes in any copy, comment or commit message.
- Checks before each commit: `npx vitest run <touched folders>`, `npx tsc --noEmit`, `npx eslint <changed files>`. No
  pre-push hook in this repo, so these are the gate.

## Review Focus

1. A pitch whose prompts all lack a Peec topic and whose competitor list is empty: one Uncategorized row, "No competitors
   tracked in this pitch", nothing reads 0. Test in Task 6 and Task 4.
2. Two tabs on one draft typing at once: the second gets "Someone else changed this draft. Reload it." and its text is
   kept on screen, not wiped. Test in Task 14.
3. A user clears Base, then clicks Save version before typing a new value: Save is disabled and nothing is sent. Test in
   Task 16.
4. A suggest call that comes back with terms containing commas or 300-character strings: those prompts are Needs a term,
   others keep theirs. Test in Task 5.
5. Reopening an old saved version (no `suggestedCount`, no `topics`, no `matchStatus`) from the hub: it opens, shows its
   old priorities and reads Checked. Test in Task 3 and Task 12.

---

### Task 0: Branch and re-cite

**Files:**
- Modify: `docs/superpowers/specs/2026-12-08-aeo-opportunity-hub-design.md` (section 14 only)

- [ ] **Step 1:** Confirm #716 is merged: `gh pr view 716 --json state,baseRefName` shows `MERGED` and
  `feat/aeo-opportunity-model-v2`. If not, stop.
- [ ] **Step 2:** `git fetch origin && git merge origin/feat/aeo-opportunity-model-v2` into `feat/aeo-opportunity-hub` (docs only
  on this branch, so no conflicts; no rebase, no force push). Push.
- [ ] **Step 3:** For each row of spec section 14, open the file on the merged branch and replace the "#716" column with
  the line now on `feat/aeo-opportunity-model-v2`. Record the last journal entry and the migration number this work takes.
- [ ] **Step 4:** Commit `docs(aeo-opportunity-model): re-cite against feat/aeo-opportunity-model-v2` and push.

### Task 1: Ahrefs-only matches (spec 6.6, G3)

**Files:**
- Modify: `lib/aeo-opportunity-model/setup.ts` (the `.refine` at `:41` and `AHREFS_ONLY_MESSAGE` at `:8`)
- Modify: `lib/aeo-opportunity-model/vendors/demand.ts:39`
- Test: `lib/aeo-opportunity-model/setup-store.test.ts`, `lib/aeo-opportunity-model/vendors/adapters.test.ts`,
  `lib/aeo-opportunity-model/model.test.ts`

**Interfaces:** Produces `matchesSchema` that accepts `{ profoundTerm: null, ahrefsKeyword: 'x' }`.

- [ ] **Step 1: Failing tests.**
  - `matchesSchema accepts an Ahrefs-only row`: `matchesSchema.safeParse([{ promptId: 'p1', profoundTerm: null, ahrefsKeyword: 'protein powder' }]).success` is `true`.
  - `readMappedDemand looks up Ahrefs for a row with no Profound term`: stub `profound` (never called for that row) and
    `ahrefs` returning `{ rows: [{ keyword: 'protein powder', volume: 1000 }] }`; expect the row's `ahrefsVolume` 1000,
    `ahrefsQueried` true, and `profound` called 0 times.
  - `an Ahrefs-only row's demand is volume x 0.2` (Model Data!Q5): through `allocateDemand`, 1000 gives 200.
  - Remove the existing test that asserted the Ahrefs-only refusal, and the `AHREFS_ONLY_MESSAGE` export if nothing else imports it (grep first).
- [ ] **Step 2:** Run `npx vitest run lib/aeo-opportunity-model`. Expected: the three new tests FAIL.
- [ ] **Step 3:** Drop the `.refine` at `setup.ts:41`. In `demand.ts:39` set
  `fallback: (!mapping.profoundTerm || observation?.volume === null) ? mapping.ahrefsKeyword : null`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): allow Ahrefs-only matches (G3)`. Body: the edge-case list for
  `demand.ts` (external failure: unchanged, an Ahrefs error still aborts; bounds: `MAX_TERMS` still applies; others decline).

### Task 2: Match status and who checked it (spec 5.3, 6.4; review log item 6)

**Files:**
- Modify: `lib/aeo-opportunity-model/setup.ts` (`Match`, `matchesSchema`), `lib/aeo-opportunity-model/setup-store.ts` (read side)
- Modify: `app/actions/aeo-opportunity-model.ts` (`saveMatchesAction`)
- Test: `lib/aeo-opportunity-model/setup-store.test.ts`, `app/actions/aeo-opportunity-model.test.ts`

**Interfaces:**
- Produces: `type MatchStatus = 'suggested' | 'checked'`;
  `type Match = { promptId: string; profoundTerm: string | null; ahrefsKeyword: string | null; status: MatchStatus; checkedBy: string | null }`.
- Produces: `stampChecks(stored: Match[], sent: Array<Pick<Match, 'promptId' | 'profoundTerm' | 'ahrefsKeyword'>>, confirmedPromptIds: string[], staff: string): Match[]` in `setup.ts`.
- `saveMatchesAction` request gains `confirmedPromptIds: string[]` (max 500); any `status` or `checkedBy` in the request is stripped by the schema.

- [ ] **Step 1: Failing tests.**
  - `a stored match without status reads as checked with checkedBy null` (readSetup on a row whose jsonb has the old shape).
  - `stampChecks marks edited rows and confirmed rows checked by staff, and copies the stored status for the rest`:
    stored `[{p1 suggested}, {p2 suggested}, {p3 checked by a@x}]`, sent p1 with a changed term, confirmed `['p2']`,
    staff `b@x` gives p1 checked/b@x, p2 checked/b@x, p3 checked/a@x.
  - `saveMatchesAction ignores a browser-sent status`: send `status: 'checked'` on an unedited, unconfirmed row; stored stays `suggested`.
- [ ] **Step 2:** Run `npx vitest run lib/aeo-opportunity-model app/actions`. Expected: FAIL.
- [ ] **Step 3:** Implement. The stored schema defaults `status` to `'checked'` and `checkedBy` to `null` on read.
  `saveMatchesAction` reads the current setup, calls `stampChecks` with `access.email`, then `saveSetup` as today.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): match status, set by the server`.

### Task 3: Evidence v2 and saved status (spec 6.4; review log item 8)

**Files:**
- Modify: `lib/aeo-opportunity-model/evidence.ts` (`rowSchema`, `evidenceSchema`, `buildEvidence`), `lib/aeo-opportunity-model/load.ts` (pass matches to `buildEvidence`)
- Modify: `lib/aeo-opportunity-model/presentation.ts` (`savedSourceSchema`, `savedSource`)
- Test: `evidence.test.ts`, `presentation.test.ts`, `load.test.ts`

**Interfaces:**
- Consumes: `Match` (Task 2).
- Produces: `EvidenceRow.matchStatus: MatchStatus | null`; `evidenceSchema.version: 2`;
  `buildEvidence({ ..., matches: Match[] })`; `SavedSource.suggestedCount?: number` computed inside `savedSource()`.

- [ ] **Step 1: Failing tests.**
  - `buildEvidence copies each prompt's match status and gives null to a prompt with no match`.
  - `a version 1 evidence fails evidenceSchema` (and so a stale token's evidence is refused by the save action).
  - `savedSource counts suggested rows`: 3 rows, 2 suggested, gives `suggestedCount: 2`.
  - `a saved presentation without suggestedCount parses` (fixture from an existing version payload).
  - `browser and server fingerprints match with suggested rows` (call `makePresentation` + `presentationFingerprint` twice on the same evidence, through the server path used by `saveOpportunityVersionAction`).
- [ ] **Step 2:** Run `npx vitest run lib/aeo-opportunity-model`. Expected: FAIL.
- [ ] **Step 3:** Implement as the Interfaces say. `presentationSourceKey` and `page.tsx`'s version check stay untouched.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): evidence carries match status`.

### Task 4: Competitor visibility (spec 5.5, H12, G2)

**Files:**
- Modify: `lib/aeo-opportunity-model/vendors/peec.ts` (`readPeecVisibility`), `lib/aeo-opportunity-model/evidence.ts`
- Test: `lib/aeo-opportunity-model/vendors/adapters.test.ts`, `evidence.test.ts`

**Interfaces:**
- Produces: `readPeecVisibility` result gains `competitors: { meanVisibility: number }[]` (one per non-own brand with at
  least one observed prompt, no names); `Evidence.competitors: { count: number; topMeanVisibility: number | null }`.
- Produces: `competitorRoom(evidence): { kind: 'none' } | { kind: 'room'; top: number; points: number }` in `evidence.ts`,
  `points = max(0, top - observed.meanVisibility) * 100`, rounded to 1 decimal.

- [ ] **Step 1: Failing tests.**
  - `readPeecVisibility returns own rows unchanged and a mean per competitor`: stub `/reports/brands` with own and two
    competitor brands; own `meanVisibility` equals today's; competitors `[0.2819, 0.2247]` order-free.
  - `the brands report is sent without the own-brand having filter` (inspect the stubbed request body).
  - `an observation for a brand not in /brands is invalid_response` (the existing integrity rule extended to all brands).
  - `competitorRoom gives none with no competitors, and 13.8 points for Now Sports' figures` (0.1439 vs 0.2819).
- [ ] **Step 2:** Run `npx vitest run lib/aeo-opportunity-model`. Expected: FAIL.
- [ ] **Step 3:** Implement. Own-brand rows are filtered from the same response (keep `byPrompt` built from own rows only).
  `MAX_ROWS` 10,000 (`peec.ts:8`) bounds the larger answer.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): competitor visibility from the pitch`. Body: edge-case list
  (bounds: rows times brands under `MAX_ROWS`, refusal path unchanged; others decline).

### Task 5: Auto matching (spec 6.1 to 6.3, H13, H15)

**Files:**
- Create: `lib/aeo-opportunity-model/overlap.ts`, `lib/aeo-opportunity-model/suggest.ts`
- Modify: `app/actions/aeo-opportunity-model.ts` (`suggestMatchesAction`)
- Test: `lib/aeo-opportunity-model/overlap.test.ts`, `lib/aeo-opportunity-model/suggest.test.ts`, `app/actions/aeo-opportunity-model.test.ts`

**Interfaces:**
- Produces: `collapseTerms(terms: string[], fixed: string[]): Map<string, string>` (key `keywordKey(term)` to the kept term).
- Produces: `suggestMatches(input: { projectId: string; scope: SetupScope }, deps: SuggestDeps): Promise<SuggestResult>`
  where `SuggestDeps = Pick<LoadDeps, 'peec' | 'readPeecPitch' | 'readPeecVisibility' | 'readSetup' | 'now' | 'log'> & { chat: typeof chatJson; saveSetup: typeof saveSetup }`
  and `SuggestResult = { ok: true; revision: number; suggested: number; checked: number; needsTerm: number; failed: string | null } | { ok: false; error: string }`.
- Constants in `suggest.ts`: `BATCH_SIZE = 50`, `QUESTION_CHARS = 300`, `MAX_COMPLETION_TOKENS = 8_000`, `MAX_SUGGESTED_TERMS = 200`.

- [ ] **Step 1: Failing overlap tests** (the trial's recorded terms, spec 6.2 step 4):
  - `protein powder brands, protein powder types and unflavored protein powder collapse to protein powder`.
  - `stim-free workout supplements collapses to workout supplements`.
  - `a one-word term never absorbs`: `['protein', 'protein powder']` stays as is.
  - `a fixed (checked) term is a target but is never rewritten`.
  - `the shortest target wins, then alphabetical`.
- [ ] **Step 2: Failing suggest tests** (stubbed deps):
  - `fills only prompts without a stored match and never changes a checked one`.
  - `120 prompts make 3 chat calls of at most 50, run together` (count calls, assert each user payload length).
  - `each question is cut to 300 characters` and `ids the model invents or leaves out are dropped`.
  - `a term with a comma or over 200 characters makes that prompt Needs a term` (Review Focus 4).
  - `each OpenAiError code and CheckFailed leaves that call's prompts Needs a term, never throws`; codes
    `openai-billing, openai-auth, openai-model-unavailable, openai-unavailable, openai-request, truncated, refusal`.
  - `over 200 distinct terms saves nothing and returns the too-many message` (spec 6.2 step 5 copy).
  - `a CAS conflict re-reads and re-merges once with no new chat call; a second conflict returns the conflict message`.
  - `writes profoundTerm and ahrefsKeyword equal to the term with status suggested`.
  - `no log line contains prompt text or a term` (capture `log`, assert against the fixture strings).
- [ ] **Step 3:** Run `npx vitest run lib/aeo-opportunity-model`. Expected: FAIL.
- [ ] **Step 4:** Implement. System text exactly: "Map each question to a 1 to 3 word lowercase search head term. Reuse a
  term across questions about the same thing. Return every id once." User payload `{ questions: [{ id, topic, text }] }`.
  `check` rejects any term outside the `matchesSchema` term rule. Model `PAID_MODEL`. Log line
  `[aeo-opportunity-model] suggest failed reason=<code> project=<id> prompts=<n>`.
- [ ] **Step 5:** `suggestMatchesAction({ draftId, pitchId })` behind `authorizeWrite`; a sample draft returns
  `{ ok: false, error: 'Sample data needs no evidence.' }` with no call. Test it.
- [ ] **Step 6:** Run again. Expected: PASS.
- [ ] **Step 7:** Commit `feat(aeo-opportunity-model): suggest search terms (G5)` with the edge-case list (external
  failure, bounds, visibility, security: prompt text to OpenAI under H11; all `fix`).

### Task 6: Topics by Peec topic (spec 5.5, H9, G1)

**Files:**
- Create: `lib/aeo-opportunity-model/topics.ts`
- Modify: `lib/aeo-opportunity-model/presentation.ts` (`ReportSource.prompts?`, `buildReport` output, saved `evidence` schema), `lib/aeo-opportunity-model/evidence.ts` (`liveReportSource`)
- Test: `lib/aeo-opportunity-model/topics.test.ts`, `presentation.test.ts`

**Interfaces:**
- Produces: `type TopicPrompt = { topic: string | null; visibility: number | null; demandShare: number | null }`;
  `buildTopics(prompts: TopicPrompt[], baseLiftPoints: number | null, rates: ModelRates, ltv: number | null): TopicRow[]`;
  `type TopicRow = { topic: string; promptCount: number; visibility: number | null; demand: number | null; exposure: number | null; value: number | null }`.
- `ReportSource.prompts?: TopicPrompt[]` (live only; the sample has none and gets one Uncategorized row from `observed`).
- `buildReport` adds `evidence.topics` (display strings); saved schema keeps `priorities` and adds optional `topics`.

- [ ] **Step 1: Failing tests** (formulas from spec 5.5, Topic View B5:F5):
  - `promptCount counts every prompt in the topic, observed or not` (COUNTIF).
  - `visibility averages only observed prompts, and is null when none is observed` (AVERAGEIF, never 0).
  - `demand sums each prompt's share of its pool` (SUMIF on R), shared pool split across two topics.
  - `exposure equals demand x Base lift x 6.5/12` and matches `baseTopicPriority` (5,000 and 20 give 541.67).
  - `value is exposure x visit rate x conversion rate x LTV, null without LTV`.
  - `a null topic goes to Uncategorized; rows sort by exposure, highest first`.
  - `a pitch with no topics gives one Uncategorized row` (Review Focus 1).
  - `an old saved presentation with only priorities still parses and renders its priorities` (Review Focus 5).
- [ ] **Step 2:** Run `npx vitest run lib/aeo-opportunity-model`. Expected: FAIL.
- [ ] **Step 3:** Implement. `liveReportSource` builds `prompts` from evidence rows and `allocateDemand(...).rows`'
  `demandPerPrompt` by group key.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): topics grouped by Peec topic (G1)`.

### Task 7: Data contract and gate (spec 10, H7)

**Files:**
- Create: `lib/aeo-opportunity-model/contract.ts`, `gate.ts`, `contract-yaml.ts`, `docs/contracts/aeo-opportunity-model/` (generated, plus a hand-written `README.md`)
- Test: `lib/aeo-opportunity-model/contract.test.ts`, `gate.test.ts`, `contract-yaml.test.ts`

**Interfaces:**
- Mirror `lib/organic-social/aeo-informed/contract.ts` (`FieldSpec`, `CONTRACT_VERSION = '1.0.0'`), `contract-validate.ts`
  (reuse `validateRow`/`validateRows` by import, not a copy; review log item 3) and `contract-yaml.ts` (`CONTRACT_DIR`, `renderContractFiles()`).
- Produces: `type GateInput = { prospect: Prospect; evidence: Evidence | 'sample'; inputs: Assumptions; rates: ModelRates; results: Record<Scenario, ReturnType<typeof projectScenario>>; topics: TopicRow[]; panel: PanelEntry[]; caveat: string }`;
  `runGate(input: GateInput): GateViolation[]` with `GateViolation = { code: string; severity: 'error' | 'warning'; where: string }`.
- Produces: `RATE_SOURCES: Record<keyof ModelRates, string>`, the four `Inputs!E16:E19` strings word for word (spec 5.5).

- [ ] **Step 1: Failing tests.** One per gate rule in spec 10, each failing on a broken fixture and passing on the sample:
  null chain (`exposure`, `visits`, `customers`, `value`, `search` per `model.ts:100-115`), 13 ramp points capped at 1,
  scenario in the three, every panel entry has class and source, caveat present, suggested rows imply the label,
  coverage under half is a warning; competitor fields present in the Evidence group (spec 5.5). Plus `RATE_SOURCES equal Inputs!E16:E19` (and, once merged, #716's
  `sheet/structure.json` entries) and the YAML drift test from the aeo-informed pattern.
- [ ] **Step 2:** Run `npx vitest run lib/aeo-opportunity-model`. Expected: FAIL.
- [ ] **Step 3:** Implement. Rule codes are stable strings (`null_chain_visits`, `ramp_points`, ...). Generate the YAML.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): data contract and gate`.

### Task 8: Drafts table and store (spec 9; review log item 7)

**Files:**
- Modify: `lib/db/schema.ts` (`aeoOpportunityDrafts`)
- Create: `drizzle/<NNNN>_aeo_opportunity_drafts.sql` and its snapshot and journal entry via `npx drizzle-kit generate`
  (number from Task 0), `lib/aeo-opportunity-model/drafts-store.ts`
- Modify: `MIGRATIONS-PENDING.md` (one line: not applied, needs Thomas's written go per environment)
- Test: `lib/aeo-opportunity-model/drafts-store.test.ts`

**Interfaces:**
- Columns: spec 9, plus `revision integer not null default 1` (compare on it; `updated_at` for display and sort).
- Produces: `type DraftInputs = { lifts: Record<Scenario, string>; lifetimeRevenue: string; costPerClick: string; scenario: Scenario }`;
  `createDraft(i: { id; source; prospect; runId: string | null; staff }): Promise<{ id: string; revision: number }>`
  (returns the existing draft for a `runId` that has one);
  `updateDraft(i: { id; revision; step?; prospect?; inputs?; staff }): Promise<{ revision: number } | 'conflict'>`;
  `setDraftEvidence(i: { id; revision; evidence; token; staff }): Promise<{ revision: number } | 'conflict'>`;
  `type Draft = { id: string; runId: string | null; source: { kind: 'sample' } | { kind: 'pitch'; pitchId: string }; prospect: Prospect; step: 'prospect' | 'evidence' | 'assumptions' | 'results'; inputs: DraftInputs; evidence: Evidence | null; token: string | null; revision: number; updatedAt: string; updatedBy: string }`;
  `getDraft(id): Promise<Draft | null>`; `deleteDraft(id): Promise<void>`; `deleteDraftQuery(id)` (a query for `db.batch`).

- [ ] **Step 1: Failing tests** (the repo's existing store test pattern for `setup-store.test.ts`):
  create then get; update with a stale revision returns `'conflict'` and changes nothing; evidence and token both or
  neither (check constraint); a second `createDraft` with the same `runId` returns the first; step `prospect` accepted.
- [ ] **Step 2:** Run `npx vitest run lib/aeo-opportunity-model`. Expected: FAIL.
- [ ] **Step 3:** Implement and generate the migration. Do not run `drizzle-kit migrate` or `push` anywhere.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): drafts table (not applied)`.

### Task 9: Save deletes the draft; hub list query (spec 5.1, 9; review log item 2)

**Files:**
- Modify: `lib/aeo-opportunity-model/store.ts` (`saveVersion`), create `listOpportunities` in the same file
- Test: `lib/aeo-opportunity-model/store.test.ts` (new)

**Interfaces:**
- `saveVersion({ ..., draftId: string | null })`: both paths are one `db.batch` (`[run, version, deleteDraft]` or
  `[version, deleteDraft]`); the duplicate-id replay also deletes the draft.
- Produces: `listOpportunities(i: { tab: 'all' | 'drafts' | 'saved' | 'presented'; q?: string; before?: { updatedAt: string; id: string } }): Promise<{ rows: HubRow[]; counts: Record<'all' | 'drafts' | 'saved' | 'presented', number>; next: { updatedAt: string; id: string } | null }>`;
  `type HubRow = { kind: 'draft' | 'run'; id: string; runId: string | null; brand: string; domain: string; status: 'Draft' | 'Saved' | 'Presented'; draftInProgress: boolean; step: string | null; evidenceLoaded: boolean; headline: { label: string; value: string } | null; versionCount: number; matches: 'Suggested' | 'Checked' | 'None yet' | 'Sample data'; updatedAt: string; updatedBy: string }`. 50 a page.

- [ ] **Step 1: Failing tests:** batch on both paths includes the draft delete; replay deletes it; the list's SQL selects
  no `evidence` column and no whole `payload` (assert on the generated SQL string); status per spec 9; `q` matches brand,
  domain, project and last editor; keyset paging returns `next`; a version with no `suggestedCount` reads Checked.
- [ ] **Step 2:** Run `npx vitest run lib/aeo-opportunity-model`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): save clears the draft; hub list`.

### Task 10: Server actions (spec 9 table, 5.3)

**Files:**
- Modify: `app/actions/aeo-opportunity-model.ts`, `lib/aeo-opportunity-model/presentation.ts` (`saveVersionSchema` gains `draftId`)
- Test: `app/actions/aeo-opportunity-model.test.ts`

**Interfaces:** exactly the spec 9 table: `createDraftAction`, `updateDraftAction`, `deleteDraftAction`,
`listOpportunitiesAction`, `suggestMatchesAction` (Task 5), and the changed `loadOpportunityEvidenceAction` (adds
`draftId`, writes evidence via `setDraftEvidence`, returns `revision`), `saveOpportunityVersionAction` (adds `draftId`).
Every draft write returns the new `revision`. Revalidate `OPPORTUNITY_PATH` and `${OPPORTUNITY_PATH}/saved` on writes.

- [ ] **Step 1: Failing tests:** each action refuses without access; save refused while inputs fail `liftsSchema`
  (Review Focus 3) and when `evidence.setupRevision` differs from `readSetup`'s revision (copy from spec 5.3); load
  returns a revision and the draft holds the evidence; a sample draft's load makes no vendor call.
- [ ] **Step 2:** Run `npx vitest run app/actions`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): draft actions`.

### Task 11: Sidebar opens internal tools in the same tab (spec 7, bug 2)

**Files:**
- Modify: `components/layout/sidebar.tsx:973` area
- Test: the sidebar's existing test file (find with `ls components/layout/*.test.tsx`), or a new `sidebar-tools.test.tsx`

- [ ] **Step 1: Failing test:** an internal tool (`url` starting with `/`) renders a link with no `target`; an external one keeps `target="_blank"`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Use Next `Link` when `tool.url.startsWith('/')`, the rule at `app/tools/[teamSlug]/page.tsx:35`.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit `fix(sidebar): internal tools open in the same tab`.

### Task 12: Hub page, Settings link, #715 note (spec 4, 5.1, H5)

**Files:**
- Modify: `app/tools/new-business/aeo-opportunity-model/page.tsx` (hub at the base path; `?from=` redirect),
  `app/tools/new-business/aeo-opportunity-model/saved/page.tsx` (redirect to `?tab=saved`)
- Create: `components/aeo-opportunity-model/hub.tsx`
- Modify: `components/aeo-outbound/messages.ts` (`WHO_CAN_USE_NOTE`), `components/aeo-outbound/settings-form.test.tsx`
- Test: `components/aeo-opportunity-model/hub.test.tsx`, `app/tools/new-business/aeo-opportunity-model/page.test.tsx`

**Interfaces:** `Hub({ initial: Awaited<ReturnType<typeof listOpportunities>>; tab; q; admin: boolean })`.
`WHO_CAN_USE_NOTE = 'People who can open the AEO Outbound Snapshot and the AEO Opportunity Model, and who can change these settings.'`

- [ ] **Step 1: Failing tests:** title, subtitle and empty state copy (spec 5.1); four tabs with counts; Settings link to
  `/tools/new-business/settings` only when `admin`; Continue on drafts, Open on runs; Delete draft asks first
  (`components/aeo-outbound/confirm-dialog.tsx`); an old version row shows Checked (Review Focus 5); `?from=<id>` redirects
  to a draft made from that version; `/saved` and `/saved?before=...` both redirect to the Saved tab's first page (the hub pages by its
  own cursor, so an old `before` is not carried; review log item 2); the settings note test from #715.
- [ ] **Step 2:** Run `npx vitest run components/aeo-opportunity-model components/aeo-outbound app/tools/new-business`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): hub (folds in #715)`.

### Task 13: Flow shell and Step 1 Prospect (spec 4, 5.2)

**Files:**
- Modify: `app/tools/new-business/aeo-opportunity-model/saved/[versionId]/page.tsx` (Make a new version)
- Create: `app/tools/new-business/aeo-opportunity-model/new/page.tsx`, `app/tools/new-business/aeo-opportunity-model/draft/[draftId]/page.tsx` (`maxDuration = 300`),
  `components/aeo-opportunity-model/flow.tsx` (step header, "What to do" line, Back), `components/aeo-opportunity-model/step-prospect.tsx`
- Test: `components/aeo-opportunity-model/step-prospect.test.tsx`, `flow.test.tsx`

**Interfaces:** move `ToolModel` (#716, `preview.tsx`) into `flow.tsx` and export it from there.
`Flow({ draft: Draft; step: 'prospect' | 'evidence' | 'assumptions' | 'results'; model: ToolModel; admin: boolean })`.
`STEP_HELP: Record<Step, string>` holds the four "What to do" lines from spec 5.2 to 5.5 verbatim.

- [ ] **Step 1: Failing tests:** each step shows its exact "What to do" line; picking a pitch fills brand and first usable
  domain (today's rule, `preview.tsx` prefill); Continue validates with `prospectSchema` and calls `createDraftAction`;
  "Try it with sample data" makes a sample draft; a saved-opportunity draft shows the prospect read-only; the saved
  page (`saved/[versionId]/page.tsx`) has "Make a new version", which calls `createDraftAction` with the version's
  `runId`, prospect, inputs and pitch, and opens the existing draft when one is open (spec 4).
- [ ] **Step 2:** Run `npx vitest run components/aeo-opportunity-model`. Expected: FAIL.
- [ ] **Step 3:** Implement. The step lives in `?step=`, so Back works.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): guided flow and prospect step`.

### Task 14: Step 2 Evidence (spec 5.3)

**Files:**
- Create: `components/aeo-opportunity-model/step-evidence.tsx`, `components/aeo-opportunity-model/match-table.tsx`
- Modify or retire: `components/aeo-opportunity-model/evidence-step.tsx` (move the scope editor into "Change what's included")
- Test: `step-evidence.test.tsx`, `match-table.test.tsx`

- [ ] **Step 1: Failing tests:** Get evidence calls suggest then load and ticks the three checklist lines in order with
  the spec's words; the suggested label shows when any row is suggested; "N questions found no demand. They count as
  unknown, not zero."; Change what's included is closed by default and says it applies to every draft on the pitch; a
  pitch over 20 engines opens it with the spec's line; Check matches table sends `confirmedPromptIds`; evidence over a day
  old shows the spec's line; a revision mismatch blocks Continue with the spec's line; a sample draft shows "Sample data"
  and makes no calls; two tabs: the second's update gets the conflict message and its text stays (Review Focus 2).
- [ ] **Step 2:** Run `npx vitest run components/aeo-opportunity-model`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): evidence step`.

### Task 15: Step 3 Assumptions (spec 5.4, 5.5 competitor line)

**Files:**
- Create: `components/aeo-opportunity-model/step-assumptions.tsx`, `components/aeo-opportunity-model/draft-save-queue.ts`
- Test: `step-assumptions.test.tsx`, `draft-save-queue.test.ts`

**Interfaces:** `draft-save-queue.ts` follows `components/aeo-outbound/save-queue.ts` (`SendResult` with `revision`), one
send at a time, 800 ms debounce, carries the revision from each answer.

- [ ] **Step 1: Failing tests:** lift line reads "Points added to today's X%. Room to grow: up to Y points." with Y = 100
  minus today; the competitor line "Top tracked competitor: X%. Room to catch up: Y points." and a mark on any lift above
  Y; "No competitors tracked in this pitch" with none (Review Focus 1); the four rates read-only with `RATE_SOURCES`;
  guidance from the model config (`guidance.lift`, `.ltv`, `.cpc`); typing saves once after 800 ms; two quick edits send
  in order with the second carrying the first's revision.
- [ ] **Step 2:** Run `npx vitest run components/aeo-opportunity-model`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): assumptions step`.

### Task 16: Step 4 Results (spec 5.5, 8, 10; bugs 1 and 3)

**Files:**
- Create: `components/aeo-opportunity-model/step-results.tsx`, `components/aeo-opportunity-model/sources-panel.tsx`
- Modify: `components/charts/line-chart.tsx` (optional `animate?: boolean`, default true; false sets `isAnimationActive: false`)
- Retire: the old long page body in `components/aeo-opportunity-model/preview.tsx` once nothing imports it (grep)
- Test: `step-results.test.tsx`, `sources-panel.test.tsx`

- [ ] **Step 1: Failing tests:** order of sections as spec 5.5; no two-column grid (bug 1); clearing Base keeps the chart
  mounted and the last valid numbers with "Showing the last valid lifts" (bug 3), and Save version is disabled until it is
  valid (Review Focus 3); the chart gets `animate={false}`; topics table has the six Topic View columns; the panel has
  Observed, You entered (with "Not entered"), Fixed by the model with `RATE_SOURCES`; a gate error replaces the numbers
  with "This result is missing <items>. Tell engineering."; save calls the action with `draftId` and opens the saved page.
- [ ] **Step 2:** Run `npx vitest run components`. Expected: FAIL.
- [ ] **Step 3:** Implement. Run `runGate` on the raw `projectScenario` results before render, and in
  `saveOpportunityVersionAction` before the insert (Task 10's action, add the test there).
- [ ] **Step 4:** Run again plus `npx tsc --noEmit` and `npx eslint` on changed files. Expected: PASS, no errors.
- [ ] **Step 5:** Commit `feat(aeo-opportunity-model): results step and sources panel`.

### Task 17: Map, click-through, PR

**Files:**
- Modify: `docs/qa/aeo-opportunity-model-traceability.md` (section 7 statuses and proof columns)
- Create: `docs/qa/aeo-opportunity-model-hub-screens/` (screenshots)

- [ ] **Step 1:** Full local run: `npx vitest run`, `npx tsc --noEmit`, `npx eslint` on every changed file. Save the output for the PR.
- [ ] **Step 2:** Ask Thomas for the written go to apply the drafts migration to the preview's database. Without it, stop here.
- [ ] **Step 3:** On the branch's Vercel preview, at 1440px and 375px, screenshot: hub (each tab, empty search), new
  opportunity, sample draft, live prospect with suggested matches (only after the 6.5 gate), Check matches, lift edit
  mid-typing, scenario switch, save, reopen, admin Settings link, sidebar same-tab entry. No black space, no layout jump,
  no new tab. Read each step's "What to do" line as a first-time user.
- [ ] **Step 4:** Each map row in section 7 cites its test and screenshot; only then does it move from Planned to Met.
- [ ] **Step 5:** Open the draft PR into `feat/aeo-opportunity-model-v2`, title ending "→ feat/aeo-opportunity-model-v2", written as
  me in first person, with the local check output. Do not add reviewers. Tell the coordination session that #715 can close.
