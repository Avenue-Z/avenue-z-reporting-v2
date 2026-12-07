# clientFromMonth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A locked-months client with `reportingMonths.clientFromMonth: 'YYYY-MM'` sees every opened month from that
month on, with no cap, while months before it stay team only.

**Architecture:** All behaviour lives in the pure resolver `lib/organic-social/reporting-months.ts` (parser, month
list, tags, served month, attempt flag) plus one guard in `lib/commentary/month.ts`. Every reader already goes through
`resolveLockedRange`, so no route, component or reader file changes. Reader tests are written first as the outer
acceptance tests and go green once the resolver changes.

**Tech Stack:** TypeScript, Next.js 16, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-client-months-from-design.md` (approved 2026-12-06). Review minors and
their dispositions: `docs/superpowers/specs/2026-12-06-client-months-from-review-log.md`.

## Global Constraints

- Absent `clientFromMonth`: byte-for-byte today's behaviour. No existing test is edited.
- No branching on a client slug. No database write, no network call, no new env var, no migration.
- Valid value: a string matching `MONTH_RE` (`/^\d{4}-(0[1-9]|1[0-2])$/`). Anything else is `badKey 'clientFromMonth'`,
  checked last, after `clientMonths`.
- `clientStart = max(firstMonth, clientFromMonth)` (string compare). Earlier than `firstMonth` is not an error.
- A valid `clientFromMonth` wins over `clientMonths` (list, aged-out flag, tags). `clientMonths` is still validated.
- New tag text, exactly: `Not shown to clients`. Precedence: `Live, team only` > `Hidden from clients: config error`
  > `Not shown to clients` > `Team only until <day>` > `No longer shown to clients` (never produced with the key) > none.
- `MAX_REPORTING_MONTHS` stays 36 and exported. New export `MAX_OPEN_ENDED_MONTHS = 600`.
- Copy and comments: no em or en dashes, plain English, first person as Thomas.

## Decisions this plan makes (from the review log)

- **The bound (minors 3 and 4).** With a valid key the loop is bounded by **steps**, not entries: it walks at most
  `MAX_OPEN_ENDED_MONTHS` finished months back from the month before today, for both viewers. So the team covers every
  key the client can, and never drops a month a client still has. Entries are bounded by the same walk: a client gets
  at most 600, the team at most 601 (the live month plus 600). This differs from spec E18's "600 entries" for the team
  by the live month, on purpose (minor 4). Without the key, 36 entries and 38 steps stay.
- **One helper (minor 7).** `clientStartOf(cfg)` is exported from `reporting-months.ts` and used by the resolver and by
  `clientOpensOn`.
- **Uploads (minor 6).** `opensOn` and the upload's `beforeOpen` keep the raw open day. Not touched.
- **PR body (minors 2, 5, 8, 12).** States: "team only" means the picker and the served month (YTD and AEO "All time"
  still include August for clients, as today); the unchanged readers (`isLateLock`, `tile-sheets.ts:38`,
  `ytd-review-locked.tsx:35`, `aeo-tab/data.ts:45`, `base.ts:28`, `social-listening/carried.ts:32-33`, `upload.tsx:32`);
  the locking bound is at `locking-client.ts:79`; the write script will also print each list on 2027-01-08 and 2027-01-12 clocks (2027-01-08 added from Paul's #664 review).

## Review Focus

1. **A client's old August bookmark.** Expected: served the newest month and logged once as a hidden-month attempt.
   Test: Task 1, routes.
2. **A typo in the written value (`'2026-9'`).** Expected: config error, clients see nothing, the team sees the tag and
   the log names `clientFromMonth`. Test: Task 2, C1.
3. **Years from now.** Expected: every month in a client's list is also in the team's list, every day. Test: Task 3,
   the coverage sweep.
4. **The year boundary.** Expected: January's lists run Dec, Nov, Oct, Sep with no gap. Test: Task 3, E6.
5. **A tab that starts later than the client start (#659's Social Listening).** Expected: the later month wins. Test:
   Task 4, E14.

---

### Task 1: Outer acceptance tests through the real readers (red)

**Files:**
- Modify (append tests only): `components/report-sections/organic-social/range-control.test.tsx`,
  `lib/organic-social/locked-months-routes.test.tsx`, `components/report-sections/commentary/commentary-parity.test.tsx`,
  `lib/organic-social/aeo-tab/warm.test.ts`, `lib/organic-social/ytd.test.ts`, `lib/organic-social/lock-day.test.ts`,
  `lib/organic-social/design-from.test.ts`, `app/export/[clientSlug]/[section]/page.test.tsx`
- Create: `lib/organic-social/social-listening/image-access.client-from.test.ts`

Shared config in each file: `FROM = { firstMonth: '2026-08', clientMonths: 2, clientFromMonth: '2026-09' }` (wrapped
in the file's own `dashSocialConfig` shape). Constants `SEP`, `AUG` as each file already defines them.

- [ ] **Step 1: Write the tests**

| File | Test name | Clock | Assertions |
|---|---|---|---|
| range-control | `clientFromMonth: a client keeps every month from September; the team sees August tagged` | `2026-12-20T15:00:00Z` | client keys `['2026-11','2026-10','2026-09']`; team keys `['2026-12','2026-11','2026-10','2026-09','2026-08']`, August's tag `'Not shown to clients'` |
| routes (portal and dashboard, in the existing `ROUTES` loop style) | `${name}: clientFromMonth: a September link is served; an August link goes to November and is logged` | `2027-01-05T15:00:00Z` | client with `SEP` renders `{ dateRange: SEP, compareRange: AUG }`; `AUG` redirects to `${base}?section=organic-social&dateRange=custom%3A2026-11-01%2C2026-11-30`; `console.warn` called once with a message containing `hidden month attempt` |
| commentary-parity | `clientFromMonth: a client opening September in January gets September's entry` | `2027-01-20T15:00:00Z` | client with `SEP`: key `'2026-09'`, entries `['sep']`; client with `AUG`: key `'2026-12'` |
| warm | `clientFromMonth: still at most two months, never one before the start` | the file's `CLOCK` (Oct 20) and `{ today: '2026-12-20', lastCompleteUtcDay: '2026-12-19', liveDayInProgress: false }` | Oct 20: `{ served: views(SEP), extra: [] }`; Dec 20: served November's three views, extra October's |
| ytd | `ytdConfig ignores clientFromMonth` | none | `ytdConfig({ ...FROM })` equals `ytdConfig({ firstMonth: '2026-08' })`; same with `clientFromMonth: 'x'` |
| lock-day | `locking ignores clientFromMonth, valid or not` | none | `lockedFrom({ firstMonth: '2026-07', clientFromMonth: '2026-09' })` is `'2026-07-01'`; with `'2026-9'` too; `settledThrough` equal with and without the key on `2026-10-20` and `2026-12-20` |
| design-from | `a bad clientFromMonth is refused, naming it` | the block's `clock` | `designFromWriteProblem({ brandId: 1, reportingMonths: { firstMonth: '2026-08', clientFromMonth: '2026-9' } }, '2026-12', clock)` matches `/clientFromMonth/` |
| export page | `a client exporting September in January is served September` | fake timers at `2027-01-20T15:00:00Z` | client `dashSocialConfig: { brandId: 1, reportingMonths: FROM }`, request `dateRange: SEP`: the Organic Social element receives `dateRange: SEP` (find it the way `the export page hands the report the tab's view and channel` does) |
| image-access.client-from (new) | `with clientFromMonth a client loads September in January; August never` and `without it, clientMonths: 3 refuses September on that clock` | `clockFor(new Date('2027-01-12T15:00:00Z'))` | client config `{ brandId: 1, reportingMonths: { firstMonth: '2026-08', clientMonths: 3, clientFromMonth: '2026-09' }, socialListening: { enabled: true, brandTopic: 'Made Up Brand' } }`: `month: '2026-09'` true, `'2026-08'` false; same config without `clientFromMonth`: `'2026-09'` false. No `socialListening.firstMonth` in the fixture (R2-3). Copy the `img` and `VIEWER` helpers from `image-access.test.ts`; do not import from it |

