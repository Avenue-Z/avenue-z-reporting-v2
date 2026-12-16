# Code Review Record — `feat/aeo-technical-audit-kit` (PR #801)

**Feature under review:** PR #801, `feat(aeo): Technical Audit on the design kit, with commentary per section`

**Diff range reviewed:** `f0689efd..03017899` on `feat/aeo-technical-audit-kit`. It includes a merge of `dev` at `d7979c99`. No unrelated code. The last three commits, `a3f850f3`, `e98172f2` and `03017899`, answer Thomas's review (findings 8, 14 and 15). Line numbers below are those of `03017899`, unless a row says otherwise.

**Plan and design:** `docs/superpowers/plans/2026-12-10-aeo-organic-look.md` (PR 5 = Tasks 16 and 17) and `docs/superpowers/specs/2026-12-10-aeo-organic-look-design.md`.

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| The page and its parts | `components/report-sections/peec-ai/technical-audit/{index,snapshot-header,publish-checklist,health-tiles,change-over-time,issue-list,issue-row-controls}.tsx` |
| Commentary boxes | `components/report-sections/peec-ai/commentary/boxes.tsx` |
| Checklist, and what the staff health check hears | `lib/technical-audit/{view,checklist}.ts` |
| Removed code | `components/report-sections/commentary/{index,snapshot}.tsx` |
| Docs and comments | `components/report-sections/peec-ai/MAINTAINING.md`, `lib/commentary/ENGINEERS.md`, `peec-ai/section-header.tsx`, `peec-ai/design/{frames.tsx,frames.module.css}` |

---

## §1 How it works

**What it does:** the AEO Technical Audit tab is drawn with the design kit Organic Social uses, and gets a commentary box per section.

- **Where every number comes from:** the same place as before, the stored snapshot (Screaming Frog, Ahrefs and the Search Console uploads). No query, formula, rounding or order changed. Only the three section headers read differently, split into a small line and a title. A test pins everything else (§2).
- **Who sees it:** everyone with the tab, on every snapshot. There is no start month here.
- **The frame:** `AeoPage` (`technical-audit/index.tsx:56`), the same one the Overview uses. Its direct children sit 40px apart. `overBox` puts 12px between a section's last card and its box.
- **Which text a box shows:** an entry belongs to one snapshot, because its period starts and ends on the snapshot's date (`boxes.tsx:62`). Nothing carries over from an earlier snapshot.
  - **The page decides who is looking** (`technical-audit/index.tsx:38`) and tells all five boxes. Staff means an internal role and an Avenue Z email, both. Everyone else is a client, and so is every PDF export.
  - **A client** gets the approved entry only, and only that one. Staff emails and times are removed on the server (`boxes.tsx:87`). The PDF prints what a client would see, whoever exports it (`boxes.tsx:76`).
  - **Staff, in a section box,** see a waiting draft before the approved text, because the box shows one entry and has no list (`boxes.tsx:64`).
  - **Staff, in Insights and Recommendations,** start on the newest entry. The date list holds the rest.
- **How the checklist decides** (`view.ts:172`, `checklist.ts:65`): it reads all five boxes' entries for the snapshot on screen.
  - Any draft left: to do, with "N drafts not approved yet".
  - No draft left and Insights approved: done.
  - No draft left and Insights empty: to do.
  - The read failed: to do, with "Could not read the commentary. Reload to check."
  - It never stops anyone from publishing.
- **When a commentary read fails:** the sections still show, without the boxes that read was for. One line is logged with the client, the tab and the error's name.
- **The staff health check** (`?health=1` on this tab) says `down` when the checklist's read fails, and names it (`view.ts:184`). The boxes' own reads are not covered (§5).
- **KPI tiles:** columns follow the strip's own width. One below 448px, then two, then three from 672px (`change-over-time.tsx:128`). A seven-digit number stays on one line in Nunito Sans (142px) and in the system font a Mac falls back to (158px). The tightest tile has 166px.

---

## §2 Verification method

