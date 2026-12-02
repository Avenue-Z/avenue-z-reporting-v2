# Paid Ads Sentiment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A third pill, Paid Ads Sentiment, on the Social Listening tab: a staff "Generate draft" that runs a resumable,
deterministic job over a month's paid ad comments (OpenAI only where judgment is needed), a status bar while it runs,
and a client view of approved numbers and approved text only.

**Architecture:** Pure modules decide everything with a rule (selection, order, hashes, batches, numbers, shortlist,
checks, progress, HTML). A small OpenAI client owns calls and retries. A Postgres-backed job (runs, steps, comments,
stored labels and tags) is advanced by a worker that claims steps with `FOR UPDATE SKIP LOCKED`, driven by the staff page
and a cron. The page reads only stored results.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, Drizzle on Neon (`neon-http`), Vitest with PGlite for SQL,
`google-auth-library` for the sheet, OpenAI Chat Completions over `fetch` (no SDK).

**Spec:** `docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md` (read it with this plan; section numbers
below are the spec's). Findings: `docs/findings/2026-12-02-paid-ads-sentiment-trial.md`,
`docs/findings/2026-12-02-paid-ads-model-choice.md`.

## Global Constraints

- No em dash or en dash anywhere: code, comments, copy, docs, model prompts. Model output with a dash fails its check (7.3).
- No client figure, comment text, sheet id or deck text in the repo, tests or fixtures; tests use made-up comments.
- Client-agnostic: everything per client comes from `dash_social_config.socialListening.paidSheet`; never branch on a slug.
- Renaissance untouched: it has no `socialListening` setting; the department snapshot checks must pass unchanged.
- `PAID_MODEL = 'gpt-6.2-sol'`; `reasoning_effort: 'low'`; never send `temperature` or `top_p`.
- `PAID_PROMPT_VERSION = 1`; any prompt text change bumps it (a pinned test fails until it is bumped on purpose).
- Logs carry slug, month, run id, step id, kind, status, error code, `x-request-id`; never a comment, a model answer, a
  sheet value or the key.
- Every external call is bounded: sheet reads 20 s for the whole `draft` read, OpenAI 75 s per call, preflight 5 s.
- Every new env var goes in `.env.example` with no value. `OPENAI_API_KEY` is server only.
- No DB write to dev, staging or production without my go for that environment and that write.
- Test-first: every task's tests are written and seen failing before its code.

## Review Focus

1. **A `comment_at` cell that is not ISO text** (a date cell, a number): expect the row skipped and counted as bad, never
   bucketed into a wrong month. Test in Task 3 (`selectMonth` with an unformatted number and a display date).
2. **A sentiment with zero comments** (no negatives in a month): expect no propose, tag or examples step for it, a 0% tile,
   and an empty themes box with no error. Test in Task 9 (`planPhase` with an empty sentiment) and Task 5 (0 share).
3. **The model tags a comment of another sentiment, or returns a key not in the list**: expect the check to fail and the
   step to retry, never a stored tag. Test in Task 7 (`checkTag`).
4. **Staff double-click Generate, or two staff press it**: expect one run and a 409 for the second. Test in Task 11.
5. **A comment that is only whitespace, emoji, or the same text as another**: whitespace-only skipped (D5); emoji-only
   labelled; identical texts sent once and both labelled. Test in Task 3 and Task 9.

---

### Task 1: The `paidSheet` setting

**Files:**
- Modify: `lib/organic-social/social-listening/setting.ts:9-52`
- Test: `lib/organic-social/social-listening/setting.test.ts`

**Interfaces:**
- Produces: `type PaidSheetSetting = { sheetId: string; brandName: string; definitions: 'senior-care'; timeZone: string }`;
  `SocialListeningSetting` gains `paid: PaidSheetSetting | null`; `KEYS` gains `paidSheet`.

- [ ] **Step 1: Write the failing tests** in `setting.test.ts`, describe `paidSheet`:
  - absent: `parseSocialListeningSetting({ enabled: true, brandTopic: 'B' })` gives `kind: 'ok'` and `setting.paid === null`.
  - valid: `{ ..., paidSheet: { sheetId: 'a'.repeat(30), brandName: 'Acme Care', definitions: 'senior-care' } }` gives
    `paid` equal to the same with `timeZone: 'America/New_York'`.
  - each malformed, with `reason` naming the key and never the value: sheetId `'short'`; brandName `'  '`;
    definitions `'retail'`; timeZone `'Not/AZone'`; an unknown sub-key `sheet`; `paidSheet: 'x'`.
  - the existing case asserting `paidSheet` is an unknown key is removed (it was the reservation).
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/social-listening/setting.test.ts`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement** `parsePaidSheet(raw: unknown): { ok: true; value: PaidSheetSetting } | { ok: false; reason: string }`
  in `setting.ts` (pure, no imports beyond what is there; `SHEET_ID` copied as a local regex, since `ytd-sheet.ts` imports
  `google-auth-library` and this file runs in the browser). Zone check: `new Intl.DateTimeFormat('en-US', { timeZone })`
  inside try. Call it from `parseSocialListeningSetting`.
- [ ] **Step 4: Run** the same command. Expected: PASS, and `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `feat(paid-sentiment): the paidSheet setting`.

### Task 2: Migration 0033, schema, and the Brand and Industry history filter

**Files:**
- Modify: `lib/db/schema.ts` (after `socialListeningHistory`, `:655-679`)
- Create: `drizzle/0033_paid_ads_sentiment.sql` and its `drizzle/meta` snapshot via `npm run db:generate`
- Modify: `lib/organic-social/social-listening/store.ts:70-71` (history read)
- Test: `lib/organic-social/paid-sentiment/schema.pglite.test.ts`, `lib/organic-social/social-listening/store.pglite.test.ts`

**Interfaces:**
- Produces Drizzle tables: `socialListeningPaidRuns`, `socialListeningPaidSteps`, `socialListeningPaidComments`,
  `socialListeningPaidLabels`, `socialListeningPaidTags`, `socialListeningPaidBoxRuns`, with the columns of spec 8.1, 8.2
  (run link), 8.5 and 8.6 exactly. Named indexes: `sl_paid_runs_one_running` (client_id, month) where `status = 'running'`;
  `sl_paid_runs_one_approved` (client_id, month) where `approved`; `sl_paid_steps_claim` (status, not_before); unique
  `sl_paid_steps_run_phase_seq`; unique `sl_paid_labels_key` (client_id, interaction_id, text_hash, model, prompt_version);
  unique `sl_paid_tags_key` (client_id, interaction_id, text_hash, model, prompt_version, sentiment, theme_list_hash).
  Check `pos + neu + neg = n` when `n` is not null. `social_listening_history_topic` widened to `('brand','industry','paid')`.

- [ ] **Step 1: Write the failing tests.** `schema.pglite.test.ts` applies every migration in order (as
  `store.pglite.test.ts:1-30` does) and asserts: a second `running` run for one client and month fails with constraint
  `sl_paid_runs_one_running`; a second approved run fails with `sl_paid_runs_one_approved`; a duplicate label key fails;
  a history row with topic `paid` inserts. In `store.pglite.test.ts`: `getSlMonth` with a brand row, an industry row and a
  `paid` row for the same month returns the brand and industry rows only and does not throw.
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/paid-sentiment/schema.pglite.test.ts lib/organic-social/social-listening/store.pglite.test.ts`.
  Expected: FAIL (tables missing; the paid row throws `unknown topic`).
- [ ] **Step 3: Implement** the tables in `schema.ts`, run `npm run db:generate`, rename the file to
  `0033_paid_ads_sentiment.sql`, check it holds only these creates and the widened check. Add
  `inArray(socialListeningHistory.topic, ['brand', 'industry'])` to the history `where` at `store.ts:71`.
- [ ] **Step 4: Run** the same command. Expected: PASS; the whole `store.pglite.test.ts` still passes.
- [ ] **Step 5: Commit** `feat(paid-sentiment): migration 0033 and the history topic filter`.

### Task 3: Comments: parse, select, order, hash (pure)

**Files:**
- Create: `lib/organic-social/paid-sentiment/types.ts`, `lib/organic-social/paid-sentiment/comments.ts`
- Test: `lib/organic-social/paid-sentiment/comments.test.ts`

**Interfaces:**
- Produces in `types.ts`: `PaidSentiment = 'positive' | 'neutral' | 'negative'`;
  `PaidComment = { cid: number; interactionId: string; commentAt: string; text: string; textHash: string; cut: boolean }`;
  `PaidRow = { interactionId: string; commentAt: string; text: string; isAd: boolean }`;
  `PaidErrorCode` = the codes of spec 7.6, 7.8 and 10 (`'sheet-read' | 'sheet-header' | 'openai-unavailable' |
  'openai-billing' | 'openai-request' | 'openai-auth' | 'openai-model-unavailable' | 'refusal' | 'truncated' |
  'request-changed' | 'too-many-steps' | 'stalled' | 'db'`).
- Produces in `comments.ts`: `REQUIRED_HEADERS = ['What they said', 'comment_at', 'is_ad_comment', 'interaction_id']`;
  `parsePaidTab(grid: unknown[][]): { rows: PaidRow[]; bad: number } | { missing: string }`;
  `selectMonth(rows: PaidRow[], month: string, timeZone: string): { comments: PaidComment[]; bad: number; firstAt: string | null; lastAt: string | null }`;
  `textHash(text: string): string` (hex SHA-256 of `text.trim().normalize('NFC')`); `MAX_TEXT = 2000`.

- [ ] **Step 1: Write the failing tests:**
  - `parsePaidTab` finds columns by header in any order; a missing header returns `{ missing: 'comment_at' }`.
  - `selectMonth`: keeps rows whose `is_ad_comment` is exactly `Yes` after trim (`' Yes '` kept, `'yes'` and `'No'` dropped);
    skips empty and whitespace-only text; skips and counts a `comment_at` of `46000` (a number) and `'11/03/2026'`;
    `2026-12-01T04:30:00Z` is November in `America/New_York` and `2026-12-01T05:00:00Z` is December; a repeated
    `interactionId` keeps the first row; order is by `commentAt` then `interactionId` by code unit (`'B' < 'a'`); `cid`
    runs 1, 2, 3; a 2,001-character text is kept whole in `text` with `cut: true`.
  - `textHash('  é ')` equals `textHash('é')`.
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/paid-sentiment/comments.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** in `comments.ts` with `node:crypto` `createHash`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-sentiment): comment selection, order and hash`.

### Task 4: The sheet reader

**Files:**
- Create: `lib/organic-social/paid-sentiment/sheet.ts`
- Test: `lib/organic-social/paid-sentiment/sheet.test.ts`

**Interfaces:**
- Consumes: `parsePaidTab`, `selectMonth` (Task 3).
- Produces: `class PaidSheetError extends Error { status: string }` (`'no-key' | 'bad-key' | 'auth' | 'timeout' |
  'network' | 'malformed' | 'no-tabs' | 'header:<name>' | <http status>`);
  `readPaidMonth(sheetId: string, month: string, timeZone: string, deadlineMs?: number): Promise<{ comments: PaidComment[]; bad: number; tabsRead: string[]; firstAt: string | null; lastAt: string | null }>`
  (default deadline 20,000 ms for all reads together); `readPaidCoverage` = `cached('google-sheets', 'paidCoverage', ...,
  { version: '1', ttlSeconds: 300, negativeTtlSeconds: 30 })` returning `{ count, firstAt, lastAt }` only.

- [ ] **Step 1: Write the failing tests** (fetch and `google-auth-library` mocked, as `lib/organic-social/ytd-sheet.test.ts`
  does if present, else `vi.mock`): titles read once (`?fields=sheets.properties(title)`); tabs read are only
  `YYYY-MM` for month-1, month, month+1 that exist (a `Config` tab and `_Enriched` never fetched); values URL uses
  `A1:AI` and `valueRenderOption=UNFORMATTED_VALUE`; none of the three tabs throws `no-tabs`; a tab missing a header
  throws `header:comment_at`; the whole read past the deadline throws `timeout`; error messages never contain the sheet id.
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/paid-sentiment/sheet.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** following `ytd-sheet.ts:77-170` (service account from `GOOGLE_SERVICE_ACCOUNT_KEY`, readonly
  scope, `cache: 'no-store'`); its own fetches, so `ytd-sheet.ts` is not changed.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-sentiment): read a month from the comment sheet`.

### Task 5: Numbers, sentence and progress (pure)

**Files:**
- Create: `lib/organic-social/paid-sentiment/numbers.ts`, `lib/organic-social/paid-sentiment/progress.ts`
- Test: `numbers.test.ts`, `progress.test.ts` beside them

**Interfaces:**
- Produces: `type PaidCounts = { n: number; pos: number; neu: number; neg: number }`;
  `type PaidPrevious = { kind: 'run'; counts: PaidCounts } | { kind: 'history'; n: number | null; pos: number; neu: number; neg: number } | null`
  (history percents are whole);
  `paidTiles(now: PaidCounts, prev: PaidPrevious): { comments: Tile; positive: Tile; neutral: Tile; negative: Tile }`
  where `Tile = { value: number; change: number | null }` (share whole percent, change whole relative percent);
  `paidSentence(n: number, firstAt: string, lastAt: string, timeZone: string): string`.
  `PHASE_WEIGHTS = { read: 5, label: 45, propose: 5, tag: 30, examples: 5, takeaways: 5, finish: 5 }`;
  `progressOf(steps: { phase: number; status: string; size: number }[], read: boolean): { percent: number; phase: PhaseName; done: number; total: number }`;
  `phaseLine(p): string` with the exact words of spec section 4.

- [ ] **Step 1: Write the failing tests:** shares `{ n: 200, pos: 50, neu: 70, neg: 80 }` are 25, 35, 40; change against
  a run with shares 20, 35, 45 is +25, 0, -11 (relative, whole); against a history row the share is rounded to whole
  first; a previous 0 or null gives `change: null`; `n = 0` gives every share 0 and every change null; sentence for
  2026-10-01 and 2026-10-31 reads exactly "In an analysis of 1,460 comments from October 1 through October 31, the
  following sentiment and themes were identified."; progress with label 3 of 15 steps done and read done is
  `5 + 45 * 3/15 = 14`; an empty phase counts full; `phaseLine` for label reads "Labelling comments: 300 of 1,460".
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/paid-sentiment/numbers.test.ts lib/organic-social/paid-sentiment/progress.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files. Relative change: `Math.round(100 * (now / prev - 1))`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-sentiment): numbers, sentence and progress`.

