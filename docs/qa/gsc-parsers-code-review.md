# Technical Audit GSC Excel export parsers — Code Review

Reviewed: **PR #617** (`feat(technical-audit): GSC Excel export parsers`, base `dev`), Task 6 of the Technical Audit
snapshot page plan (`docs/superpowers/plans/2026-11-25-technical-audit-snapshot-page.md`). It replaces the parser
stub that refused every Search Console upload, so the Page indexing and Core Web Vitals tiles, the four GSC KPIs and
the GSC rows of the issue list can fill. Review scope is exactly `origin/dev...c193118d`: one commit, `c193118d`, on
merge-base `f251b92b` (8 files, +480 / −10: `lib/technical-audit/gsc-export.ts`, its test, three `.xlsx` fixtures, a
one-line change to `normalizeLabel` in `lib/technical-audit/issues.ts` with a test, and an end-to-end case in
`app/actions/tech-audit.pglite.test.ts`). No unrelated code. No migration.

This document is the review record (comprehension gate per `CLAUDE.md` §"Branch Flow & Promotion Pipeline",
Stage 1). **No code is changed in this doc**; the fixes are follow-ups (§5). Line numbers refer to `c193118d`.

---

## 1. How it works (comprehension summary)

A strategist downloads three Excel exports from Search Console and uploads each into its slot in the staff
"Before you publish" checklist. The upload action `uploadGscExport` (`app/actions/tech-audit.ts:78-127`, unchanged
here) checks staff, slot, the 2 MB cap and that the snapshot belongs to the client, calls the parser for that slot,
and on success writes only that slot's metric columns, its issue rows (scoped by source and device,
`lib/technical-audit/store.ts:141-146`) and `gsc_export_date`, in one batch. A refusal writes nothing and shows the
parser's reason, which is always a fixed string (`gsc-export.ts:40-55`), never text from the file.

**The files** (real Renaissance exports, `sc-domain:renaissancebenefits.com`, downloaded 2026-12-02, in
`lib/technical-audit/__fixtures__/gsc-*.xlsx`; contents dumped and checked for this review):

| Export | Sheets (headers) | What is read |
|---|---|---|
| Page indexing (Indexing → Pages → All known pages → Export → Excel) | `Chart` (Date, Not indexed, Indexed, Impressions; Date is text `YYYY-MM-DD`), `Critical issues` and `Non-critical issues` (Reason, Source, Validation, Pages), `Metadata` (Property, Value: `Sitemap = All known pages`) | Latest Chart day with both counts → **Indexed**, **Not indexed**. Every row of both issue sheets → one `gsc_indexing` issue (`Reason`, `Pages`; `nativeSeverity` empty). `Source`, `Validation` and `Impressions` are ignored. |
| CWV mobile / desktop (Experience → Core Web Vitals → Open report → Export → Excel) | `Chart` (Date, Poor, Need improvement, Good; Date is an Excel serial), `Table` (Severity, Issue, Validation, URLs), `Metadata` (`Device = Mobile` or `Desktop`) | Latest Chart day → **Poor / Needs improvement / Good** URL counts. Every Table row → one `gsc_cwv` issue with `Severity` (`Poor` or `Need improvement`, anything else refuses) and the device. |

**Which export is it** (`kindOf`, `gsc-export.ts:122-130`): Page indexing if `Chart` has Date / Not indexed /
Indexed and `Critical issues` has Reason / Pages; CWV if `Chart` has Date / Poor / Need improvement / Good and
`Table` has Severity / Issue / URLs. Headers must be in row 1, within the first 10 columns, matched
case-insensitively. **The device comes only from `Metadata` → `Device`** (both CWV exports download under the same
file name); a CWV export with no readable device is refused. A file in the wrong slot is refused by name, e.g. "This
is the Core Web Vitals mobile export; upload it in the mobile slot." (`gsc-export.ts:51-55,196,223`). A Page indexing
export whose `Metadata` → `Sitemap` is anything but "All known pages" is refused as sitemap-filtered
(`gsc-export.ts:198-199`); no `Sitemap` row at all is accepted.

