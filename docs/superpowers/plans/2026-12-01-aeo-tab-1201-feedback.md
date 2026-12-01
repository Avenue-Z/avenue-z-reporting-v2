# Plan: AEO Informed Social tab, the 2026-12-01 feedback

Spec: `docs/superpowers/specs/2026-12-01-aeo-tab-1201-feedback.md` (review log beside it). Branch `feat/os-aeo-1201-feedback`
off dev `eb309093`, one PR into dev. Every task: failing test first, then the code, then the task's tests green, commit, push.

Step 0 (done): the shared fixture (`lib/organic-social/aeo-informed/test-world.ts`) holds 1 own, 1 competitor and 3 gap rows,
so the cap changes nothing in `kit.test.tsx` or `section.test.tsx`.

## Task 1: setting `hideFourthGraph` (spec 4.1)
- Tests (`lib/organic-social/aeo-tab/setting.test.ts`): true parses to `hideFourthGraph: true`; false and absent leave the
  parsed setting deep-equal to today's (no field); `"yes"`, `1`, `null` are malformed with reason naming the key only.
- Code: `setting.ts` KEYS, type, doc, parse; fix the stale comment at `:21`.

## Task 2: graph titles in lib (spec 4.5, MINOR 8)
- Move `GRAPH_TITLE` to `lib/organic-social/aeo-tab/graph-titles.ts` (pure); `components/.../aeo-informed/copy.ts` re-exports
  it unchanged, so `graphs.tsx` and its tests do not move. Test: the re-export is the same object.

## Task 3: top 50 (spec 4.4)
- `lib/organic-social/aeo-tab/top-rows.ts`: `SORT_KEYS`, `bestFirst(key)`, `capRows(rows, keys, cap = 50)`, `topBy(rows, key,
  cap)`. Tests: union in rank order; a row only best by one key kept; position lowest is best; nulls last; ties by rank; at
  or under the cap unchanged; cap 0 guard (returns []).
- `aeo-table.tsx`: takes `total` (optional; absent = rows.length); after search and sort shows at most 50 (no sort: first 50
  by rank; sort on K: `topBy(found, K, 50)` then ordered by the chosen direction); a column's first click is its best direction;
  pager adds `(top 50 of N)` only when `total > 50`. Imports `SORT_KEYS` from lib.
  Tests: 120 gap rows where the best by citations sit past rank 50: no sort shows ranks 1 to 14 of 50; sorting citations
  shows the best by citations; position first click ascending; a search with 60 matches shows "of 50"; PDF first page of the
  default order; the existing "first click descending" test for the other columns unchanged; edit the existing pager test
  only if it asserts a total over 50 (named in the commit).
- `section.tsx`: passes `capRows(...)` and `total` per table. Test in `section.test.tsx`: with a 120-row result each table
  receives at most the union and the full count; tiles unchanged; the `getAeoTabData` call is identical.

## Task 4: graphs (spec 4.1, 4.2, MINOR 6 and 13)
- `AeoGraphs` gains `hideFourth?: boolean`, `marks?: Partial<Record<GraphId, AeoMark[]>>` and
  `below?: Partial<Record<GraphId, ReactNode>>`. With none of them the DOM is byte-identical to today (kit snapshot green
  unedited). With `below`, each graph is a `frames.item` (card, then its `below` node), the shared `ChartItem` untouched.
- One per row when `hideFourth`; `section.tsx` drops the hidden graph's points before passing them.
- Marks: `AeoMark = { week: string; label: string; text: string }` (label "1" or "1, 2"); a dashed `ReferenceLine` at the week
  with a numbered dot label in the frames note classes. Tests: three titles one per row when hidden; four two across
  otherwise; a mark renders a dashed line with its label; none, no line.

## Task 5: box ids and registry (spec 4.5)
- `lib/organic-social/aeo-tab/boxes.ts`: 15 ids, `AEO_BOX_PREFIX = 'organic-social:aeo-informed:chart:'`, `aeoBoxViewKey`,
  `aeoBoxId(range, graphId)` (maps `used_as_source_all` to `used-as-source`, `citations_x` to `citations-x`), labels.
  `boxes.test.ts` asserts `isOrganicSocialViewKey` (`lib/commentary/month.ts:6`) is true for every key.
