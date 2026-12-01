# Preview as client: show an approved note for a month clients can't open yet

Status: draft for review, 2026-12-01. Branch `feat/preview-unopened-month-note` off `dev` (cf83402e).

## Why

On 2026-12-01 I approved an analysis note on Joy of Life's Facebook "Follower Growth, Year to Date" box for November,
opened "Preview as client", and the note was gone. It was saved and approved correctly
(`organic-social:chart:facebook:ytd-followers`, 2026-11-01..2026-11-30, approved). Preview hides it because November is
not in the client's month list until it opens on Dec 14: `monthlyCommentary`'s preview branch returns nothing when
`clientMonthEntry` finds no entry (`components/report-sections/commentary/monthly.tsx:56-59`), and `clientMonthEntry`
returns null for any month not in the client's list (`lib/commentary/month.ts:26`). That reads as "my note vanished".
The team will hit this every month between month end and the open day (the 11-13 admin/client confusion was the same
kind of surprise).

This deliberately changes a decision from the final-look spec (2026-11-26, L5/D2), pinned by
`monthly.preview.test.tsx:74` ("a month the client can't open yet ... no box, as the PDF prints none"). The PDF part of
that decision is kept; only the live preview changes.

## Behaviour

In staff's "Preview as client" (`previewing`, `monthly.tsx:38`: the `preview` flag AND a team role), on a served month
that is **not in the client's month list yet but will open on a future date**, a box shows the approved note the client
will get when the month opens, read-only, with a small label on it:

    Approved, clients see this from Dec 14

The date is the existing open-day rule (`clientOpensNote`, `lib/commentary/month.ts:32-37`, which uses `opensOn`,
`lib/organic-social/reporting-months.ts:96-102`), so it always matches the label staff already see on the box.

Everything else is unchanged:

| Case | Today | After |
|---|---|---|
| Preview, month the client can open | the client's entry, read-only | same |
| Preview, month not open yet, approved note | **no box** | the note, read-only, with the label |
| Preview, month not open yet, drafts only | no box | same |
| Preview, month not open yet, no notes | no box | same |
| Preview, month aged out ("No longer shown to clients") | no box | same (its open day is past, so `clientOpensNote` is null) |
| Preview, live month (staff only), approved note | no box | the note with the label (opens the next month's open day) |
| Preview, malformed `reportingMonths` config | no box | same (`clientOpensNote` returns null) |
| A client role carrying `slview=client` | client path | same (`previewing` needs a team role) |
| Staff without preview | editor view with its staff notes | same |
| PDF export | the client's entry only | same (the export never passes `preview`; `SlAnalysis` and `ExportCommentary` print `clientEntryId`, which stays null here) |

## Inputs and outputs

- **Inputs:** the box's rows (`all`), the served month, the client's `reportingMonths`, the request clock. No new query,
  no new database field, no migration.
- **Which notes:** approved, not deleted (`visibleEntries` with no capabilities), belonging to the served month, ending
  by the month's own last day (`eligibleEntries(approved, month, lastOf(month))`), opening on the one a client will open
  on (`pickMonthDefault`, whole month first). Client-safe (`toClientSafeEntry`), as preview sends today.
- **Output props:** `entries` = that list, `initialId` = the default one, `clientEntryId: null` (a client gets nothing for
  this month today, and that is what the PDF must keep printing), `capabilities` none, `history` [], `entryNotes` = the
  label for every listed entry.
- **Where it applies:** every caller of `monthlyCommentary`, all Organic Social: Insights and Recommendations
  (`commentary/index.tsx:32`), the chart analysis boxes (`organic-social/parts/chart-box.tsx:49-52`), and the Social
  Listening boxes (`social-listening/section.tsx:137`).
- **Display:** `CommentaryPanel` already draws `entryNotes` in its read-only view (`commentary-panel.tsx:167-169`).
  `SlAnalysis` draws them for staff only (`analysis.tsx:117`); that gate becomes "when given". Only team viewers are
  ever given `entryNotes` (`monthly.tsx:93-95` for staff, and this preview branch, which needs a team role), so a client
  still never sees one.

## Failure behaviour

Nothing new can fail: no I/O added. A bad config or an unknown open day falls back to today's "no box".

## Tests (written first)

`components/report-sections/commentary/monthly.preview.test.tsx`:
1. Month not open yet, approved whole-month note: one panel; entries = the client-safe note; `initialId` its id;
   `clientEntryId` null; no capabilities; no history; `entryNotes` = `{ id: 'Approved, clients see this from <open day>' }`
   with the date from `clientOpensNote`. (Replaces the test at `:74`.)
2. Month not open yet, drafts only: no box.
3. Month not open yet, a part-month and a whole-month approved note: both listed, opens on the whole month, both labelled.
4. Aged-out month with an approved note: no box.
5. Malformed `reportingMonths`: no box.
6. A client role with the flag on a month not open yet: identical to the same client without it (`toStrictEqual`).
7. The existing open-month tests stay green unchanged.

`components/report-sections/organic-social/social-listening/analysis` tests: `SlAnalysis` read-only (no edit rights)
with `entryNotes` shows the label; in export mode it prints nothing when `clientEntryId` is null.

`components/report-sections/organic-social/parts/chart-box.test.tsx`: a chart box in preview on a month not open yet
gets the note (its `clientHas` stays false, so the PDF cell stays hidden).

## Out of scope

The month menu in preview still lists team-only months (separate known item). No change to what clients, the PDF, or
any non-Organic-Social report shows. Renaissance: same code path as every client, no config change.