- **Reviews:** each task was reviewed on its own, then the whole branch. The findings were fixed in one pass, and the re-review of that pass was clean. The three commits that answer Thomas got their own separate review: nothing critical or important. Its correction to `MAINTAINING.md` is in `e98172f2`.
- **Thomas's findings, reproduced first:** the new tests for findings 8, 14 and 15 were written before the fixes, and 12 of them failed. All pass now.
- **Words and numbers:** `technical-audit/text.golden.test.tsx` was committed before any styling (`6bfeed86`). It covers staff, client and PDF, and what shows on hover or a click. It compares the three section headers without regard to case. Its snapshot has that one commit only, and no other existing snapshot in the repo changed.
- **What a client receives:** `technical-audit/commentary.test.tsx` reads what the server sends, not just what is drawn, and looks for drafts, other snapshots' text, staff emails, times and history. It runs for a client, for two client roles with an internal email (an editor's and an approver's), and for an approver's export. A matching test proves approved text does arrive.
- **The health check:** `technical-audit/health.test.tsx` runs the real probe, collector and `deriveStatus`.
- **Tests that can fail:** nine deliberate breaks in the boxes and the checklist were each caught by a test.
- **In a browser, at `1746ae9e`:** Chrome on a production build, with made-up data.
  - **Cases:** eleven, each as staff and as a client, at 1440, 1280 and 375px and in the PDF. Text, empty, draft, text from another snapshot only, commentary off, a published snapshot with text and with drafts, no issues, a first snapshot, no data, and a failed read.
  - **Measured:** every gap is 40px or 12px, the page never scrolls sideways, no tile's number is wider than its tile in Nunito Sans, and no draft or staff email reaches a client or a printed page.
- **In a browser again, at `03017899`:**
  - A client role with an editor's internal email, at 1440 and 375px and in the PDF: no draft, no staff email, no button and no checklist, and approved text does show. Staff still see their drafts.
  - A seven-digit number in both fonts, at nine window widths from 320 to 1920px: always one line.
- **Suites at `03017899`:** 769 test files and 11,351 tests pass. `tsc` passes, and ESLint reports nothing in the changed files. `next build` and `check:rsc` passed just before the last edit, which changed only `MAINTAINING.md`. `check:rsc` ran from a checkout outside `.claude/worktrees`.
- **Not checked:** a real client's data, a real client login, and the real export route. The fallback font was measured on a Mac only; Windows falls back to another one.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

Locations are under `components/report-sections/peec-ai/` unless they start with `lib/` or `components/`.

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED, fixed on the branch | `commentary/boxes.tsx:64` | The checklist counted an old draft behind newer approved text, but a section box had no way to show it. |
| 2 | ● | CONFIRMED, fixed on the branch | `commentary/boxes.tsx:116` | The first fix for 1 also made Insights and Recommendations open on the old draft, labelled "latest". One Approve would have replaced newer client text. |
| 3 | ● | CONFIRMED, fixed on the branch | `technical-audit/change-over-time.tsx:128` | On a phone a six-digit number broke in two ("123,45" and "0") and read as another number. |
| 4 | ○ | CONFIRMED, fixed on the branch | `technical-audit/snapshot-header.tsx:78` | On a phone the snapshot menu ran over the edge of its card. |
| 5 | ○ | CONFIRMED, existing, fixed on the branch | `technical-audit/change-over-time.tsx:79` | The chart cut the last letter of "Selected" at every width. |
| 6 | ○ | CONFIRMED, fixed on the branch | `MAINTAINING.md`, `design/frames.tsx:1` | The guide gave a wrong reason for waiting on the checklist's read, and two comments said only the Overview uses the frame. |
| 7 | ○ | CONFIRMED, fixed on the branch | `components/report-sections/commentary/snapshot.test.tsx:1` | `check:rsc` failed on a test file this branch had trimmed. |
| 8 | ● | CONFIRMED, new in this PR, fixed in `e98172f2` | `lib/technical-audit/view.ts:179` at `1746ae9e` | Raised by Thomas as a blocker. `?health=1` on this tab said `ok` when the checklist's commentary read failed. On `dev` it said `down`. |
| 9 | ○ | CONFIRMED, documented | `commentary/boxes.tsx:64` | While a draft waits in a section box, staff don't see the approved text clients are reading. Approving an old draft replaces that text. |
| 10 | ○ | CONFIRMED, existing | `lib/technical-audit/view.ts:241` | With commentary off, staff pages still run the checklist's read, and a failure logs a line for an item nobody sees. |
| 11 | ○ | CONFIRMED, existing | `technical-audit/change-over-time.tsx:98` | On a phone, "Previous" and "Selected" overlap when the two snapshots are next to each other. |
| 12 | ○ | CONFIRMED | `technical-audit/change-over-time.tsx:128` | An eight-digit number fits in Nunito Sans, but can break in two in the fallback font, in the narrowest two and three column layouts. |
| 13 | ○ | CONFIRMED | `components/report-sections/commentary/snapshot.test.tsx` | The file now tests the editor, not `snapshot.tsx`, so its name misleads. |
| 14 | ● | CONFIRMED, new in this PR, fixed in `a3f850f3` | `commentary/boxes.tsx:68` at `1746ae9e` | Raised by Thomas as a blocker. A client role with an internal email saw the client page with drafts in its boxes, and in what the browser was sent. |
| 15 | ○ | CONFIRMED, new in this PR, fixed in `03017899` | `technical-audit/change-over-time.tsx:128` at `1746ae9e` | Raised by Thomas, non-blocking. With six tiles across, a seven-digit number broke in two in the fallback font. |
| 16 | ● | CONFIRMED, existing | `index.tsx:107, 361, 364`, `app/actions/commentary.ts:61, 138, 168, 204` | The Overview's boxes, and saving and approving on every tab, go by the email alone. |
| 17 | ○ | CONFIRMED, existing | `lib/health/probe.tsx:32` | The health check never draws the commentary boxes, so it cannot see their own reads fail, on any AEO tab. |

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
- *Fix (done, `4be5ed3a`, `26e7db37`):* the columns follow what a seven-digit number needs. That was measured in Nunito Sans only, which is how finding 15 got through.

