# AEO Informed Social tab: the 2026-12-01 feedback

Date: 2026-12-01. Source: the call with Jasmine, Savannah and Paul on 2026-12-01 (AEO part 11:17 to 21:49; private transcript).
Mapped item by item and approved by me in chat the same day ("Approve as recommended": D1 to D4, one PR). Code read on dev
`eb309093`. Deadline: before Thursday 2026-12-03, after Social Listening (Jasmine, 21:44).

## 1. Goal

Make Renaissance's AEO Informed Social tab ready for Jasmine's second look and Melena on Thursday:

1. Hide the "Citations on Instagram" graph for Renaissance (Melena: always empty for Renaissance, 12:07 to 12:45).
2. Stack the remaining graphs one per row (14:40 to 14:58).
3. An analysis box and annotations under each graph, on MoM, YTD and All time (15:01 to 15:14, 19:08).
4. Cap every table at the top 50 rows (15:59 to 17:56).
5. Measure the slow load before and after (Paul, 15:33).
6. Answer whether Citation position is filled for every row (Jasmine, 18:31).

Out of scope: Social Listening and the Organic Social design items (another session), Profound (UHG's, not Renaissance's:
the tab reads Peec only, `lib/organic-social/aeo-informed/peec-read.ts:6`), any production change.

## 2. Measured before writing (read only)

Probe `~/.claude/organic-social-work/probes/staging-2026-12-01-aeo-top50-position-readonly.mts` (staging, SELECT only, output
`.out` beside it) over all 12 AEO lock rows on staging (Renaissance, September and October; November is live, never locked yet).

| View | Own / competitor / URL Gaps rows | URL Gaps KB | Gap rows with no position (of them with citations) |
|---|---|---|---|
| Sep MoM min 2 | 11 / 6 / 225 | 148 | 189 (27) |
| Sep YTD min 2 | 13 / 8 / 807 | 517 | 771 (277) |
| Oct MoM min 2 | 22 / 8 / 219 | 143 | 144 (0) |
| Oct MoM min 3 | 22 / 8 / 127 | 89 | 82 (0) |
| Oct YTD min 2 | 24 / 13 / 932 | 598 | 838 (259) |

- **Item 6 answer:** no. Citation position is empty (the table shows its empty mark, `EMPTY_MARK`) for most URL Gaps rows. By design: Peec only ranks inline
  citations (`lib/organic-social/aeo-informed/urls.ts:43-45`). On October MoM every empty row has 0 citations; on YTD 259 of
  932 rows have citations but no inline position. Nothing to fix; an answer for Jasmine, which I send myself.
- **"972"** (15:59) is a row count: November's YTD URL Gaps grows from October's 932. The pager reads "Showing 1 to 14 of N"
  (`components/report-sections/organic-social/aeo-informed/copy.ts:45`).
- **Top 50 in the table's own order drops what Jasmine asked about.** URL Gaps is ordered by competitors mentioned × retrievals
  (`lib/organic-social/aeo-informed/tables.ts:85`, `:141-146`). The top 50 by Citation share or Total citations includes up to
  31 rows past rank 50 (Oct MoM, deepest rank 219); by Citation rate up to 46 (YTD, deepest 868). By Retrievals at most 13.
  Own and competitor tables never exceed 24 rows, so the cap does nothing there today.
- **Union of the top 50 by each column** (what section 4.4 sends): 74 to 153 rows; Oct YTD URL Gaps 598 KB to 106 KB. All 12
  rows together: 4,464 KB of table rows handed to the browser today, 1,290 KB with the cap.
- **Renaissance's staging setting** (saved snapshot `staging-2026-11-30-os-kit-renaissance.validate.dsc-after.json`, 2026-12-01
  10:52): `aeoInformedSocial = {enabled: true, allTimeFrom: "2026-01-22"}`, `designFrom: "2026-11"`. No `design` key, so the
  tab draws the old look on November too (`section.tsx:58`).
- **Graph weeks are per range:** 7-day buckets from the window's own start (`lib/organic-social/aeo-tab/params.ts:66-69`), so
  MoM November's weeks start Nov 1, 8, 15... while YTD's start Oct 29, Nov 5... A note keyed by "a week start" could not show on
  every range; section 4.3 keys it by a day instead.

## 3. Behaviour that must not change

