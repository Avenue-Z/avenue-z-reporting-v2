# Kept Profound volumes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ask Profound once per (term, finished month) and keep the answer for 30 days, so reloads, retries and other
pitches spend nothing against the 600 an hour and 1,000 keywords a day limits.

**Architecture:** A new table and a small store module. `readMappedDemand` reads kept answers first, asks Profound only
for the rest, keeps each answer with a volume as it arrives, and never awaits the database inside the Profound loop.
Counts ride on the result and on a thrown `EvidenceError` into the load's log line.

**Tech Stack:** Next.js 16, TypeScript, Drizzle ORM on Neon Postgres, drizzle-kit migrations, vitest with PGlite.

**Spec:** `docs/superpowers/specs/2026-12-14-aeo-profound-volume-cache-design.md`. Review log MINOR items 7 to 13
(`docs/superpowers/specs/2026-12-14-aeo-evidence-hardening-review-log.md`) are folded in below.

**Branch:** `feat/aeo-profound-volume-cache` off `dev`, worktree
`~/code/worktrees/aeo-opportunity-model-feat-aeo-profound-volume-cache`. PR into `dev`, title ending "→ dev". It stands alone.

## Global Constraints

- `KEEP_DAYS = 30` from `fetched_at` (spec 8, D1). A null volume is never kept (D2).
- `STORE_BUDGET_MS = 5_000` for the kept read, and for awaiting all keeps once the loop ends.
- Key: `keywordKey(term)` (trimmed, lower case, `lib/aeo-opportunity-model/keyword-key.ts:2`) plus `month` (`YYYY-MM`).
  Region, platform, match type and `organizationId` are not in the key: they are constants or unset today. If any
  becomes a setting, it joins the key in that change (review log item 8).
- `volume` is `double precision not null` (nulls are never kept, review log item 12).
- Unchanged: `PROFOUND_CONCURRENCY = 4`, `MAX_TERMS = 200`, the no-retry rule, the Ahrefs fallback, the evidence shape.
- Migration `0039_aeo_opportunity_profound_volumes`, applied on staging and production only on my written go, in
  journal order. Renumber if another PR takes 0039 first.
- Log lines carry fixed codes and counts, never a term, prompt text or raw error text.

## Review Focus

1. Every Profound term in flight when one fails: all settle and are kept before the error is rethrown. Test in Task 3.
2. Database slow, not down: a kept read that never answers is abandoned at 5 s and every term is asked. Test in Task 3.
3. A kept row past 30 days, or with a bad volume (negative, NaN, Infinity): asked again and replaced. Tests in Tasks 2 and 3.
4. "Running Shoes " and "running shoes" in one load: one key, one call, one kept row. Test in Task 3.
5. The migration not applied yet: every load still works as today and logs two lines, a read failure and a keep
   failure (review log item 9). Test in Task 3.

---

### Task 1: Table and migration

**Files:**
- Modify: `lib/db/schema.ts` (after `aeoModelSheetState`, `:1085`)
- Create: `drizzle/0039_aeo_opportunity_profound_volumes.sql` and its journal and snapshot entries, by
  `npx drizzle-kit generate --name aeo_opportunity_profound_volumes`

**Interfaces:**
- Produces: `export const aeoOpportunityProfoundVolumes = pgTable('aeo_opportunity_profound_volumes', { keywordKey: text('keyword_key').notNull(), month: text('month').notNull(), volume: doublePrecision('volume').notNull(), fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull() }, (t) => [primaryKey({ columns: [t.keywordKey, t.month] })])`

- [ ] **Step 1:** Add the table. Run the generate command. Expected: one new SQL file creating the table with the
  composite primary key, and `drizzle/meta/_journal.json` gaining tag `0039_aeo_opportunity_profound_volumes`.
- [ ] **Step 2:** Read the SQL. It must create only this table: no change to any other table.
- [ ] **Step 3: Commit** `feat(aeo-opportunity-model): table for kept Profound volumes (migration 0039)`.

### Task 2: Store module