**4–5. The menu and the chart label.** The menu may now shrink inside its card, and the chart has 28px on its right instead of 16px.

**6–7.** Comments, docs and one line at the top of a test file.

**8. The health check said `ok` during a commentary outage.**
- *Thomas's reproduction:* an opted-in snapshot and a failing commentary read, through the real `HealthProbe` and `deriveStatus` on both branches. `dev` says `down`, `1746ae9e` says `ok`.
- *Mechanism:* the plan asks that a failed read never takes the page down, so the error is now caught. The check sees pages that throw and `cached()` reads, and this was neither any more.
- *Who is affected:* staff who add `?health=1` to this tab by hand. The hourly sweep doesn't open this tab, here or on `dev`, so it never alerted on this.
- *Correction:* this record first filed it as something to decide together, and said a fix had to touch `lib/health/`. Both were wrong. The check worked on `dev`, so it is a regression, and the fix is one call in `view.ts`.
- *Fix (done, `e98172f2`):* the failure is recorded for the check, with the error's name and never its message. The page and the checklist's message are unchanged. On a real database error the name will usually be just `Error`, because the database library wraps it.
- *Tests:* `technical-audit/health.test.tsx`. A failed read says `down` and names the source, a healthy one says `ok`, and one failure doesn't carry into the next check. That the normal page keeps its sections and the checklist's message is tested in `technical-audit/commentary.test.tsx`.

**9. Approved text hidden behind a draft.** The guide now says to remove an old draft unless you want it to replace the newer text. Organic Social's section boxes do the same when the draft is the newest entry.

**10–11.** Both were there before this PR. For 10, skip the read when commentary is off. For 11, drop the "Previous" label when the chart is narrow.

**12.** It needs 160px in Nunito Sans and about 178px in the fallback font, and the tightest tile has 166px. No fix until a client has ten million pages.

**14. Drafts in the client view.**
- *Thomas's reproduction:* a session the page classified as a client, with no checklist, still got the Analysis box's draft, on screen and in its browser props.
- *Mechanism:* the page asks for an internal role and an Avenue Z email. The boxes asked for the email only.
- *Also covered:* a staff export. Its PDF never showed a draft, but the page it prints from had them in its data.
- *Fix (done, `a3f850f3`):* the page passes its viewer to all five boxes. For a client they use a client's rights, whatever the email. The other tabs don't pass it, and nothing changes for them.
- *Tests:* "what a client gets (edge 8)" in `technical-audit/commentary.test.tsx`, "a page that has already decided who is looking" in `commentary/boxes.test.tsx`, and the exact-props test in `technical-audit/index.test.tsx`.

**15. Six columns in the fallback font.**
- *Thomas's reproduction:* a 1,216px strip leaves 143px for `1,234,567`, which needs about 157px in the system font, so its last digit wrapped.
- *Fix (done, `03017899`):* six columns are gone, and three is the most. The strip is never wider than 1,216px, so a step sized for the fallback font would never be reached.
- *Test:* "the strip goes from one column to three with its own width" in `technical-audit/index.test.tsx`.

**16. Email alone, elsewhere.**
- *Mechanism:* the same as finding 14, outside this tab. It needs a client login with an Avenue Z email. On the Overview that login sees drafts. On any tab, this one included, a direct call could save, and could approve if the email is on the approver list.
- *Fix:* one rule for who is staff, used by every tab's boxes and by the save and approve actions.

**17. Box reads the check can't see.**
- *Mechanism:* the check runs the page's own function and never draws the boxes inside it.
- *Fix:* while a check is running, the page could run its boxes too, as Content Impact does with its sections.

---

## §5 Follow-ups

- **Blocks the merge:** findings 8 and 14. Both are fixed and tested (`e98172f2`, `a3f850f3`), but **the gate stays open until Thomas re-reviews #801.** Paul's review is also still needed.
- **All AEO tabs, each in its own PR:** finding 16 first, because it is about who sees drafts. Then finding 17.
- **Needs a real client first:** a look at real data, a client login and the real PDF export, on `dev` once this is merged.
- **Cleanup, together in a later PR:** findings 10, 11 and 13.
