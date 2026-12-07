# Peec env-project fallback (PR #665) — Code Review

Reviewed: **PR #665** (`fix(peec): never show another client's Peec data to a client with no Peec project`). Branch
`fix/peec-no-env-project-fallback` into `dev`, head `a3947fa6`. The scope is exactly the diff `80dbdcd4..a3947fa6`,
where `80dbdcd4` is the merge-base on `dev`. Four commits, no merges:

- `1ef5153b` fix(peec): never show another client's Peec data to a client with no Peec project
- `30f3057a` fix(peec): ask Peec only for clients with a project in Demand Overview and the report generator
- `95bece78` fix(aeo): keep Profound sentiment for moved clients; drop false-zero AI Citations
- `a3947fa6` docs(aeo): correct the Content Impact note in aeoTabDropped

25 files, +357 / −48, no unrelated code.

The first version of this record reviewed `30f3057a` and said "no blockers". Thomas's review found two blockers it had
missed (findings 1 and 2 below). Both are fixed in `95bece78`, and this version covers the whole range.

This document is the review record: the comprehension gate in `CLAUDE.md` §"Branch Flow & Promotion Pipeline",
Stage 1. **No code is changed here.**

---

## 1. How it works (comprehension summary)

**Why this matters now.** Most clients are moving from Peec AI to Profound. A client moved off Peec has no
`peec_customer_project_id`, and keeps a `profound_category_id`.

**The bug.** Every `lib/peec` helper picked its project with
`config?.peecCustomerProjectId ?? process.env.PEEC_AI_PROJECT_ID`. That env var dates from when the app served one
client. It is set on Production, Preview and staging, and it points at another client's Peec project. The repo's
probe script defaults it to Avenue Z's own project.

The AEO Overview and Executive Overview only call Peec when the client has a project. Four other callers did not:

- PR Influence
- Content Impact
- Demand Overview
- the report generator

For a client with no project, those four would have shown the env project's citations, editorial domains and prompt
coverage as the client's own, on the client portal too. A throwaway probe confirmed it: all 16 Peec calls for such a
client went to the env project. Thomas's probe counted 18 / 24 / 13 / 13 env-project calls on `dev` for the four
callers, and 0 on this PR.

Profound's Sentiment Insights card had the same shape of bug. A named client with no `profound_category_id` used the
env category, and one with no `peec_your_brand` asked Profound about the env brand.

**The fix has five layers:**

1. **The Peec source (`lib/peec`).** A call that names a client uses only that client's project.
   - `getPeecOverview` throws `[peec] no Peec project configured for <slug>` (`client.ts:464`). The v2 fetchers
     already did this.
   - The citation, coverage and citation-date fetchers return their empty value without calling Peec:
     `url-citations.ts:379,445,522,781`, `coverage-projection.ts:156`, `citation-dates.ts:173`.
   - A call that names no client still uses the env project. That only applies to legacy callers.
2. **The Profound sentiment source (`lib/profound/sentiment.ts:166-167`).** A named client with no Profound category,
   or no `peec_your_brand`, throws instead of using the env values.
   - `peec_your_brand` is also the brand Profound is asked about, so it has to stay set when a client leaves Peec.
   - The card only renders for a client with a Profound category, and `SentimentInsightsSection` catches the error,
     logs it and shows the empty card. It never reaches the section error boundary or the health beacon.
3. **The tabs.** `aeoTabDropped()` (`constants.ts:199`) decides each AEO tab for a client with no Peec project:
   - **Content Impact** is dropped.
   - **PR Influence** is dropped only if the client has no Profound category either. With one, the tab stays and
     shows its heading and the Profound Sentiment Insights card only (`pr-influence.tsx:157-167`).
   - `aeoSubsections()` (`:207`) applies it, and both sidebars and the PDF export use that.
   - The dashboard and portal report pages run the same check on `?subsection=` (`reports/page.tsx:168` and `:198`),
     so a dropped tab falls back to the AEO Overview by URL too, matching what the export resolves.
   - "No Peec project" (`lacksPeecProject`, `:185`) means a full row's empty project id, or the trimmed portal
     record's `noPeecProject: true`. "Has Profound" (`hasProfoundCategory`, `:190`) means a category id, or the
     trimmed record's `hasProfound: true`.
   - The trimmed record carries only those booleans, never the ids (`sidebar-client.ts:53`). A Peec client's record
     is unchanged.
