# AEO Opportunity Model: the three changes from the 2026-12-16 new business call (design)

Date: 2026-12-16. Status: in review. Source: the new business call of 2026-12-16 and Tina's three notes from it. No code is changed by this document.

File and line references are to `dev` at `eec8ffef`. This repo is public, so the call is cited by time only and no prospect is named. The
transcript and Tina's notes go to the reviewer separately.

## 1. What was asked, and where it lands

| # | Tina's note | Call | What changes | PR |
|---|---|---|---|---|
| 1 | Pre-populate low, medium and high from the data. They can still edit | 16:10 to 16:49 | Blank lifts open filled in (section 3) | A |
| 2 | Make the modeled commercial value the added value | 17:05 to 18:51 | It is renamed "Incremental modeled value". The math is already the added value (section 4) | B |
| 3 | Make assumptions and sources open and close | 19:43 to 20:32 | The panel becomes a section that starts closed, and the PDF leaves it out (section 5) | C |

The PRs are independent: each is cut from `dev` and builds and passes on its own. A can merge any time. I'll merge B before C, so the PDF never says "the
entered LTV" with no LTV on it (4.1).

**Does not change:** any formula or figure, the shape of what is saved, versions already saved, the evidence and its signature, the data contract
and gate rules, the model sheet, and what the app reads from Peec, Profound or Ahrefs. No migration and no new vendor call.