- The adapter call, the lock key and every stored month: `adapterInput` (`lib/organic-social/aeo-tab/load.ts:42-56`) and
  `aeoLockKey` (`lib/organic-social/aeo-tab/data.ts:23-28`) are not edited; `aeo-lock-key-pin.test.ts` stays green unedited.
- A client without the new keys draws as today (four graphs two across, no boxes, no notes) except for the top 50 cap (4.4),
  which applies to every AEO client by design (only Renaissance has the tab, on staging only). Existing tests stay green unedited
  except three, named in section 6: `aeo-table.test.tsx` (the pager and the first click on Citation position),
  `lib/commentary/views.test.ts:138-147` (it counts every registered key) and
  `components/export/report-element.social-listening.test.tsx:13-16` (it expects no `exporting` on the AEO tab). The shared
  fixture holds 1 own, 1 competitor and 3 gap rows (measured), so `kit.test.tsx` and `section.test.tsx` are unaffected.
- Tiles (`totals`) and Citation share are computed over the whole pull by the adapter; the cap never touches them.
- Old-look months (before the client's `designFrom`, or a setting without `design: "kit"`): no boxes, no notes.
- Renaissance's other tabs, every other client, production: untouched.

## 4. Changes

### 4.1 Setting key `hideFourthGraph` (item 1, D1)

`dash_social_config.aeoInformedSocial.hideFourthGraph`: `true` hides the fourth graph; absent or `false` shows it (today).

- `lib/organic-social/aeo-tab/setting.ts`: add `hideFourthGraph` to `KEYS` (`:27`) and the doc (`:35`); parse it; any value
  other than a boolean is malformed with reason `hideFourthGraph must be true or false` (the key is named, never the value, as
  every other reason). The parsed setting carries `hideFourthGraph: true` only when true; otherwise the field is absent, so
  every existing parse result is unchanged (as `design`, `:54`).
- `fourthGraph` keeps its meaning and its default; the adapter still pulls four graphs (no lock key change).
- Fix the stale comment at `setting.ts:21` ("Nothing reads it yet": `section.tsx:58` reads it).

### 4.2 Layout (item 2)

`graphs.tsx:97`: graphs are one per row when the fourth graph is hidden, two across (`md:grid-cols-2`) otherwise. No new key.
Tables and tiles are already full width (`section.tsx:98-112`).

### 4.3 Annotations on the graphs (item 3)

Stored in `chart_notes` (`lib/db/schema.ts:427`), the Social Listening way (`lib/organic-social/social-listening/notes-keys.ts:8`):
no migration, same draft, approve, revoke and delete steps and permissions (`noteCapabilities`, `CHART_NOTES_APPROVERS`).

- **Keys.** Channel `AEO_INFORMED` (never a Dash channel). Chart: one value per graph, shared by all three ranges:
  `aeo-used-as-source`, `aeo-citations-all`, `aeo-citations-linkedin`, `aeo-citations-instagram`, `aeo-citations-tiktok`.
  Day: a real `yyyy-mm-dd`.
- **Where a note shows.** On every range's graph of that chart, at the drawn week whose `weekStart..weekEnd` contains the note's
  day. So one note shows on MoM, YTD and All time whenever that day is in the window. Notes outside every drawn week are not
  shown on that view.
- **The form** (editors only) offers the start days of the weeks drawn on the graph on screen that are on or after the client's
  `allTimeFrom` and not after today (UTC). Labels: "Week of Nov 3" (the axis's own `formatMonthDay`).
- **Two notes in one drawn week** (possible across ranges): one mark at that week labelled with both numbers ("1, 2"); each note
  keeps its own line in the list.
- **Marks.** A Recharts `ReferenceLine` at the week, dashed, with a numbered dot as its label, in the frames note classes
  (`components/report-sections/organic-social/design/frames.module.css:27-32`). No approved note: the graph draws exactly as now.
- **List and editor** under the graph: the Social Listening panel (`social-listening/notes-panel.tsx`), generalised by two
  optional fields on its controls: `channel` (default `SL_NOTES_CHANNEL`) and `unit` (`'Week'`; default from the chart as
  today). Social Listening's behaviour and tests are unchanged.
- **Save action** (`app/actions/chart-notes.ts:43`): a note with channel `AEO_INFORMED` takes its own path, before any Organic
  Social check, as Social Listening's does (`:51`). Checks in order: chart is one of the five; day is real and not after today;
  body 1 to `NOTE_MAX_CHARS` characters, one line; `postIds` empty; client exists; `hasAeoInformedTab(client)` and
  `notesOn(client)` (approve, revoke and delete check `notesOn`, `:139`); day not before the setting's `allTimeFrom`. Refusals
  return a message; a failed write logs `[aeo-informed] note save failed slug=… chart=… day=… code=…`, never the text.
- **Who sees what.** Editors (team, `noteCapabilities`) get the panel; a client, Preview as client and the PDF get approved
  notes only. Notes show only on kit months (4.5).

### 4.4 Top 50 (item 4, D3)

- New pure module `lib/organic-social/aeo-tab/top-rows.ts`:
  - `SORT_KEYS`: socials `retrievals, totalCitations, citationRate`; gaps `citationShare, citationPosition, retrievals,
    totalCitations, citationRate` (the table's sortable columns, `aeo-table.tsx:89-92`; the table imports them from here).
  - Each key's best direction: highest first, except `citationPosition`, lowest first. Missing values last; ties by rank.
  - `capRows(rows, keys, cap = 50)`: the rows that are in the first `cap` by rank or in the best `cap` by any key, in rank order.
- `section.tsx` passes `capRows(...)` and the full count (`total`) for each of the three tables. The cut happens on the server,
  so the browser never receives the rest.
- `AeoTable` (`aeo-table.tsx`): after search and sort it shows at most 50 rows: no sort, the first 50 by rank; a sort on a
  column, the best 50 by that column, in the chosen direction. A column's first click sorts its best direction (position
  ascending, the others descending). Search finds matches among the rows sent. Paging stays 14 a page. The pager reads
  "Showing 1 to 14 of 50" and, when rows were cut, adds "(top 50 of 932)". The PDF prints the first page of the default order,
  as today.

### 4.5 Analysis boxes under the graphs (item 3, D2)

- New `lib/organic-social/aeo-tab/boxes.ts` (pure): ids `<range>:<graph>`, range `month | ytd | all`, graph `used-as-source |
  citations-all | citations-linkedin | citations-instagram | citations-tiktok` (15 ids, e.g. `ytd:citations-linkedin`). View
  key `organic-social:aeo-informed:chart:<id>`, a prefix of its own so the Organic Social chart box prefix
  (`organic-social:chart:`, `lib/organic-social/chart-boxes.ts:24`) still covers only its 26 keys. It never matches the tab's
  Insights key `organic-social:aeo-informed` (no trailing colon). Label "AEO Informed Social, <graph title>, <MoM|YTD|All
  time>", with the titles moved to `lib` (today `components/.../aeo-informed/copy.ts:13`, which re-exports them).
- `lib/commentary/views.ts`: register the 15 keys (owner "Jasmine / Kyleah"), no Recommendations keys.
- A box shows under every drawn graph, keyed by the range on screen, so YTD's text never shows on MoM. Rendered with
  `monthlyCommentary` and `SlAnalysis` as `parts/chart-box.tsx:24-58` does: the tab's boxes are read with one prefix query
  (`organic-social:aeo-informed:chart:`), the month is the served reporting month, drafts, approval, history, the client cutoff and
  Preview as client work as on every other box. Laid out with `ChartItem` / `ChartBoxCell`
  (`design/chart-box.tsx`): graph card, then its notes list, then its box. A failed read logs
  `[aeo-informed] chart box read failed slug=… box=…` per box and draws the graphs without boxes.
- `index.tsx:142-143` passes the viewer (`role`, `email`, `preview`, `exporting`) to `AeoInformedSection` (today `role`
  only). Preview means email null and client caps, as `pctx` does (`index.tsx:211-213`).
- **The PDF prints the client's view**, as Social Listening's does (`social-listening/section.tsx:78-80`): the export passes
  `exporting: true` for the AEO tab inside its existing AEO spread (`components/export/report-element.tsx:46`), and
  `index.tsx` hands it to the section. Exporting means client caps for notes (approved notes print as the numbered list; the
  editor is `no-print` and never prints) and boxes as #553's print. Without this a staff export would print no notes list.
- **Kit months only:** boxes and notes render when `setting.design === 'kit'` and `kitActive(client, monthKey)`
  (`section.tsx:58`), the rule every Organic Social box follows (November forward, 11:21 to 11:49).

### 4.6 Measure (item 5)

Before: section 2's sizes. After: the same probe's numbers for the capped payload, plus page timing (staff view, MoM, YTD and
All time, November) on staging before and after the promotion, taken in the browser with me signed in. Unverified until
measured: whether the slow load is the payload or a cold Peec pull (about 30 to 32 s for YTD, `docs/findings/2026-11-12-aeo-
tab-page-time-limit.md`). If it is the pull, that is a finding I decide on, not a change here.

### 4.7 Renaissance on staging (D4), after the PR is on staging

One guarded, staging-only script (host `restless-union`), dry run first, saved before-copy, `--rollback`: adds `design: "kit"`
and `hideFourthGraph: true` to Renaissance's `aeoInformedSocial`, nothing else; prints the md5 before and after. Never
production. Needs my go at the time.

## 5. Edge cases

| Case | Result |
|---|---|
| `hideFourthGraph` absent / false | Four graphs, two across (today) |
| `hideFourthGraph: "yes"` or `1` | Malformed: tab off, reason logged (today's rule for a bad key) |
| A table with ≤ 50 rows | Every row, no "(top 50 of N)" |
| Every value of a sort column missing | Those rows sort last; the default 50 fill the cap |
| A search matching rows that were cut | Not found (only the sent rows are searched) |
| Note day after today, before `allTimeFrom`, not a real day, empty, over the limit, multi-line, with posts | Refused with a message |
| Note for a client without the tab, or without notes on | Refused (`AEO Informed Social is not on for this client.`) |
| AEO note sent with an Organic Social chart, or the reverse | Refused by each path's own chart check |
| Two notes in one drawn week | One mark "1, 2", two list lines |
| Old-look month, no `design: "kit"` | No boxes, no notes, no read of either |
| Box read fails | Graphs draw, one log line per box |
| Notes read fails | Graphs draw without notes, one log line, no text |
| PDF | Approved notes as a numbered list; a box only when a client would see an entry (as #553) |
| TikTok as the fourth graph | Its own note chart and boxes; layout two across unless hidden |

## 6. Tests (written first)

1. `setting.test.ts`: `hideFourthGraph` true / false / absent; non-boolean malformed with the key named; absent leaves the
   parsed setting deep-equal to today's.
2. `graphs.test.tsx`: hidden fourth graph draws three titles, one per row; not hidden, four, two across.
3. `top-rows.test.ts`: union in rank order; position best is lowest; nulls last; ties by rank; ≤ cap rows unchanged; a row
   only the best by one column is kept.
4. `aeo-table.test.tsx`: at most 50 rows after any sort; a sort shows that column's best 50; first click on position is
   ascending; pager "(top 50 of N)" only when cut; PDF first page unchanged.
5. `section.test.tsx`: each table gets the capped rows and the full count; tiles unchanged; the adapter input is identical
   (`aeo-lock-key-pin.test.ts` unedited and green).
6. `boxes.test.ts` and `views` tests: 15 ids, keys registered, labels, no Recommendations key.
7. Section box tests: kit month draws a box under each drawn graph keyed by range; old-look month none and no read; read
   failure logs per box; preview passes email null and client caps; `lib/commentary/views.test.ts:138-147` edited to count
   the 15 AEO keys under their own prefix and to keep "nothing else starts with the chart box prefix".
7b. Export: `report-element` passes `exporting` for the AEO tab and Social Listening only (edit
   `report-element.social-listening.test.tsx:13-16`: drop `'aeo-informed'` from the no-`exporting` loop and assert it gets
   `exporting: true`); under it a staff viewer gets the client's notes list and no editor.
8. AEO notes: pure builder (day to drawn week, two in a week, form options bound by `allTimeFrom` and today, client sees
   approved only); old-look month draws no notes and reads none; a notes read failure logs one line with no text; the graph
   draws a dashed mark at the week with its number, "1, 2" for two; action tests for every refusal in section 5, a successful
   draft, and the save-failure log line with no text; Social Listening note tests unchanged.
8b. Table: the pager while a search is active (matches among the sent rows, at most 50).
9. Full suite, `tsc`, `npm run check:rsc`, eslint.