- [ ] **Step 2: Run them and confirm the expected failures**

Run: `npx vitest run components/report-sections/organic-social/range-control.test.tsx lib/organic-social/locked-months-routes.test.tsx components/report-sections/commentary/commentary-parity.test.tsx lib/organic-social/aeo-tab/warm.test.ts lib/organic-social/ytd.test.ts lib/organic-social/lock-day.test.ts lib/organic-social/design-from.test.ts "app/export/[clientSlug]/[section]/page.test.tsx" lib/organic-social/social-listening/image-access.client-from.test.ts`
Expected: the new range-control, routes, commentary, warm, design-from, export and image-access ("loads September")
tests FAIL; ytd, lock-day and the image-access "without it" test PASS (they pin unchanged behaviour). Every
pre-existing test PASSES.

- [ ] **Step 3: Commit (local only; the pre-push gate would refuse red tests)**

`git commit -m "test(organic-social): reader tests for clientFromMonth (red)"` with the files above.

### Task 2: Parser and `clientStartOf`

**Files:** Modify `lib/organic-social/reporting-months.ts:32,104-138`; Test `lib/organic-social/reporting-months.test.ts`

**Interfaces:**
- Produces: `Config.clientFromMonth?: string`; `export function clientStartOf(cfg: { firstMonth: string; clientFromMonth?: string }): string | null`
  (null when the key is absent, else the later of the two); `export const MAX_OPEN_ENDED_MONTHS = 600`.

