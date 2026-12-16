# Code Review Record — `feat/aeo-start-month` (PR #776)

**Feature under review:** PR #776, `feat(aeo): a per-client start month picks the old or new Overview`

**Diff range reviewed:** `0c781476..72f91740`, ten commits on `feat/aeo-start-month`, cut from `dev`. No unrelated code. Thomas reviewed `3dccb400` and requested changes; the tenth commit, `72f91740`, is the answer to that review.

**Plan and design:** `docs/superpowers/plans/2026-12-10-aeo-organic-look.md` (PR 1 = Tasks 1–5) and `docs/superpowers/specs/2026-12-10-aeo-organic-look-design.md` (sections 5 and 6.2), both in #772.

**Reviewers:** Paul and Thomas, on GitHub.

**This document changes no code.**

| Area | Files |
|---|---|
| The rule | `lib/report-sections/aeo-design-from.ts` (new) |
| Overview layout | `components/report-sections/peec-ai/v2/layout.ts`, `template.ts`, `index.tsx`, `lib/report-sections/registries.ts` |
| Pages that pass the range | `app/dashboard/[clientSlug]/reports/page.tsx`, `app/portal/[clientSlug]/reports/page.tsx`, `app/portal/[clientSlug]/reports/[reportSlug]/page.tsx` |
| Protecting the setting | `app/actions/report-sections.ts` (`persist`, `saveReportSectionConfig`), `lib/report-sections/mutations.ts`, `types.ts` |
| Old views and newer commentary | `components/report-sections/commentary/{index,commentary-panel,commentary-editor}.tsx`, `shared/shared-parts-header.tsx`, `shared/parts/registry.tsx`, `peec-ai/content-impact.tsx` |
| The script and docs | `scripts/set-aeo-design-from.ts` (new), `components/report-sections/peec-ai/MAINTAINING.md`, `docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md` |

---

## §1 How it works

**The question it answers:** for a given client and date range, does the AEO Overview (and Content Impact) draw today's page, or the new one?

- **The setting.** Each client can have a start month, `designFrom` (`YYYY-MM`), at `report_section_config['peec-ai'].designFrom`. Nobody has one yet.
- **The rule** (`aeoNewView`, `aeo-design-from.ts:53`). Take the selected range and resolve it exactly as the data fetchers do (`resolveDateRange`, which `parseDateRange` delegates to). Take the month of its **last day** (`aeoPageMonth`, `:35`).
  - **Before the start month:** old view.
  - **In or after it:** new view.
  - **Anything else:** old view. That covers no start month, an invalid one (`2026-13`, `null`, a number, an object), a broken client row, and a range that isn't two real dates in order (`custom:2026-12-01` with no end, `2026-12-00`, 30 February, Dec 10 to Dec 1).
  - An invalid start month is logged once per render with the slug and at most 32 characters of the value, written as JSON (`:63-68`, deduplicated in `v2/layout.ts:12`).
- **Examples with a December 2026 start:** "October" and "Nov 1 to 30" give the old view. "Last 30 days" opened on 10 December gives the new view, and so does a range from October into December.
- **One decision, everywhere** (`resolveAeoOverviewLayout`, `v2/layout.ts:24`). Both report pages (which also pick the Compare to options from it), `PeecAIReport`, the PDF export and the portal direct-link page all pass the same range. The header, page and PDF therefore can't disagree. The direct-link page used to pass no range, so it ignored its own date picker. It is the only change a client without a start month could see, and nothing in the app links to it.
- **The two layouts:**
  - **New view:** the template is a constant in code (`AEO_OVERVIEW_V2_TEMPLATE`, `template.ts:30`). Per-client changes live under their own key, `peec-ai:v2`.
  - **Old view:** exactly today's lookup. A client with v2 pinned into `peec-ai` the old way, as on staging today, still gets v2 with no start month.
  - **KPI choice:** it stays in `['peec-ai'].kpis` for both views.
- **Who can write the start month:** only `scripts/set-aeo-design-from.ts`.
  - **Client admin saves refused:** `saveReportSectionConfig`, which a client admin can call, refuses any payload that holds it (`app/actions/report-sections.ts:100`).
  - **The database copy wins on every write:** every config write goes through `persist()` (`:38`), where the stored value wins in the same UPDATE (`:44-48`). A save built from the 5-minute cached client row can neither drop it nor put back one that was removed.
  - **`peec-ai:v2` saves:** they are checked against the code template (`:104`), so a client admin can't add a part the layout already has.