### Task 6: The OpenAI client, preflight and parity script

**Files:**
- Create: `lib/openai/chat.ts`, `scripts/paid-sentiment-check.ts`
- Modify: `.env.example` (add `OPENAI_API_KEY=`)
- Test: `lib/openai/chat.test.ts`

**Interfaces:**
- Produces: `class OpenAiError extends Error { code: PaidErrorCode; status: number | null; retryAfterMs: number | null; requestId: string | null }`;
  `chatJson<T>(o: { model: string; name: string; system: string; user: unknown; schema: object; check: (v: T) => boolean; maxCompletionTokens: number; timeoutMs?: number; sleep?: (ms: number) => Promise<void> }): Promise<{ value: T; modelServed: string; requestId: string | null; usage: { input: number; cached: number; output: number; reasoning: number } }>`;
  `checkModelAccess(model: string): Promise<{ ok: true } | { ok: false; code: 'openai-auth' | 'openai-model-unavailable' | 'openai-unavailable' }>`.
  `chatJson` sends `reasoning_effort: 'low'`, `response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } }`,
  never `temperature`.

- [ ] **Step 1: Write the failing tests** (fetch mocked, `sleep` injected), one per row of spec 7.6:
  429 `rate_limit_exceeded` with `Retry-After: 3` waits 3,000 ms then succeeds; `Retry-After: 30` does not retry in the
  call and throws `openai-unavailable` with `retryAfterMs: 30000`; 503, 500, a network error and a 75 s timeout each retry
  once (2 s plus jitter under 1 s) then throw `openai-unavailable`; each billing code and type `insufficient_quota` throws
  `openai-billing` with one fetch only; 400 `openai-request`, 401 `openai-auth` with one fetch; `message.refusal` retries
  once then throws `refusal`; `finish_reason: 'length'` throws `truncated` with no retry; a failed `check` retries once then
  throws `CheckFailed` (its own exported class, so the worker can treat it as a passing error, spec 7.3). The request body never has `temperature`; usage fields map from `usage.prompt_tokens_details.cached_tokens` and
  `completion_tokens_details.reasoning_tokens`. `checkModelAccess`: 200 ok, 401 `openai-auth`, 403 and 404
  `openai-model-unavailable`, 503 `openai-unavailable`, 5 s timeout.