4. **The remaining callers.** Demand Overview (`demand-overview/index.tsx:112`) and the report generator
   (`report-generator/context.ts:245`) ask Peec only when the client has a project.
   - Without this, the new error would put Demand Overview in the health beacon's failed set, which pages Slack
     (`lib/cache.ts:45-59`).
   - Demand Overview drops its AI Citations stage when there is no Peec data (`index.tsx:337`), instead of printing
     "0 times cited".
5. **Fallback notice.** If a dropped tab is rendered anyway, it shows a one-line notice and fetches nothing
   (`pr-influence.tsx:158`, `content-impact.tsx:237`).

If a client asks what changed after moving to Profound: *Your AI visibility now comes from Profound. The Overview shows
Profound, and PR Influence keeps its Sentiment Insights card, which was always from Profound. The PR placement and
editorial-domain tables, and the whole Content Impact tab, came from Peec, so they're gone. That includes Content
Impact's Google Analytics blocks (AI Referral Traffic, Organic Traffic, time to first visit). Technical Performance is
unchanged.*

## 2. Verification method

- **Probe (not committed):** before the fix, a client with no project and a stubbed env project sent all 16 Peec
  calls from `getPeecOverview` and `getUrlCitations` to the env project.
- **Executed:** these tests run against the fix.
  - `lib/peec/no-peec-project.test.ts`: every affected fetcher, for a client with no project, makes no `fetch` and
    returns empty (or `getPeecOverview` rejects). A client with a project sends only its own id. On the base, 2 of
    its 3 tests fail.
  - `lib/profound/sentiment-no-env.test.ts`: a named client with no category, or no brand, rejects and never uses
    the env values; a configured client uses its own.
  - `peec-only-notice.test.tsx`: PR Influence for a Profound client renders only the Sentiment card, with Peec,
    PR Proof and GA4 all set to throw if called. With no Profound category it renders the notice, and Content Impact
    always does.
  - `demand-overview/peec-gate.test.tsx`: no `getPeecOverview` call for a client with no project, no "AI Citations"
    or "times cited" text, and the Organic Sessions stage still renders.
  - `sidebar-client.test.ts`: the trimmed and full records give the same AEO tabs for Peec, no-Peec and
    Profound-moved clients; `aeoTabDropped` agrees with the sidebar for direct URLs; no id reaches the trimmed record;
    hidden tabs still apply.
  - `pages.test.ts`: the PDF export drops both tabs for a no-Peec client, and keeps PR Influence for a
    Profound-moved one.
- **Old code, new tests:** the five changed or added test files above, run against `30f3057a` in a throwaway
  worktree: 7 of 31 tests fail, one for each new behavior. All 31 pass at `a3947fa6`.
- **Existing golden tests:** the portal sidebar snapshot and layout record for a Renaissance fixture are unchanged.
  The fixture has no project field, so the fallback-to-Peec reading applies; see finding 5.
- **Full run:** 626 files / 8,388 tests pass at `95bece78` (`a3947fa6` changes one comment). `tsc --noEmit` is clean
  and `check:rsc` passes.
- **Lint:** eslint on the 25 changed files reports 17 errors / 19 warnings. The same files at base `80dbdcd4`, linted
  in a separate worktree, report the same 17 / 19, with the same rules on the same files. The first version of this
  record said "no new problems" at `30f3057a`, which was wrong: there were 2 new unused `visibleSubsections` imports
  in `sidebar.tsx` and `portal-sidebar.tsx` (19 → 21 warnings). `95bece78` removes them.
- **Live data:** staging was queried read-only. Every client there with AEO or Demand Overview on has a Peec
  project, so nothing leaks on staging today. Production was not checked, because pulling production env vars was
  refused.

