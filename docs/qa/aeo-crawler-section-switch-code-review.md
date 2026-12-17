# Code Review Record — `feat/aeo-crawler-section-switch` (PR #828)

**Feature under review:** PR #828, `feat(aeo): Staff can hide the AI crawler section from a client`

**Diff range reviewed:** `bf87a1d3..ef723c51` on `feat/aeo-crawler-section-switch`, cut from `dev` at `bf87a1d3`. No unrelated code.

**Round 2 (2026-12-17):** the same code merged with `dev` at `58e4fcfa` (`7c948cff`), then the fixes, `7c948cff..116f41d7`: findings 1 and 4 to 7. Line numbers below are those of `116f41d7`.

**Asked for by:** Melena. Paul decided that analysts may use the switch too.

**Reviewers:** Paul asked for round 2 and for the merge to `dev` and `staging`. Thomas has not reviewed #828 or this record.

**This document changes no code.**

| Area | Files (under `components/report-sections/peec-ai/` unless said) |
|---|---|
| The decision to leave the section out | `content-impact.tsx` |
| The request that is skipped | `content-impact-sections/requests.ts` |
| The section, its mark and its switch | `content-impact-sections/{crawlers.tsx,crawlers-head.ts,heads.ts,cards.tsx}`, `client-visible-switch.tsx`, `prompt-gaps.tsx`, `v2/switch-pill.tsx` |
| The setting and who may change it | `lib/report-sections/{mutations,types}.ts`, `app/actions/report-sections.ts` |
| Tests | `client-visible-switch.test.tsx`, `app/actions/report-sections.persist.test.ts`, and edits to the existing ones |
| Docs | `MAINTAINING.md` |

---

## §1 How it works

**The question it answers:** a client has no AI crawler data, so "AI crawler visits vs. human visits, by page" is empty. How do we keep it off their page?

- **The switch.** On the dashboard, the section has a "Visible to client" switch, one setting per client. It works in the old look and the new one.
- **Hidden, a client gets none of it:** no section, heading, loading placeholder or Analysis box, on the page or in the PDF. The PDF is always the client's version, whoever exports it.
- **Nothing is fetched for a hidden section on a client's page.** On the dashboard it is still fetched, because staff still see it, marked "Hidden from client".
- **Shown is the default.** No setting means shown, so no client's page changes until somebody uses the switch. Prompt gaps is the opposite: hidden until an admin opens it.
- **The Analysis text is kept.** It comes back when the section is shown again.
- **Who may use it:** `INTERNAL_ADMIN` and `INTERNAL_ANALYST`. The server action checks the role; the page only decides who sees the switch. Prompt gaps stays admin only.
- **Where it is stored:** `clientHidden: ['crawlers']` under `peec-ai:content-impact` in `clients.report_section_config`. No migration.
- **No other save can undo it.** The database is authoritative for `clientHidden`, as for the start month: only the switch writes it, and every other save keeps the stored value.
- **What it can't hide:** words staff wrote elsewhere. If Insights or Recommendations mention crawlers, a client still reads them.
- **No number changed.** The chart's sources are as before: AI crawler visits from Profound, human visits from GA4 sessions without visits referred by AI tools.

## §2 Verification method

- **Tests first.** 28 new tests failed before the code was written.
- **Whole repository** at `5336345a`: types, changed-file ESLint, `check:rsc`, 11,572 tests in 774 files, and the production build. `ef723c51` changes a comment and `MAINTAINING.md` only; types and the related tests were rerun on it.
- **Broken on purpose.** Still fetched, still drawn, hidden from staff too, switch shown to a client, no role check: each one fails a test. The independent review broke it 16 ways, and a test failed each time.
- **Chrome, made-up data.** Staff and client, hidden and shown, both looks, at 1280, 768 and 375 wide, and the PDF's page layout. A click while signed out was refused and the switch said so.
- **Before and after.** The independent review rendered the client's tab 18 ways at the parent commit and at `5336345a`: no differing line.
- **Roles.** It also ran the actions as a client admin against an in-memory Postgres. The hiding survived every one that started from current settings.
- **Round 2, a fresh independent review** of the code merged with `dev`. It found no way for a client to get the section from a newly loaded page or PDF. It compared 16 client renders with `dev`'s: identical. It broke the code 20 ways and 4 went unnoticed (finding 5).
- **Round 2, the fixes.** Tests first: 12 failed before them. Run against an in-memory Postgres. A second look compared the new save with the old one over 5,760 combinations of stored and cached settings: nothing outside the Content Impact section differed, and `clientHidden` always matched the stored value.
- **Round 2, whole repository** at `22ec54b1`: types, ESLint, `check:rsc`, 11,823 tests in 780 files and the production build pass. `116f41d7` adds tests only.
- **Not checked:** the switch against a real database, a real client login, and a PDF from the real export. Check these on staging.

