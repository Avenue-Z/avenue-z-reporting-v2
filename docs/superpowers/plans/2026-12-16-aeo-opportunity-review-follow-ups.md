# AEO Opportunity Model Review Follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Close Paul's three follow-ups from PR 803 (issue 807).

**Architecture:** Two independent PRs off `dev`. PR A adds a currency sentence where results are drawn, with nothing stored. PR B adds a review
record to a saved version and one rule, `pdfBlock`, that the page, the route, the export page and the review action share.

**Tech Stack:** Next.js 16, React 19, TypeScript, Drizzle on Neon HTTP, Vitest, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-16-aeo-opportunity-review-follow-ups-design.md`, approved 2026-12-16.

## Global Constraints

- No figure, stored payload, fingerprint, evidence signature or contract version changes. `markets-unchanged.test.ts` passes untouched.
- U.S. HTML is byte for byte the same after PR A.
- The reviewer's email is never in the PDF or a log line.
- Copy is exactly the spec's. No dashes, no semicolons.
- No migration runs on any database without my written yes.

## Review Focus

- A version with no `suggestedCount`: blocked as not checked, while the label and the hub still read 0 (Task 2).
- Two people reviewing at once: both see the first reviewer (Tasks 2 and 3).
- A version already presented but not reviewed: still no PDF (Task 4).
- A failed review: the button stays and can be tried again (Task 4).
- A sample whose review columns are empty: still downloads (Tasks 2 and 3).

## PR A: `fix/aeo-opportunity-usd-line`

### Task 1: The currency sentence and the country code comment

**Files:** modify `components/aeo-opportunity-model/messages.ts`, `preview.tsx`, `report-pdf.tsx`, `step-results.tsx`, `step-assumptions.tsx`,
`lib/aeo-opportunity-model/markets.ts` (comment). Tests: `preview`, `report-pdf`, `step-results` and `step-assumptions` `.test.tsx`.

**Produces:** in `messages.ts`, `resultsCaveat(market: MarketCode): string`: `RESULTS_CAVEAT` alone for `US`, else followed by a space and
`Dollar figures are in U.S. dollars.` One string, so the sentence follows the caveat on its own line and takes no extra height on PDF page 1.
`ENTER_USD = 'Enter LTV and CPC in U.S. dollars.'`. `Projection` and `Comparison` take a required `market: MarketCode`.

- [ ] Failing tests: for GB and CA the sentence shows twice (projection, comparison) on Results, the saved page and the PDF. For US and a sample
  it shows nowhere. Assumptions shows `ENTER_USD` for GB and CA and not for US, with both labels unchanged.
- [ ] Implement. The gate keeps `caveat: RESULTS_CAVEAT` (`step-results.tsx:151`).
- [ ] Compare U.S. HTML of the saved page, PDF, Results and Assumptions with `dev`'s, once, outside CI.
- [ ] Correct the comment in `markets.ts:1-4`. Commit.

## PR B: `feat/aeo-opportunity-pdf-review`

### Task 2: The record and the rule

**Files:** modify `lib/db/schema.ts`, `lib/aeo-opportunity-model/store.ts`, `pdf.ts`, `presentation.ts`, `components/.../preview.tsx`,
`report-pdf.tsx`. Create `drizzle/0040_aeo_opportunity_version_review.sql` with `drizzle-kit generate`. Tests: `store.test.ts`, `pdf.test.ts`.

**Produces:**
- Columns `reviewed_by`, `reviewed_at` and the check `aeo_opportunity_versions_review_pair`.
- `recordReviewed(id: string, staff: string): Promise<{ reviewedBy: string; reviewedAt: Date } | null>`. `null` is no such version.
- `pdfBlock(saved: { presentation: Presentation; reviewedAt: Date | string | null }): 'not-checked' | 'not-reviewed' | null` in `pdf.ts`, which
  imports types only, since the button uses it.
- `savedOnSuggested` in `presentation.ts`, its behavior unchanged.

- [ ] Failing tests: every row of spec 4.1. The first reviewer wins and a second call returns the first. An unknown id is `null`. Half a record is
  refused by the database. A new version starts with none. Presenting changes no review, and reviewing changes no presentation.
- [ ] Implement, generate the migration, and apply it by name in `store.test.ts` and `aeo-opportunity-model.test.ts`. Commit.

### Task 3: The action, the route and the export page

**Files:** modify `app/actions/aeo-opportunity-model.ts`, the PDF `route.ts`, the export `page.tsx`, and their tests.

**Produces:** `reviewOpportunityVersionAction(id: unknown)`, answering `{ ok: true, reviewedBy: string, reviewedAt: string }` (ISO) or
`{ ok: false, error: string }`. Route codes `not-checked` and `not-reviewed`, both 409.

- [ ] Failing tests: the action refuses no access, a bad id, an unknown version, a sample and an unchecked version, writing nothing. It stores the
  session's email when the request sends another. A failed read and a failed write both answer `Could not record the review. Try again.` and log no
  email. The route answers both 409s without rendering, and 200 for a reviewed version and a sample. The export page is a 404 while blocked.
- [ ] Implement. The action checks for a sample before `pdfBlock`. Commit.

### Task 4: The saved page

**Files:** modify `preview.tsx`, `messages.ts`, the saved `page.tsx`, and their tests.

**Produces:** `SavedOpportunityPresentation` takes a required `review: { by: string; at: string } | null`. Dates use `SAVED_TIME_ZONE`.

- [ ] Failing tests: the four states of spec 4.3. The Check matches link is `?from=<id>` with prefetch off. A good review shows the reviewer and
  Download PDF at once. A failed one shows the error and keeps the button. A presented version with no review has no PDF button.
- [ ] Implement. Commit.

### Task 5: Docs and checks

- [ ] Update the PDF spec (lines 11 and 24 and the failure table), `docs/qa/aeo-opportunity-model-traceability.md` and `MIGRATIONS-PENDING.md` (0039
  and 0040).
- [ ] Type check, RSC check, full test suite and production build. One fresh review of each branch.
- [ ] After my yes for the dev database: migrate it, then walk the whole flow in a local build.
