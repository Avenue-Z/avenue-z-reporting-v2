# Preview unopened-month note: implementation plan

Spec: `docs/superpowers/specs/2026-12-01-preview-unopened-month-note.md`. Branch `feat/preview-unopened-month-note` off `dev`.
Inline execution, test first, one commit per task, push after each.

## Global constraints

- No change to a real client's view, the PDF export, or any report outside Organic Social.
- No new query, field or migration. No em or en dashes in code comments or copy.
- Label text exactly `Approved, clients see this from ${shortDay(day)}`; `clientOpensNote` text unchanged.

## Review round 1 minors, handled here

- M3 label source: Task 1 adds `clientOpensOn` and builds both labels on it.
- M4 gate as code: Task 1's `upcomingClientEntry` is the gate; cutoff `lastOf(month)`, never `clientMonths[0]`.
- M5 malformed config test: use a valid `firstMonth` with `opensOnDay: 99` (team still gets months, client none,
  `clientOpensOn` null).
- M6 no opened client months: test with `firstMonth` finished but not open; note shows, no crash.
- M7 `SlAnalysis` gate: "when given" means a team viewer without edit rights (non-avenuez or no email) now also sees the
  existing "Clients see this from" note on chart and Social Listening boxes, as `CommentaryPanel` already shows it
  (`commentary-panel.tsx:167`). Team only; recorded in the PR body.
- M8 output props: the new branch passes the same `key`, `defaultPeriod`, `emptyText`, `labels` and kit look as the
  existing preview branch (`monthly.tsx:64-77`); only `entries`, `initialId`, `clientEntryId` (null) and `entryNotes`
  differ.
- M9 client-with-flag test: rows in the unopened AND the served month; compare props key for key.

## Task 1: the rule (`lib/commentary/month.ts`)

- Test first (`lib/commentary/month.test.ts`): `clientOpensOn` returns the open day before it, null on and after it,
  null for a malformed config; `clientOpensNote` text unchanged; `upcomingClientEntry` covers: unopened month with an
  approved note (whole month wins over part month), drafts only (null), month already in the client list (null), aged-out
  month (null), live month (entry), no opened client months (entry), malformed config (null).
- Code: `clientOpensOn(monthKey, cfg, clock)`, `clientOpensNote` rebuilt on it, `upcomingClientEntry(all, monthKey,
  clientMonths, cfg, clock)`, `upcomingNoteLabel(day)` or the label built inline in one place.

## Task 2: the shared box (`components/report-sections/commentary/monthly.tsx`)

- Test first (`monthly.preview.test.tsx`): spec tests 1, 1a, 1b, 2 to 6; the pin at `:74` becomes test 1a.
- Code: in the preview branch, when `clientMonthEntry` is null, try `upcomingClientEntry`; render the Panel with the
  upcoming list, `initialId` its default, `clientEntryId: null`, and the label in `entryNotes` for every listed entry.

## Task 3: the two Panels

- `SlAnalysis` (`analysis.tsx:117`): draw `entryNotes` when given. Test: read-only with a note shows it; export mode with
  `clientEntryId` null prints nothing.
- `CommentaryPanel`: no change (already draws them read-only). Test: kit look, read-only, note shown.

## Task 4: chart boxes (`parts/chart-box.tsx`)

- Test first: the pin at `chart-box.test.tsx:111-114` changes; preview of an unopened month gets the note,
  `clientHas` stays false.
- Code: none expected (it already calls `monthlyCommentary` with `preview`); confirm by the test.

## Task 5: Social Listening (`social-listening/section.tsx`)

- Test first (`section.test.tsx`): preview of an unopened month shows an approved analysis box and its section, and an
  approved keyword appendix of that month shows its own text (not the carried one); the same with `exporting` shows
  neither.
- Code: when `previewing`, `approvedBoxes` and the carried-appendix check use `clientMonthEntry ?? upcomingClientEntry`
  for the box rows; `exporting` and real clients keep `clientMonthEntry`.

## Task 6: whole-branch checks

`tsc`, full suite, `check:rsc`, ESLint on changed files. Then PR to `dev`, self-review comment, `self-reviewed` label.
Local look on dev data before staging, per the standing rule.

## Review round 2 minors, handled here

- R2-1 (Task 5): `section.tsx` computes `upcoming = previewing && upcomingClientEntry(rows, month, clientMonths, cfg, clock)`
  and ORs it with `clientMonthEntry` for `approvedBoxes`, and with `hasOwnEntry(...)` for the carried check;
  `hasOwnEntry`'s signature is unchanged. `cfg` = `client.dashSocialConfig?.reportingMonths`, as `monthly.tsx:92` reads it.
- R2-2 (Task 5 test): clock 2026-12-01, a November brand workbook and a November approved box. Assert the box's `data-box`
  marker and its section render and no carried appendix does; with `exporting`, no marker for November's boxes and the
  carried appendix still prints, unchanged.
- R2-3 (Task 4 test): one chart-box case at 2026-12-01 on November: the node's `entryNotes` equals
  `{ nov: 'Approved, clients see this from Dec 14' }` and `clientHas` is false.
