# Issue-map fallback: Renaissance crawl rows (PR #661) — Code Review

Reviewed: **PR #661** (`fix(technical-audit): add the Renaissance crawl's 47 unmapped issues to the fallback map`).
Branch `fix/tech-audit-issue-map-fallback-sf-rows` into `dev`, head `e6728db4`. The scope is exactly the diff
`80dbdcd4..e6728db4`, where `80dbdcd4` is the merge-base on `dev`. Two commits, no merges:

- `9a58f1b8` fix(technical-audit): add the Renaissance crawl's 47 unmapped issues to the fallback map
  (`lib/technical-audit/issue-map-fallback.ts`, `issue-map.test.ts`)
- `e6728db4` chore(gitleaks): suppress issue-map key false positives in the Renaissance fallback rows
  (`.gitleaksignore`)

3 files, +113 / −0, no unrelated code.

This document is the review record: the comprehension gate in `CLAUDE.md` §"Branch Flow & Promotion Pipeline",
Stage 1. **No code is changed here.**

---

## 1. How it works (comprehension summary)

**The map.** Ahrefs, Screaming Frog (SF) and GSC each name issues their own way. The tab turns each
`source:native name` into a canonical issue through the issue map, so one problem shows as one row. In a merged
row, URLs is the largest count any single tool reported (never the sum), and severity is the highest.

The map comes from the issue-map Sheet when `TECH_AUDIT_ISSUE_MAP_SHEET_ID` is set and the Sheet reads cleanly.
Otherwise it falls back to the built-in `ISSUE_MAP_FALLBACK`. A Sheet that loads replaces the whole built-in map.
A name with no entry becomes its own "Needs mapping" row.

**Why these rows.** On 2026-12-03 Renaissance's first full crawl ran with SF's Issues Overview export
(Avenue-Z/seo-crawler#3). It produced 46 SF issues and 1 Ahrefs issue that the map didn't know, so the staging tab
showed 93 rows with several "Needs mapping".

On 2026-12-04 the issue-map Sheet (`1_xMU8Rl…`) was created with the 190 fallback rows plus these 47, and
`TECH_AUDIT_ISSUE_MAP_SHEET_ID` was set on staging. The tab then showed 86 rows with no "Needs mapping".

This PR brings the built-in list level with the Sheet, so if the Sheet ever fails to load the tab still shows the
same 86 rows instead of 93 with raw SF names.

**What the 47 rows do** (`issue-map-fallback.ts:198-245`):

| Group | Rows | Effect |
|---|---|---|
| Merge into an existing Ahrefs key | 11 (`:199-209`) | Oversized images, missing alt text, title too long (×2: characters and pixels), title too short, meta description too long (×2), meta description missing, multiple H1, low word count, external 4xx. The SF and Ahrefs counts become one row. |
| New SF-only keys | 35 | Canonicals, pagination, duplicate titles, meta descriptions and H1/H2, heading length and order, image size attributes, alt-text length, readability, anchor text, external links, URL hygiene, security headers. Each one gets a plain-English name. |
| New Ahrefs key | 1 (`:245`) | "Outdated content". |

If a client asks why "Title too long" lists three sources: *SF flags long titles by characters and by pixel width,
and Ahrefs flags them too. All three are the same problem, so they show as one issue whose URL count is the
largest any one tool found.*

**Overrides.** A note or hide stored against an old "Needs mapping" key (`sf:<native>`) resolves to the new
canonical row through `resolveOverrideKey` (`issues.ts:116`). The Dec 3 Renaissance snapshot is an unpublished
draft, and its issue list hasn't been reviewed yet.

## 2. Verification method

- **Sheet parity:** a throwaway Vitest probe (not committed) parsed the Sheet's exported CSV with
  `parseIssueMapCsv`. It compared the result entry for entry with `ISSUE_MAP_FALLBACK`. Result: equal, 237 entries.
- **Executed:** the new tests are at `issue-map.test.ts:107-163`:
  - each of the 11 merges collapses to one mapped row;
  - both SF title checks plus Ahrefs give a single row;
  - all 35 SF-only names plus "Outdated content" map, each to its own row.

  On `80dbdcd4` these give 13 failures. On `9a58f1b8`, all 263 tests in `lib/technical-audit/` pass.
- **Real data:** names come from Renaissance's `issues_overview_report.csv` from 2026-12-03. On the staging tab
  the Sheet holds the same rows: 86 issues, no "Needs mapping", and the merges show the combined sources.
- **Secret scan:** gitleaks' `generic-api-key` rule fired on four issue-map keys (`duplicate-h1`,
  `h1-non-sequential`, `duplicate-h2`, `h2-non-sequential` at `issue-map-fallback.ts:216,218,221,223`). These are
  the same false positive already suppressed for this file on #534 and #634. `e6728db4` suppresses those exact
  fingerprints (commit, file, rule, line) and nothing broader.
- **Static:** each line anchor was confirmed on `9a58f1b8`. `tsc --noEmit` is clean, and eslint is clean on the
  changed files.

## 3. Findings

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ○ | CONFIRMED | `issue-map-fallback.ts:198` | The Sheet and the fallback are now two hand-kept copies with nothing checking that they stay equal. A row added to the Sheet only, as happened here, shows correctly while the Sheet is up and reverts to "Needs mapping" if it fails. |
| 2 | ○ | PLAUSIBLE | `issue-map-fallback.ts:211-212` | `Canonicals: Canonicalised` and `Pagination: Non-Indexable` are often intentional (variant or paginated URLs), so the list may read as more problems than there are. The mapping is right; whether to show them is an editorial call. |

Sev legend: **●** correctness, **○** cleanup/convention. No ● findings.

## 4. Detail

**#1 — Two copies.** The fallback exists so an outage doesn't change the page, which only holds while the copies
match. Suggested: when the next crawl turns up new names, add them to the Sheet and the fallback in the same change.
If it happens often, a small script that exports the Sheet and regenerates the fallback would remove the manual
step. Not needed for this PR.

**#2 — Informational SF checks.** Staff can already hide a row per snapshot. Suggested: leave the mapping as is, and
let the AEO team decide in the Sheet whether these belong in the client-facing list.

## 5. Follow-ups

- **Cleanup:** finding 1. Keep the Sheet and the fallback in step; consider a regenerate script.
- **Decide together (AEO team):** finding 2, and whether the AEO team gets edit access to the Sheet.
- **Rollout:** production needs `TECH_AUDIT_ISSUE_MAP_SHEET_ID` when the tab ships there. This PR makes production
  correct even without it.

**Verdict:** no blockers. #661 can merge to `dev` once this record is approved.
