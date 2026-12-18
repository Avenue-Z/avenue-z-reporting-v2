# AEO: organic users + key events tiles, and affected-URL export — design

Date: 2026-12-18. Asked for by Zaf and Julian (Q4 wrap party, 17 Dec) and Melena (weekly check-in, 9 Dec).
Paul asked for both in one PR into `dev`.

## Why

- **Zaf / Julian:** the team's monthly reports lead with GA4 numbers. Next to Content Impact's *Organic Traffic*
  tile they "also add user sessions" and a form-fill event; Julian: "key events for sure."
- **Melena:** "If I'm just using the dashboard, how would I export the affected URLs?" Good "for quick things",
  e.g. Danielle or content checking a list without opening Ahrefs or Screaming Frog. She also asked whether an
  issue's count (e.g. its broken-pages total) is confirmed across the tools; a per-source page list answers that.

## Part A — two new Content Impact tiles

- **Organic Users**: GA4 `activeUsers` (GA4's "Users") for `sessionDefaultChannelGroup = 'Organic Search'`.
- **Organic Key Events**: for the same sessions, the client's lead-event allowlist (`ga4Config.leadEvents`,
  summed `eventCount`) when `hasLeadEvents(ga4Config)`, otherwise GA4 `keyEvents`. Same rule the Overview's
  *AI search leads* tile uses, so the two can't disagree about what counts.
- Both show a delta vs the comparison period, gated exactly like the existing tiles (`shownDelta`).
- Users are not additive across rows, so this is its own query filtered to Organic Search, not a column added to the
  existing source × channel query.
- Six tiles: the grid goes from 4 columns to 3 (two rows of three), in both the new and old look.

Non-goals: site-wide totals (Zaf pointed at the organic tile); a new Overview KPI; changing existing tiles.

## Part B — export the affected URLs of one issue (Technical Performance)

- **Who:** staff only (same `isTechAuditStaff` check as Hide / Add note). Clients don't see the button.
- **Where:** an *Export URLs* button in each issue row's staff controls. It downloads a CSV for that row.
- **CSV columns:** `Source, Source issue, URL, Note`. One line per URL per source, so a sheet can pivot by URL to see
  which tools flag the same page. A source that can't give a list gets one line with an empty URL and a Note.
- **Ahrefs:** the snapshot's stored Ahrefs raw response (`tech_audit_source_runs.raw`, `{ projects, issues }`) carries
  each issue's `issue_id`. For each Ahrefs contributor of the row, take every raw issue whose `name` equals its base
  name (the indexable and `(not indexable)` rows), then call `GET /v3/site-audit/page-explorer` with
  `project_id`, `date = <snapshotDate>T23:59:59` (the same date the sweep used), `issue_id`, `select=url`,
  `limit=1000`, `offset` paging, capped at 10 pages (10,000 URLs; the CSV says when it was cut off). 50 API units a
  request. Reuses `ahrefsGet` (timeout, one retry, no key in errors).
- **Screaming Frog:** today the scheduled crawl saves only `issues_overview_report.csv`, so there is no page list.
  The reader looks in the snapshot's run folder (and its direct subfolders) for per-issue CSVs, as written by
  *Bulk Export > Issues > All*, matching a file to the issue by name (lower-case, non-alphanumerics collapsed to `_`)
  and reading its `Address` column. Not found → a Note telling staff to turn that export on. The file-name rule is
  unverified (Screaming Frog's docs refused our fetch), so it is tolerant and must be checked on the first crawl
  that saves those files.
- **Search Console (indexing and Core Web Vitals):** its API doesn't share page lists and the uploads hold totals only,
  so a Note: "Search Console doesn't share its page list. Export it from the Page indexing report."

Non-goals: export for clients; "export all issues" in one file; storing URL lists in the snapshot; GSC per-reason
uploads; Asana tickets.

## Constraints

- Repo is public: no client names, figures or URLs in code comments, tests, commits or the PR.
- No secret or raw response text in errors or logs; log `slug`, snapshot id and source on failure.
- CSV cells that start with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'` (formula injection).
- The issue key from the browser is checked against the snapshot's own merged issues before anything is fetched.
