# AEO Opportunity Model: forecast length and other countries

Status: approved 2026-12-15, with the recommendations in section 8. Written 2026-12-15 against `origin/dev` at `1d782840`. Review history is in
`2026-12-15-aeo-opportunity-horizon-market-review-log.md`.

## 1. Goal

The brief lists country and forecast length as prospect details (p.2 class 1, `contract.ts:61,63`). The tool fixes both:
U.S. and 12 months. This spec makes both real inputs without changing a single number, label or saved version for a U.S.,
12 month opportunity. The only thing new on that page is the length picker.

Two PRs, each complete alone, in this order:

1. **PR 1, forecast length:** staff choose 6, 12, 18 or 24 months. 12 is the default.
2. **PR 2, country:** the pitch's own Peec country is used for Peec, Profound and Ahrefs. It is cut from `dev` after PR 1
   merges, because both edit the same lines of `contract.ts`, `gate.ts` and `presentation.ts`.

Neither goes to staging until Tina finishes her current round.

**Out of scope:** the branded PDF, share links, the corrected Renaissance sheet (issue 711), all-platform Profound demand,
currencies other than USD, rates that differ by country, and any edit to the Google Sheet.

## 2. What I measured

| Fact | Evidence |
|---|---|
| Every Peec project we have is U.S. | Read-only count, 2026-12-15 |
| The sheet's own formulas only work at 12 months. They always sum 12 rows and divide both exponents by the horizon (`Inputs!B9`) | Base case, 31.18% baseline, 1,652 demand: at 6 the sheet ends at 71.2% instead of 51.2%, at 24 it ends at 41.2% |
| `demandGrowth` already compounds by `month / 12` | `model.ts:92` |
| `report.months` is already stored and shown on the saved page | `presentation.ts:57`, `preview.tsx:260,268` |
| Drafts and versions store the prospect, inputs and evidence as JSON, so no migration is needed | `drafts-store.ts:54`, `store.ts:24` |
| Kept Profound volumes are already keyed by region | `profound.ts:16-18` |
| Peec countries are two-letter codes and the UK is `GB`. A project has one `country_code`, each prompt has its own country | Peec docs, List Projects and List Prompts, read 2026-12-15 |
| Profound takes ISO alpha-3 codes, except the UK, which is `UK` both ways (T1). Not every country is covered. Countries other than the U.S. start in January 2026 | Profound docs, Keyword Volume and Prompt Volumes FAQ, read 2026-12-15 |
| Ahrefs takes lowercase two-letter codes | Ahrefs docs, Keywords Explorer overview, read 2026-12-15 |

**Unverified:** any real non-U.S. pitch end to end, since none exists. T1 (section 7) settled which countries return ChatGPT
volume in Profound.

## 3. PR 1: forecast length

### 3.1 Data

- `model.ts`: `HORIZONS = [6, 12, 18, 24] as const`, `type Horizon`, and `DEFAULT_HORIZON = 12`. `MODEL_MONTHS` goes away.
  The 12 in annual growth becomes its own constant, `MONTHS_PER_YEAR`.
- Forecast length lives with the **assumptions**, not the prospect: `horizonMonths` on `Assumptions` and `DraftInputs`. A saved
  opportunity's prospect is read only (`step-prospect.tsx`, `readOnly`), and a new version must be able to change the length.
- **12 is stored as no field at all.** The schemas accept 6, 12, 18, 24 or nothing, and drop a 12. One helper,
  `horizonOf(inputs)`, returns the length and is the only reader. So a 12 month save has the same bytes and fingerprint as
  today, every stored draft and version reads as 12, and a tab left open across the deploy still saves.
- Any other value is refused by the schema, like any bad input today.
- Two places rebuild the inputs field by field and must carry the length: `valuesOf` (`step-results.tsx:52-59`), which feeds the
  panel, gate, report and save, and `draftInputsOf` (`inputs.ts`). A dropped length would read as 12 and pass every check.
- `draftInputsOf` carrying it means "Make a new version" starts on the saved version's length.

### 3.2 Math

For length `H`, with months `m` from 1 to `H`:

