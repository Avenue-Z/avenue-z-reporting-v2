# Ahrefs fail-closed (PR #599) — Code Review

Reviewed: **PR #599** (`fix(technical-audit): fail the Ahrefs run when the issues body is unreadable`), branch
`fix/technical-audit-ahrefs-issues-fail-closed` into `dev`, head `964ed849`. It fixes finding **#6** of the Technical
Audit snapshot page review (`docs/qa/technical-audit-snapshot-page-code-review.md`): a 200 `site-audit/issues` body
with no `issues` array completed the Ahrefs run with zero issues. Review scope is exactly the diff
`8fce04a2..964ed849` (`8fce04a2` is the merge-base with `origin/dev`), two commits, no merges:

- `a80aa470` fix(technical-audit): fail the Ahrefs run when the issues body is unreadable
  (`lib/technical-audit/ahrefs.ts`, `ahrefs.test.ts`, `sweep.test.ts`)
- `964ed849` test(technical-audit): give the 17,000-key setHidden test a 30 s timeout (`lib/technical-audit/store.test.ts`)

4 files, +64 / −4, no unrelated code. `origin/dev` has moved 23 commits past the merge-base (to `f251b92b`); none of
them touch `lib/technical-audit/` or `components/report-sections/peec-ai/technical-audit/`.

This document is the review record (comprehension gate per `CLAUDE.md` §"Branch Flow & Promotion Pipeline",
Stage 1). **No code is changed here**: the fixes are tracked as follow-ups in §5.

---

## 1. How it works (comprehension summary)