- [ ] **Step 1: Write the failing tests** in a new `describe('clientFromMonth: parser')`:
  - valid `'2026-09'` gives `{ ok: true, badKey: null, cfg: { clientFromMonth: '2026-09' } }` (toMatchObject);
  - absent: `cfg` has no `clientFromMonth` property;
  - C1: each of `9, '2026-9', '2026-13', null, '', ' 2026-09'` gives `badKey: 'clientFromMonth'` and no property;
  - C2: `{ opensOnDay: 3, clientFromMonth: 'x' }` gives `badKey: 'opensOnDay'`; `{ clientMonths: 0, clientFromMonth: 'x' }`
    gives `badKey: 'clientMonths'`;
  - E17: `{ clientMonths: 0, clientFromMonth: '2026-09' }` gives `badKey: 'clientMonths'`;
  - `clientStartOf({ firstMonth: '2026-08' })` null; `('2026-09')` gives `'2026-09'`; earlier `'2026-01'` gives `'2026-08'`;
  - `MAX_OPEN_ENDED_MONTHS` is 600.
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/reporting-months.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** In `parseReportingMonths`, after the `clientMonths` block, the same `hasOwn` pattern with
  `typeof v === 'string' && MONTH_RE.test(v)`. Add to `cfg` only when valid. Comment names Jasmine 2026-12-04.
- [ ] **Step 4: Run.** Expected: the whole file PASSES.
- [ ] **Step 5: Commit** `feat(organic-social): parse reportingMonths.clientFromMonth`.

### Task 3: Month lists, tags and the bound

**Files:** Modify `lib/organic-social/reporting-months.ts:147-187`; Test `reporting-months.test.ts`

**Interfaces:** Consumes `clientStartOf`, `MAX_OPEN_ENDED_MONTHS` (Task 2). `option` gains a `beforeStart: boolean`
parameter after `agedOut`.