**Which day** (`latestChartRow`, `gsc-export.ts:155-167`): of all Chart rows, the one with the greatest date whose
count cells are all present; a row whose counts are all blank is skipped (Renaissance's first Page indexing row,
2026-09-02, has Impressions but blank counts); a row with a missing or unparseable date, or a count that isn't a
non-negative integer, refuses the whole file. Rows need not be sorted. Text dates must match `YYYY-MM-DD`; serials are
converted with SheetJS `SSF.parse_date_code` (1900 date system; the fixtures are not 1904). This is the same day
Search Console's report headline shows ("Last updated").

**Renaissance values (executed on the fixtures):**

| Number on the page | Source cell | Renaissance |
|---|---|---|
| Indexed / Not indexed | Page indexing `Chart`, row 2026-11-26 | 1,089 / 965 |
| Indexing tile (% indexed of known URLs) | `indexed / (indexed + not indexed)` | 1,089 / 2,054 = 53.0% |
| Reason rows | `Critical issues` (14 rows; `Non-critical issues` is header-only) | 14 rows, 13 non-zero, **sum 965 = Not indexed** |
| CWV mobile Poor / NI / Good | CWV mobile `Chart`, serial 46356 = 2026-11-30 | 0 / 0 / 191 (Good % = 100%) |
| CWV desktop Poor / NI / Good | CWV desktop `Chart`, 2026-11-30 | 0 / 9 / 182 |
| CWV issues | `Table`; desktop "CLS issue: more than 0.1 (desktop)" = 9 matches the Chart's NI = 9 | mobile 2 rows at 0; desktop 1 row at 9, 1 at 0 |
| GSC export date | `docProps/core.xml` `dcterms:created` (`2026-12-02T20:47:51Z` etc., written by Search Console's Apache POI), as the **UTC** day | 2026-12-02 |

**Export date.** No export carries a date or its property in `Metadata`. The parser returns the workbook's created
timestamp as a UTC `YYYY-MM-DD` (`gsc-export.ts:89-90`), or null; on null the action stores today's UTC date
(`app/actions/tech-audit.ts:118`, as before). The single `gsc_export_date` is shown in the header as "GSC export"
and drives the checklist's warning when it is more than 7 days from the snapshot date (`checklist.ts:50-57`). The
spec asked for "the export's 'last updated' date when present"; the PR chose the file's creation date because the
latest Chart day trails the export by 2 to 6 days (see #1).

**Issues into the list.** Parsed issues flow unchanged into `mergeIssues` (`lib/technical-audit/issues.ts`). Zero-URL
rows are dropped there. Severity for `gsc_indexing` is the fixed Appendix A.2 list (`issues.ts:27-40`), anything else
Medium; for `gsc_cwv`, Poor → High, otherwise Medium (`issues.ts:56-57`). CWV names lose their ` (mobile)` /
` (desktop)` suffix in the map lookup, so both devices merge into one row with URLs = the larger count. Executed on
the three fixtures with the built-in 189-row map: 14 rows, all mapped, none "Needs mapping". Top of the list by
priority (`weight × log10(urls + 1)`): Not found (404) → "Broken internal pages (4xx)", High, 119 URLs, 6.24;
Discovered – currently not indexed, Medium, 310, 4.99; Crawled – currently not indexed, Medium, 226, 4.71; … CLS
issue: more than 0.1, Medium, 9, 2.00; "Pages set to noindex", Low, 54, 1.74.

**The `normalizeLabel` change.** Search Console writes `Excluded by ‘noindex’ tag` with U+2018/U+2019. The map entry
and the A.2 severity list use a straight `'`, and `normalizeLabel` folded dashes and whitespace but not quotes, so the
reason (54 URLs on Renaissance) would have shown as "Needs mapping" at Medium instead of "Pages set to noindex" at
Low. The fix adds `.replace(/[‘’]/g, "'")` (`issues.ts:24`).

**Guards on the untrusted file** (`gsc-export.ts:69-92`): 2 MB (also checked in the action), zip signature
`PK\x03\x04` (so a CSV or HTML page is "not an Excel file"), SheetJS read with formulas, HTML, styles, number
formats and VBA off, at most 10 sheets, at most 600 rows per sheet and 500 issue rows, reason names at most 200
characters, and only string / number / boolean cells read. Not bounded: decompressed size (#615, filed by the
author). The refusal reason is not logged (#616, filed by the author).

---

## 2. Verification method

Every finding was probed against `c193118d` checked out detached in a worktree (`npm ci`), not only read:

- **Static anchors**: each cited line confirmed at `c193118d`.
- **Fixture contents**: the three `.xlsx` files unzipped and dumped with SheetJS (sheet names, headers, every issue
  row, the first and last Chart rows, `docProps/core.xml`), which is where the §1 table comes from.
- **Executed logic (throwaway probe spec `lib/technical-audit/zz-probe-gsc.test.ts`, deleted after the run, never
  committed)**: ran the shipped `parseGscPageIndexing`, `parseGscCwv`, `detectGscReport`, `normalizeLabel`,
  `normalizeSeverity`, `makeIssueLookup` and `mergeIssues` against the real fixtures, synthetic workbooks written by
  SheetJS, and three hand-edited copies of the Page indexing fixture (`dcterms:created` without a zone, with
  `-05:00`, and removed; re-zipped). It covered: Chart day selection (blank last day, partly blank last day, blank
  date, duplicate date, unsorted rows, mixed serial and text dates, fractional serial, impossible text date, text
  date with a time, float / text / boolean counts); export date (UTC, offset, no zone, absent, an 8:30 pm ET export);
  device detection (`MOBILE`, padded, `Mobile phone`, `Tablet`, no Metadata sheet, no header row); every wrong-slot
  pairing; the sitemap filter; the 600-row cap (599 / 600 data rows, a stray cell at row 703); header past column 10;
  blank `Pages`; `Needs improvement` / `Good` severities; `normalizeLabel` old vs new over all 189 built-in map
  entries plus the SF and Ahrefs fixture names (no changed form except the curly-quote case, no collisions); the reason
  sum against Not indexed; the full merged list. `git status` clean after.
- **Feature test suite**: `npx vitest run lib/technical-audit app/actions/tech-audit`: 15 files, 290 tests, all
  green. PR #617's own CI is green (`ci`, `test`, `rsc-boundary`, `checks`, Vercel preview).
- **Not done (no DB touched)**: a browser upload of the three files. The PR's PGlite test runs the same path from the
  action through the store to `loadTechAuditView`; acceptance criterion 6 ("totals match the tools") still wants one
  real upload on a throwaway Neon branch before staging.
- **PLAUSIBLE findings (#3, #5, #7)**: the code behaviour is proven by the probe; the trigger (a renamed or
  other-brand download, an export with Non-critical rows, a non-English Search Console) was not observed in a real
  file.

---

## 3. Findings

Severity: **●** correctness · **○** cleanup/convention. Status: CONFIRMED (proven in-tree) / PLAUSIBLE (code
assumption confirmed, external trigger unverified).

| # | Sev | Status | Location | Finding |
|---|-----|--------|----------|---------|
| 1 | ○ | CONFIRMED | `lib/technical-audit/gsc-export.ts:90` | "GSC export" date is the file's creation day (Dec 2), not the date the GSC data describes (Page indexing Nov 26, CWV Nov 30); the spec asked for "last updated". Deliberate, documented; decide what the header should say |
| 2 | ○ | CONFIRMED | `lib/technical-audit/gsc-export.ts:90` | Export date is the UTC day: an export made after 7 pm EST / 8 pm EDT is dated the next day (probe: `21:30-05:00` → `2026-12-03`) |
| 3 | ○ | PLAUSIBLE | `app/actions/tech-audit.ts:86` | Another brand's export is accepted silently: the file holds no property, and the download's file name (which carries the domain and date) is not used. The spec's brand check cannot run |
| 4 | ○ | CONFIRMED | `lib/technical-audit/issues.ts:55` | Two real Renaissance reasons, "Blocked due to access forbidden (403)" and "Blocked due to other 4xx issue", are not in Appendix A.2 → Medium (401 and 404 are High), with no "Needs mapping" flag because the map knows them |
| 5 | ○ | PLAUSIBLE | `lib/technical-audit/gsc-export.ts:204` | `Non-critical issues` is empty in the only real export; its likely rows (the PR's own example "Indexed, though blocked by robots.txt") are not in the issue map, and may describe indexed pages, not reasons for Not indexed |
| 6 | ○ | CONFIRMED | `lib/technical-audit/gsc-export.ts:146` | Chart date check is a regex: `2026-13-45` is accepted and chosen as the latest day (probe: its 99 / 99 replace the real counts); a day with one count blank refuses the whole file (`:163`) |
| 7 | ○ | PLAUSIBLE | `lib/technical-audit/gsc-export.ts:117` | Exact English sheet names, headers, `Device` values and `Need improvement`: an export from Search Console in another language is refused as "This isn't a Search Console … export", which misleads the strategist |
| 8 | ○ | CONFIRMED | `lib/technical-audit/gsc-export.ts:133` | `detectGscReport` has no caller outside its test (plan Task 6 lists it as an interface) |
| 9 | ○ | CONFIRMED | `lib/technical-audit/issues.ts:24` | `normalizeLabel` folds ‘ ’ only; “ ” and ʼ (U+02BC) are not folded. No effect on any current map entry or fixture name |

No ● finding: every number the parsers produce matches the real exports, the refusals are named and fixed-string,
and nothing in the review blocks the merge to `dev`.

---

## 4. Detail

### 1 · ○ The "GSC export" date is not the data date — CONFIRMED (Decide together)
The parser returns `wb.Props.CreatedDate` (`gsc-export.ts:89-90`), the moment Search Console built the file. The
numbers come from the latest Chart day, which is earlier: on Renaissance, Page indexing Nov 26 and CWV Nov 30, against
an export date of Dec 2. The header shows Dec 2 on its "GSC export" line, which is literally true, but spec §5 item 1 calls
these lines "data as of", and a client asking "how current are the indexing numbers?" should hear Nov 26. The spec
(§6.3 item 4) asked for "the export's 'last updated' date"; in Search Console's UI "Last updated" is that latest
Chart day. The PR's reason for the creation date is sound for the checklist: it detects last month's file uploaded by
mistake, and the 2-to-6-day lag of the Chart day would push the 7-day warning toward "before the crawl". The two
dates answer different questions, and the three exports already have different Chart days.
**Suggested fix:** keep the creation date for the checklist; also return the Chart day each parser used (it is
already computed in `latestChartRow`) and show it, e.g. "GSC data to Nov 26 (exported Dec 2)", or record in the tile ⓘ
that GSC counts are as of Search Console's last update. Decide the wording with Tina.

### 2 · ○ Export date uses the UTC day — CONFIRMED
`created.toISOString().slice(0, 10)` (`gsc-export.ts:90`) takes the UTC calendar day. Probe: `dcterms:created`
`2026-12-02T21:30:00-05:00` → `2026-12-03`; a `Z` time of `2026-12-03T01:30Z` (8:30 pm ET on Dec 2) →
`2026-12-03`. A zone-less timestamp is read as UTC (probe: `2026-12-02T23:30:00` → `2026-12-02` with the machine on
America/New_York). The real files carry `Z`. A strategist exporting in the evening sees tomorrow's date in the header,
and the checklist's day count is off by one, which matters only right at the 7-day edge. The fallback for a file
with no created date is also the UTC day (`tech-audit.ts:118`), so the two agree.
**Suggested fix:** format the date in the team's zone (`America/New_York`) or say "UTC" in the ⓘ; no change to the
checklist logic.

### 3 · ○ Wrong-brand upload is accepted — PLAUSIBLE (Decide together)
Spec §6.3 item 4 asks the upload to check "property matches the brand when the export names it". The content never
names it (commit edge case 13, declined), so the page accepts any brand's export in any brand's slot; the issue names
and counts of another site would publish on this client's page. The upload's `File` object is used only for its
size (`tech-audit.ts:86-91`); the PR's own end-to-end test names the file
`renaissancebenefits.com-core-web-vitals-2026-12-02.xlsx`, i.e. Search Console's download name carries the domain
and the date. The file name was not seen on a real download in this review, and a renamed file would defeat a
check, so it can only warn.
**Suggested fix:** when the file name starts with a host that doesn't match `clients.gsc_site_url`, return a
confirm-or-cancel warning (not a refusal); or add a checklist line "GSC files uploaded: <names>" so the reviewer
sees them. Decide whether that is worth it, given the upload is staff-only.

### 4 · ○ 403 and "other 4xx" reasons fall to Medium — CONFIRMED (Decide together)
Renaissance's export lists "Blocked due to access forbidden (403)" (1) and "Blocked due to other 4xx issue" (1).
Neither is in the Appendix A.2 list (`issues.ts:27-40`), so `normalizeSeverity` returns Medium, while their siblings
"Blocked due to unauthorized request (401)" and "Not found (404)" are High. The spec also says "Unlisted GSC reasons:
Medium, flagged 'Needs mapping'", but the flag comes from the issue map, which has both reasons
(`issue-map-fallback.ts:171-172`), so they show at Medium with no flag (probe). Pre-existing logic from #534, first
exercised by real data here.
**Suggested fix:** add both to the High list (and to Appendix A.2), or record that Medium is intended; confirm with
the AEO team.

### 5 · ○ Non-critical issues are unmapped and may describe indexed pages — PLAUSIBLE (Needs a live file)
The parser adds every `Non-critical issues` row as a `gsc_indexing` issue (`gsc-export.ts:204-210`). In the only
real export that sheet is header-only, so its real content is unknown. The PR's own test uses "Indexed, though
blocked by robots.txt" as a Non-critical example; that reason, and "Page indexed without content", have no map entry
(probe: both unmapped), so they would show as "Needs mapping" at Medium. If Non-critical rows are about indexed
pages, they also break §1's rule that reason rows sum to Not indexed, and the list would mix "why not indexed" with
"indexed with a warning".
**Verify:** an export from a brand with Non-critical rows. **Suggested fix then:** add those reasons to the map and
A.2, and decide whether they belong in "Issues to investigate".

### 6 · ○ Chart rows: impossible dates pass, a half-blank day refuses — CONFIRMED (Cleanup)
`isoDate` accepts any `\d{4}-\d{2}-\d{2}` (`gsc-export.ts:146`); a row dated `2026-13-45` is taken as the latest day
and its counts (99 / 99 in the probe) replace the real ones. Search Console doesn't write such dates, so this is only
a validation gap, but the commit's edge-case table lists malformed dates as handled. Separately, a day with one count
present and the other blank refuses the whole file with "The export's Chart sheet has a row the page can't read."
(`gsc-export.ts:163`); the real file blanks both counts together, so this is unobserved.
**Suggested fix:** validate the date with `Date.parse` round-trip (and reject dates after the export date); treat a
partly blank day like a blank one (skip it).

### 7 · ○ English-only labels — PLAUSIBLE
Detection and parsing match `Chart`, `Critical issues`, `Table`, `Metadata`, the header labels, `Device` =
Mobile/Desktop, `Sitemap` = All known pages and Severity = `Need improvement` exactly (case-insensitive)
(`gsc-export.ts:117-130,199,229`). A strategist whose Search Console runs in another language gets "This isn't a
Search Console Page indexing export.", which suggests the wrong file. Probe: `Needs improvement` or `Good` in the CWV
Table refuses the file; `Mobile phone` reads as no device.
**Suggested fix:** add "Set Search Console to English before exporting" to the refusal text and the slot how-to.

### 8 · ○ `detectGscReport` is unused — CONFIRMED (Cleanup)
Exported and tested, but no production code calls it (`grep` over `app`, `lib`, `components`); the action picks the
parser from the slot and the parsers detect wrong slots themselves. Either delete it, or use it to tell the strategist
which slot a file belongs to before upload.

### 9 · ○ `normalizeLabel` folds only single curly quotes — CONFIRMED (Cleanup)
The change (`issues.ts:24`) is safe: across the 189 built-in map entries and every SF and Ahrefs fixture name, no
normalized form changes except the intended curly-quote case and no two entries collide (probe). Double curly quotes
(“ ”) and U+02BC (ʼ) are still not folded; no current name uses them. Optional: fold them in the same replace.

---

## 5. Follow-ups (not fixed here)

Tracked separately so this stays a pure review record:

- **Correctness:** none blocks the merge to `dev`.
- **Needs a live call first:** one browser upload of the three Renaissance files on a throwaway Neon branch (spec
  acceptance criterion 6), before `dev` is promoted to staging for Tina's QA; #5 (Non-critical rows) on the first
  export that has them.
- **Decide together:** #1 (export date vs data date: what the header and ⓘ say; highest-value, because it is what a
  client reads), #3 (wrong-brand warning from the file name), #4 (403 / other 4xx severity, with the AEO team).
- **Cleanup:** #2 (UTC day), #6 (date validation, half-blank day), #7 (English-only hint), #8 (unused
  `detectGscReport`), #9 (other curly quotes).
- **Already filed by the author, not duplicated here:** #615 (no cap on decompressed `.xlsx` size), #616 (log the
  refusal reason).

**Verdict: no blockers.** PR #617 may merge to `dev` once this record is merged. #1 should be decided before Tina's
staging QA, since the header date is the first thing a client reads about GSC freshness.

---

## 6. Resolution on #617

**Thomas's review (3 Dec 2026, at `c193118d`): changes requested.** He reviewed #617 against this record, ran the
committed Renaissance fixtures and upload tests (expected totals pass), and raised one blocking item and one
follow-up. Both are fixed in `258e0178`.

| # | Sev | Status | Location | Finding | Fix |
|---|---|---|---|---|---|
| 10 | ● | CONFIRMED | `lib/technical-audit/gsc-export.ts:164` | Two Chart rows for the same latest day with different counts: the strict `>` kept whichever came first, so row order decided the published KPI (Thomas: 34 / 12 then 78 / 56 for Nov 26 published 34 / 12). | `258e0178`: `latestChartRow` refuses a conflicting latest day with the fixed Chart error; an identical repeat is accepted; a conflict on an earlier day is not checked (never published). Shared by the Page indexing and CWV charts. Tests: conflict in both orders refused, identical accepted, both layouts, earlier-day conflict accepted. |
| 11 | ○ | CONFIRMED | `lib/technical-audit/gsc-export.ts:199` | A Page indexing workbook with no Metadata parsed as All known pages, so property-wide counts were assumed, not established. | `258e0178` (Paul's ruling: every real export carries the row): no Metadata sheet, no Sitemap row or an empty one is refused with a new fixed reason ("doesn't say which pages it covers"). The CWV path already refused a missing Metadata sheet (no device); now pinned too. |

Finding #6 above (a regex-only Chart date accepts `2026-13-45`) is unchanged by `258e0178` and stays in Cleanup.

**Verdict after `258e0178`:** no blockers in this record. #617 needs Thomas's re-review of `c193118d..258e0178`
and green CI before it merges; this record should merge first.