- **Old views never show newer commentary.**
  - **The read:** on an old view, entries whose period ends in the start month or later are dropped right after the read (`commentary/index.tsx:52`). That is before the default entry is picked, before client redaction and before history, so their text never reaches the browser.
  - **The editor:** on an old view it refuses an end date in the start month, with "Commentary from December 2026 on is written on the new page. Pick an end date before December 1." (`commentary-editor.tsx:100`).
  - **Where it applies:** the Overview (`peec-ai/index.tsx:338-342`) and Content Impact (`content-impact.tsx:250, 1003`) pass this only on an old view.
- **The script** (`set-aeo-design-from.ts <slug> <YYYY-MM> [--apply]`):
  - Without `--apply` it prints the change and writes nothing.
  - **Refusals:** it refuses a month that isn't `YYYY-MM`, a client that already has a start month, a non-object config, and a month that would redraw approved Overview or Content Impact commentary (an approved entry ending in or after it).
  - **The write:** it re-checks on a fresh read, then writes the one jsonb path. The UPDATE's own WHERE re-checks that no start month exists and that no approved entry would be hidden, so a start month or an approval committed after the fresh read blocks the write. The script then says which one did and exits 1.
  - **Output:** it prints the database host and `current_database()`, never the connection string. Neither names a Neon branch by itself, so the operator checks which `.env` they loaded.

**What people will see:** nothing, until a start month is set for a client. The new view in this PR is the same v2 layout staging already shows. Its styling and per-section boxes come in PRs 2 and 3.

---

## §2 Verification method

- **Each task reviewed on its own:** spec compliance, then code quality. Then the whole branch was reviewed on the most capable model. One fix wave followed, with one scoped re-review, which was clean. Thomas then reviewed `3dccb400` and found three more (findings 12 to 14).
- **Tests fail without the fix.** Every task's tests were written first and seen to fail.
  - **The `persist` fix:** 7 tests failed before it.
  - **The garbled-range fix:** 4 tests failed before it.
  - **Findings 12 to 14:** each was reproduced on `3dccb400` before it was fixed. 15 tests failed first, and the four tab tests for invalid ranges fail with the old rule put back.
  - **Task 3's `peec-ai:v2` duplicate-part check:** it failed before its fix.
  - **The old-view tab tests:** they failed with only the tabs' wiring reverted.
- **The database write (`persist`):** run against a real Postgres engine (PGlite, in memory) in `app/actions/report-sections.persist.test.ts`. That covers stored-but-not-cached (kept), cached-but-not-stored (not restored, through two writers), neither (the config is written exactly as sent, with no `peec-ai` invented), and 19 stored/sent type combinations probed by hand (object, array, string, null). The reviewer's first SQL sketch failed two of them; the committed version handles all.
- **The script's write:** the real script is run against PGlite in `lib/report-sections/set-aeo-design-from.script.test.ts` (there because Vitest skips `scripts/`). An approval, or a start month, committed after the fresh read and before the UPDATE blocks the write. Drafts, earlier months, other tabs and other clients don't.
- **Leaks:** the tests serialise the props sent to the browser and assert that newer commentary text is in neither the entries nor the history, for a client and for an approver.
- **Unchanged output:** with no start month, every commentary component gets exactly today's props (asserted). No `.snap` file changed. There is no migration.
- **Live, read-only:** the script was dry-run once on the dev database for one client. It printed the change and wrote nothing. `--apply` has never been run.
- **Suites at `72f91740`:**
  - The full run passed: 719 files, 10,346 tests.
  - `tsc` is clean. `check:rsc` passes, run from a checkout outside `.claude/worktrees`.
  - Changed-file ESLint reports six `prefer-const` errors, all in `content-impact.tsx` (`:443-448`), which are also on the merge base. No other file this branch touches has an error. An earlier version of this record said the touched files were clean. That was wrong: the check used an output format this ESLint version doesn't have, so it printed nothing.
