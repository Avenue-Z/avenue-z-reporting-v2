# FB-065 Sentiment Insights — Profound Data Contract

Branch: `fb-065-sentiment-from-profound`; **moved to Profound's v2 sentiment report in PR #707 (2026-12-08)**, because
v1 refuses any window ending on or after 2026-07-09. Sections 2 to 5, 8 and 10 describe v2; section 7 keeps the v1
validation as history. This document is the contract between
what Tina asked the Sentiment Insights card to show and what we pull from
Profound to produce it. It is the reference for QA: every output below traces
to a concrete Profound input and a pure transform.

## 1. Output requirements (what Tina asked for)

From Tina's message (Jun 17) plus her Profound example export:
- **R1** Sentiment as a KPI pill (a polarity label + a %).
- **R2** Positive Themes and Negative Themes, side by side.
- **R3** Click a theme -> accordion of the sources cited. In her example the
  positive themes ("claims") carry citation URLs; the negative themes
  ("weaknesses") carry a one-line explanation, not URLs.
- **v1 flag to fix (verbatim):** "This seems like static copy and should be
  pulling actual data. It doesn't change when a new date range or model is
  selected and is an exact copy of the example text I provided." So the card
  must be **live and reactive to both date range and model**, pure data, no
  static/manipulated copy.

## 2. Source of record

- Profound REST API: `POST https://api.tryprofound.com/v2/reports/sentiment` (the same report as the AEO Overview
  Sentiment tile, `lib/profound/sentiment-kpi.ts`). v1 (`/v1/reports/sentiment`) answers 422
  `sentiment_v1_date_range_unsupported` for any window ending on or after 2026-07-09.
