# Peec env-project fallback (PR #665) — Code Review

Reviewed: **PR #665** (`fix(peec): never show another client's Peec data to a client with no Peec project`). Branch
`fix/peec-no-env-project-fallback` into `dev`, head `30f3057a`. The scope is exactly the diff `80dbdcd4..30f3057a`,
where `80dbdcd4` is the merge-base on `dev`. Two commits, no merges:

- `1ef5153b` fix(peec): never show another client's Peec data to a client with no Peec project
- `30f3057a` fix(peec): ask Peec only for clients with a project in Demand Overview and the report generator

21 files, +207 / −28, no unrelated code.

This document is the review record: the comprehension gate in `CLAUDE.md` §"Branch Flow & Promotion Pipeline",
Stage 1. **No code is changed here.**

---

## 1. How it works (comprehension summary)

**Why this matters now.** Most clients are moving from Peec AI to Profound. A client moved off Peec has no
`peec_customer_project_id`.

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
client went to the env project.

**The fix has four layers:**

1. **The source (`lib/peec`).** A call that names a client uses only that client's project.
   - `getPeecOverview` throws `[peec] no Peec project configured for <slug>` (`client.ts:464`). The v2 fetchers
     already did this.
   - The citation, coverage and citation-date fetchers return their empty value without calling Peec:
     `url-citations.ts:379,445,522,781`, `coverage-projection.ts:156`, `citation-dates.ts:173`.
   - A call that names no client still uses the env project. That only applies to legacy callers.
2. **The tabs.** `aeoSubsections()` (`constants.ts:192`) is AEO_SUBSECTIONS minus the client's hidden tabs and,
   when the client has no Peec project, minus PR Influence and Content Impact.
   - Both sidebars and the PDF export use it.
   - "No Peec project" (`lacksPeecProject`, `:187`) means a full row's empty project id, or the trimmed portal
     record's `noPeecProject: true`.
   - The trimmed record carries only that flag, never the project id (`sidebar-client.ts:50`). A Peec client's
     record is unchanged.
3. **A direct URL.** Opening either tab directly renders a one-line notice and fetches nothing
   (`pr-influence.tsx:145`, `content-impact.tsx:237`).
4. **The remaining callers.** Demand Overview (`demand-overview/index.tsx:112`) and the report generator
   (`report-generator/context.ts:245`) ask Peec only when the client has a project. Without this, the new error
   would put Demand Overview in the health beacon's failed set, which pages Slack (`lib/cache.ts:45-59`).

If a client asks why PR Influence and Content Impact disappeared: *those tabs are built from Peec AI data; your AEO
tracking now runs on Profound, so the Overview shows Profound and Technical Performance is unchanged.*

## 2. Verification method

- **Probe (not committed):** before the fix, a client with no project and a stubbed env project sent all 16 Peec
  calls from `getPeecOverview` and `getUrlCitations` to the env project.
- **Executed:** these tests run against the fix.
  - `lib/peec/no-peec-project.test.ts`: every affected fetcher, for a client with no project, makes no `fetch` and
    returns empty (or `getPeecOverview` rejects). A client with a project sends only its own id. On the base, 2 of
    its 3 tests fail.
  - `peec-only-notice.test.tsx`: both tabs render the notice with Peec, PR Proof and GA4 all set to throw if
    called. It fails with the guard lines removed.
  - `demand-overview/peec-gate.test.tsx`: no `getPeecOverview` call for a client with no project. It fails
    without the gate.
  - `sidebar-client.test.ts`: the trimmed and full records give the same AEO tabs; the project id never appears in
    the trimmed record; hidden tabs still apply.
  - `pages.test.ts`: the PDF export drops the two tabs, and `resolveExportView` falls back to the Overview title.
- **Existing golden tests:** the portal sidebar snapshot and layout record for a Renaissance fixture are unchanged.
  The fixture has no project field, so the fallback-to-Peec reading applies; see finding 3.
- **Full run:** 625 files / 8,381 tests pass. `tsc --noEmit` is clean, `check:rsc` passes, and eslint shows no new
  problems (two existing warnings in `demand-overview/index.tsx`).
- **Live data:** staging was read-only queried. Every client there with AEO or Demand Overview on has a Peec
  project, so nothing leaks on staging today. Production was not checked, because pulling production env vars was
  refused.

## 3. Findings

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ● | PLAUSIBLE | `url-citations.ts:377` | A client that has a project but no `peec_your_brand` still takes `PEEC_AI_YOUR_BRAND` as "your brand", so its own brand can be labelled with another client's name. Pre-existing; outside this diff's root cause. |
| 2 | ○ | CONFIRMED | `client.ts:30,57` | `peecPost`/`peecGet` still default to the env project when given none. Only callers that name no client reach it now, but nothing stops a new caller from passing `undefined`. |
| 3 | ○ | CONFIRMED | `constants.ts:187` | A record with no project field at all counts as having Peec (fail-open), so test fixtures and partial objects keep today's tabs. Real rows always carry the field. |
| 4 | ○ | CONFIRMED | `lib/cache.ts:80` | `getPeecOverview` is cached. A client given a Peec project later can see the empty state until its entry expires. |
| 5 | ○ | CONFIRMED | `app/api/cache-warm/route.ts:47` | Cache warming still requests PR Influence and Content Impact for every AEO client. A no-Peec client now gets the notice, so it costs one cheap render. |

Sev legend: **●** correctness, **○** cleanup/convention.

## 4. Detail

**#1 — Brand label fallback.** `yourBrand = config?.peecYourBrand ?? process.env.PEEC_AI_YOUR_BRAND ?? ''`. It only
matters for a client with a project but no brand name set; the "you" row would carry the env brand.
Suggested: drop the env fallback for named clients, the same way this PR drops the project fallback. Check every
Peec client has `peec_your_brand` set first.

**#2 — Request-level default.** Suggested: once no slugless callers remain, remove the env default from
`peecPost`/`peecGet` and delete `PEEC_AI_PROJECT_ID` / `PEEC_AI_YOUR_BRAND` from Vercel.

**#3 — Fail-open on a missing field.** This is deliberate: failing closed would hide tabs for any caller that builds
a partial client object. The render guard and the `lib/peec` fix both still apply, so a partial object can only
show a tab, never another client's data.

**#4, #5** — accepted as is.

## 5. Follow-ups

- **Correctness:** finding 1, the brand-label fallback. Not a blocker; it mislabels rather than mixing data.
- **Cleanup:** finding 2. Retire the env project and brand vars once no slugless caller is left.
- **Before offboarding a client from Peec:** this PR must be on production first. Until it is, don't clear any
  client's `peec_customer_project_id`.

**Verdict:** no blockers. #665 can merge to `dev` once this record is approved.
