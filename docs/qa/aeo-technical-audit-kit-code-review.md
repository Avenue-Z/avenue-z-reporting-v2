# Code Review Record — `feat/aeo-technical-audit-kit` (PR #801)

**Feature under review:** PR #801, `feat(aeo): Technical Audit on the design kit, with commentary per section`

**Diff range reviewed:** `f0689efd..1746ae9e`, nine commits on `feat/aeo-technical-audit-kit`. No unrelated code. Line numbers below are those of `1746ae9e`.

**Plan and design:** `docs/superpowers/plans/2026-12-10-aeo-organic-look.md` (PR 5 = Tasks 16 and 17) and `docs/superpowers/specs/2026-12-10-aeo-organic-look-design.md`.

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| The page and its parts | `components/report-sections/peec-ai/technical-audit/{index,snapshot-header,publish-checklist,health-tiles,change-over-time,issue-list,issue-row-controls}.tsx` |
| Commentary boxes | `components/report-sections/peec-ai/commentary/boxes.tsx` |
| Checklist | `lib/technical-audit/{view,checklist}.ts` |
| Removed code | `components/report-sections/commentary/{index,snapshot}.tsx` |
| Docs and comments | `components/report-sections/peec-ai/MAINTAINING.md`, `lib/commentary/ENGINEERS.md`, `peec-ai/section-header.tsx`, `peec-ai/design/{frames.tsx,frames.module.css}` |

---

## §1 How it works

**What it does:** the AEO Technical Audit tab is drawn with the design kit Organic Social uses, and gets a commentary box per section.

- **Where every number comes from:** the same place as before, the stored snapshot (Screaming Frog, Ahrefs and the Search Console uploads). No query, formula, rounding or order changed. Only the three section headers read differently, split into a small line and a title. A test pins everything else (§2).
- **Who sees it:** everyone with the tab, on every snapshot. There is no start month here.
- **The frame:** `AeoPage` (`technical-audit/index.tsx:56`), the same one the Overview uses. Its direct children sit 40px apart. `overBox` puts 12px between a section's last card and its box.
- **Which text a box shows:** an entry belongs to one snapshot, because its period starts and ends on the snapshot's date (`boxes.tsx:58`). Nothing carries over from an earlier snapshot.
  - **A client** gets the approved entry only, and only that one. Staff emails and times are removed on the server (`boxes.tsx:83`). The PDF prints what a client would see, whoever exports it (`boxes.tsx:72`).
  - **Staff, in a section box,** see a waiting draft before the approved text, because the box shows one entry and has no list (`boxes.tsx:60`).
  - **Staff, in Insights and Recommendations,** start on the newest entry. The date list holds the rest.
- **How the checklist decides** (`view.ts:170`, `checklist.ts:65`): it reads all five boxes' entries for the snapshot on screen.
  - Any draft left: to do, with "N drafts not approved yet".
  - No draft left and Insights approved: done.
  - No draft left and Insights empty: to do.
  - The read failed: to do, with "Could not read the commentary. Reload to check."
  - It never stops anyone from publishing.
- **When a commentary read fails:** the sections still show, without the boxes that read was for. One line is logged with the client, the tab and the error's name.
- **KPI tiles:** columns follow the strip's own width, so a seven-digit number always fits. One column below 448px, then two, three from 672px, and six at the page's full width of 1,216px (`change-over-time.tsx:128`).

---

## §2 Verification method

- **Reviews:** each task was reviewed on its own, then the whole branch. The findings were fixed in one pass, and the re-review of that pass was clean.
- **Words and numbers:** `technical-audit/text.golden.test.tsx` was committed before any styling (`6bfeed86`). It covers staff, client and PDF, and what shows on hover or a click. It compares the three section headers without regard to case. Its snapshot has that one commit only, and no other existing snapshot in the repo changed.
- **What a client receives:** `technical-audit/commentary.test.tsx` reads what the server sends, not just what is drawn, and looks for drafts, other snapshots' text, staff emails and times. A matching test proves approved text does arrive.
- **Tests that can fail:** nine deliberate breaks in the boxes and the checklist were each caught by a test.
- **In a browser:** Chrome on a production build, with made-up data.
  - **Cases:** eleven, each as staff and as a client, at 1440, 1280 and 375px and in the PDF. Text, empty, draft, text from another snapshot only, commentary off, a published snapshot with text and with drafts, no issues, a first snapshot, no data, and a failed read.
  - **Measured:** every gap is 40px or 12px, the page never scrolls sideways, no tile's number is wider than its tile, and no draft or staff email reaches a client or a printed page.
- **Suites at `26e7db37`:** 758 test files and 11,099 tests pass. `tsc`, `next build` and `check:rsc` pass, the last one from a checkout outside `.claude/worktrees`. ESLint reports nothing in the changed files. `1746ae9e` after it adds one line to a test file.
- **Not checked:** a real client's data, a real client login, and the real export route.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