**The change.** `parseAhrefsIssues` (`lib/technical-audit/ahrefs.ts:43-60`) now throws the fixed string
`Ahrefs issues response unreadable` when the body is not an object or its `issues` field is not an array
(`ahrefs.ts:44-45`; `isRecord` rejects `null`, strings, numbers and top-level arrays, `ahrefs.ts:12`). `issues: []`
still returns `[]`, a valid crawl with no issues. Inside an array, rows that are not objects, lack a string `name`
or `importance`, or have a non-numeric or zero `crawled` are still skipped silently (`ahrefs.ts:47-51`), so an array
of only such rows still returns `[]` (see #1). Nothing else in the production code changes.

**Where an Ahrefs run is decided.** The daily sweep (`/api/tech-audit/sweep`, 06:20 UTC) claims each draft
snapshot's `ahrefs` run (`lib/technical-audit/sweep.ts:173`) and calls `fetchAhrefs` (`sweep.ts:176`), which makes
two calls with the brand's `clients.ahrefs_project_id` and `date=<snapshot_date>T23:59:59`:

1. `GET site-audit/projects` (free) → `parseAhrefsProjects` reads `healthscores[0]` (`ahrefs.ts:27-36`). No
   `Completed` crawl in the 7 days up to the snapshot date → `{ ok: false }` → the run is recorded **`missing`**
   with "No completed Ahrefs crawl within 7 days before …", and the issues call is never made (`ahrefs.ts:163`,
   `sweep.ts:178`).
2. `GET site-audit/issues` (50 API units) → `parseAhrefsIssues` (`ahrefs.ts:165-168`). The parser runs inside
   `fetchAhrefs`, so its throw rejects `fetchAhrefs` itself.

The sweep then lands the run in one of three states:

| Outcome | Path | Run row | Snapshot / metrics |
|---|---|---|---|
| **complete** | `result.ok` → `completeRun` (`sweep.ts:182-190`) | `status complete`, `raw` = both bodies, `last_error` cleared to null (`store.ts:160`) | `ahrefs_health_score`, `ahrefs_crawl_date`, the `ahrefs` issue rows replaced |
| **missing** | `result.ok === false` (no crawl in window) (`sweep.ts:178`) | `status missing`, `last_error` = the reason | untouched |
| **failed** | any throw from `fetchAhrefs` (`sweep.ts:179-180`): HTTP 401/429/5xx, timeout, oversize, invalid JSON, **and now an unreadable issues body** | `status failed`, `last_error` = the fixed message (`failRun`, `store.ts:172-188`) | untouched: the health score from the same response is **not** stored (see #2) |

**Retry.** `claimRun` (`store.ts:76-100`) takes a run that is `pending` or `failed` (plus `missing` only for drafts
dated within 45 days, `sweep.ts:46,126`), only while the snapshot is a draft, and only if it was never started or
its last claim is older than 10 minutes. Each claim increments `attempts` (`store.ts:85`); nothing caps or reads it
for a decision. So a `failed` Ahrefs run is retried by **every daily sweep, for as long as the snapshot stays a
draft, whatever its age** (see #4). A later success overwrites the run as `complete` and clears `last_error`;
`failRun` never overwrites a `complete` run (`store.ts:186`), so a late duplicate failure can't erase good data.

**What the reason carries.** `fail()` logs `[tech-audit] <slug> <date> ahrefs <reason>` (`sweep.ts:72-75`) and the
same reason is stored as `last_error` (truncated at 500, `store.ts:28,181`). The reason comes from
`messageOf` → `clean` (`sweep.ts:54-59`): one line, ≤ 200 chars, and here the fixed 33-character string. No part of
the response body reaches the log, the report or the database row.

**Where the checklist state comes from.** The page loads the selected snapshot's run rows through
`getSnapshotBundle` (`store.ts:218-240`, which selects status and `last_error` but never `raw`) and
`loadTechAuditView` projects them: team viewers get `{ source, status, lastError }`, clients `{ source, status }`
only (`lib/technical-audit/view.ts:209-210`). `buildChecklist` turns the `ahrefs` run into the "Ahrefs" item:
`complete` → ✓ done, `failed` → **! problem with `last_error` as the detail** (`checklist.ts:66-67`), `missing` →
○ to do with its reason (`checklist.ts:69`). The header shows a red "failed" dot by "Ahrefs crawl: —"
(`snapshot-header.tsx:19-22,62`), and the Site health score tile shows "No data for this snapshot", plus the
reason in red for staff only (`health-tiles.tsx:74-80,105-108`). `publishWarnings` (the confirm before Publish)
still lists only GSC slots (`checklist.ts:90-95`), so a failed Ahrefs run does not prompt before publishing (#3).

**What a client sees.** Clients see published snapshots only. A draft whose Ahrefs run failed is invisible to
them. If staff publish it anyway, the client sees the red header dot, "No data for this snapshot" in the health
tile, "—" for the Health Score KPI delta, and no Ahrefs contribution in the issue list. The failure text never
reaches them.

**Net effect of the PR.** Before: an `issues` body with no `issues` array → `complete`, health score stored,
**Ahrefs issues silently absent**, checklist ✓. After: → `failed`, nothing stored for Ahrefs, checklist **!** with
"Ahrefs issues response unreadable", retried daily until the body reads or the month is published.

**The second commit** only adds a 30 s timeout to the `setHidden` 17,000-key PGlite test (`store.test.ts:369`),
which took 5,216 ms on the CI runner against vitest's 5 s default. It changes no assertion and no production code.

---

## 2. Verification method

Every finding was probed against the PR head `964ed849` checked out in a worktree, not just read:

- **Static anchors.** Each cited line confirmed at the stated location in `964ed849`. `git show --stat` per commit
  confirms `a80aa470` touches only `ahrefs.ts`, `ahrefs.test.ts`, `sweep.test.ts` and `964ed849` only
  `store.test.ts` (one line: `})` → `}, 30_000) // …`). `parseAhrefsIssues` and `fetchAhrefs` have no callers
  outside the sweep (`app/api/tech-audit/sweep/route.ts:14,33`; none in `scripts/`).
- **Feature test suite.** `npx vitest run lib/technical-audit app/actions/tech-audit.test.ts app/api/tech-audit
  components/report-sections/peec-ai/technical-audit`: 18 files, 306 tests, all green. The 17,000-key test ran in
  1,016 ms locally.
- **The PR's tests discriminate.** With `ahrefs.ts` reverted to the merge-base and the PR's tests kept, 9 tests
  fail: the 5 `fails closed when issues is not an array` cases, `fetchAhrefs … body-free error`, and the 3 sweep
  `issues missing / null / an object fails the run` cases. File restored after, tree clean.
- **Executed logic (throwaway probe spec in `lib/technical-audit/`, deleted after the run, never committed).**
  - *Shapes* through the shipped `parseAhrefsIssues`. **Throws:** top-level `null`, top-level string, top-level
    array, `{}`, `issues: null`, `issues: {…}`, `issues: 'x'`, `issues: 5`. **Returns `[]`:** `issues: []`,
    `[null, 5, 'x', []]`, `[{ name, importance, crawled: '57' }]` (string count), `[{ name, crawled: 57 }]`
    (no importance), `[{ …, crawled: 0 }]`. A good row next to a junk row returns the good row only.
  - *Full lifecycle* with the real `runSweep`, real `fetchAhrefs` (global `fetch` stubbed: projects returns a
    Completed crawl with health 77; issues returns `{ error: 'vendor detail XYZ' }`) and the **real store** on
    PGlite with migration `0033` (the `store.test.ts` pattern). Results: report `failed` = `[{ alpha, 2026-11-01,
    ahrefs, "Ahrefs issues response unreadable" }]`; run `failed`, `attempts 1`, `last_error` the fixed string,
    `raw` null; snapshot `ahrefs_health_score` and `ahrefs_crawl_date` null; no `tech_audit_metrics` row; 0 Ahrefs
    issue rows; both calls made. The single warn line is `[tech-audit] alpha 2026-11-01 ahrefs Ahrefs issues
    response unreadable`; the logs contain neither the body text nor the API key. A re-sweep at the same instant
    makes **no** call (claim refused inside 10 min). Next day (claim aged): `attempts 2`, still `failed`, both
    calls made again. A sweep dated 2027-06-01 (draft 7 months old, past the 45-day window): `attempts 3`, retried,
    both calls made. Then a good body: `complete`, `attempts 4`, `last_error` null, health 77 stored on the
    snapshot and in metrics, 1 issue row. `failRun` afterwards leaves the run `complete`.
  - *Checklist and view* from the stored rows: the Ahrefs item is `{ state: 'problem', detail: 'Ahrefs issues
    response unreadable' }`; `publishWarnings` returns only the three GSC lines; the team view's runs carry
    `lastError`, its health score is null; the client view of the draft is `null` (no published month). After
    `setSnapshotStatus(published)`, the client view's Ahrefs run is `{ source: 'ahrefs', status: 'failed' }` with
    no `lastError`, health null, 0 issues, and the word "unreadable" appears nowhere in its payload.
  - *Missing path:* `healthscores: []` → `missing`, one call (projects) only.
- **CI on #599** (head `964ed849`): `ci`, `test`, `rsc-boundary`, `checks`, Vercel all pass.
- **PLAUSIBLE (#1).** The code assumption is executed (string `crawled` → `[]` → `complete`). The trigger, a
  row-level Ahrefs shape change, is not observed: no live Ahrefs call was made for this review.

---

## 3. Findings

Severity: **●** correctness · **○** cleanup/convention. Status: CONFIRMED (proven in-tree) / PLAUSIBLE (code
assumption confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | PLAUSIBLE | `lib/technical-audit/ahrefs.ts:47` | A row-level shape change (e.g. `crawled` sent as a string, `importance` renamed) still completes the run with zero Ahrefs issues: the same silent symptom as old #6, one level down. This is the PR's declared follow-up |
| 2 | ○ | CONFIRMED | `lib/technical-audit/sweep.ts:179` | The valid health score from the same response is discarded with the issues: the draft's health tile and KPI go blank until a retry succeeds. Before the PR, a broken body would still have stored the score |
| 3 | ○ | CONFIRMED | `lib/technical-audit/checklist.ts:92` | `publishWarnings` is still GSC-only (old #9 open): the new failure shows **!** in the checklist, but Publish needs no confirm, and the client then sees a red "failed" dot and an empty health tile |
| 4 | ○ | CONFIRMED | `lib/technical-audit/store.ts:89` | A persistently broken body is re-fetched daily for every draft, whatever its age, with `attempts` uncapped: 50 units per draft per day. Before the PR it completed once and stopped |
| 5 | ○ | CONFIRMED | `lib/technical-audit/sweep.ts:180` | When it fires, nothing keeps what Ahrefs sent (`raw` stays null on a failed run, and the log rightly holds only the fixed string), so diagnosing it needs a fresh 50-unit live call that may not reproduce it |
| 6 | ○ | CONFIRMED | `lib/technical-audit/sf.ts:171` | "Matches the SF parser" (PR body, JSDoc intent) is only partly true: SF records `missing` (○ to do, recheck stops after 45 days) where Ahrefs records `failed` (! problem, retried forever), and SF *does* fail closed on an all-unrecognised-rows file, the analogue of #1 that Ahrefs still accepts |
| 7 | ○ | CONFIRMED | `lib/technical-audit/ahrefs.test.ts:67` | Test gaps: a top-level array body and `issues: <number>` aren't in the fail-closed table (both throw, per the probe); `skips unreadable rows inside an issues array` pins #1's current behaviour and must change with it |

Checked, no finding: the error never carries response content (log, report, `last_error`, client payload); a later
success clears `last_error`; a late failure never overwrites a complete run; the claim is refused inside 10 min,
so one sweep makes at most one pair of calls per draft; `issues: []` still completes with the health score; the
30 s timeout is the only change to `store.test.ts`.

---

## 4. Detail

### 1 · ● Row-level shape change still completes with no issues — PLAUSIBLE
The fix guards the container (`issues` must be an array, `ahrefs.ts:45`), but each row is still filtered without
counting what was skipped (`ahrefs.ts:47-51`). If Ahrefs changes a row field (e.g. sends `crawled: "57"`, renames
`importance` to `severity`, or nests the name), every row is dropped, `parseAhrefsIssues` returns `[]`, and the run
completes with the health score and zero Ahrefs issues, with the checklist showing ✓. That is the exact symptom old
#6 described, one level down. **Proven** by the probe: `[{ name, importance, crawled: '57' }]` and
`[{ name, crawled: 57 }]` both return `[]`. The PR says this case "can't be told apart from legitimate `crawled: 0`
drops without a per-row rule". It can, with a simple one: a row with `crawled: 0` is still a *readable* row.
Ahrefs returns every tracked issue (184 rows for Renaissance, per the parent review), most with `crawled: 0`, so a
non-empty array in which **no** row is readable can only mean a shape change. The SF parser already applies this
rule (`sf.ts:171`: rows present, none recognised → fail).
**Suggested fix:** count rows that pass the type checks (`isRecord`, string `name`, string `importance`, numeric
`crawled`) *before* the `crawled > 0` filter; if `rows.length > 0` and that count is 0, throw the same
`Ahrefs issues response unreadable`. All-`crawled: 0` crawls keep completing with no rows. Replace the
`[null, 5]` test (#7) with one that expects the throw, and keep a mixed good/junk case returning the good rows.

### 2 · ○ The health score is discarded with the issues — CONFIRMED (Decide together)
`fetchAhrefs` parses the issues body after the projects body has already produced a valid health score
(`ahrefs.ts:161-168`); the throw rejects the whole call, and the sweep records the source as one `failed` run
(`sweep.ts:179-180`). The probe shows `ahrefs_health_score` null on the snapshot and no metrics row. The draft's
"Site health score" tile reads "No data for this snapshot" and the Health Score KPI shows "—". This is consistent
with how a 429 or timeout on the issues call already behaves, and with one status per source (a run can't be half
complete). It is the right default: a health score next to a silently empty issue list is the misleading state the
PR removes. Recorded so nobody reads a blank health tile as "Ahrefs had no crawl".
**Decide:** keep as is (recommended). If the score is wanted during an outage, it would need a second status or
a partial write, which is more machinery than the case justifies.

### 3 · ○ Publish doesn't prompt on a failed Ahrefs run — CONFIRMED (Decide together, old #9)
`publishWarnings` builds its confirm list only from GSC slots and the GSC date item (`checklist.ts:90-95`). The
probe's failed run produces checklist `{ state: 'problem', detail: 'Ahrefs issues response unreadable' }`, but
`publishWarnings` returns only the three GSC lines, so Publish goes through on one click. A client then sees the
red header dot by "Ahrefs crawl: —" (`snapshot-header.tsx:21,62`) and "No data for this snapshot" in the health
tile. This PR doesn't cause the gap (old #9, still open), but it raises the stakes: the PR deliberately turns a
silent success into a visible failure, and the visible failure is only advisory.
**Suggested fix:** the one-line extension proposed for #9: add `sf` / `ahrefs` items whose state isn't `done` to
`publishWarnings`.

### 4 · ○ A persistent break re-fetches every draft daily — CONFIRMED (Decide together)
`claimRun` accepts `failed` runs with no age limit and no attempt cap (`store.ts:89`; the 45-day
`RECHECK_MISSING_DAYS` window applies to `missing` only, `sweep.ts:46,126`). `attempts` is incremented
(`store.ts:85`) but read by nothing that decides. The probe retried a 7-month-old draft (`attempts 3`, both calls
made). If Ahrefs' issues shape changes for good, every draft of every Ahrefs brand costs one issues call (50
units) per day until the code is fixed or the month is published. Before the PR the same body completed once and
was never re-fetched. The PR's edge-case table (#6) accepts this as "the same cost as any persistent Ahrefs error
today", which is true. The difference is that a 429 storm ends by itself; a shape change doesn't.
**Suggested fix (pick one):** bring `failed` under the same 45-day window as `missing`; or stop claiming after N
attempts (e.g. 7) and show "gave up after 7 tries" in the checklist; or leave it and rely on the daily `[tech-audit]`
warn lines being watched. The cheapest option is the window.

### 5 · ○ No trace of the unreadable body — CONFIRMED
Keeping the body out of logs is right (`sweep.ts:53-59`). But `failRun` takes no `raw` (`store.ts:172-181`), so the
failed run stores nothing about what Ahrefs actually sent (`raw_null: true` in the probe). The first time this fires,
the only way to see the body is a new live call (50 units), by which time the response may have changed back. A
complete run already stores both bodies in `raw` (staff-only: `getSnapshotBundle` never selects it, so it can't
reach a view payload).
**Suggested fix:** let `failRun` accept an optional `raw` and have `fetchAhrefs` attach the bodies to the parse
error (e.g. a typed error carrying `raw`), stored under the existing 2 MiB `raw` cap. Low priority: worth it only if
#1 lands and the failure becomes reachable from more shapes.

### 6 · ○ "Matches the SF parser" is only partly true — CONFIRMED (documentation)
The PR body and commit say the change "matches the SF parser, which already fails closed … (`sf.ts:171`)". Two
differences: (a) SF's parse failure returns `{ ok: false }` and is stored as **`missing`** (`sweep.ts:154`): a ○
to-do item, yellow header dot, re-checked only for drafts within 45 days. Ahrefs' parse failure throws and is stored
as **`failed`**: a ! problem, red dot, retried indefinitely (#4). (b) `sf.ts:171` fails on a file whose rows are
all unrecognised, the row-level case that Ahrefs still accepts (#1). Ahrefs' choice of `failed` is the better one
for a vendor-side fault (it should retry and look like a problem), so no code change is suggested for (a). The
record just notes the parity claim is about intent, not mechanism.
**Suggested fix:** none beyond #1; reword if the PR description is reused in docs.

### 7 · ○ Test gaps — CONFIRMED
The fail-closed table (`ahrefs.test.ts:70-75`) covers `null`, `{}`, `issues: null`, `issues: {}`, `issues: 'x'`
but not a top-level array body or `issues: <number>`. Both throw per the probe (`isRecord` excludes arrays), so
this is coverage, not a bug. `skips unreadable rows inside an issues array` (`ahrefs.test.ts:67`) asserts `[]` for
`[null, 5]`. That is today's intended behaviour, but it is exactly #1's case and must flip to a throw if #1 is
fixed. The sweep tests (`sweep.test.ts:96-133`) wire the real `fetchAhrefs`, which is good: they test the
throw-to-failed path end to end against the harness store, including the no-vendor-text log assertion.
**Suggested fix:** add the two shapes to the `it.each` table; change the `[null, 5]` test with #1.

---

## 5. Follow-ups (not fixed here)

Tracked separately so this stays a pure review record:

- **Correctness (does not block the merge to `dev`; highest value):** #1 (row-level shape change still completes
  with no issues). Cheap: one counter and one throw in `parseAhrefsIssues`, plus the #7 test flip. Fold it into
  #599 before merging if convenient. Otherwise it is the PR's own declared follow-up.
- **Needs a live call first:** none required to merge. #1's trigger (a real Ahrefs row-shape change) is
  unobserved. Don't spend 50 units to reproduce it.
- **Decide together:** #2 (keep discarding the health score on a failed issues read: recommended yes), #3 (extend
  the publish confirm to SF/Ahrefs: old #9), #4 (age window or attempt cap for `failed` runs).
- **Cleanup:** #5 (keep the unreadable body in `raw` on the failed run), #6 (parity wording), #7 (test table).

**Verdict: no blockers.** The PR does what old #6 asked for: a non-array `issues` now records a `failed` run that
retries and shows as a problem in the checklist. The fixed reason never carries response content, a later success
clears it, and the timeout commit is a one-line test change. #599 may merge to `dev` once this record is reviewed
and its CI is green (it is, at `964ed849`). #1 is the one item worth doing next, in #599 or straight after.
