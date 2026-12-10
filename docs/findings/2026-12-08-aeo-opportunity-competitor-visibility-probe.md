# Finding: Peec gives competitor visibility for a pitch (G2)

Date: 2026-12-08. Read-only probe, throwaway script in the session scratchpad, not committed. Nothing was written to
Peec or to any database.

## Question

Can the tool show "the competitor gap where available" (decisions doc,
`docs/official-feedback/aeo-opportunity-model-tool-decisions-for-approval.md:12`; brief p.2, lifts set against the
top competitor; workbook `Inputs!E15` note and `Model Data!G`) from the Peec API it already calls?

## What the tool calls today

`readPeecVisibility` (`lib/aeo-opportunity-model/vendors/peec.ts:98-120`) runs `POST /reports/brands` with
`dimensions: ['prompt_id']` and `having: brand_id in [own brand]`, so only the pitch's own brand comes back.
`readPeecPitch` (`vendors/peec.ts:79-90`) already reads every brand of the pitch from `GET /brands` and keeps only
the one with `is_own` (`:88`).

## What the probe did

1. `GET /projects` (through `listPeecPitches`), then `GET /brands` for each US pitch.
2. For the one pitch with a saved setup on staging (Now Sports), the same `POST /reports/brands` request as the tool,
   same dates, channels and US filter, without the `having` filter.

## Results

| Measure | Value |
| --- | --- |
| US pitches listed | 72 |
| Pitches with at least one competitor brand (`is_own: false`) | 58 |
| Pitches with the own brand only | 14 |
| Competitor brands per pitch, where any | 3 to 55 |
| Now Sports rows without the own-brand filter | 160 (8 brands x 20 prompts) |
| Now Sports own mean visibility | 14.39% (the tool shows 14.3861%, same rule, `vendors/peec.ts:155`) |
| Now Sports competitor means | 12.83% to 28.19% (7 brands) |
| Fields per row | `brand, prompt, share_of_voice, mention_count, visibility, visibility_count, visibility_total, win_rate, win_count, sentiment, sentiment_sum, sentiment_count, position, position_sum, position_count` |

## What it settles

- Yes for most pitches: the same endpoint returns each competitor's per-prompt visibility. Dropping `having`, or
  listing the competitor brand ids in it, is the only change to the request.
- For Now Sports the top competitor sits at 28.19% against the brand's 14.39%, a gap of 13.8 points. Under the
  workbook note (`Inputs!E15`) High should be 13.8 or less. The tool's default High is 30 (`model.ts:12`, the same as `Inputs!D15`).
- 14 of 72 pitches have no competitor brand, so the gap must read "No competitors tracked in this pitch", never 0.
- Not built. The spec records how it would be shown (section 13, O4) and leaves the build to my go.