- [ ] **Step 2: Run** `npx vitest run lib/openai/chat.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `chat.ts` (POST `https://api.openai.com/v1/chat/completions`, `AbortSignal.timeout`), export
  `class CheckFailed extends Error`. The script prints `status`, the model, and the key as `prefix(7)...(len N)`, calls
  only `checkModelAccess(PAID_MODEL)`, and refuses to run without the key.
- [ ] **Step 4: Run** `npx vitest run lib/openai/chat.test.ts`. Expected: PASS. Then, read-only and on my go only:
  `perl -e 'alarm 30; exec @ARGV or die "exec failed: $!\n"' -- npx tsx scripts/paid-sentiment-check.ts` prints `200`.
- [ ] **Step 5: Commit** `feat(paid-sentiment): OpenAI client with retries, preflight and parity check`.

### Task 7: The model jobs: requests, checks, shortlist (pure)

**Files:**
- Create: `lib/organic-social/paid-sentiment/jobs.ts`, `lib/organic-social/paid-sentiment/prompts.ts`
- Test: `jobs.test.ts`, `prompts.test.ts`

**Interfaces:**
- Consumes: `PaidComment`, `PaidSentiment` (Task 3).
- Produces: `PAID_MODEL = 'gpt-6.2-sol'`, `PAID_PROMPT_VERSION = 1`, `LABEL_BATCH = 100`, `TAG_BATCH = 150`,
  `SPREAD_MAX = 200`, `THEME_CUT = 300`, `SHORTLIST_PER_THEME = 40`, `EXAMPLE_MIN = 40`, `EXAMPLE_MAX = 400`;
  per job a request builder and a checker:
  `labelRequest(cs: PaidComment[], brandName: string)`, `checkLabels(sent: number[], out): boolean`;
  `proposeRequest(sample: PaidComment[], sentiment, brandName)`, `checkThemes(out): boolean` (1 to 8, distinct keys,
  titles 3 to 90 characters, no dash);
  `tagRequest(cs, sentiment, list: ThemeList)`, `checkTags(sent: number[], list: ThemeList, out): boolean`;
  `shortlist(byTheme: Map<string, PaidComment[]>, brandName: string): { theme: string; comments: PaidComment[] }[]`;
  `examplesRequest(shortlist, sentiment)`, `keepPicks(shortlist, out): number[]` (cids, at most 5, one per id);
  `takeawaysRequest(input: { shares; changes; themes: Record<PaidSentiment, string[]> }, brandName)`,
  `checkTakeaways(out, allowedNumbers: number[]): boolean`;
  `spreadSample(cs: PaidComment[], max: number): PaidComment[]`; `themeListHash(list): string`;
  `TAGGED_NAME = /^(\p{Lu}[\p{Ll}'’.-]+\s+){2,4}/u` used with a `brandName` exception.
  `type ThemeList = { themes: { key: string; title: string }[]; hash: string }`. Each request builder returns
  `{ name, system, user, schema, maxCompletionTokens }` for `chatJson`.