- Demand in month `m` = starting demand x (1 + annual growth)^(m / 12). Unchanged: growth is annual whatever the length.
- Visibility in month `m` = min(100%, today + lift x m / H). The full lift is reached in month `H`.
- Exposure, visits, customers and both dollar figures sum months 1 to `H` as today.
- A topic's average month = starting demand x Base lift x (H + 1) / (2H).

`projectScenario` and `baseTopicPriority` take the length as a required argument, so no caller can forget it.

Reference numbers, worked out in Python apart from the app. Renaissance totals, 20 point Base lift, $1,000 LTV, $4 CPC. The
12 month row equals `model.test.ts`.

| Months | Final visibility | Exposure | Visits | Customers | Commercial value | Search value | Topic factor |
|---|---|---|---|---|---|---|---|
| 6 | 51.1845% | 1,332.18 | 85.26 | 9.72 | $9,719.57 | $341.04 | 0.583333 |
| 12 | 51.1845% | 2,825.42 | 180.83 | 20.61 | $20,614.26 | $723.31 | 0.541667 |
| 18 | 51.1845% | 4,725.29 | 302.42 | 34.48 | $34,475.72 | $1,209.67 | 0.527778 |
| 24 | 51.1845% | 7,128.27 | 456.21 | 52.01 | $52,007.85 | $1,824.84 | 0.520833 |

Two things this means, both for Tina to agree (section 8): a longer forecast reaches the same lift more slowly, and 18 and 24
months assume the 47.5% yearly growth continues into a second year.

### 3.3 Screens

| Place | Today | Change |
|---|---|---|
| Assumptions, top of "You set these" | none | "Forecast length", four choices, 12 selected. Saved by the same queue as the lifts |
| Assumptions heading (`messages.ts:85`) | Visibility lift by month 12 | Uses the chosen month |
| Lift guidance from the sheet (`config.guidance.lift`) | may say "by month 12" | When the length isn't 12, the exact words "month 12" show as "month H". Display only. Other wording is untouched |
| Prospect line (`step-prospect.tsx:260`) | 12-month model. | Uses the draft's length. A new opportunity says 12, as today |
| Comparison column head (`messages.ts:190`), Results and saved page | 12 months | Uses the chosen length |
| Topics note (`messages.ts:201`), Results and saved page | the 12-month totals | Uses the chosen length |
| Results and saved page panel, "You entered" | none | One line, "Forecast length: H months", only when the length isn't 12, so pages saved today don't change |
| Methodology line 3 (`presentation.ts:279`) | across 12 months | Uses the chosen length |
| Chart | 13 points | `H + 1` points. Labels must stay readable at 375 px with 25 points |
| Hub row | Base: $412K modeled value | Adds "24 months" when the length isn't 12, so two rows aren't compared as equals |

`preview.tsx:147` ("months 1-12") stays: it only shows for versions saved before topics existed, all 12 months.

### 3.4 Checks on every result

- Contract: `horizonMonths` is one of `HORIZONS`, and a ramp month is 0 to 24. `CONTRACT_VERSION` goes to 1.1.0 and the YAML is
  regenerated.
- Gate: the recount, the topics recount and `ramp_points` use `horizonOf(inputs)`. The ramp must have exactly `H + 1` points.
  Rule text says "one point per month plus today" in place of "13".
- Saved version schema: `report.months` is one of `HORIZONS`, equals `horizonOf(inputs)`, and each scenario has `months + 1`
  points. A mismatch is refused on save and fails to open.
- Sheet sync and the sheet comparison stay at 12 (`parse-inputs.ts:204`, `parity.ts`). The sheet can't check other lengths, so
  the reference table above does.

## 4. PR 2: country

### 4.1 Where the country comes from

**The pitch sets it. Staff see it and can't change it.** Peec only has answers for the country the pitch ran in, so a dropdown
could only create a mismatch. A pitch with no country reads as U.S., as today (`peec.ts:80`).