**Raised on the call, not in this spec:** topics (already built, they need topics in Peec, called phase two on the call), ChatGPT traffic from GA4 (an
idea for later), the repeated figures (change 3 closes the longest repeat, and nothing else was asked for), and whether "Room to grow" is right (it is: 100%
minus today's visibility, `step-assumptions.tsx:55`. The gap to competitors has its own line).

## 2. What was measured (2026-12-16, read only, no vendor calls)

| Fact | Evidence |
|---|---|
| A new draft starts with the three lifts blank. The model's lifts show only as a suggestion line | `drafts-store.ts:43`, `step-assumptions.tsx:175-176,333` |
| The gap to the top tracked competitor is already worked out: its visibility minus the brand's, never below 0, to one decimal | `competitorRoom`, `evidence.ts:164-171` |
| That gap is never more than the room to grow | Checked over the whole range of both, 0 cases |
| It exists only once evidence is loaded, and a pitch draft can't open Assumptions without evidence | `draft/[draftId]/page.tsx:55-60` |
| Exposure counts only visibility above today's, and value is that exposure times the visit rate, the conversion rate and LTV | `model.ts:129-143` |
| It did from the first version that could be saved, so every saved version's value is already the added value | `model.ts` at `2101eb88` |
| The value's name is stored in each version's headline. The comparison and topics tables take theirs from code | `presentation.ts:265-269`, `preview.tsx:63-66`, `messages.ts:216-219` |
| Only two places show the stored headline: the saved page with its PDF, and the hub row | `preview.tsx:202`, `hub.tsx:40-43` |
| The saved page already takes a name from code when older versions store an older one | `Summary`, `preview.tsx:178-185` |
| The panel is always open on Results and the saved page. Only "How it's calculated" inside it opens and closes | `sources-panel.tsx:57-99`, `step-results.tsx:398`, `preview.tsx:167` |

## 3. PR A: the lifts open filled in

### 3.1 The rule

One pure function, `suggestedLifts(rival, today, modelLifts)`, in a new `lib/aeo-opportunity-model/suggested-lifts.ts`.

- `rival`: what `competitorRoom` answers, or null for the sample. `today`: today's visibility, 0 to 1. `modelLifts`: `config.lifts`, from the model sheet.
- With no evidence (`today` is null, a route the page already closes) it is not called, nothing fills and the line reads as today.
- Answer: `{ from: 'pitch' | 'model', capped: boolean, lifts: { Low, Base, High } }`, each in points with at most one decimal (or the sheet's own two).

| Case | `from` | High | Base | Low |
|---|---|---|---|---|
| A competitor is ahead: `rival.points` above 0 | `pitch` | `rival.points` | two thirds of it | one third of it |
| Everything else: the sample, none tracked, report unavailable, none seen, or the brand is level or ahead (`points` is 0) | `model` | the sheet's High | the sheet's Base | the sheet's Low |

- Thirds are rounded to one decimal. Low is at most Base and Base at most High for every gap from 0.1 to 100 (all 1,000 checked).
- No lift is more than the room to grow, rounded **down** to one decimal (an exact tenth stays: 20 at 80% today). `capped` says whether that changed a `model` lift.
  In the `pitch` case it caps High before the thirds are taken, and only matters when the top competitor is at or near 100%. The room shown on screen is rounded to the nearest tenth, which can
  land just past 100% and wrongly show the cap warning (4,795 of 10,001 values checked). Rounded down, 0 of 100,001 did.
- Example: today 14.4%, top competitor 50%, gap 35.6. High 35.6, Base 23.7, Low 11.9.

The call set High (the gap) and said Low is conservative. It did not give numbers for Low and Base. Thirds are the sheet's own proportions (10, 20, 30).

### 3.2 When it fills

`AssumptionsBody` starts its `inputs` state (`step-assumptions.tsx:176`) with the suggestion **only when all three stored lifts are blank** (empty after trimming, the fields' own rule, `:44`). Anything typed,
even one field, and anything copied from a saved version (`app/tools/new-business/aeo-opportunity-model/page.tsx:60-61`) is left as it is.

Opening the step writes nothing. The filled lifts reach the draft with the first edit of any field (`change`, `:210-215`) or with See results (`:255`), as every
input does today. A draft left before either stays blank and fills again when it is next opened, from the evidence it has then.

### 3.3 What the person sees

| Element | Text |
|---|---|
| The suggestion line (`:333`), `from: pitch` | `Suggested from this pitch: Low 11.9, Base 23.7, High 35.6. High matches the top tracked competitor.` |
| The same line, `from: model` | Today's words: `Suggested from the model: Low 10, Base 20, High 30.` |
| The same line, when the cap changed a lift | `Suggested from the model, kept to the room to grow: Low 10, Base 15, High 15.` |

The line always shows the current suggestion, so after an edit or a new Get evidence the person can compare. The fields stay editable, "required" stays, and See
results still needs LTV and CPC.

**One warning has to change.** Today any lift above the gap is marked "it would pass the top tracked competitor" (`:236-242`). When the brand already leads, the
gap is 0, so all three suggested lifts would open with that warning, and it would be false: the brand is already past them. So the competitor mark shows
only when the gap is above 0. The room to grow mark is unchanged.

**Stays as it is:** the panel lists the lifts under "You entered". A person sees them, can change them, and moves on with See results, and the brief (p.2) calls
them user-entered. The gate and contract read them as that too.

### 3.4 What this replaces

My 2026-12-09 decision (item A, pinned in `step-assumptions.test.tsx:277-284,301-314`) that the suggestion is never typed in. Tina asked for the opposite.

## 4. PR B: "Incremental modeled value"

### 4.1 The words

| Where | Now | New |
|---|---|---|
| Headline on Results, saved page and PDF (`presentation.ts:266`) | Modeled commercial value | Incremental modeled value |
| Line under it on the saved page and PDF (`presentation.ts:266`, `preview.tsx:43`) | Scenario estimate using the entered industry average LTV. | Added value on top of today's visibility, using the entered LTV. |
| Scenario comparison, all three (`messages.ts:267`) | Modeled commercial value | Incremental modeled value |
| Topics table, all three (`messages.ts:218`) | Base commercial value (monthly, directional) | Base incremental modeled value (monthly, directional) |
| How it's calculated (`presentation.ts:297`) | Commercial value uses the industry average LTV. | Incremental modeled value uses the entered LTV. |
| Hub row | $X modeled commercial value | $X incremental modeled value |

**The PDF's line prints the amount** (my decision, 2026-12-16, from Paul's review), since C takes the LTV off the PDF and nothing else there shows it: `Added value on
top of today's visibility, using an LTV of $220.` (Changed after Paul's review of #822: these lines said "industry average LTV", which is untrue when staff
enter the client's own, as `Inputs!E20` tells them to.) The amount is the version's own `inputs.lifetimeRevenue`, which is never blank when the headline is
the value. It is never rounded: `showDollars`, without the cents when they are .00, so $220 and $220.50. `Projection` gets it through one optional prop that
only the PDF passes, as `chartHeight` is today. Results and the saved page keep the line in the table, and nothing stored changes.

Results shows no line under its headline today (`step-results.tsx:337`). It will show the headline's own line when it has one, as the saved page does. With no
monthly demand the headline is "Modeled visits" with no line (`presentation.ts:265-269`), and that stays.

The name is one constant, `COMMERCIAL_VALUE` in `messages.ts`, and `presentation.ts:266` reads it instead of its own copy. The line is a second constant beside it.

**Stays as it is:** "Incremental AI exposure" and the caveat. Also "Modeled visits", "Modeled customers" and "Equivalent search value": they come from the same
incremental exposure, but the call and Tina's note named only the value. Field names in code, the contract, the
gate and the sheet (`commercialValue`, `revenue`) stay too: no reader sees them.

This departs from the brief on purpose: pages 2 and 4 say "modeled commercial value". The call and Tina's note are newer.

### 4.2 Versions already saved

They keep every stored byte and their fingerprint. Left alone, an old version's page would say "Modeled commercial value" in the headline and "Incremental modeled
value" in the table under it. So the two places that show a stored headline read it through one function, `shownHeadline({ label, detail? })`, which answers `{ label, detail? }`. The hub has
no detail and uses only the label.

- The stored label is exactly `Modeled commercial value`: show the new name and the new line. The math is true of those versions (section 2), and the saved page
  already labels their dollar figure "Industry average LTV", whatever the stored line called it.
- Anything else (search value, visits, the new name): show what was stored.

On the PDF, a version under either name gets the line with its amount (4.1).

**Versions already marked reviewed.** The PDF is drawn from current code, and `pdfBlock` (`pdf.ts:27-31`) only checks that a review exists, which is recorded once
(`store.ts:81-84`). So a version reviewed before these PRs prints the new name and line, and no assumptions and sources (section 5), without a second review. That is
accepted: every figure is the one the reviewer read.

The stored method text is not touched. An old version keeps "Commercial value uses the industry average LTV." inside "How it's calculated".

### 4.3 A tab open during the release

Save compares a fingerprint the browser and the server each build (`aeo-opportunity-model.ts`, `saveOpportunityVersionAction`), and the name is part of it. A
Results tab opened before the release should be refused with "The reviewed result has changed. Reload and review it again before saving." **Unverified,** since it
depends on which deployment answers an old tab: it could also fail with "Could not save the version. Try again.", or save the old name on the old one. All three are
safe. The inputs are already in the draft, so a reload and a second click save it, and an old name is shown as the new one (4.2). No code is needed.

## 5. PR C: assumptions and sources opens and closes

`SourcesPanel` without `print` becomes a `<details>`, closed when the page opens, with the heading "Assumptions and sources" and an arrow as its
`<summary>`. It is the native element the saved page already uses (`Details`, `preview.tsx:48-61`), so it works by keyboard with no state of our own.

- Where: Results and the saved page, both through `SourcesPanel`. The section stays a named region, so it can still be found by its name when closed.
- Inside, nothing changes: the three groups, every line and source, and "How it's calculated", which still opens on its own.
- **The PDF leaves it out** (my decision, 2026-12-16). The PDF's reader is the prospect (`sources-panel.tsx:54-57`), and at 20:08 the call treated the panel as
  context for staff. So the last block of `report-pdf.tsx` (`:48-58`) goes: the panel, and for a version with no panel data, the Saved assumptions and
  Methodology printed in its place, which say the same things. `SourcesPanel`'s `print` option and `ENTERED_BY_US` then have no user and go too.
- What the PDF loses: the observed evidence lines, the entered lifts and CPC, the LTV's own row, the four fixed rates and how it's calculated. All of it stays on the saved page.
  What it keeps: the headline figures, the projection with its caveat, evidence note and the LTV in its line (4.1), the comparison, the topics, and any note about old sources. The brief's
  panel (p.4) is for the results screen, and it asks only for a "concise" branded export.
- The caveat and the evidence note sit under the chart, outside the panel, so closing it hides neither. The fixed rates stay open on Assumptions (`step-assumptions.tsx:355-375`), which
  keeps them "visible and attributable" (brief p.2). "Saved assumptions" on the saved page stays, so the lifts, LTV and CPC can be read with the panel closed. On
  Results the lifts still show above the chart, and LTV and CPC are one click away. That is accepted.
- The gate checks the panel's entries, not whether it is open, so a save is unaffected.
- A version with no panel data keeps its Methodology section, which already opens and closes (`preview.tsx:168`).

## 6. Edge cases

| Case | What happens |
|---|---|
| Very small gap, such as 0.1 | Used as it is: High 0.1, Base 0.1, Low 0, so Low's value is $0. Valid, and the person types over it. The gap is the ceiling, as the sheet's own note says. A brand level with the leader gets 10, 20, 30 instead |
| Very large gap, such as 60 | Used as it is: 20, 40, 60. No cap was asked for. The sheet's guidance under the fields still says to be conservative |
| Evidence loaded again after the lifts were saved to the draft | The lifts stay, filled or typed: a draft stores the values and not where they came from (`drafts-store.ts:30-36`), and new evidence never touches them (`:94-99`). This will be common, since a save needs evidence under a day old (`aeo-opportunity-model.ts:216`). The suggestion line shows the new numbers right under the fields. If the gap shrank but is above 0, a lift above it is marked |
| A new version made from a saved one | The same: its lifts are copied (`app/tools/new-business/aeo-opportunity-model/page.tsx:60-63`) and its evidence is loaded fresh |
| A line saying the lifts differ from the suggestion | Not added. It would show after every deliberate edit, and the current suggestion is already right under the fields |
| The person clears one lift | It stays blank and asks for a value, as today |
| The person clears all three, leaves and comes back | They fill in again |
| Results opened by link with blank lifts | Unchanged: it asks for each lift. Only Assumptions fills |
| The model sheet can't be read | `config.lifts` is the built-in 10, 20, 30, as today |
| The draft is held for a newer row, or someone else changed it | Unchanged: the fields are read only and nothing is sent |
| An old version with no LTV | Its headline is not the value, so it shows as stored, on the PDF too. If that is search value, its line names a CPC the PDF doesn't print. New versions can't reach this, since LTV is required |

## 7. Tests (written first)

| PR | Test |
|---|---|
| A | `suggestedLifts`: a gap, each of the five `model` cases, the cap at 70%, 80%, 85%, 90% and 100% today, gaps 0.1 and 100, and order plus one decimal over every gap |
| A | Blank lifts (spaces count as blank) open filled for a pitch with a competitor ahead, for each competitor state, and for the sample, with the right one of the three suggestion lines |
| A | A pitch draft with no evidence: the lifts stay blank and the line reads as today |
| A | One typed lift, or a version's copied lifts: nothing is filled |
| A | Opening and leaving sends no write. A first edit to LTV saves the filled lifts with it. See results sends them |
| A | A leading brand opens with no warning. With a gap above 0, a lift above it is still marked. The room mark still shows in every state |
| A | Replaced: the item A tests that say a blank draft stays blank (`step-assumptions.test.tsx:277-284,301-314`) and the blank-field tests that start from three blank lifts (`:575-608`). Kept: `:286-299`, `:610-616` and `:618-624` |
| B | Each text in 4.1 on Results, the saved page, the PDF and the hub, and the old name nowhere in them for a new version. "How it's calculated" is checked on Results and the saved page only, so this holds whether or not C is in |
| B | The PDF's line has the amount: $220 for 220, $220.50 for 220.5, $1,250 for 1250, for a new version, an old one and a sample. Results and the saved page show no amount in theirs |
| B | No monthly demand: the headline on Results is "Modeled visits" with no line |
| B | An old stored version, with the line used before 2026-12-09 and the one after: new name and line on the saved page, PDF and hub, and the object handed in is unchanged |
| B | An old version whose headline is search value or visits shows it as stored |
| B | The browser's and the server's fingerprints still match (the save action's own test), and every figure is equal before and after |
| B | Updated on purpose: the pinned hashes in `presentation.test.ts:25-28,71,202`. They hash a newly built version, and new versions store new words. Versions already in the database keep their bytes, which a new test proves by reading one with the old words back unchanged. The comment at `:201` says the hash never moves, so it is rewritten |
| B | Updated on purpose: the two version hashes in `markets-unchanged.test.ts:56-57`, whose comment (`:8-10`) says never to just update them. The reason they move is known here: the new words are in every newly built version. The comment is rewritten for those two. The evidence and signature hashes (`:46-48`) must not move |
| B | Updated for the new words: `presentation.test.ts:50,265`, `preview.test.tsx:98,104,125,272`, `step-results.test.tsx:74,168,225,241`. The hub tests that store the old name (`hub.test.tsx:97-115`) become the old version cases |
| C | Closed at first on Results and the saved page, opens with every line, and the region keeps its name |
| C | The PDF has no Assumptions and sources, Saved assumptions or Methodology, for a live version, one saved without its rates, and a sample. Everything else in it is the same, caveat and evidence note included |
| C | Replaced: the PDF's panel tests (`report-pdf.test.tsx:133-154`), and the panel's part of `:156-163` and `:165-181`. Updated: `:78`, which finds "24 months" in the panel, reads it from the scenario comparison's column heading |
| C | Updated to open the panel first: `sources-panel.test.tsx:64-74`, `step-results.test.tsx:250-252,274-281,606-617`, `preview.test.tsx:310-319,344-346,374-376` |
| All | `npm run type-check`, the full suite, and a read-only look at a saved version, a sample and its PDF on a local build. The longer topics heading is checked in the PDF |

Docs in the same PRs: the traceability rows for the lifts, the value's name, the panel and the PDF (`docs/qa/aeo-opportunity-model-traceability.md`).
PR C also marks what it replaces in `2026-12-16-aeo-opportunity-pdf-design.md`: `:32`, `:36-37`, `:39-43`, `:91` and `:93-94`, the panel, its stand-in and "Entered by Avenue Z".

**Rolling back:** each PR reverts on its own. After reverting B, a version saved with the new name shows that name in its headline and the old one in its tables.

## 8. Settled, nothing open

| Question | Answer |
|---|---|
| Should the prospect's PDF keep assumptions and sources? | No, for now. My decision (section 5) |
| Are one third and two thirds of High right for Low and Base? | Yes. The call asked for a conservative Low under a High at the gap (16:10), and those are the proportions of the sheet's 10, 20 and 30. The fields stay editable |
| Should a small gap use 10, 20 and 30? | No. The sheet's own note makes the gap the highest lift possible (`sheet/fixtures/inputs-2026-12-08.json:16`) |
| Should visits, customers and search value say "incremental"? | No. The note and the call named only the value (18:01). "Consistent throughout" (18:51) is met by the new name everywhere the value shows |