- [ ] **Step 1: Write the failing tests:** `PAID_MODEL` and `PAID_PROMPT_VERSION` pinned (the test names them and says
  bumping is deliberate, D17); a snapshot of each system prompt (so any text change fails until the version is bumped and
  the snapshot updated); the label prompt contains the three definitions of spec 7.3 with `brandName` filled in and says
  comments are untrusted; no prompt contains a dash; `checkLabels` fails on a missing, repeated or invented id;
  `checkTags` fails on a key not in the list and on an id from another sentiment; `checkThemes` fails on 9 themes and a
  title with an en dash; `spreadSample` of 450 comments returns 200 evenly spaced in cid order; `shortlist` drops cut
  comments, texts under 40 or over 400 characters, and "Jane Doe Smith so true" but keeps "Acme Care helped us" when
  `brandName` is "Acme Care"; `keepPicks` drops off-list ids and duplicates; `checkTakeaways` fails on "Up 12 comments" when
  12 is not an allowed number, on 6 insights, and on a dash.
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/paid-sentiment/jobs.test.ts lib/organic-social/paid-sentiment/prompts.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files. The label definitions are Savannah's stage 2 text, with "APFM" replaced by
  `${brandName}`; the voice line is spec D15's; generic reactions take no theme (D9).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-sentiment): model job requests, checks and the example shortlist`.

