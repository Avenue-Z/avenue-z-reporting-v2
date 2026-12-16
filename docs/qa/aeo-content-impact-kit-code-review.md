# Code Review Record — `feat/aeo-content-impact-kit` (PR #813)

**Feature under review:** PR #813, `feat(aeo): Content Impact in the new look, with a commentary box per section`

**Diff range reviewed:** `eec8ffef...3931c0f3` on `feat/aeo-content-impact-kit`, cut from `dev` at `64d26419` and last merged with `dev` at `eec8ffef`. No unrelated code.

**Plan and design:** `docs/superpowers/plans/2026-12-10-aeo-organic-look.md` (Tasks 14 and 15) and `docs/superpowers/specs/2026-12-10-aeo-organic-look-design.md` (sections 3, 5, 6, 7).

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files (under `components/report-sections/peec-ai/` unless said) |
|---|---|
| The page's frame: old or new, fixed dates, boxes | `content-impact.tsx` |
| Every request | `content-impact-sections/requests.ts` |
| The two looks | `content-impact-sections/{look.ts,heights.ts,cards.tsx,kit-tile.module.css}` |
| The sections | `content-impact-sections/*.tsx`, `content-performance-table.tsx`, `slope-chart.tsx`, `bot-vs-human-scatter.tsx`, `prompt-gaps.tsx`, `prompt-gaps-table.tsx`, `client-visible-switch.tsx` |
| Tests | `content-impact-sections/look.golden.test.tsx`, `content-impact.boxes.test.tsx`, `content-impact-rollover.test.tsx`, and edits to the existing ones |
| Docs | `MAINTAINING.md`, `lib/commentary/ENGINEERS.md` |

---

## §1 How it works

**The question it answers:** why does Content Impact look different from a certain month on, and did any number change?

- **When a client gets the new look.** Each client can have a start month (`designFrom`). A page whose last day is in that month or later is new. An earlier page, or any page of a client with no start month, is drawn as before. This is the same rule, on the same range, as the Overview, so the page and the PDF agree. No client changes until someone sets a start month.
- **No number changed.** Both looks come from the same sections, requests and calculations. Each section is built once, and the look only decides its styling. Every figure keeps the source, formula and filter in the [last review record](./content-impact-sections-code-review.md).
- **Fixed dates, new look only.** "Last 30 days" moves at midnight UTC, so one page could mix two windows. The new look turns the range into fixed dates before it waits for anything, and every request for the page's range uses those. The old look still asks by the preset's name, because its cached copy is shared with the old Overview.
- **The change on Owned citations** shows only for the range called "last 30 days". With fixed dates that name is gone, so the request code gets the name separately. A custom range that happens to match the last 30 days still shows no change, as today.
- **Commentary boxes, new look only.**

| Box | Where | Stored under |
|---|---|---|
| Insights | Top of the tab | `peec-ai:content-impact` (the key the old box uses too) |
| Analysis, five of them | Under each section | `peec-ai:content-impact:section:` then `kpis`, `content`, `discovery`, `momentum` or `crawlers` |
| Recommendations | Last, after Prompt gaps | `peec-ai:content-impact:recommendations` |

- **Which text a box shows.** The page's month is the month of its last day. A box shows that month's text, or else the newest earlier approved text, labelled with its month.
- **Who a box is for.** The page decides, not the viewer's email. The portal and the PDF export are a client's page (`audience="client"`): its boxes hold approved text only, and drafts, staff names, times, history and edit buttons are removed on the server. This holds even for an email that may edit or approve, so staff who open the portal see what a client sees. On the dashboard (`audience="internal"`), which client roles can't open, the email decides who may edit and who may approve.
- **Turning the boxes on.** One setting per tab: the `commentary` pin under `report_section_config['peec-ai:content-impact'].sharedParts`. The Overview's pin does not turn these on.
- **A box and its section can't break each other.** The box sits beside its section, outside that section's error card. If the data fails, the box stays. If the commentary can't be read, the sections stay and each failed read logs one line, three at most: the section boxes share one read, Insights and Recommendations have their own.
- **The staff health check** (`?health=1`) still runs every section and reports every source. It doesn't read the boxes, as on the Overview.

---

## §2 Verification method