Locations are under `components/report-sections/peec-ai/` unless they start with `lib/` or `components/`.

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED, fixed on the branch | `commentary/boxes.tsx:60` | The checklist counted an old draft behind newer approved text, but a section box had no way to show it. |
| 2 | ● | CONFIRMED, fixed on the branch | `commentary/boxes.tsx:112` | The first fix for 1 also made Insights and Recommendations open on the old draft, labelled "latest". One Approve would have replaced newer client text. |
| 3 | ● | CONFIRMED, fixed on the branch | `technical-audit/change-over-time.tsx:128` | On a phone a six-digit number broke in two ("123,45" and "0") and read as another number. |
| 4 | ○ | CONFIRMED, fixed on the branch | `technical-audit/snapshot-header.tsx:78` | On a phone the snapshot menu ran over the edge of its card. |
| 5 | ○ | CONFIRMED, existing, fixed on the branch | `technical-audit/change-over-time.tsx:79` | The chart cut the last letter of "Selected" at every width. |
| 6 | ○ | CONFIRMED, fixed on the branch | `MAINTAINING.md`, `design/frames.tsx:1` | The guide gave a wrong reason for waiting on the checklist's read, and two comments said only the Overview uses the frame. |
| 7 | ○ | CONFIRMED, fixed on the branch | `components/report-sections/commentary/snapshot.test.tsx:1` | `check:rsc` failed on a test file this branch had trimmed. |
| 8 | ● | CONFIRMED, decide together | `lib/technical-audit/view.ts:179` | A commentary outage no longer fails this tab's health check. Before, it crashed the tab, so the check caught it. |
| 9 | ○ | CONFIRMED, documented | `commentary/boxes.tsx:60` | While a draft waits in a section box, staff don't see the approved text clients are reading. Approving an old draft replaces that text. |
| 10 | ○ | CONFIRMED, existing | `lib/technical-audit/view.ts:237` | With commentary off, staff pages still run the checklist's read, and a failure logs a line for an item nobody sees. |
| 11 | ○ | CONFIRMED, existing | `technical-audit/change-over-time.tsx:98` | On a phone, "Previous" and "Selected" overlap when the two snapshots are next to each other. |
| 12 | ○ | CONFIRMED | `technical-audit/change-over-time.tsx:128` | An eight-digit number would break in two when six tiles are across. |
| 13 | ○ | CONFIRMED | `components/report-sections/commentary/snapshot.test.tsx` | The file now tests the editor, not `snapshot.tsx`, so its name misleads. |

---

## §4 Detail

**1. A counted draft nobody could reach.**
- *Mechanism:* a section box shows one entry, the newest. A draft older than the approved entry was counted and never shown.
- *Fix (done, `cd7c8f51`):* on a snapshot, staff get the waiting draft first. Once it is approved or removed, the next one shows.

**2. The same rule in the wrong boxes.**
- *Mechanism:* Insights and Recommendations already list every entry by date, so the draft was reachable there. Opening on it only put an old text one click from clients.
- *Fix (done, `6c75f897`):* the rule applies to section boxes only.

**3. A number broken in two.**
- *Mechanism:* two columns at 375px left 100px for a number that needs 116px.
- *Fix (done, `4be5ed3a`, `26e7db37`):* the columns now follow what a seven-digit number needs, 142px. Measured from 320 to 1920px.

**4–5. The menu and the chart label.** The menu may now shrink inside its card, and the chart has 28px on its right instead of 16px.

**6–7.** Comments, docs and one line at the top of a test file.

**8. The health check no longer sees a commentary outage.**
- *Mechanism:* the plan asks that a failed read never takes the page down, so the error is now caught. The check records only `cached()` reads, and this one goes straight to the database.
- *What still shows it:* the log line, and the checklist.
- *Fix, if wanted:* report the failure to the health collector. That touches `lib/health/`, so it is its own PR, and the Overview's boxes behave the same way.

**9. Approved text hidden behind a draft.** The guide now says to remove an old draft unless you want it to replace the newer text. Organic Social's section boxes do the same when the draft is the newest entry.

**10–11.** Both were there before this PR. For 10, skip the read when commentary is off. For 11, drop the "Previous" label when the chart is narrow.

**12.** 160px is needed and 143px is there. No fix until a client has ten million pages.

---

## §5 Follow-ups

- **Blocks the merge:** nothing open.
- **Needs a real client first:** a look at real data, a client login and the real PDF export, on `dev` once this is merged.
- **Decide together:** finding 8, whether a commentary outage should show in the health check. It is the most useful one.
- **Cleanup, together in a later PR:** findings 10, 11 and 13.