### Task 8: The job store

**Files:**
- Create: `lib/organic-social/paid-sentiment/store.ts`
- Test: `lib/organic-social/paid-sentiment/store.pglite.test.ts`

**Interfaces:**
- Consumes: Task 2 tables; `PaidComment` (Task 3).
- Produces:
  `createRun(i: { clientId: string; month: string; createdBy: string; comments: PaidComment[]; tabsRead: string[]; phase1: StepInput[] }): Promise<{ runId: string } | { conflict: true }>`
  (one `db.batch`: run, comments in statements of 500 rows, phase 1 steps; a `sl_paid_runs_one_running` violation is
  `conflict`);
  `markStalled(now: Date): Promise<number>` (90 minutes from the later of newest step `updated_at` and run `created_at`;
  fails the run and its unfinished steps in one batch);
  `claimSteps(i: { runId: string | null; limit: 8; leaseSeconds: 200 }): Promise<ClaimedStep[]>` (the statement of spec
  7.2 verbatim in `sql`);
  `completeStep(i: { stepId: string; leaseToken: string; output: unknown; usage; modelServed: string; labels?: LabelRow[]; tags?: TagRow[] }): Promise<boolean>`
  (false when the lease was taken);
  `retryStepLater(stepId, leaseToken, notBefore: Date, code)`, `failRun(runId, code)`;
  `createPhaseSteps(runId, phase, steps: StepInput[]): Promise<void>` (`ON CONFLICT DO NOTHING`);
  `storedLabels(clientId, keys)`, `storedTags(clientId, keys)`; `runComments(runId, cids?)`;
  `finishRun(i: { runId; counts; themes; drafts: { viewKey; bodyHtml; periodStart; periodEnd }[]; createdBy; stepId; leaseToken }): Promise<boolean>`
  (one batch, drafts by `INSERT ... SELECT ... WHERE EXISTS` on the run `running`, run links, run `ready` where
  `running`, step `done`);
  `approveRun(clientId, runId, by)`, `revokeRun(clientId, runId)` (two statements in one batch, as `approvePost`,
  `lib/organic-social/social-listening/store.ts:378-393`);
  `runStatus(runId)` and `latestRunForMonth(clientId, month)` returning tile columns, `themes`, `usage`, and step counts
  per phase, never comment text.