## §3 Findings

Severity: **●** correctness, **○** cleanup or convention. Status: CONFIRMED (proven in the repository) or PLAUSIBLE (read, not proven).

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED, fixed | `app/actions/report-sections.ts:53` | A settings save that started from older settings could bring a hidden section back |
| 2 | ○ | CONFIRMED | `components/report-sections/peec-ai/bot-vs-human-scatter.tsx:158` | The chart's own labels are in the portal's JavaScript files, even when the section is hidden |
| 3 | ○ | PLAUSIBLE | `next.config.ts:19` | A client with the portal already open can see a visited page for up to 3 more minutes after the section is hidden |
| 4 | ● | CONFIRMED, fixed | `components/report-sections/peec-ai/client-visible-switch.tsx:42` | A save that threw replaced the whole section with an error |
| 5 | ○ | CONFIRMED, fixed | `components/report-sections/peec-ai/client-visible-switch.test.tsx` | Four behaviours had no test |
| 6 | ○ | CONFIRMED, fixed | `components/report-sections/peec-ai/client-visible-switch.tsx:33` | Two switches on the tab had the same accessible name |
| 7 | ○ | CONFIRMED, fixed | `components/report-sections/peec-ai/content-impact-sections/requests.ts` | A comment said only admins get the switch |
| 8 | ○ | CONFIRMED | `components/report-sections/peec-ai/content-impact.tsx:224` | In the new look, the Analysis box under a hidden section is not marked for staff |

Nothing blocks the PR.

## §4 Detail

**1. A save that started from older settings could undo the hiding.** Every in-app save wrote the whole `report_section_config` from a copy cached for about 5 minutes. A client admin's save did it, and so did an admin's Prompt gaps switch on the same tab. Using the switch clears that cache, so two saves had to overlap; after a hand edit in SQL the window was up to 5 minutes. The mechanism was there before this PR (#777).
*Fix (done):* `persist` keeps the stored `clientHidden` in the same UPDATE, as it does for the start month. `setClientHidden` writes only its own list, from the row as it is now. The other settings are still #777.

**2. The chart's labels are in shared files.** "AI crawler visits (log scale)" and similar labels are in the chart's client component, which the portal's reports page lists. They are never on the page, and they are fixed wording with no client data. The section's title and description are kept out: the production build has neither in its browser files, and `gaps-head.test.ts` checks it.
*Fix:* none proposed. Loading the chart on demand would keep the labels out of a normal visit, but adds a loading step the PDF must wait for.

**3. An open browser can show an older page.** `staleTimes` lets the browser reuse a page it has already visited. This applies to every setting. A reload shows the current page.
*Fix:* none proposed.

**4. A failed save replaced the section.** A database or network error rejected inside the transition and reached the error boundary, so staff lost the chart and the switch and couldn't tell whether the section was hidden.
*Fix (done):* the switch stays and says "Save failed", as the Edit KPIs panel does. Prompt gaps gets this too.

**5. Four behaviours had no test.** Clearing the cache after a save (without it, hiding could take 5 minutes to reach the client), the switch shown to analysts, and a second click dropped while a save runs, in each look.
*Fix (done):* tests for all four, and for a stored setting of the wrong type. Each fails when its code is broken.

**6. Two switches, one name.** An admin's page has this switch and the Prompt gaps one, both "Visible to client" to a screen reader.
*Fix (done):* each name ends with its section's title. The words on screen are the same.

**7. An out-of-date comment.** *Fix (done):* it names the Prompt gaps switch.

**8. The Analysis box has no mark.** Staff can approve text there that the client won't see yet. The card directly above it says "Hidden from client", and the text is kept on purpose.
*Fix:* none proposed.

---

## §5 Follow-ups

- **Correctness:** #777, for the settings other than this one and the start month.
- **Before production:** Thomas's review of #828, which goes to `staging` without it.
- **On staging, before production:** use the switch on one client, check the page with a client login, and export the PDF.
- **Decide together:** none.
- **Cleanup:** none.