- **Thomas's own run at `3dccb400`:** 1,317 targeted tests, TypeScript, the RSC check and a secret scan passed. #776, #778 and #772 combined on `dev` passed all 10,417 tests, TypeScript, the RSC check and the production build.
- **Security hook:** the automatic security check flagged the slug in the log line as unescaped. Declined: the slug is the client's id from our own table, it appears in every report URL, and Organic Social's matching log line prints it the same way. The value itself is escaped and cut to 32 characters.

---

## §3 Findings

**Sev:** **●** correctness · **○** cleanup/convention.
**Status:** CONFIRMED (proven in-tree) · PLAUSIBLE (code confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ● | CONFIRMED, fixed on the branch | `app/actions/report-sections.ts:38` | A config save within about 5 minutes of the script's `--apply` wrote the cached row back and silently removed `designFrom`. A removed one could also come back. |
| 2 | ● | CONFIRMED, fixed on the branch | `app/actions/report-sections.ts:104` | Once `peec-ai:v2` had a registry, its saves were checked against an empty template, so a client admin could save a part the layout already has. |
| 3 | ● | CONFIRMED, fixed on the branch | `lib/report-sections/aeo-design-from.ts:35` | A garbled `custom:` range threw at page level, taking down the whole report page for a client with a start month, or picked the new view. |
| 4 | ○ | CONFIRMED, fixed on the branch | `components/report-sections/peec-ai/MAINTAINING.md` | The first rewrite deleted still-true KPI rules and the staging SQL warnings. Both are restored. |
| 5 | ● | CONFIRMED, existing | `app/actions/report-sections.ts:38` | Any **other** key edited in SQL within the cache window (for example a staging override) is still lost on the next in-app save. Filed as #777. |
| 6 | ○ | CONFIRMED | `components/report-sections/commentary/commentary-editor.tsx:100` | The old-view refusal is in the editor only. A crafted request could still save a start-month entry, but it never shows on the old view, because the read filter is the guarantee. |
| 7 | ○ | CONFIRMED | `components/report-sections/peec-ai/index.tsx:99` | `ProviderSection` re-derives v2 itself. A `peec-ai:v2` override hiding every v2 part would give v2 compare options over v1 markup. No UI writes that key. |
| 8 | ○ | CONFIRMED | `components/report-sections/peec-ai/content-impact.tsx:250` | Content Impact treats an invalid start month as none but doesn't log it. The Overview does. |
| 9 | ○ | CONFIRMED | `components/report-sections/commentary/index.tsx:86` | The start month reaches client viewers' browsers as a prop. Harmless. |
| 10 | ○ | CONFIRMED | `components/report-sections/peec-ai/guard.test.ts` | The published-parts guard checks `PEEC_TEMPLATE` only, not `AEO_OVERVIEW_V2_TEMPLATE`. |
| 11 | ○ | CONFIRMED | `scripts/set-aeo-design-from.ts:18` | The view keys and `isPlainObject` are repeated in the script. The non-object `peec-ai` refusal sits outside the tested guard function. |
| 12 | ● | CONFIRMED by Thomas, fixed in `72f91740` | `lib/report-sections/aeo-design-from.ts:35` | **Rollout gate.** An impossible last day (`2026-12-00`, `2026-13-01`) or a reversed range (Dec 10 to Dec 1) picked the new view, which also drops the old view's commentary filter. |
| 13 | ● | CONFIRMED by Thomas, fixed in `72f91740` | `components/report-sections/peec-ai/v2/layout.ts:29` | **Rollout gate.** Logging a stored start month such as `{"toString":null}` threw while the layout was resolved, which both report pages do outside the section's error card. |
| 14 | ● | CONFIRMED by Thomas, fixed in `72f91740` | `scripts/set-aeo-design-from.ts:103` | **Rollout gate.** Commentary approved after the script's fresh read and before its UPDATE didn't stop the write, so the old view would hide an approved entry. |

---

## §4 Detail

**1. Cached write-back dropped the start month.**
- *Mechanism:* `pinVersion`, `freezeSection`, `unfreezeSection`, `saveReportSectionConfig` and `setClientVisible` rebuild the whole config from `getClientBySlug` (cached 300 s) and `persist` writes it. The script writes by SQL and can't clear that cache. The operator would read "the page can take up to five minutes" and wait for a change that was already undone. Re-running could then be refused, if commentary for that month had been approved meanwhile.
- *Fix (done):* the UPDATE reads the stored `#> '{peec-ai,designFrom}'`. When it is set, it is kept on the written `peec-ai`. When it is unset, any cached value is removed. The type checks make an array, string or null `peec-ai` safe. `mergePreservingSharedParts` still carries `prev.designFrom`, which is now redundant but harmless.

**2. `peec-ai:v2` saves checked against nothing.**
- *Mechanism:* the template lookup is by section key, and the v2 template exists only in code, so the duplicate-part check compared against an empty list.
- *Fix (done):* use `AEO_OVERVIEW_V2_TEMPLATE` for that key. `freezeSection` and `promoteToTemplate` still refuse `peec-ai:v2` with "no template", which blocks rather than weakens, and has no caller today.

**3. A garbled range.**
- *Mechanism:* `resolveDateRange` throws on `custom:` with no comma, and the rule now runs at page level, outside the section's error boundary. An end like `garbage` compared as a month string greater than any real month.
- *Fix (done):* an end that doesn't resolve to `YYYY-MM-DD`, or a throw, means the old view. That checked the shape only; finding 12 is what it missed.

**5. Other keys lost to the cache (existing).**
- *Mechanism:* the same as 1, for every key but `designFrom`.
- *Fix:* read the row uncached before writing, or make each writer a jsonb merge of only its own path (as `setAeoKpis` is). Tracked in #777.

**6. Refusal in the editor only.**
- *Mechanism:* `saveCommentary` has no view context.
- *Fix:* none needed for correctness. If ever wanted, pass the view's start month to the action and refuse there too.

**7–11.** Small cleanups. Each fix is in the finding's own text. None changes what anyone sees today.

**12. Impossible and reversed ranges.**
- *Mechanism:* `resolveDateRange` passes custom dates through as typed, and the rule checked only the shape of the last day. `'2026-12-00'` and `'2026-13-01'` compare as on or after `2026-12`.
- *Fix (done):* both days must exist on the calendar and be in order; anything else is the old view. A reversed range and 30 February are tested on both tabs, where the Insights box still gets the start month to filter by. A date JavaScript can't parse at all, like `2026-12-00`, never reaches that box: working out the comparison dates throws, as it did before this PR, and the section's error card shows.

**13. A stored value that can't be turned into text.**
- *Mechanism:* `String()` calls the object's own `toString`, which stored JSON can set to null.
- *Fix (done):* the value is written as JSON, in one helper used by the log line and by the once-per-render check. Tested at the layout, which falls back to the old view and logs one line.

**14. An approval during the cutover.**
- *Mechanism:* the approval check ran on the fresh read only. The UPDATE re-checked the start month, not the commentary.
- *Fix (done):* the UPDATE's WHERE has the same approved, undeleted test, for this client, both tabs and the start month or later.
- *What is left:* an approval that commits while that one statement is running, or just after it, is not stopped. The result is the same as approving the entry after the cutover: it doesn't show on the old view. Closing it would need a lock shared with the approve action, so run the script when nobody is approving that client's commentary.

---

## §5 Follow-ups

- **Blocks the rollout:** findings 12, 13 and 14. All three are fixed in `72f91740`. The gate stays closed until Thomas confirms them there; nothing merges to `dev`, and no start month is set anywhere, before that.
- **Correctness:** #777 (finding 5). It is highest-value, because the staging step below is a hand SQL edit inside exactly that window.
- **Before the first `--apply` anywhere:** confirm which database the loaded `.env` points to. The script prints the host and database name, but neither names a Neon branch.
- **Staging (needs Paul's yes, a database write):** save Renaissance's and Avenue Z's current `peec-ai` overrides to a private note, restore each one's production `versions`, `order`, `hidden` and `extraParts` while keeping `kpis` and `sharedParts`, then set their start month with the script. Check one old and one new range for each, wait out the cache window first (see #777), and tell Tina that QA now covers two views.
- **Before promoting to `main` (spec 5.6):** list the production clients who can see Content Impact or Technical Audit, and agree each one with its account lead.
- **Cleanup, together in a later PR:** findings 7 (best done when PR 2 or 3 touches `ProviderSection`), 8, 9, 10 and 11.
- **Same pattern, existing:** Organic Social's start-month log line (`lib/organic-social/design-from.ts:34`) also uses `String()`, so finding 13 applies to it. Not changed here.