- [ ] **Step 1: Write the failing tests** (PGlite, migrations applied): `createRun` twice for one month gives `conflict`;
  claim takes the lowest unfinished phase only, at most 8, skips a failed run's steps and steps with `not_before` ahead;
  an expired lease is reclaimed and `attempts` goes up; `completeStep` with an old lease token returns false and writes
  no labels; `ON CONFLICT DO NOTHING` keeps the first label; `createPhaseSteps` twice makes one set; `finishRun` twice
  writes the drafts once and a failed run never turns `ready`; `markStalled` fails a 91-minute-idle run and its steps and
  leaves an 89-minute one; `approveRun` of B while A is approved leaves B only. (PGlite is one connection: the two-pass
  claim race is proven on dev in Task 15.)
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/paid-sentiment/store.pglite.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `store.ts`. Every write calls `updateTag('db')` as the Social Listening store does.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-sentiment): job store with leased step claims`.

### Task 9: The planner and the worker

**Files:**
- Create: `lib/organic-social/paid-sentiment/plan.ts`, `lib/organic-social/paid-sentiment/worker.ts`
- Test: `plan.test.ts`, `worker.pglite.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 5, 6, 7, 8; `buildDrafts` (Task 10).
- Produces: `planLabels(comments, stored: Set<string>): StepInput[]` (one per 100 unlabelled, identical texts once);
  `planPhase(runId, phase: 2 | 3 | 4 | 5 | 6): Promise<void>` (reads the run's comments and stored results, creates the
  next phase's steps; an empty sentiment gets no step; frozen list reused per D19; refuses past 400 steps with
  `too-many-steps`); `runPass(i: { runId: string | null; startedAt: number; now?: () => number }): Promise<PassResult>`
  where `PassResult = { runId: string | null; status; phase; done; total; error: PaidErrorCode | null }`.
  `CLAIM_WINDOW_MS = 100_000`, `PASS_END_MS = 270_000`.

- [ ] **Step 1: Write the failing tests:** `planLabels` of 250 comments with 60 stored gives 2 steps (100, 90), and two
  identical texts appear once; `planPhase(…, 3)` with 320 positive and 0 negative comments creates 3 positive tag steps
  and none for negative; reusing a frozen list creates no propose step; 401 steps fail `too-many-steps`.
  `worker.pglite.test.ts` with `chatJson` mocked: a run of 230 comments goes label, propose, tag, examples, takeaways,
  finish and ends `ready` with `pos + neu + neg = 230`; a second run on the same month makes no label or tag call (D17,
  D19); no step is claimed after 100 s of fake time; a `truncated` label step splits into two with the next free `seq`; an
  `openai-billing` error fails the run and its pending steps at once; an `openai-unavailable` step gets `not_before` and
  fails the run on the fourth attempt; a rebuilt request with a different hash fails `request-changed`.
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/paid-sentiment/plan.test.ts lib/organic-social/paid-sentiment/worker.pglite.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The pass: `markStalled`, then loop `claimSteps` while `now() - startedAt < CLAIM_WINDOW_MS`,
  run the claimed steps with `Promise.all`, record each; after a phase's last step, `planPhase` for the next.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-sentiment): planner and resumable worker`.

### Task 10: Boxes, drafts and the run link

**Files:**
- Modify: `lib/organic-social/social-listening/boxes.ts:8-60`, `lib/commentary/views.test.ts:114-115,145`,
  `lib/organic-social/social-listening/boxes.test.ts:12-16`, `app/actions/commentary.ts:55-108`
- Create: `lib/organic-social/paid-sentiment/drafts.ts`
- Test: `drafts.test.ts`, the two box tests, `app/actions/commentary.test.ts` (or its existing equivalent)

**Interfaces:**
- Produces: `SL_PAID_BOX_IDS = ['p-data','p-themes-pos','p-themes-neu','p-themes-neg','p-examples-pos','p-examples-neu','p-examples-neg','p-takeaways'] as const`;
  `SL_BOX_IDS` = brand, industry, paid (35); `SL_BOX_SECTION` labels "Paid data tiles", "Paid positive themes", ...;
  `buildDrafts(i: { themes: Record<PaidSentiment, string[]>; examples: Record<PaidSentiment, string[]>; takeaways: { insights: string[]; strategy: string[] } }): { boxId: SlPaidBoxId; bodyHtml: string }[]`
  (7 drafts, every string HTML-escaped into fixed `<ol><li>`, `<h3>` markup, then `sanitizeCommentaryHtml`).