## 3. Findings

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | CONFIRMED, fixed | `pr-influence.tsx:157` | At `30f3057a`, a moved client lost the Profound Sentiment Insights card: the guard returned before it, and the tab was dropped from both sidebars and the export. Found by Thomas. |
| 2 | ● | CONFIRMED, fixed | `demand-overview/index.tsx:337` | At `30f3057a`, Demand Overview printed "AI Citations · 0 times cited" for a no-Peec client, because `peec` was now null on purpose and the stage read `peec?.totalCitations ?? 0`. Found by Thomas. |
| 3 | ● | CONFIRMED, fixed | `lib/profound/sentiment.ts:166` | A named client with no Profound category or no `peec_your_brand` used the env category / brand. Pre-existing, but it matters once the card stays for moved clients. Found by Thomas. |
| 4 | ○ | CONFIRMED, fixed | `reports/page.tsx:168` | At `30f3057a`, a direct PR Influence URL for a moved client showed the PR Influence shell around the notice, while the export resolved to the AEO Overview. The page now runs the same `aeoTabDropped` check. Found by Thomas. |
| 5 | ○ | CONFIRMED | `constants.ts:185` | A record with no project field at all counts as having Peec (fail-open), so test fixtures and partial objects keep today's tabs. Real rows always carry the field. |
| 6 | ● | PLAUSIBLE | `url-citations.ts:377` | A client that has a project but no `peec_your_brand` still takes `PEEC_AI_YOUR_BRAND` as "your brand", so its own brand can be labelled with another client's name. Pre-existing; outside this diff's root cause. |
| 7 | ○ | CONFIRMED | `client.ts:30,57` | `peecPost`/`peecGet` still default to the env project when given none. Only callers that name no client reach it now, but nothing stops a new caller from passing `undefined`. |
| 8 | ○ | CONFIRMED | `app/api/cache-warm/route.ts:47` | Cache warming still requests PR Influence and Content Impact for every AEO client. A no-Peec client now gets the notice or the Sentiment-only page, so it costs one cheap render. |

Sev legend: **●** correctness, **○** cleanup/convention.

**Withdrawn:** the first version's finding 4 said a cached empty `getPeecOverview` could stick after a client is given
a project. Thomas is right that it can't. A rejected call writes no cache entry (the note above `cached()` in
`lib/cache.ts`), `getPeecOverview` sets no negative TTL, and no page calls it for a client with no project.

## 4. Detail

**#1 — Lost Profound card.** PR Influence isn't Peec-only: its Sentiment Insights card comes from Profound, and no
other page shows it. Fix: `aeoTabDropped` keeps PR Influence for a client with a Profound category. The trimmed portal
record gets a `hasProfound: true` flag for that, and the tab renders only its heading and the card when there is no
Peec project.

**#2 — False zero.** Fix: the AI Citations stage is only added when `peec` is non-null, so a moved client sees no
stage rather than a 0 beside dashes.

**#3 — Profound env fallback.** Fix: a named client uses only its own row. The env values remain only for a call that
names no client.

**#4 — Page vs export.** Fix: both report pages add `aeoTabDropped(client, subsectionParam)` to the hidden-tab check.

**#5 — Fail-open on a missing field.** Deliberate: failing closed would hide tabs for any caller that builds a partial
client object. The render guard and the `lib/peec` fix both still apply, so a partial object can only show a tab,
never another client's data.

**#6 — Brand label fallback.** `yourBrand = config?.peecYourBrand ?? process.env.PEEC_AI_YOUR_BRAND ?? ''`. It only
matters for a client with a project but no brand name set; the "you" row would carry the env brand. Suggested: drop
the env fallback for named clients, as #3 does for Profound. Check every Peec client has `peec_your_brand` set first.

**#7 — Request-level default.** Suggested: once no slugless callers remain, remove the env default from
`peecPost`/`peecGet` and delete `PEEC_AI_PROJECT_ID` / `PEEC_AI_YOUR_BRAND` from Vercel.

**#8** — accepted as is.

## 5. Follow-ups

- **Decide together (Tina):** Content Impact's Google Analytics blocks (AI Referral Traffic, Organic Traffic, time to
  first visit) don't need Peec, but they go with the tab for a moved client. Keeping them means a GA4-only version of
  the tab.
- **Correctness:** finding 6, the Peec brand-label fallback. Not a blocker; it mislabels rather than mixing data.
- **Cleanup:** finding 7. Retire the env project and brand vars once no slugless caller is left.
- **Before offboarding a client from Peec:** this PR must be on production first. Until it is, don't clear any
  client's `peec_customer_project_id`. When you do clear it, keep `peec_your_brand` and `profound_category_id` set.

**Verdict:** the two blockers Thomas found (#1, #2) are fixed and tested, along with #3 and #4. Nothing open blocks
the ship. #665 can merge to `dev` once this record is approved.