`lib/aeo-opportunity-model/markets.ts` holds one row per supported country: our code (Peec's), name, Profound code, Ahrefs code,
the words for the Ahrefs line, and the first Profound month. Starting rows:

| Code | Name | Profound | Ahrefs | Ahrefs line | First Profound month |
|---|---|---|---|---|---|
| US | United States | USA | us | U.S. average monthly search volume | no new limit |
| GB | United Kingdom | UK | gb | UK average monthly search volume | 2026-01 |
| CA | Canada | CAN | ca | Canada average monthly search volume | 2026-01 |

A finished pitch in a country with no row stays out of the list, as today, and the server logs how many were left out and their
country codes (no names).

### 4.2 Flow

1. `listPeecPitches` and `readPeecPitch` return the pitch's supported market. `openPitchAction` returns it and step 1 shows the
   country's name.
2. Every Peec report and the prompt filter in `vendors/peec.ts` use the pitch's market in place of `COUNTRY`. Prompts in other
   countries inside the same project stay out, as non-U.S. ones do today.
3. `prospect.market` (draft, request and saved version) accepts the codes in `markets.ts`.
4. `loadEvidence` gets the draft's market. Before any Profound or Ahrefs call it refuses when:
   - the pitch's market isn't the draft's: "This pitch's country is {country}. Start a new opportunity to use it."
   - the Profound month is before the country's first month: "Profound has no {country} data before January 2026. Pick a later month."
5. `readMappedDemand` passes the market to Profound (`regions`, response check, settings key) and Ahrefs (`country`, response
   check). A row for any other country is refused, as today.
6. `profound.region` is the record of the country and accepts the codes in `markets.ts` in both places it's defined: the evidence
   (`evidence.ts:53`) and the saved version's source (`presentation.ts:68`). `buildEvidence` writes the market's code in place of
   the fixed `'USA'` (`evidence.ts:125`). No field is added, so signed evidence in today's drafts still verifies.
7. `liveReportSource` takes its country name and Ahrefs line from the market. The U.S. strings are byte for byte today's.
8. The sample is always U.S.

### 4.3 Checks

- Contract: `market` is one of the codes. `CONTRACT_VERSION` goes to 1.2.0 and the YAML is regenerated.
- New gate rule `market` (error): the prospect's country matches the evidence's Profound region, and the sample is U.S. It runs
  on Results and again on save.
- The hub row shows the country when it isn't the U.S.
- The sheet must still say `US` (`parse-inputs.ts:209`): it holds the U.S. demo.

### 4.4 What stays U.S. or global

- LTV and CPC stay in USD for every country.
- The four fixed rates apply to every country. Outside the U.S., the last methodology line (`presentation.ts:280`)
  ends with "The fixed rates are the same for every country." It stays 4 lines, which the saved schema requires
  (`presentation.ts:52`). The panel keeps each rate's source.
- The AI term prompt has no country in it (`suggest.ts`, `SYSTEM`) and isn't changed. I've only judged it on English questions,
  so the starting countries are English speaking.

## 5. Edge cases

| # | Case | What happens | Mark |
|---|---|---|---|
| 1 | Draft or version saved before this ships | Reads as 12 months and U.S., same numbers | fix |
| 2 | Tab open across the deploy | A 12 month U.S. save still matches. The old tab can't send another length | fix |
| 3 | Length changed on Assumptions, then Back or Results at once | Same save queue as the lifts, so it isn't lost | fix |
| 4 | Two versions of one opportunity with different lengths | Allowed. Each page and the hub row names its length | fix |
| 5 | Lift hits 100% before the last month | Capped from that month on, with today's cap line | fix |
| 6 | Code rolled back after a 24 month or UK version was saved | Saved versions are kept but won't open until we roll forward. Drafts are at risk: old code reads a 24 month draft as 12 and its next autosave erases the length (`drafts-store.ts:74-80`), and it tells staff to delete a UK draft (`DRAFT_CORRUPT`) | fix, see 5.1 |
| 7 | Profound has no volume for a term in that country | Missing, then Ahrefs for that same country, as today | fix |
| 8 | Profound returns another country's rows | Refused, `invalid_response` | fix |
| 9 | A pitch's country changes in Peec after a draft exists | Refused before any paid call (4.2). Check matches refuses it too, so nobody checks matches that can't be used | fix |
| 10 | Same term in two countries | Separate kept volumes, since the settings key holds the region | fix |
| 11 | A pitch mixes countries | Only the pitch's country counts. Nothing on screen says others were left out | file |
| 12 | Vendor timeouts, retries and limits | Unchanged | decline |
| 13 | Secrets or prompt text in logs | New lines carry codes and counts only | fix |

### 5.1 Rolling back

Prefer a fix forward. If a rollback can't be avoided, each PR's description carries these steps:

1. List the ids of drafts and saved versions with a length other than 12 or a country other than U.S. (read only, ids only).
2. Tell staff not to open or delete those drafts. Tell them not to quote the hub's figure for those saved versions either: the old
   hub shows a 24 month total without saying it's 24 months, and the version won't open.
3. Roll back, fix, roll forward, then tell staff they're clear. The saved versions themselves need nothing and open again.

## 6. Tests, written first

**PR 1**
- The reference table in 3.2, all three scenarios and the topic factor. Low and High expected values come from the same Python.
- A 12 month U.S. presentation's fingerprint equals a literal captured from `dev` before the change, for the sample and for live
  evidence.
- A sent 12 is stored as absent. 6, 18 and 24 are kept. 0, 7, 12.5, 36 and "24" are refused.
- A version and a draft stored without the field open as 12.
- Save rebuilds the same hash for each length. A version whose `months` and inputs disagree is refused.
- The gate passes each length and fails a ramp one point short, one point long, or built for another length.
- Every label in 3.3 at 12 (exactly today's text) and at 24. The guidance swap leaves other text alone.
- A draft stored at 24 shows 25 points on Results, its save request carries 24, and the saved version says 24.
- "Make a new version" keeps the length. Changing it autosaves.
- The sheet comparison gives the same result as before the change.

**PR 2**
- For each country, the exact code sent to Peec, Profound and Ahrefs, and a wrong-country answer refused.
- The U.S. requests, settings key, labels and fingerprint are byte for byte today's.
- The fixed rates sentence shows for UK and not for U.S., with 4 methodology lines both times, and the version saves.
- Both refusals in 4.2 make zero Profound and zero Ahrefs calls.
- A pitch with no country is U.S. An unsupported country isn't listed and is logged by code and count.
- A UK version saves, reopens, and starts a new version, with its country kept at each step.
- The gate's `market` rule fires on a mismatch and on a non-U.S. sample.
- Today's stored drafts, versions and signed evidence still open and verify.

**By hand on staging, after Tina's round:** one saved version at each length, checked against a separate calculation, at desktop
and 375 px. Then one U.S. pitch before and after PR 2 with the same evidence, which must give the same numbers.

## 7. Trial before PR 2

**T1. Which countries return ChatGPT volume in Profound?** One Profound call: one common keyword, last full month, `regions` left
out, which returns every country. It uses 1 of the 1,000 keywords a day.

**Ran 2026-12-15** (`docs/findings/2026-12-15-aeo-profound-countries.md`). 38 countries came back, including all three starting
countries. The UK came back as `UK`, not the alpha-3 `GBR`. Two more requests on 2026-12-16 settled it:
send `UK`, which answers `UK`, and `CAN` answers `CAN`. Both have January 2026.

No trial is needed for PR 1: section 3.2 already has the numbers.

**What "done" can mean for PR 2.** Without a real non-U.S. pitch, the proof is tests plus T1. The first real one gets its
visibility and demand checked against the Peec, Profound and Ahrefs dashboards before it's shown to a prospect.

## 8. Decisions, approved 2026-12-15

| # | Question | Decision |
|---|---|---|
| D1 | Which lengths? | 6, 12, 18 and 24, with 12 the default |
| D2 | When is the full lift reached? | In the last month of the chosen length, as the sheet's "by month 12" works at 12 |
| D3 | Does yearly growth continue past month 12? | Yes, at the same rate. The methodology already states the rate and its source. Tina confirms before an 18 or 24 month forecast is shown to a prospect |
| D4 | Which countries first? | U.S., UK and Canada. T1 ruled none out |
| D5 | Same fixed rates in every country? | Yes, with the line in 4.4, until the team has country rates |