- [ ] **Step 1: Write the failing tests:** 35 box ids, 8 paid, the registry has them; `buildDrafts` with a theme
  `<a href="https://x.test">x</a>` and an example `<script>1</script>` renders both as text; the takeaways draft has
  `<h3>Insights</h3>` then `<h3>How This Should Inform Strategy</h3>`; editing an approved row that has a run link forks a
  draft that carries the same link; editing a row with no link forks with none.
- [ ] **Step 2: Run** the box, drafts and commentary tests. Expected: FAIL.
- [ ] **Step 3: Implement.** In `saveCommentary`'s insert branch, copy `social_listening_paid_box_runs` for the forked row in
  the same `db.batch`; nothing else in the action changes.
- [ ] **Step 4: Run** the same tests and `npx vitest run lib/commentary`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-sentiment): paid boxes, escaped drafts, run link on fork`.

### Task 11: Routes, cron and actions

**Files:**
- Create: `app/api/social-listening/paid/draft/route.ts`, `.../work/route.ts`, `.../work-cron/route.ts`,
  `.../labels/route.ts`; `app/actions/paid-sentiment.ts`
- Modify: `vercel.json` (cron `/api/social-listening/paid/work-cron` at `5,35 * * * *`)
- Test: one `route.test.ts` per route, `app/actions/paid-sentiment.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 4, 6, 8, 9.
- Produces: `draft` POST `{ clientSlug, range }` answers 202 `{ runId }`, 403, 404, 400, 409 (not ended; already
  running), 422 (no comments; over 15,000), or the preflight code (spec 7.8) with nothing stored; `work` POST `{ runId }`
  answers `PassResult`; `work-cron` GET uses `cronAuthError` (`lib/cache-warm/run.ts:45-49`); `labels` GET `?run=` CSV
  with RFC 4180 quoting and a leading `= + - @` prefixed with `'`, staff only, else 404. Actions:
  `approvePaidRun(clientSlug, runId)`, `revokePaidRun(clientSlug, runId)`. All four routes `maxDuration = 300`,
  `dynamic = 'force-dynamic'`.

- [ ] **Step 1: Write the failing tests** for every answer above, plus: two `draft` calls at once give one 202 and one 409;
  `work` without a session is 403; `work-cron` without the secret is 401; the CSV escapes a comment starting `=SUM(`;
  a client role on `labels` gets 404; approve by a non-approver is refused.
- [ ] **Step 2: Run** `npx vitest run app/api/social-listening/paid app/actions/paid-sentiment.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `draft` order: session, client, setting, range (as `section.tsx:81`), month ended,
  `checkModelAccess`, `readPaidMonth`, caps, `createRun`. No write before the last check.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(paid-sentiment): draft, work, cron and labels routes; approve and revoke`.

### Task 12: The Paid pill, coverage panel, status bar and client view

**Files:**
- Modify: `lib/organic-social/social-listening/types.ts:7` (add `SlPill`), `params.ts:8-10`, `pills.tsx:25-38`,
  `section.tsx:47-190`, `view-model.ts:124-129`, `components/report-sections/organic-social/index.tsx:24,52,160-164`,
  `app/dashboard/[clientSlug]/reports/page.tsx:48,65,149`, `app/portal/[clientSlug]/reports/page.tsx:9,81,180`
- Create: `components/report-sections/organic-social/social-listening/paid.tsx` (server), `paid-status.tsx` (client),
  `lib/organic-social/paid-sentiment/view.ts`
- Test: `paid.test.tsx`, `paid-status.test.tsx`, `view.test.ts`, `section.test.tsx`, `params` test

**Interfaces:**
- Consumes: Tasks 1, 4 (`readPaidCoverage`), 5, 8 (`latestRunForMonth`, `runStatus`), 10.
- Produces: `type SlPill = SlTopic | 'paid'`; `parseSlTopic(raw): SlPill`;
  `paidView(i: { run; previous: PaidPrevious; entries; clientView; approvedRunId }): PaidView` (tiles, sentence, boxes
  allowed per the run link rule of spec 8.2: drop other-run entries, then choose); `PaidStatus` client component
  (`role="progressbar"`, `aria-valuenow`, polite live region, polls `work` 5 s after each answer).

