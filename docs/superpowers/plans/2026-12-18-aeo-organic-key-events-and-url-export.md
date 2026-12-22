# AEO organic tiles + affected-URL export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Organic Users and Organic Key Events tiles to Content Impact, and a staff-only "Export URLs" CSV per issue on Technical Performance.

**Architecture:** Part A adds one GA4 query pair (current + prior, Organic Search only) to `startContentImpact` and two tiles. Part B adds an on-demand server action that, for one merged issue row, reads Ahrefs page lists live (issue ids from the snapshot's stored raw response), looks for Screaming Frog per-issue CSVs in the snapshot's Drive run folder, and notes that Search Console can't list pages.

**Tech Stack:** Next.js 16 App Router (RSC + server actions), TypeScript strict, Vitest, Drizzle/Neon, GA4 Data API via `ga4Query`, Ahrefs API v3, Google Drive API.

**Spec:** `docs/superpowers/specs/2026-12-18-aeo-organic-key-events-and-url-export-design.md`

## Global Constraints

- Public repo: no client names, real figures or real URLs in code, comments, tests, fixtures or commits. Use `example.com` and invented numbers.
- No `any`. No secrets or raw API response text in thrown errors or logs; on failure log `[tech-audit] <slug> <what> failed` / `[content-impact] ...` like neighbours do.
- Tile labels exactly: `Organic Users`, `Organic Key Events`. Hints exactly: `GA4 users from Organic Search sessions`; key events: `GA4 key events from Organic Search sessions` when no allowlist, `Lead events (<names joined by ", ">) from Organic Search sessions` when the client has an allowlist — use the allowlist's `leadEvents[].label` if that field exists in `Ga4LeadEvent`, else its source event names.
- Organic = `sessionDefaultChannelGroup === 'Organic Search'` (same as `isOrganicRow`).
- Deltas only when a comparison period is on (`shownDelta`), and null when prior is null or 0.
- CSV header exactly `Source,Source issue,URL,Note`. Source labels exactly `Ahrefs`, `Screaming Frog`, `Search Console`. Escape: quote every cell, double inner quotes, and prefix `'` to a cell starting with `=`, `+`, `-`, `@`, `\t` or `\r`.
- Ahrefs paging: `limit=1000`, at most 10 requests per Ahrefs issue id; if the 10th page is full, add one line with empty URL and Note `Stopped at 10,000 URLs`.
- Search Console note exactly: `Search Console doesn't share its page list. Export it from the Search Console report.`
- Screaming Frog not-found note exactly: `No page list saved for this crawl. Turn on Bulk Export > Issues > All in the scheduled crawl's export settings.`
- Run `npm run check:rsc`, `npx tsc --noEmit`, and the touched Vitest files before each commit. New lib tests must be covered by the Vitest `include` allowlist (check `vitest.config.*`; add the path if needed).

## Review Focus

1. A client (or analyst without an @avenuez.com email) calling the export action directly → `FORBIDDEN`, nothing fetched.
2. An issue key not in that snapshot (or another client's snapshot id) → error, nothing fetched (reuse `findRow`).
3. A snapshot with no Ahrefs run, a failed run, or raw that lacks `issue_id` → an Ahrefs Note line, not a thrown error; the other sources still export.
4. Ahrefs 429/5xx/timeout mid-paging → that issue gets a Note `Ahrefs request failed`, URLs already fetched for other ids are kept.
5. A GA4 failure for the new query → both new tiles show the existing "None"/unavailable state; the other four tiles are unaffected.

---

### Task 1: Organic Users and Organic Key Events tiles

**Files:**
- Modify: `components/report-sections/peec-ai/content-impact-sections/requests.ts` (add `organicEngagement`, `organicEngagementPrior`, `organicLeads`, `organicLeadsPrior` to `ContentImpactRequests` and `startContentImpact`)
- Modify: `components/report-sections/peec-ai/content-impact-sections/derive.ts` (add `organicEngagement`)
- Modify: `components/report-sections/peec-ai/content-impact-sections/kpis.tsx` (words + `OrganicUsersTile`, `OrganicKeyEventsTile`)
- Modify: `components/report-sections/peec-ai/content-impact.tsx` (render the tiles; grid `@2xl:grid-cols-3` / `sm:grid-cols-3`)
- Test: `components/report-sections/peec-ai/content-impact-sections/derive.test.ts` (extend or create), plus any existing content-impact render/golden test that counts tiles.

**Interfaces:**
- Produces: `organicEngagement(main: GA4Row[] | null, prior: GA4Row[] | null, leads: { main: GA4Row[] | null; prior: GA4Row[] | null } | null): { users: number | null; usersDelta: number | null; keyEvents: number | null; keyEventsDelta: number | null }`
- The GA4 query: `metrics: ['activeUsers', 'keyEvents']`, `dimensions: ['sessionDefaultChannelGroup']`, `dimensionFilter` exact `Organic Search`. When `hasLeadEvents(ga4Config)`: a second query `metrics: ['eventCount']`, `dimensions: ['sessionDefaultChannelGroup', 'eventName']`, filter AND of organic + `leadEventFilter(config)`; key events then come from summing it (reuse the summing helper in `lib/ga4/lead-events.ts`). Find how `startContentImpact` can get the client's `ga4Config` (it may need `getClientBySlug`; follow how `app/actions/aeo-kpis.ts` / the Overview gets it).

- [ ] Step 1: failing tests for `organicEngagement`: users from the Organic Search row only; keyEvents from `keyEvents` when `leads` is null; from summed `eventCount` when `leads` given; delta null when prior null or 0; malformed number → null.
- [ ] Step 2: run, see them fail.
- [ ] Step 3: implement `organicEngagement`, the requests, the two tiles and the grid change.
- [ ] Step 4: tests, `tsc`, `check:rsc` pass; update any snapshot/golden test whose tile count changed (inspect the diff, don't blindly `-u`).
- [ ] Step 5: commit `feat(content-impact): organic users and key events tiles`.

### Task 2: Affected-URL sources (library)

**Files:**
- Create: `lib/technical-audit/url-export.ts` and `lib/technical-audit/url-export.test.ts`
- Modify: `lib/technical-audit/ahrefs.ts` (export `fetchAhrefsIssueUrls`)
- Modify: `lib/technical-audit/sf.ts` (export `findSfIssueUrls`)
- Modify: `lib/technical-audit/store.ts` (export `getRunRaw(clientId, snapshotId, source): Promise<Uint8Array | null>`, scoped by client like `getSnapshotBundle`)

**Interfaces:**
- `ahrefsIssueIds(raw: unknown, baseName: string): string[]` — from `{ issues: [{ issue_id, name, ... }] }`, every `issue_id` (string) whose `name === baseName`. Bad shape → `[]`.
- `fetchAhrefsIssueUrls(projectId: string, snapshotDate: string, issueId: string): Promise<{ urls: string[]; truncated: boolean }>` — `site-audit/page-explorer`, params `project_id`, `date: ${snapshotDate}T23:59:59`, `issue_id`, `select: 'url'`, `limit: '1000'`, `offset`; reads `pages[].url` (strings only); throws `Ahrefs ...` errors like `ahrefsGet`.
- `sfIssueFileStem(issueName: string): string` — lower-case, every run of non-alphanumerics → `_`, trimmed of `_`.
- `findSfIssueUrls(runFolderId: string, issueName: string): Promise<string[] | null>` — lists the folder and its direct subfolders (reuse `listChildren`), picks a `.csv` (not `issues_overview*`) whose stem (name minus `.csv`, same normalisation) equals `sfIssueFileStem(issueName)`, reads it (reuse `driveFetch` + 20 MB cap), returns its `Address` column; `null` when no file matches.
- `buildUrlCsv(lines: { source: 'Ahrefs' | 'Screaming Frog' | 'Search Console'; sourceIssue: string; url: string; note: string }[]): string` — header + escaped lines, `\r\n` line ends.
- `collectIssueUrls(deps, input): Promise<CsvLine[]>` where `input = { slug, clientId, snapshot: { id, snapshotDate, sfRunFolderId }, ahrefsProjectId: string | null, detail: ViewIssue['detail'] }` and `deps` injects `getRunRaw`, `fetchAhrefsIssueUrls`, `findSfIssueUrls` (tests use fakes). Per detail entry: `ahrefs` → ids from raw for `baseNativeName(...)` (dedupe across the indexable pair), fetch each, URLs deduped; `sf` → `findSfIssueUrls` or the not-found note; `gsc_indexing`/`gsc_cwv` → the Search Console note. Each source's failure becomes a Note line (Review Focus 3–4).

- [ ] Step 1: failing tests for `ahrefsIssueIds`, `sfIssueFileStem` (e.g. `Response Codes: Internal Client Error (4xx)` → `response_codes_internal_client_error_4xx`), `buildUrlCsv` escaping (formula prefix, quotes, commas, newline), `collectIssueUrls` (pair dedupe, truncation note, Ahrefs failure note keeps SF lines, missing raw → note, GSC note), `fetchAhrefsIssueUrls` paging with a stubbed `fetch` (stops on a short page, stops at 10).
- [ ] Step 2: run, see them fail.
- [ ] Step 3: implement.
- [ ] Step 4: tests + `tsc` pass.
- [ ] Step 5: commit `feat(technical-audit): collect affected URLs per issue`.

### Task 3: Export action and button

**Files:**
- Modify: `app/actions/tech-audit.ts` (add `exportIssueUrls`)
- Modify: `components/report-sections/peec-ai/technical-audit/issue-row-controls.tsx` (button)
- Test: `app/actions/tech-audit*.test.ts` (extend the existing action test file if there is one; else create `app/actions/tech-audit.export.test.ts`)

**Interfaces:**
- `exportIssueUrls(input: { clientSlug: string; snapshotId: string; issueKey: string }): Promise<{ ok: true; csv: string; filename: string } | { ok: false; error: string }>` — same guard order as `setIssueHidden` (`staffEmail`, `asSlug`, `asSnapshotId`, `asIssueKey`, `findRow`), then load the snapshot bundle to get the row's `detail`, the snapshot date and `sfRunFolderId`, the client's `ahrefsProjectId`; call `collectIssueUrls`. Filename `affected-urls-<slug>-<snapshotDate>-<issue key slugified>.csv`.
- Button `Export URLs` (pending text `Exporting…`) next to *Add note*, same `kit.tbtn` style; on success build a `Blob` (`text/csv;charset=utf-8`), click a temporary `<a download>`; errors inline like the others. Stays inside the `data-print-hidden` wrapper.

- [ ] Step 1: failing action tests: non-staff → forbidden and `collectIssueUrls` not called; unknown issue → error; happy path returns csv + filename.
- [ ] Step 2: run, see them fail.
- [ ] Step 3: implement action + button.
- [ ] Step 4: tests, `tsc`, `check:rsc` pass.
- [ ] Step 5: commit `feat(technical-audit): staff export of an issue's affected URLs`.
