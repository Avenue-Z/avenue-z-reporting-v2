# Review log: AEO Opportunity Model follow-ups from the PR 803 review

Spec: `2026-12-16-aeo-opportunity-review-follow-ups-design.md`.

## Round 1 (2026-12-16, whole spec)

0 BLOCKER, 2 MAJOR, 9 MINOR. I checked each one I acted on against the code.

| # | Sev | Finding | What I did |
|---|---|---|---|
| M1 | MAJOR | Release order left out the dev database, and production needs 0035 to 0040, not one migration | Fixed in 4.5 |
| M2 | MAJOR | The new Check matches link writes a draft, so it needs prefetch off | Fixed in 4.3 and 6 |
| m1 | MINOR | Evidence does not reload by itself on a draft made from a version | Fixed in 4.3, since the spec said something false |
| m2 | MINOR | A version with no `suggestedCount` had no stated answer | Fixed in 4.1: `not-checked` |

## Round 2 (2026-12-16, changed lines only)

0 BLOCKER, 0 MAJOR, 4 MINOR. Round 1 fixes confirmed. All four were one-line clarifications with one fix each, so they are in the spec: how a
missing count is read (4.1), what happens to versions already saved (4.5), the missing 0039 record (4.5), and a full path (4.3).

## For the plan

| # | Item |
|---|---|
| m3 | Apply 0040 in `store.test.ts` and `aeo-opportunity-model.test.ts`. Give `route.test.ts` a reviewed live fixture with a `source`. Update `preview.test.tsx:375`, which expects Download PDF with no review |
| m4 | Update the PDF spec (line 11, the suggested label row, the failure table) and the traceability doc. Keep the suggested label in `report-pdf.tsx` as a safety net |
| m5 | Make `market: MarketCode` a required prop on `Projection` and `Comparison`, so a missed call site fails the type check |
| m6 | Write out the types of `pdfBlock`, `recordReviewed` and the action's answer. Check for a sample first in the action. `pdf.ts` may import types only, since a client component uses it. Dates use `SAVED_TIME_ZONE` |
| m7 | A failed read in the review action answers as a failed write does, with a test |
| m8 | If PR 803 reaches staging before PR B, versions lose their PDF button until reviewed. Rolling back PR B also removes the block |
| m9 | The new comment in `markets.ts` covers the sentence "probe its three codes first" too |
