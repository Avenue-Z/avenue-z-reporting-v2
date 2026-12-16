# Code Review Record — `feat/aeo-crawler-section-switch` (PR #828)

**Feature under review:** PR #828, `feat(aeo): Staff can hide the AI crawler section from a client`

**Diff range reviewed:** `bf87a1d3..ef723c51` on `feat/aeo-crawler-section-switch`, cut from `dev` at `bf87a1d3`. No unrelated code.

**Asked for by:** Melena. Paul decided that analysts may use the switch too.

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files (under `components/report-sections/peec-ai/` unless said) |
|---|---|
| The decision to leave the section out | `content-impact.tsx` |
| The request that is skipped | `content-impact-sections/requests.ts` |
| The section, its mark and its switch | `content-impact-sections/{crawlers.tsx,crawlers-head.ts,cards.tsx}`, `client-visible-switch.tsx` |
| The setting and who may change it | `lib/report-sections/{mutations,types}.ts`, `app/actions/report-sections.ts` |
| Tests | `client-visible-switch.test.tsx`, and edits to the existing ones |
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
- **No number changed.** The chart's sources are as before: AI crawler visits from Profound, human visits from GA4 sessions without visits referred by AI tools.

## §2 Verification method

- **Tests first.** 28 new tests failed before the code was written.
- **Whole repository** at `5336345a`: types, changed-file ESLint, `check:rsc`, 11,572 tests in 774 files, and the production build. `ef723c51` changes a comment and `MAINTAINING.md` only; types and the related tests were rerun on it.
- **Broken on purpose.** Still fetched, still drawn, hidden from staff too, switch shown to a client, no role check: each one fails a test. The independent review broke it 16 ways, and a test failed each time.
- **Chrome, made-up data.** Staff and client, hidden and shown, both looks, at 1280, 768 and 375 wide, and the PDF's page layout. A click while signed out was refused and the switch said so.
- **Before and after.** The independent review rendered the client's tab 18 ways at the parent commit and at `5336345a`: no differing line.
- **Roles.** It also ran the actions as a client admin against an in-memory Postgres. The hiding survived every one that started from current settings.
- **Not checked:** the switch against a real database, a real client login, and a PDF from the real export. Check these on staging.

## §3 Findings

Severity: **●** correctness, **○** cleanup or convention. Status: CONFIRMED (proven in the repository) or PLAUSIBLE (read, not proven).

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED | `app/actions/report-sections.ts:38` | Two settings saves at nearly the same time: the one that started from older settings wins, and can bring a hidden section back |
| 2 | ○ | CONFIRMED | `components/report-sections/peec-ai/bot-vs-human-scatter.tsx:158` | The chart's own labels are in the portal's JavaScript files, even when the section is hidden |
| 3 | ○ | PLAUSIBLE | `next.config.ts:19` | A client with the portal already open can see a visited page for up to 3 more minutes after the section is hidden |

Nothing blocks the PR.

## §4 Detail

**1. A save that started from older settings can undo the hiding.** Every in-app save writes the whole `report_section_config` from a copy cached for about 5 minutes. Using the switch clears that cache, so this needs a client admin's save and the switch within moments of each other. Setting `clientHidden` by hand in SQL does not clear the cache, so there the window is up to 5 minutes. Proven in an in-memory Postgres with an older cached copy. It was there before this PR and affects the other settings too (#777). Staff would see the switch back on.
*Fix:* #777, where each save writes only its own part. Until then, use the switch, not SQL.

**2. The chart's labels are in shared files.** "AI crawler visits (log scale)" and similar labels are in the chart's client component, which the portal's reports page lists. They are never on the page, and they are fixed wording with no client data. The section's title and description are kept out: the production build has neither in its browser files, and `gaps-head.test.ts` checks it.
*Fix:* none proposed. Loading the chart on demand would keep the labels out of a normal visit, but adds a loading step the PDF must wait for.

**3. An open browser can show an older page.** `staleTimes` lets the browser reuse a page it has already visited. This applies to every setting. A reload shows the current page.
*Fix:* none proposed.

## §5 Follow-ups

- **Correctness:** #777 (finding 1). The highest value, because it also covers the other settings.
- **On staging, before production:** use the switch on one client, check the page with a client login, and export the PDF.
- **Decide together:** none.
- **Cleanup:** none.