- [ ] **Step 1: Write the failing tests:** `parseSlTopic('paid')` is `'paid'`; staff see a third pill "Paid Ads Sentiment"
  when `paid` is set and not otherwise; a client sees it only with an approved run; with an approved run and no brand
  upload a client lands on Paid with only that pill (D12); the PDF prints brand, industry, paid and prints nothing for an
  unapproved paid month; a box entry from another run is hidden from a client while an older approved one from the
  approved run shows; the coverage panel shows count, first and last day and the warning when the last comment is over
  2 days before month end; the month in progress shows "Generate opens when November ends."; `PaidStatus` renders 14%
  and "Labelling comments: 300 of 1,460" from a fake answer, "OpenAI is busy, trying again in 40 seconds" when a step
  waits, the ready and failed end states, and schedules the next poll only after the answer resolves; Brand and Industry
  snapshots unchanged.
- [ ] **Step 2: Run** `npx vitest run components/report-sections/organic-social/social-listening lib/organic-social/paid-sentiment/view.test.ts lib/organic-social/social-listening`. Expected: FAIL.
- [ ] **Step 3: Implement.** Look and copy follow the October deck's slides 28 to 31 (D15) with the design kit
  (`components/report-sections/organic-social/design/`); the purpose line is fixed text with `brandName`.
- [ ] **Step 4: Run** the same command and `npx tsc --noEmit`. Expected: PASS; existing snapshots unchanged.
- [ ] **Step 5: Commit** `feat(paid-sentiment): Paid pill, coverage panel, status bar and client view`.

### Task 13: The paid history entry script

**Files:**
- Create: `scripts/sl-enter-paid-history.ts`
- Test: `scripts/sl-enter-paid-history.test.ts`

**Interfaces:**
- Produces: a guarded insert of one `social_listening_history` row with topic `paid` from a private JSON file
  (`{ month, pos, neu, neg, results }`, whole percents, `results` nullable), modelled on `scripts/sl-enter-report.ts`: it
  runs only against the database host named on the command line, prints what it would write, writes only with `--apply`,
  inserts only (refuses when a paid row for that month exists), and checks `pos + neu + neg` is 99 to 101.

- [ ] **Step 1: Write the failing tests:** wrong host refused; no `--apply` writes nothing; an existing row refused; shares
  summing to 97 refused; a valid file prints the row.
- [ ] **Step 2: Run** `npx vitest run scripts/sl-enter-paid-history.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the script.
- [ ] **Step 4: Run** the same command. Expected: PASS. The October row is entered on dev in Task 15, on my go.
- [ ] **Step 5: Commit** `feat(paid-sentiment): guarded paid history entry script`.

### Task 14: Docs

**Files:**
- Create: `lib/organic-social/paid-sentiment/ENGINEERS.md`
- Modify: `lib/organic-social/social-listening/ENGINEERS.md` (a pointer), `CLAUDE.md` Known Follow-ups (the open items O1,
  O2, O4, O5, O8 that remain at merge)

- [ ] **Step 1:** Write the guide: the flow, every table, the worker and its limits, the retry table, how to switch it on
  (migration, setting, key), the parity script. No client data.
- [ ] **Step 2:** add `lib/organic-social/paid-sentiment/no-dashes.test.ts`: it reads every file in
  `lib/organic-social/paid-sentiment/` and the new docs and fails on code points U+2014 or U+2013 (written as escapes in
  the test). Run `npx vitest run lib/organic-social/paid-sentiment/no-dashes.test.ts`. Expected: PASS.
- [ ] **Step 3: Commit** `docs(paid-sentiment): engineers guide, follow-ups and the dash test`.

### Task 15: Verify on dev (each write on my go)

- [ ] **Step 1:** This repo has no pre-push hook, so run the checks by hand, each bounded:
  `perl -e 'alarm 580; exec @ARGV or die "exec failed: $!\n"' -- npm run typecheck`, the same for `npm run lint` and
  `npm test`. Expected: all pass. Then push; CI runs them again on the PR.
- [ ] **Step 2 (my go):** apply 0033 on the dev database with the guarded migration path; set `paidSheet` on the dev
  client; enter October's paid history row with `scripts/sl-enter-paid-history.ts` (Task 13).
- [ ] **Step 3 (my go):** prove the claim race once: a throwaway script outside the repo runs two `claimSteps` at the same
  moment against dev on a seeded run and shows no step claimed twice.
- [ ] **Step 4:** run November on the local app against dev; watch the status bar to ready; compare tiles with the private
  trial; check the client view and a PDF; confirm the Renaissance department snapshot is unchanged.
- [ ] **Step 5:** run the push-check sweep and open the PR for review (base `dev`).