- Auth: header `X-API-Key` = env `PROFOUND_AI_ACCESS_TOKEN`.
- Category and brand: the client row's `profound_category_id` and `peec_your_brand` (#138 P6/P7; the env values only
  for the legacy no-slug call). A client missing either gets the "not set up" card (#698) and no call.
- The v2 report covers Sentiment-type prompts only, and every metric is a percent.
- **v2 has no sentiment before 2026-07-14** (`PROFOUND_SENTIMENT_FROM`, `lib/profound/sentiment-normalize.ts`). Live
  2026-12-08 on Avenue Z's category: 2025, March and June 2026, and every day to 2026-07-13 return `data: []`; 2026-07-14
  is the first day with data. Measured on one category: confirm on another client's before relying on it there.

## 3. Inputs we pull (exact)

Per (window, model selection), when the window ends on or after 2026-07-14:
1. **Pill:** `group_by: []`, `metrics: ['positive_sentiment', 'negative_sentiment']`. One row of two shares that sum to
   100, or `data: []` when nothing is classified.
2. **Lists:** `group_by: ['claim']`, `metrics: ['positive_sentiment', 'negative_sentiment', 'occurrence']`,
   `include_cited_websites: true`, `limit: 50` (the maximum), `sort: { field: 'occurrence', dir: 'desc' }`, paged by
   `cursor`. Paging stops when there is no next cursor, when both lists already hold 8 (rows come most frequent first,
   so a later page cannot change the card), or at 10 pages with a warning naming the client.
- Both calls carry `filter: { field: 'model', op: 'in', value: [names] }` when models are picked (section 5).
- `occurrence` is a claim's answers over all answers in the window: checked against `/v1/reports/sentiment-v2`, which
  gives the counts (597 of 2,345 answers = 25.46%). v2 has no count metric.
- `occurrence` is refused (422) unless grouped by theme or claim, so the pill call does not ask for it.

## 4. Output mapping (input -> what renders)

| Card element (Tina) | Profound input | Transform |
|---|---|---|
| **Pill %** (R1) | pill call | `positive / (positive + negative) * 100`; `null` (no-data card) on `data: []` |
| **Pill label** (R1) | pill % + negative-theme count | `pctLabel`: Positive >=75, Negative <45 with negative themes, else Mixed |
| **Positive Themes** (R2) | claims | claims where `positive_sentiment > negative_sentiment`, by `occurrence` desc, top 8 |
| **Negative Themes** (R2) | claims | claims where `negative_sentiment > positive_sentiment`, by `occurrence` desc, top 8 |
| **Sources per theme** (R3) | `cited_websites` | blanks and repeats dropped, first 5 in Profound's order, `https://` added (Profound lists sites without a scheme) |
| **Theme badge** | `occurrence` | "**N% of answers**", whole percent, "<1%" for a share under 1 |
| **Start-date note** | the window | wholly before 2026-07-14: "Profound's sentiment data starts on July 14, 2026; earlier dates have none." Starting before it: the data, with "Profound's sentiment data starts on July 14, 2026; earlier dates aren't included." on the heading row (a note below the heading stranded the heading on page 1 of the PDF, Thomas, #707) |
| **Card footer** | n/a | each theme's share of answers is the percentage of AI answers to Profound's sentiment prompts that made that point; open a theme for up to 5 pages Profound lists as cited for it |

**Why claims, not v2 themes.** A claim is one polar statement ("Prohibitively Expensive Services"; every claim live was
100/0). A v2 theme ("Client Fit") groups positive and negative claims, so splitting themes by polarity puts all 8 of
Avenue Z's in Positive and leaves Negative empty. Claims are what v1's themes were. The column headings still say
"Themes".

**What the pill counts.** The pill covers all classified sentiment for the selection; the lists are a top-8 subset by
share, so they do not add up to it (the pill's tooltip says so).

## 5. Reactivity guarantees (the v1 fix)

- **Date range:** `start_date` / `end_date` (from `parseDateRange`) drive every call. No comparison period: the only
  caller passes none and the card shows no delta.
- **Model:** the v2 report's `model` filter, by the names it accepts (`PROFOUND_MODEL_BY_AEO`): ChatGPT, Perplexity,
  Google Gemini, Google AI Overviews, Claude, Microsoft Copilot. Live 2026-12-08: the filter is echoed back and applied
  (ChatGPT alone gives ChatGPT's row of a `group_by: ['model']` call; two models give a figure between theirs).
  "Anthropic Claude", "Copilot" and "Gemini" are refused with 422 "Unknown model". A model the category does not track
  returns `data: []`, so an empty card, never every model's numbers. Avenue Z's category covers ChatGPT, Google Gemini
  and Google AI Overviews (`info.models`).
- **Cache key** = (client, `dateRange`, `compareRange`, model selection), version `v5-profound-sentiment-v2-coverage`.

## 6. Purity (nothing manipulated, no AI)

- **Zero AI/LLM calls.** No Glean, no model inference. Only Profound's shares and
  arithmetic: share, sort, top-N.
- **No fabricated values.** An empty period/model selection yields a `null`
  pill (the card shows "no data"), never a fake `0%`.
- v2 returns each metric as a named field, so no metric is read by position.

## 7. Back-test / validation (v1, July 2026: history)

These figures were taken from the v1 report and no longer reproduce; the v2 figures are in
`fb-065-sentiment-verification-contract.md`.

- **Internal consistency (passes):** all-models last-30 pill = **63.7%**
  (positive 5157 / negative 2937). The per-model pills (ChatGPT 61.5, Gemini
  63.1, Google AI Overviews 64.2, Perplexity 67.6) sum back to exactly this
  aggregate. Our `sumModelRows` reproduces it.
- **Right account/topics (passes):** the `topic` dimension returns AI Search,
  PR, TikTok Shop — Avenue Z's real tracked topics.
- **CAVEAT — the June PDF is NOT a numeric oracle.** Tina's example
  ("Positive 89.4%") came from Profound's **pre-rebuild** sentiment product with
  a ChatGPT + AI Search filter. The current API for that same window+filter
  returns 55.3%, and the theme vocabulary is entirely different (PDF: "Strong AI
  Visibility Gains"; API: "Thought Leadership", "Premium Pricing"). Profound
  publicly rebuilt Sentiment since then. **Source of truth going forward is the
  live Profound API; QA the numbers against Profound's current UI, not the PDF.**

## 8. Sources per theme (v2)

Profound's v2 report returns `cited_websites` per claim when grouped by claim. We show the first 5 after dropping blanks
and repeats, in Profound's order, which the API does not document, so the card does not call them "most cited". Some
claims come back with none; the card then says "Profound lists no web pages for this theme" and keeps the claim. The v1
card built these lists itself from `/v1/prompts/answers` (about 40 MB a period, answer-level attribution, top 12 by
frequency); that fetch is gone.

**Cache versioning discipline.** `getProfoundSentiment` is `cached(..., { version })`; bump `version` any time anything
downstream of the cache changes (fetch params, filter logic, response mapping), or the prior deploy's result is served
under the same key for up to an hour.

## 9. Containment (blast radius)

- Rendered by PR Influence for a client whose row has `profound_category_id`; one missing it or `peec_your_brand` gets
  the "not set up" card and no call (#698).
- The card is read-only and never crashes PR Influence: the section catches any fetch failure.

## 10. Degradation / error edge cases (every failure lands soft)

| Condition | Behavior |
|---|---|
| **Window wholly before 2026-07-14** | No call. "Profound's sentiment data starts on July 14, 2026; earlier dates have none." |
| **Window starting before 2026-07-14** | Data for July 14 on, with a note saying so. |
| **No classified sentiment** (`data: []`) | `null` pill, no-data card ("Try a wider date range or the all-models view."). |
| **A model the category does not track** | `data: []`, the same no-data card. |
| **Any fetch fails** (4xx, 5xx, timeout; 429 is retried in `profoundPost`) | The section catches it, logs it, and shows the no-data card. Known gap: that copy does not say it failed, and Profound's documented 503 `query_too_broad` asks to narrow the range while the card says "wider" (error-state follow-up, PR #707). |
| **A claim tied 50/50** | Dropped from both lists. |
| **A row with no claim name, or a non-finite metric** | Skipped, or read as 0. |
| **A cursor that never ends** | Stops at 10 pages, with a warning naming the client. |

`noData` in `sentiment-insights.tsx` is the gate: `!data || data.positivePct === null`.
