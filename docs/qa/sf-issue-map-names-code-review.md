# Screaming Frog issue-map names (PR #634) — Code Review

Reviewed: **PR #634** (`fix(technical-audit): use Screaming Frog's export names in the issue map`). Branch
`fix/sf-issue-map-names` into `dev`, head `ac2713c3`. It closes finding 5 of the Technical Audit snapshot page
review (`docs/qa/technical-audit-snapshot-page-code-review.md`). That finding was left PLAUSIBLE until "the first
real Issues Overview export". The scope of this review is exactly the diff `9c5f2d2b..ac2713c3`. `9c5f2d2b` is the
merge-base on `dev`. Two commits, no merges:

- `2609dc39` fix(technical-audit): use Screaming Frog's export names in the issue map
  (`lib/technical-audit/issue-map-fallback.ts`, `issue-map.test.ts`)
- `ac2713c3` chore(gitleaks): suppress issue-id false positive in the corrected SF map row (`.gitleaksignore`)

3 files, +42 / −6, no unrelated code.

This document is the review record: the comprehension gate in `CLAUDE.md` §"Branch Flow & Promotion Pipeline",
Stage 1. **No code is changed here.**

---

## 1. How it works (comprehension summary)

**What the map does.** Each tool reports its own issue names. The tab merges the rows for the same problem into one
issue, using a map from `source:native name` to a canonical key. One example: Ahrefs `4XX page`, GSC
`Not found (404)` and Screaming Frog's 4xx row all become "Broken internal pages (4xx)". The map comes from the AEO
team's Sheet when `TECH_AUDIT_ISSUE_MAP_SHEET_ID` is set. Otherwise it is the built-in list in
`issue-map-fallback.ts`, which is what staging uses today. In the merged row, URLs = the max across tools and
severity = the highest. A name with no map entry becomes its own "needs mapping" row.

**How names match.** The SF parser takes `Issue Name` verbatim from `issues_overview*.csv` (`sf.ts:166`). The
lookup ignores case, dashes, quotes and whitespace only (`issues.ts:23`). It does not strip a `Tab: ` prefix.

**The bug.** Four of the six SF rows in the fallback used short names: `Internal Client Error (4xx)`,
`Internal Redirection (3xx)`, `Internal Server Error (5xx)` and `Redirect Chain`. Screaming Frog 24.3 writes them
as `Response Codes: Internal Client Error (4xx)` and so on, with `Response Codes: Internal Redirect Chain` for the
chain. This was checked against Renaissance's real export from 2026-12-03, in both the manual export and the
headless run from Avenue-Z/seo-crawler#3. None of the four matched. Each therefore showed as a separate "needs
mapping" row beside the Ahrefs/GSC row for the same problem. Renaissance's 5 broken internal URLs and 25 internal
redirects would each appear twice.

**The fix.** The four names now match the export exactly (`issue-map-fallback.ts:191-197`). A new row maps
`Response Codes: Internal Redirect Loop` to `redirect-loop`, the existing Ahrefs "Redirect loop" row. The headless
export lists it once Crawl Analysis is on. The two SF rows that were already correct (`Directives: Noindex`,
`Page Titles: Missing`) are unchanged.

| SF export name | Before | After |
|---|---|---|
| `Response Codes: Internal Client Error (4xx)` | own row, needs mapping | Broken internal pages (4xx) |
| `Response Codes: Internal Redirection (3xx)` | own row, needs mapping | Pages that redirect |
| `Response Codes: Internal Server Error (5xx)` | own row, needs mapping | Server errors (5xx), with GSC |
| `Response Codes: Internal Redirect Chain` | own row, needs mapping | Redirect chains |
| `Response Codes: Internal Redirect Loop` | own row, needs mapping | Redirect loop |

If a client asks why broken links appear once with three sources: *each tool's name for the problem is mapped to one
issue, and the URL count shown is the largest any single tool reported, never the sum.*

**Overrides.** A stored override keyed on an old unmapped `sf:Response Codes: …` row now resolves to the canonical
row through `resolveOverrideKey` (`issues.ts:116`). No Renaissance snapshot with SF data has been published yet, so
none exist.

## 2. Verification method

- **Real export:** names checked row by row against Renaissance's `issues_overview_report.csv` (Drive
  `2026-12-03_150000`) and the headless list from avenuezserver. The headless list has all 49 manual rows plus Internal
  Redirect Chain and Internal Redirect Loop.
- **Static:** each line anchor confirmed on `2609dc39`.
- **Executed:** the new tests (`issue-map.test.ts:78-105`) merge each SF/Ahrefs pair, and SF/GSC for 5xx, through
  `mergeIssues` with the fallback map. All five failed on `9c5f2d2b` (two rows each) and pass on `2609dc39`. The
  existing fallback test now asserts the prefixed name (`:22`, `:72`). 282 tests pass across `lib/technical-audit/`
  and the tab components. `tsc --noEmit` and eslint are clean.
- **Secret scan:** gitleaks' `generic-api-key` rule fired on the canonical key broken-internal-4xx at
  `issue-map-fallback.ts:191`. That is an issue-map key, not a credential, and it is the same false positive already
  suppressed for this file on #534. `ac2713c3` suppresses that exact fingerprint (commit, file, rule, line) and
  nothing broader, following the existing `.gitleaksignore` entries.

## 3. Findings

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ○ | CONFIRMED | `issue-map-fallback.ts:17` | Ahrefs `5XX page` maps to its own `5xx-page` row, not `server-errors-5xx` like GSC and SF, so 5xx can still show as two rows. Pre-existing, outside this diff. |
| 2 | ○ | CONFIRMED | `issues.test.ts:7`, `issue-list.test.tsx:130` | Other tests still use the short SF name, with their own maps. They test merge and render logic, not the fallback, so they still pass. |

Sev legend: **●** correctness, **○** cleanup/convention. No ● findings in the diff.

## 4. Detail

**#1 — Ahrefs 5xx key.** This comes from the seed (generated key) rather than a deliberate choice. Whether "5XX page"
and "Server errors (5xx)" are one issue is the AEO team's call in the Sheet. Suggested: decide when the Sheet is
created; don't change it here.

**#2 — Test fixtures.** Renaming them would be churn with no behavior change. Suggested: keep as is.

## 5. Follow-ups

- **Decide together (AEO team):** finding 1, and SF rows for issues Ahrefs also reports (titles, meta descriptions,
  canonicals). These belong in the issue-map Sheet. `scripts/tech-audit/build-issue-map.ts` reads SF names from real
  exports (`SF_EXPORTS_DIR`), so a seed built now will use the same prefixed names as this fix.

**Verdict:** no blockers. #634 can merge to `dev` once this record is approved.