- [ ] **Step 1: Write the failing tests** in `describe('clientFromMonth: lists and tags')`, config
  `FROM = { firstMonth: '2026-08', clientMonths: 2, clientFromMonth: '2026-09' }` unless noted, `C(today, lastCompleteUtcDay)`
  as the file defines it:
  - E1 `C('2026-12-06','2026-12-05')`: client `['2026-10','2026-09']`; team `[key, tag]` pairs
    `[['2026-12','Live, team only'],['2026-11','Team only until Dec 14'],['2026-10',null],['2026-09',null],['2026-08','Not shown to clients']]`.
  - E2 `C('2026-12-14','2026-12-13')`: client `['2026-11','2026-10','2026-09']`, `month.key` `'2026-11'`.
  - E3 `{ ...FROM, opensOnDay: 8 }` at `C('2026-12-08','2026-12-07')`: client `['2026-11','2026-10','2026-09']`; at
    `C('2026-12-07','2026-12-06')`: `['2026-10','2026-09']`.
  - E4 `C('2027-01-12','2027-01-11')`: client `['2026-12','2026-11','2026-10','2026-09']`.
  - E5 `C('2027-01-11','2027-01-10')`: client `['2026-11','2026-10','2026-09']`; team's `2026-12` tag `'Team only until Jan 12'`.
  - E6 `C('2027-01-20','2027-01-19')`: team `['2027-01','2026-12','2026-11','2026-10','2026-09','2026-08']`.
  - E7 `{ firstMonth: '2026-07', clientMonths: 2, clientFromMonth: '2026-09' }` at E1's clock: client `['2026-10','2026-09']`;
    team tags for `2026-08` and `2026-07` both `'Not shown to clients'`.
  - E10 `C('2029-10-13','2029-10-12')`: client length 37 from `'2029-09'` to `'2026-09'`; team length 39 ending `'2026-08'`.
  - E11 `{ ...FROM, clientFromMonth: '2026-01' }` at E1's clock: client `['2026-10','2026-09','2026-08']`, no tag on `2026-08`.
  - E12 `{ ...FROM, clientFromMonth: '2027-03' }` at E1's clock: client `[]`; team tags
    `['Live, team only','Not shown to clients','Not shown to clients','Not shown to clients','Not shown to clients']`.
  - E13 `{ ...FROM, clientFromMonth: '2026-12' }` at E1's clock: client `[]`; team's live `2026-12` tag `'Live, team only'`.
  - E18 `{ firstMonth: '0001-01', clientFromMonth: '0001-01' }` at the file's `OCT20`: client length 600 ending
    `'1976-10'`; team length 601 ending `'1976-10'`.
  - C1 at `OCT20` with `clientFromMonth: '2026-9'`: client `months: []`, `malformedKey: 'clientFromMonth'`; team tags
    `['Live, team only','Hidden from clients: config error','Hidden from clients: config error']`.
  - No aging out: `{ ...FROM, clientMonths: 1 }` at E4's clock still gives the four months, and no team tag is
    `'No longer shown to clients'`.
  - Coverage sweep (Review Focus 3): every day at 14:00 UTC from `2026-09-01` to `2031-01-01` with `clockFor`, every
    client key is in the team's keys. Collect misses into an array, assert `[]`, and assert the day count is 1583.
  - Fixed points (as T11): every day from `2026-09-01` for a year, every month offered to either viewer comes back
    `canonical` when requested by its `dateRange`. Collect, assert `[]`, assert at least one month was checked per day.
- [ ] **Step 2: Run.** Expected: the new tests FAIL; existing tests PASS.
- [ ] **Step 3: Implement** in `monthsFor` and `option`:
  - `const start = clientStartOf(cfg)`; `const openEnded = start !== null`.
  - Loop condition with the key: `i < MAX_OPEN_ENDED_MONTHS && key >= cfg.firstMonth` (no entry cap). Without it, the
    existing condition, unchanged.
  - `agedOut` gets `!openEnded &&` in front. `const beforeStart = openEnded && key < start`.
  - Client: `if (viewer === 'client' && beforeStart) break` (every older month is before the start too).
  - `option(..., agedOut, beforeStart)`: insert `else if (beforeStart) tag = 'Not shown to clients'` after the config
    error branch and before `Team only until`.
  - Update the `monthsFor` doc comment to say how each bound applies.
- [ ] **Step 4: Run** the file. Expected: PASS, the edge 8 and T11 tests unchanged.
- [ ] **Step 5: Commit** `feat(organic-social): clientFromMonth lists, tags and the open-ended bound`.

### Task 4: Served month, attempt flag and first open day

**Files:** Modify `lib/organic-social/reporting-months.ts:212-226`; Test `reporting-months.test.ts`

- [ ] **Step 1: Write the failing tests** in `describe('clientFromMonth: serving')`:
  - E15 at E1's clock, client requests `'custom:2026-08-01,2026-08-31'`: `{ outcome: 'replaced', hiddenMonthAttempt: true, month: { key: '2026-10' } }`.
    Renaissance shape (`firstMonth: '2026-07'`) with July's whole month: the same.
  - E16 client requests `'custom:2026-09-01,2026-09-30'`: `{ outcome: 'canonical', hiddenMonthAttempt: false, month: { key: '2026-09' } }`.
  - A partial August range is replaced and not an attempt.
  - E12's client: `firstOpensOn` `'2027-04-12'`, `noMonthsText(r, 'client')` `'Your first report opens on Apr 12'`,
    `reason` `'not-open-yet'`.
  - E13's client: `firstOpensOn` `'2027-01-12'`.
  - E14: `resolveLockedRange({ firstMonth: '2026-11', clientMonths: 2, clientFromMonth: '2026-09' }, 'client', C('2027-01-20','2027-01-19'), undefined)`
    keys `['2026-12','2026-11']`, no error.