- `lib/commentary/views.ts`: `AeoBoxViewKey` type, 15 entries, no Recommendations. `views.test.ts:138-147`: keep the 26 and
  "nothing else starts with the chart box prefix", add the 15 under their prefix, the other-keys count stays 47.

## Task 6: viewer and export plumbing (spec 4.5)
- `report-element.tsx:46`: `exporting: true` inside the AEO spread; edit `report-element.social-listening.test.tsx:13-16`
  (drop `'aeo-informed'` from the no-exporting loop, assert it gets `exporting: true`). `exporting` rides on `AeoViewSettings`;
  update the doc comment at `index.tsx:50-53`; exporting overrides preview, as `social-listening/section.tsx:78`. `index.tsx`: hand `email`, `preview` (previewing) and
  `exporting` to `AeoInformedSection`. Tests: report-element passes exporting for the AEO tab only (existing export tests
  green); index passes the viewer; preview gives email null.

## Task 7: boxes in the section (spec 4.5)
- `section.tsx` (kit months only): one prefix read (`getCommentaryForViewPrefix(client.id, AEO_BOX_PREFIX)`) when there are
  graphs to draw, `monthlyCommentary` per drawn graph for the range on screen (requestedRange = servedRange, `SlAnalysis`),
  wrapped in `ChartBoxCell`; `clientHas` as `parts/chart-box.tsx:55`. A failed read logs
  `[aeo-informed] chart box read failed slug=… box=…` per box and draws without boxes. Exporting or preview: client view.
- Tests: kit month, a box per drawn graph keyed by range (YTD key on YTD, none of MoM's); old-look month no read; read failure
  logs per box; preview client view; a staff export prints the approved box and never a draft (pattern
  `parts/chart-box.export.test.tsx:45-53`).

## Task 8: notes (spec 4.3)
- `lib/organic-social/aeo-tab/notes.ts` (pure): `AEO_NOTES_CHANNEL = 'AEO_INFORMED'`, the five charts, `aeoNoteChart(graphId)`,
  `checkAeoNoteInput(input, today)` (SL's order and texts, "A note on an AEO graph has no posts."), `buildAeoChartNotes(rows,
  { chart, weeks, caps, clientSlug, today, allTimeFrom })`: note day to the drawn week containing it; marks numbered in day
  order, merged per week; panel rows labelled "Week of Nov 3: …" by the stored day's week on this graph; form options the drawn
  week starts with `allTimeFrom <= start <= today`.
- Panel: `notes-keys.ts` widens `SlNoteControls` with optional `channel` and `unit: 'Day' | 'Month' | 'Week'` and
  `chart: string`; `notes-panel.tsx` saves with `controls.channel ?? SL_NOTES_CHANNEL`, unit and placeholder from `unit`
  ("What happened this week?"). Social Listening's tests green unedited.
- Action (`app/actions/chart-notes.ts`): `AEO_NOTES_CHANNEL` takes `saveAeoNote` before the Organic Social checks; refusals per
  spec 5; `notesOn` false returns the existing `NOT_ON`; no tab returns "AEO Informed Social is not on for this client.";
  conflict warns `[aeo-informed] note save refused, a draft is already open slug=… chart=… day=…`; failure logs
  `[aeo-informed] note save failed slug=… chart=… day=… code=…`. Approve, revoke and delete unchanged (check `notesOn`, as for
  Social Listening; stated in the PR).
- Section: kit months and `notesOn` only; one read `getChartNotes(client.id, AEO_NOTES_CHANNEL)`; failure logs
  `[aeo-informed] notes read failed slug=…; showing none`; caps client for a client, preview or export.
- Edge-case list (trust boundary: the save action) goes in this task's commit body.

## Task 9: verify and ship
- Full suite, `npx tsc --noEmit`, `npm run check:rsc`, eslint on changed files. Merge-tree check against every open PR into
  dev (#534, #552, #566 to #569): zero conflicts.
- Read-only count of clients with `aeoInformedSocial` in dev, staging and production (round 2, MINOR 6).
- Re-run the probe for the capped sizes; page timing on staging before and after with me signed in.
- PR into dev, self-review comment, `self-reviewed` label, no reviewers added.
- D4 script `~/.claude/organic-social-work/probes/staging-2026-12-01-aeo-ren-kit-hide.mts` (dry run, before-copy, apply,
  rollback; rollback runs before any code revert, MINOR 12). Runs only after the PR is on staging and on my go.