- **Words and numbers pinned first.** `143029c0` pins the old tab's text before any change. The markup snapshot from PR #798 has not changed in this PR, so the old look is the same to the character. A second test holds the new look to the same words, numbers and order.
- **The tests can fail.** The final reviewer broke the code in seven ways (the box's month taken from the moving range, dates fixed too late, a box inside its section, and so on). All seven turned the suite red.
- **The real health check, old against new.** The `?health=1` probe ran on `dev` (`d7979c99`) and on this branch (`de7a8dad`) in 240 cases: each source failing or answering nonsense, each section crashing, a failed session, client or commentary read, odd date ranges, five kinds of client. The status was the same every time. Nothing that read `down` on `dev` reads `ok` here. It was not run again after `de7a8dad`; the later commits don't touch what the check reads, and its tests pass at `3931c0f3`.
- **A production build with made-up data, in a browser.** 45 pages: 1440, 1280 and 375px; staff and client; boxes with text, empty, draft and carried over from an earlier month; a range on each side of the start month; no start month; every source failing. Measured on each new page: 40px between blocks, 12px from a section to its box, no sideways scroll, no number split over two lines.
- **Numbers in any font.** Every tile was measured at 12 widths from 320 to 1440px, with Nunito Sans loaded, blocked, and replaced by two wider fonts, up to 12,345,678. No number leaves its tile or takes two lines.
- **No jump while loading.** Each placeholder was measured against the finished section at ten widths. They are within 16px, except one chart at 414px (38px), 320px phones (up to 48px), and Prompt gaps, whose height depends on its rows (about 200 to 245px shorter with made-up rows).
- **Who sees drafts.** The tests open the client's page as a client, as client roles with an editor's and an approver's email, and as staff who may approve. They read everything the server sends, not only what is drawn, for all seven boxes, on screen and in the export. Seven tests failed before the fix. Two more hold the dashboard to what staff had: drafts, Edit, Approve and history.
- **PDF.** Six exports at `2ad9b597`, before the fix of finding 9, read and looked at. They were drawn as the client's page, as the real export always is, with a client's session: no draft, no staff email, no empty box. Tables break between rows only, repeat their header row and keep their title.
- **Not done.** No real client data was used to check the new look: no client has a start month yet, and setting one is a database change. It is not checked on staging either.
- **Checks at `3931c0f3`:** all 11,541 tests in 773 files, types, changed-file ESLint, `check:rsc` (run outside `.claude`, where it really scans) and a production build pass.

---

## §3 Findings

Severity: **●** correctness, **○** cleanup or convention. Status: CONFIRMED (proven in the code) or PLAUSIBLE.

Line numbers are those of `3931c0f3`.

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED, fixed in `09f67dea` | `slope-chart.tsx:128`, `:165` | On a phone the momentum legend left the chart no width, so the new look showed a legend and no chart |
| 2 | ● | CONFIRMED, fixed in `09f67dea` | `bot-vs-human-scatter.tsx:149` | A dashed grid made the caption wrong: it calls the two medians "the dashed lines" |
| 3 | ● | CONFIRMED, fixed in `de7a8dad` | `content-performance-table.tsx:141`, `:169`, `prompt-gaps-table.tsx:62` | In the PDF, with boxes above it, the Content performance title sat alone on a page and its table moved to the next |
| 4 | ○ | CONFIRMED, fixed in `de7a8dad` | `content-impact.tsx:107` | A start month that isn't a real month was logged on the Overview only |
| 5 | ○ | CONFIRMED, fixed in `de7a8dad` | `lib/commentary/ENGINEERS.md:103`, `MAINTAINING.md:164` | Both said only the Overview draws its own boxes. Someone following them would set the wrong pin, and no box would show |
| 6 | ○ | CONFIRMED, fixed in `de7a8dad` | `content-impact.boxes.test.tsx:363`, `look.golden.test.tsx:135` | No test for the PDF with boxes on, or for a client who can see Prompt gaps |
| 7 | ● | CONFIRMED, fixed in `94151400` | `cards.tsx:146`, `kit-tile.module.css:20`, `heights.ts:22` | On a tablet four tiles shared a row too narrow for them, and a number such as 1,234,567 ran out of its tile |
| 8 | ○ | CONFIRMED, fixed in `2ad9b597` | `discovery.tsx:27` | In the PDF without boxes, one card could leave its empty frame at the end of a page and print its content on the next |
| 9 | ● | CONFIRMED, **merge gate for #813**, fixed in `39cc90a5` | `content-impact.tsx:204` | On a client's page the boxes went by email alone, so a client role with an Avenue Z email got unpublished text |
| 10 | ○ | CONFIRMED, open | `content-impact.tsx:124` | The AI synopsis card, switched off today, still has the old style |
| 11 | ● | CONFIRMED, open, not from this PR | `slope-chart.tsx:165` | The old look's momentum chart is still invisible on a phone |

---

## §4 Detail

**1. The momentum chart on a phone.** The legend keeps 224px and the chart takes what is left, which is nothing at 375px. In the new look the legend now goes under the chart on a narrow screen. No name or number changed.

**2. The scatter's grid.** The design asks for dashed grid lines. On this chart the caption explains that the dashed lines are the medians, and the words may not change, so the grid stays solid here. This is one small departure from the design.

**3. The table in the PDF.** A short table was kept whole on one page. With a box above it there was no longer room, so it moved to the next page and left its title behind. In the new look the table may now continue on the next page. It only splits between rows, and its header row repeats. The old look prints as before.

**4 to 6.** Small gaps the whole-branch review found, closed in the same PR.

**7. Tiles on a tablet.** The tiles went four in a row by the window's width, but the sidebar takes about 230px of it. In the new look the tiles, the momentum legend and the placeholders now go by the width of their own section. The number also got more room, for a reader whose browser can't load Google's fonts.

**8. The split card.** It is short, so in the new look it now prints whole.

**9. Who sees drafts. This had to be fixed before #813 merges.** Thomas reproduced it: on a client's page, a client role with an Avenue Z email received the unpublished Recommendations text. The page knew its audience but didn't tell the boxes, which went by the email. Since `39cc90a5` the page passes it once, in the props all seven boxes share, through the `viewer` option #801 added. Any audience other than `internal` counts as a client. How it was checked is in §2.

The Overview's boxes, this tab's old shared box, and the save and approve actions still go by email alone. They are a follow-up in §5.

**10. The AI synopsis.** It is behind `SHOW_AI_NARRATIVE`, which is off. Give the card the new style in the change that turns it on.

**11. The old look on a phone.** The old look must not change in this PR, so it was left alone. It goes away for a client from their start month on.

---

## §5 Follow-ups

- **Before a client gets the new look:** set a start month on staging only, then check the page, the boxes and the PDF with real data.
- **Its own PR:** the Overview's boxes, the save and approve actions, and the shared Insights box (this tab's old view, and most other reports) still decide by email alone (finding 9). Give them the page's audience or the session's role too.
- **With the flag:** restyle the AI synopsis card when `SHOW_AI_NARRATIVE` goes on (finding 10).
- **Decide together:** whether to fix the old look's momentum chart on a phone (finding 11), or let it retire.
- **Already raised, not touched here:** Momentum's citation share always compares the last 30 days, whatever range is picked. Fixing it changes numbers.