- [ ] **Step 2: Run.** Expected: E15 and E12 FAIL (today's `agedOut` and `firstOpensOn`); others may pass.
- [ ] **Step 3: Implement:** `agedOut` (`:219`) gets `cfg.clientFromMonth === undefined &&` in front; `firstOpensOn`
  uses `clientStartOf(cfg) ?? cfg.firstMonth`. Rewrite the comment above `wholeOrLive` to say a month before the client
  start is withheld on purpose and is logged.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Run Task 1's reader tests.** Expected: all PASS. If one still fails, the reader does
  something the spec's reader table missed: stop and report it, don't patch the reader.
- [ ] **Step 6: Commit** `feat(organic-social): serve and log months before the client start`.

### Task 5: Commentary open-day guard

**Files:** Modify `lib/commentary/month.ts:2,31-37`; Test `lib/commentary/month.test.ts`

- [ ] **Step 1: Write the failing test** `clientFromMonth: no open day is promised for a month clients will never get`,
  config `{ firstMonth: '2026-08', clientFromMonth: '2026-12' }`:
  - at the file's `DEC1`: `clientOpensOn('2026-11', cfg, DEC1)` null; `clientOpensNote(E('x','2026-11-01','2026-11-30'), cfg, DEC1)` null;
    `upcomingClientEntries(NOV, '2026-11', [], cfg, DEC1)` `[]`;
  - at `{ today: '2027-01-05', lastCompleteUtcDay: '2027-01-04', liveDayInProgress: false }`: `clientOpensOn('2026-12', cfg, clock)` `'2027-01-12'`;
  - without the key, `clientOpensOn('2026-11', { firstMonth: '2026-08' }, DEC1)` stays `'2026-12-14'`.
- [ ] **Step 2: Run** `npx vitest run lib/commentary/month.test.ts`. Expected: the first three FAIL.
- [ ] **Step 3: Implement:** in `clientOpensOn`, after the bad-config return,
  `const start = clientStartOf(parsed.cfg); if (start !== null && monthKey < start) return null`. Update its doc comment.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(commentary): no open day for a month before the client start`.

### Task 6: Docs, the full gate, push

**Files:** Modify `CLAUDE.md` (the "Client months" note), `lib/organic-social/reporting-months.ts:1-3` header if it
names the cap.

- [ ] **Step 1:** Reword the CLAUDE.md note's `clientFromMonth` bullet from "proposed, not built yet" to "built on
  `feat/client-months-from` (PR #664), not written to any row yet"; date the `clientMonths: 2` claim "as written on
  2026-11-13 and 2026-12-01" (minor 13).
- [ ] **Step 2:** Run `npx tsc --noEmit` (bounded with `perl -e 'alarm 500; ...'`). Expected: exit 0.
- [ ] **Step 3:** Run `npx eslint` on the changed files. Expected: no errors.
- [ ] **Step 4:** Run `npx vitest run lib/organic-social lib/commentary components/report-sections/organic-social components/report-sections/commentary app/export`
  (bounded). Expected: all PASS. The whole suite runs in the pre-push hook.
- [ ] **Step 5:** `grep -nP '[\x{2013}\x{2014}]'` over the changed files. Expected: nothing.
- [ ] **Step 6:** Commit the docs, then `git push`. Expected: the pre-push gate passes and the remote tip matches.
- [ ] **Step 7:** Update PR #664: retitle to `feat(organic-social): clients keep every month from a start month → dev`,
  mark ready, body per "Decisions this plan makes" plus the test list, raw gate output, and the spec link.
- [ ] **Step 8:** Self-review comment on the PR (how it works, where each month list comes from, what I verified),
  then the `self-reviewed` label. Draft Paul's review request in the `#engineer-code-review` format for my approval.
  Send nothing.
