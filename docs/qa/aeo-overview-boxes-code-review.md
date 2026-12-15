# Code Review Record — `feat/aeo-overview-boxes` (PR #789)

**Feature under review:** PR #789, `feat(aeo): commentary boxes on the new Overview`

**Diff range reviewed:** `0f3d3801..ffb1de31` on `feat/aeo-overview-boxes`, cut from `dev` at `ee7bf3a4` with `dev` (#779) merged in at `06a28456`. No unrelated code. The first pass ended at `337895c8`; `ffb1de31` fixes finding 11, from Thomas's review of that commit.

**Plan and design:** `docs/superpowers/plans/2026-12-10-aeo-organic-look.md` (PR 2 = Tasks 6–10) and `docs/superpowers/specs/2026-12-10-aeo-organic-look-design.md` (section 6), both in #772.

**Reviewers:** Paul and Thomas, on GitHub. Thomas requested changes at `337895c8` (finding 11).

**This document changes no code.**

| Area | Files |
|---|---|
| Box keys | `lib/commentary/aeo-sections.ts` (new), `lib/commentary/views.ts` |
| Which text shows | `lib/commentary/aeo-month.ts` (new) |
| Reading and drawing the boxes | `components/report-sections/peec-ai/commentary/boxes.tsx` (new) |
| Shared panels | `components/report-sections/commentary/{commentary-panel,commentary-editor,snapshot}.tsx`, `organic-social/social-listening/analysis.tsx` |
| The Overview | `components/report-sections/peec-ai/index.tsx`, `v2/overview-body.tsx`, `v2/sections.ts` |
| Docs | `components/report-sections/peec-ai/MAINTAINING.md`, `lib/commentary/ENGINEERS.md` |

---

## §1 How it works

**The question it answers:** which written text does each part of the new AEO Overview show, to whom, and for which month?

- **Where the boxes are.** Insights at the top of the tab, an Analysis box under each of the five sections, and Recommendations at the bottom.
- **When they show.** Both must be true:
  - The page is in the new view: the last day of the selected range is in or after the client's start month (#776). Nobody has a start month yet, so nobody sees them.
  - The tab has the existing `commentary` switch (`sharedParts`). One switch turns on all three kinds of box (`aeoCommentaryOn`, `boxes.tsx:27`). A stored value that isn't a list counts as off.
- **The month rule** (`aeoMonthView`, `aeo-month.ts`):
  - A page's month is the month of its last day. An entry's month is the month its period ends in.
  - A box shows the page month's own entry. Staff see a draft; clients don't.
  - If that month has nothing to show, the box shows the newest earlier **approved** entry, with its month printed.
  - It never shows a later month, and never carries a draft.
- **One set of dates per page load.** A preset such as Last 30 Days is turned into fixed dates once, before anything is fetched (`PeecAIReport`, `index.tsx`). The old-or-new view choice uses those dates, and so do the new view's figures, comparison, both provider tabs and all its boxes. So a page that is loading at midnight UTC can't show November's figures with December's text.
- **Example.** November's text is approved and December has none. On "last 30 days" opened on 10 December, staff and clients both read November's text, labelled "November 2026".
- **Writing.** New text is saved for the whole month on screen. Editing carried text opens a new entry for this month, filled with the earlier text. The earlier row is never sent to the save action, so it can't change. Approve, Revoke and Delete are not offered on carried text.
- **What a client's browser receives** (`boxFor`, `boxes.tsx:61`): only the one entry shown, with staff emails and times removed, and no history. This happens on the server after the entry is picked.
- **The PDF.** It prints what a client sees, whoever exports it. Staff may have a December draft on screen while the PDF prints November's approved text with November's label (`clientEntry`, `boxes.tsx:87`). Empty boxes print nothing.
- **Where the text is stored.** The same commentary table and the same actions as every other box. Each box has its own key, such as `peec-ai:section:visibility`. The ids are part of stored rows and must never be renamed. There is no migration.
- **Both providers show the same text.** The boxes are about the client, not about Peec or Profound.
- **Reads.** The five section boxes share one query per page. If a read fails, its boxes are not drawn, the rest of the page stays, and one line is logged with the client, the tab and the error's name.
- **A hidden section takes its box with it.** If a client's layout splits a section in two, the box goes after the last part.

**What people will see:** nothing, until a start month is set for a client.

---

## §2 Verification method

- **Reviews.** Each task was reviewed on its own, for spec and for code quality. The whole branch was then reviewed on Opus, in an exported copy, with four deliberate breaks and three probe tests. One fix pass followed, and its re-review was clean.
- **Tests fail without the code.** Tests were written first and seen to fail. After Task 9, 11 deliberate breaks in `boxes.tsx` each failed a test. The final review still found three breaks that no test caught (finding 1); each one now fails a test.
- **Organic Social is unchanged.** 958 renders of the two shared panels were compared before and after, byte for byte. No snapshot changed.
- **In the browser,** on a local server with an in-memory Postgres (all migrations applied) and made-up Peec answers:
  - *Staff:* added and approved a section box and Recommendations for November, saved a second section box as a draft, and edited carried section and Insights text on December's page. The rows were then read back: two new December drafts, and the October and November rows unchanged.
  - *Client:* approved text with its month. The page's HTML held no draft text, no staff email, and no edit, approve or history button. October showed the old view with its old Insights box.
  - *PDF:* exported through the real export route as staff and as a client, for November and December. Both printed the same approved text and months, no drafts, and nothing for empty boxes.
  - *Queries:* the database log shows one section-box query per page.
- **Suites at `337895c8`:** 743 files, 10,720 tests pass. `tsc` is clean, the production build passes, and `check:rsc` passes from a checkout outside `.claude/worktrees`. ESLint reports nothing in the files this branch touches (247 problems in the whole repo, against 243 before: the four extra warnings came with #779). The client page and both PDFs were checked again on this commit.
- **After Thomas's review** (`ffb1de31`):
  - His case was reproduced first, with a test that passes midnight during an awaited fetch. On the old code the figures ended 30 November and the boxes got December.
  - The test covers midnight passing during the client lookup, the Peec pull and the Profound pull, each with both comparisons. It checks the dates of every call and all three kinds of box under both providers.
  - It runs on UTC on any machine. A first version passed on an Eastern laptop without the fix; a separate review of the change caught that.
  - 14 deliberate breaks, one per place that uses the dates, each fail it.
  - Suites at `ffb1de31`: 744 files, 10,731 tests pass. `tsc` is clean, the production build passes, `check:rsc` passes, and ESLint reports nothing in the changed files.
  - The browser check above was not repeated for this commit.
- **Not checked:** real client data, a client with Profound, and a shared database. The Peec project in the local settings can't be read with the local key, and writing commentary to a shared database needs Paul's yes.
- **Security hook.** The automatic check flagged that the month rule has no "client month" cutoff. Declined: AEO has no locked months, so approval is the only gate, as for today's Insights box.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).
Line numbers are at `337895c8`.

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED, fixed in `337895c8` | `peec-ai/commentary/boxes.test.tsx` | No test proved that a client sees carried text under its own month, or that an open Insights editor closes when the month changes. The code was right, but could break with every test green. |
| 2 | ● | CONFIRMED, fixed in `337895c8` | `peec-ai/commentary/boxes.tsx:78` | A client with two approved entries in one month got a date dropdown, and the older text would show under the wrong label. |
| 3 | ○ | CONFIRMED, fixed in `337895c8` | `peec-ai/commentary/boxes.tsx:40` | The failure log didn't say what failed, so a database outage and a code bug looked the same. |
| 4 | ○ | CONFIRMED, fixed in `337895c8` | `commentary-panel.tsx:77`, `social-listening/analysis.tsx:5`, `lib/commentary/ENGINEERS.md:86` | Two comments and a list of line numbers were no longer true. |
| 5 | ○ | CONFIRMED | `peec-ai/index.tsx:355`, `v2/overview-body.tsx:26` | Spacing: the section box sits 24px under the last card (the design says 12px), and Recommendations has no space of its own above it. |
| 6 | ○ | CONFIRMED | `commentary-panel.tsx:181` | On carried Insights and Recommendations, staff see only the month. Section boxes also say "Edit to write this month's." |
| 7 | ○ | CONFIRMED, existing | `peec-ai/technical-audit/index.tsx:35` | Technical Audit has its own, less safe check for the `commentary` switch. |
| 8 | ○ | CONFIRMED | `peec-ai/commentary/boxes.tsx:47` | The read returns every version of every month. The same is true of every other box, and the rows are small. |
| 9 | ○ | PLAUSIBLE | `peec-ai/commentary/boxes.tsx:62` | If reading the session failed here, each box would show an error card. The page itself needs the session first, so this is very unlikely. |
| 10 | ○ | CONFIRMED | `lib/commentary/views.test.ts` | Labels are asserted for 2 of the 16 new keys. |
| 11 | ● | CONFIRMED, fixed in `ffb1de31` | `peec-ai/index.tsx:332` | Found by Thomas. With a rolling preset, a page that was loading when midnight UTC passed could take its figures from November and its Insights, Analysis and Recommendations boxes from December. A fixed range was fine. |
| 12 | ○ | CONFIRMED, existed before | `peec-ai/index.tsx`, old view | The old view still works out a preset's dates at each step, so its figures can mix two windows at midnight. Its commentary can't: it never shows text from the start month on. |
| 13 | ○ | CONFIRMED, existed before | `app/dashboard/[clientSlug]/reports/page.tsx:284`, `app/portal/[clientSlug]/reports/page.tsx:292` | The page reads the clock on its own to choose the comparison menu, so at midnight the menu's options can be the other view's. No figure or text is affected. |
| 14 | ○ | CONFIRMED, existed before | `peec-ai/content-impact.tsx:250` | Content Impact hands a preset's name to its fetchers, so it has the same gap. It has no new boxes yet. |
| 15 | ○ | CONFIRMED | `peec-ai/parts/competitor-gaps.tsx:38` | This part shows its changes only when the range is named "last_30_days", and the new view now passes dates. The part isn't in the new view; a client override that added it would lose the changes. |

---

## §4 Detail

**1. The client's main promise was untested.**
- *Mechanism:* three breaks each passed all 99 tests in the related suites: a client gets nothing when text would be carried, a client's Insights box is labelled with the page's month, and the Insights box loses its `key`. The last one would let an open editor survive a month change and save under the wrong month.
- *Fix (done):* tests for both, on the section box, Insights and Recommendations. Each break now fails.

**2. Two approved entries in one month.**
- *Mechanism:* a client was sent every approved entry of the month. The label is fixed to the page's month, so picking an older one showed it under that label. It is hard to reach, because the new view writes whole months only. One way in is a part-month draft written before the start month is set and approved after it.
- *Fix (done):* a client gets only the entry shown. Staff still get all of them.

**3. The log line.**
- *Fix (done):* it ends with `error=<name>`, never the message.

**4. Comments and docs.**
- *Fix (done):* corrected, and the line numbers were dropped so they can't go stale again.

**5. Spacing.**
- *Mechanism:* this PR does no styling in the two files PR 3 is restyling.
- *Fix:* PR 3. No client can see it before then.

**6. The staff note.**
- *Mechanism:* the design asks only for the month. Edit is safe either way: it always writes this month's entry.
- *Fix:* one line in `CommentaryPanel`, if the team finds it confusing.

**7. Technical Audit's own check.**
- *Fix:* use `aeoCommentaryOn` in PR 5, which draws that tab's boxes.

**8–10.** No change needed now. Each is explained in its row.

**11. The boxes could take a different month from the figures.**
- *Mechanism:* the preset's name was passed around, and each step turned it into dates when it ran. The boxes did so last, after every fetch. Last 30 Days opened at 23:59 UTC on 1 December ends on 30 November; a few seconds later it ends on 1 December. Staff could also have saved December text while looking at November's figures.
- *Why the first pass missed it:* it checked the month rule only with fixed dates and a still clock.
- *Fix (done):* the dates are worked out once, before the first fetch, and everything in the new view uses them.
- *Cost:* for a preset, a new view no longer shares Content Impact's cached Peec pull, so it makes one more pull per cache hour. Old views are unchanged on purpose, so no client today gets extra pulls.
- *What still follows today's date, by design:* the year-to-date trend, and Profound dropping days that haven't finished in US Eastern time.

**12–14.** Outside #789: each was there before it, and none can put the wrong month's commentary beside the figures.

**15.** Compare the dates, not the name, if the part is ever added to the new view.

---

## §5 Follow-ups

- **Merge gate:** finding 11 blocked the merge at `337895c8`. It is fixed in `ffb1de31`, and #789 needs Thomas's re-review before it merges. Findings 1 to 4 are fixed on the branch. Nothing else blocks.
- **PR 3:** finding 5.
- **PR 4:** finding 14, when it draws Content Impact's new view: work the dates out once, as the Overview now does.
- **PR 5:** finding 7.
- **Decide together:** whether findings 12 and 13 are worth their own PR. Fixing 12 the same way would add Peec pulls for every client today.
- **Decide together:** finding 6, after the team has used the boxes on staging.
- **On staging, before any client gets a start month:** write, approve and carry one real box, and check a client with Profound. Both need a start month there, which is a database write and needs Paul's yes.
- **Cleanup:** finding 10.