**Files:**
- Create: `lib/aeo-opportunity-model/profound-volume-store.ts`
- Test: `lib/aeo-opportunity-model/profound-volume-store.test.ts` (PGlite, the pattern in `drafts-store.test.ts:2-4`, `:25-31`)

**Interfaces:**
- Produces:
  - `export const KEEP_DAYS = 30`
  - `export type KeptVolume = { volume: number; fetchedAt: string }`
  - `export async function readKeptVolumes(keys: string[], month: string, now?: Date): Promise<Map<string, KeptVolume>>`
  - `export async function keepVolume(row: { keywordKey: string; month: string; volume: number; fetchedAt: Date }): Promise<void>`
  - `export type VolumeStore = { readKept: typeof readKeptVolumes; keep: typeof keepVolume }` and `export const volumeStore: VolumeStore`

- [ ] **Step 1: Write the failing tests**

```ts
it('keeps a volume and reads it back for that key and month only', ...)
  // keepVolume({ keywordKey: 'running shoes', month: '2026-11', volume: 462842, fetchedAt }) then
  // readKeptVolumes(['running shoes', 'hair loss'], '2026-11') → Map { 'running shoes' → { volume: 462842, fetchedAt: iso } }
  // readKeptVolumes(['running shoes'], '2026-10') → empty Map
it('a second keep for the same key and month replaces volume and fetched_at', ...)
it('a row older than KEEP_DAYS reads as missing', ...)
  // fetchedAt = now - 30 days - 1 ms → missing; now - 29 days → present
it('a row with a negative or non-finite volume reads as missing', ...)
  // insert directly with SQL: -1, 'NaN', 'Infinity'
it('an empty key list makes no query and returns an empty Map', ...)
```

- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/profound-volume-store.test.ts`. Expected: fail (module missing).
- [ ] **Step 3: Implement** with Drizzle `inArray` and `eq(month)`, and `onConflictDoUpdate` on the primary key for `keepVolume`.
- [ ] **Step 4: Run again.** Expected: pass.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): store for kept Profound volumes`.

### Task 3: `readMappedDemand` reads kept answers and keeps new ones

**Files:**
- Modify: `lib/aeo-opportunity-model/vendors/demand.ts:17-54`, `lib/aeo-opportunity-model/vendors/request.ts:7-20`
- Test: `lib/aeo-opportunity-model/vendors/adapters.test.ts` (`describe('Ahrefs evidence and demand fallback')`, calls at `:464-547`)

**Interfaces:**
- Consumes: Task 2 `VolumeStore`, `volumeStore`.
- Produces:
  - `export const STORE_BUDGET_MS = 5_000` in `demand.ts`.
  - `export type ProfoundStats = { kept: number; asked: number }` in `request.ts`; `EvidenceError` gains
    `profoundStats?: ProfoundStats` beside `usage`.
  - `readMappedDemand(mappings, scope, clients = { profound: readProfoundVolume, ahrefs: readAhrefsVolumes, store: volumeStore }, opts)`.
    `clients.store` is optional: absent means no reading or keeping (the existing tests pass `{ profound, ahrefs }`
    and keep working). The result gains `profoundStats: ProfoundStats`.
  - A kept answer fills its `demand.profound` entry with `keyword` as the mapping spells it, `scope` from
    `profoundMonthWindow(month)` plus the fixed region, platform and match type, `retrievedAt` from `fetchedAt`, `volume` (review log item 11).

- [ ] **Step 1: Write the failing tests** (a fake store: `readKept` and `keep` as `vi.fn`)

```ts
it('uses kept answers, asks Profound only for the rest, and keeps each answer with a volume', ...)
  // kept: 'a' → 10; Profound answers 'b' → 20, 'c' → null
  // profound called for b and c only; keep called once, for b with volume 20; result.profoundStats { kept: 1, asked: 2 }
  // row for c still sends its ahrefsKeyword to the Ahrefs fallback
it('treats terms differing only in case and spaces as one key', ...)
it('on a 429, every term that answered, in flight or not, is kept before rate_limited is thrown', ...)
  // 4 terms, concurrency 4: term 2 rejects rate_limited after terms 1, 3, 4 resolve later than it
  // rejects with code 'rate_limited'; keep called for 1, 3 and 4; error.profoundStats { kept: 0, asked: 4 }
it('starts no new term after the first failure', ...)
  // 6 terms; term 1 rejects first; terms 5 and 6 never asked
it('a kept read that fails or passes STORE_BUDGET_MS asks every term', ...)
  // readKept rejects → all asked; readKept never settles (fake timers, advance 5_000) → all asked
it('a keep that fails or never settles does not fail the read, and is abandoned at STORE_BUDGET_MS', ...)
it('with no store the read behaves as today', ...)
```

- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/vendors/adapters.test.ts`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** The loop has to settle every started term before it ends. This is the algorithm the
  tests do not pin by themselves:

```ts
let firstError: unknown = null
const keeps: Promise<unknown>[] = []
await mapWithConcurrency(toAsk, PROFOUND_CONCURRENCY, async ([key, keyword]) => {
  if (firstError !== null) return                      // no new term after a failure
  if (deadline !== undefined && now() >= deadline) { firstError ??= new EvidenceError('Profound', 'timeout'); return }
  try {
    const answer = await clients.profound({ ...scope, keyword })
    asked.set(key, answer)
    if (answer.volume !== null && store) keeps.push(store.keep({ keywordKey: key, month: scope.month, volume: answer.volume, fetchedAt: new Date(answer.retrievedAt) }).catch(() => { keepFailed++ }))
  } catch (error) { firstError ??= error; askedCount++ }   // count a failed ask as asked
})
await capped(Promise.all(keeps), STORE_BUDGET_MS)          // abandoned past the cap, logged as failed
if (firstError !== null) { attach profoundStats to an EvidenceError (wrap a non-EvidenceError as request_failed); throw }
```

  `capped(p, ms)` is a local helper: resolves when `p` settles or after `ms`, whichever comes first, and clears its timer.
  One log line each, at most once per call: `[aeo-opportunity-model] profound_kept_read_failed month=<m>` and
  `[aeo-opportunity-model] profound_keep_failed month=<m> count=<n>`.
- [ ] **Step 4: Run again.** Expected: new and existing demand tests pass.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): read kept Profound volumes before asking, keep new answers`.

### Task 4: Load log line

**Files:**
- Modify: `lib/aeo-opportunity-model/load.ts:71-78` (stats and `finish`), `:108-110`, `:126-130` (catch)
- Test: `lib/aeo-opportunity-model/load.test.ts`

**Interfaces:**
- Consumes: Task 3 `profoundStats` on the result and on `EvidenceError`.

- [ ] **Step 1: Write the failing tests**

```ts
it('logs profound_kept and profound_asked after ahrefs_units on a successful load', ...)
  // demand.profoundStats { kept: 3, asked: 2 } → log line contains 'profound_kept=3 profound_asked=2'
it('logs them from the error when the demand read throws', ...)
  // reject with EvidenceError rate_limited carrying profoundStats { kept: 1, asked: 4 } → 'profound_kept=1 profound_asked=4 ... result=Profound:rate_limited'
it('logs 0 and 0 when the demand read was never reached', ...)
```

- [ ] **Step 2: Run** `npx vitest run lib/aeo-opportunity-model/load.test.ts`. Expected: fail.
- [ ] **Step 3: Implement.** Stats start at `{ kept: 0, asked: 0 }`. Append ` profound_kept=${k} profound_asked=${a}`
  before ` ms=` in `finish`. Update any existing exact-match log assertions in `load.test.ts` to the new line.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit`. Expected: all pass, no type errors.
- [ ] **Step 5: Commit** `feat(aeo-opportunity-model): log kept and asked Profound terms per load`.

### Task 5: Live check and PR

- [ ] **Step 1:** Scratchpad probe, read-only against Profound, PGlite for the store (never a real database): load a
  2-term demand twice. Expected: first run `asked: 2`, second run `kept: 2, asked: 0`, and the Profound
  `x-ratelimit-remaining` header drops by 2 only.
- [ ] **Step 2:** Push, open the PR into `dev`. Body: the spec, the probe output, the edge-case list, and that
  migration 0039 waits for my written go on staging and production.
