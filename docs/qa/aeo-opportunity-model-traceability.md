# AEO Opportunity Model: brief, code and workbook map

What this is: every requirement in the brief, the code that does it, and the workbook cell it comes from. Written
2026-12-08 against `origin/dev` at `4607c78a`. No code is changed in this doc.

Refreshed 2026-12-09 for Paul's review of #720 (items 7, 8 and 10): every file and line in sections 1, 3, 4, 5 and 7 now
cites `feat/aeo-opportunity-hub`, and section 5's statuses include the hub work. Section 2 and section 6's Evidence column
still describe `origin/dev` at `4607c78a`, where they were found.

Sources, read in this pass:
- **Brief:** "AEO Opportunity Model: Product & Build Brief" (PDF, 6 pages). Cited as `brief p.N`.
- **Workbook:** [AEO Opportunity Model sheet](https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit),
  formulas read cell by cell (read-only). Cited as `Tab!Cell`.
- **Code:** `origin/dev`. Cited as `file:line`.

How each claim was checked: the workbook formulas were typed literally into a throwaway script and run against the
real `model.ts` and `evidence.ts` from `origin/dev` (section 2). Anything not proven that way says so.

Status words: **Met** (code and proof cited). **Partly** (what is missing is named). **Not met** (named, with what fixes
it). **Differs on purpose** (the brief line that asks for it is cited).

## 1. The math, cell by cell

| Output | Workbook formula | Code | Check |
| --- | --- | --- | --- |
| Current visibility | `Summary!B8` = `AVERAGE('Model Data'!E5:E104)` (blanks skipped, zeros counted) | `vendors/peec.ts:198` mean of observed prompts, zeros kept (`:188` drops only a prompt with no reading) | Same rule. Now Sports live read matched Peec's report, 14.3861% (plan `2026-12-03-aeo-opportunity-model-tool.md:188`) |
| Per-prompt visibility | Typed in from a Peec export (`Peec Snapshot!E`) | `vendors/peec.ts:183` visible chats / total chats | Matched Peec's own report on Now Sports (same plan line) |
| Demand source | `Model Data!L5`: Profound if a number, else Ahrefs, else Missing | `model.ts:36-45` | Same in all 5 test cases (section 2) |
| Ahrefs factor | `Model Data!Q5` = volume x `Inputs!B17` (20%) when not Profound | `model.ts:69`, rate from the synced config (row "Four fixed rates") | Same |
| Shared demand split | `Model Data!N5` = the term from `H5` when present, else `J5`. `O5` = 1 / count of rows with the same `N5` | Pools by source and term (`model.ts:57`), split evenly (`:69-70`), keys normalized by `evidence.ts:177` | Same when each pooled text has one source, which covers all 5 cases. Differs on purpose when one text is a Profound term in one row and an Ahrefs keyword in another, and after the app's Ahrefs fallback (section 4) |
| Starting monthly demand | `SUM('Model Data'!Q5:Q104)` | `model.ts:83-84` | Same |
| Demand coverage | `Summary!B9` = prompts with demand above 0 / all prompts | `model.ts:80-81`, shown at `presentation.ts:231` | Same in all 5 cases |
| Monthly demand | `Monthly Model!C5` = start x (1 + 47.5%)^(month/12) | `demandGrowth`, `model.ts:92`, used at `:116` | Worst difference 1.8e-16 across 7 cases x 6 outputs. `Monthly Model!C17` is now in the workbook check |
| Visibility ramp | `Monthly Model!D5` = MIN(1, baseline + lift x month/12) | `model.ts:109-112` | Same |
| Incremental exposure | `Monthly Model!E5` = demand x MAX(0, visibility - baseline), summed in `E17` | `model.ts:115-117` | Same |
| Visits | `F5` = exposure x `Inputs!B18` (6.4%) | `model.ts:118` | Same |
| Customers | `G5` = visits x `Inputs!B19` (11.4%) | `model.ts:119` | Same |
| Commercial value | `H5` = customers x `Inputs!B20` (LTV) | `model.ts:128` | Same |
| Equivalent search value | `I5` = visits x `Inputs!B21` (CPC) | `model.ts:129` | Same |
| Final visibility | `Monthly Model!D17` = month 12 | `model.ts:113` | Same |
| Topic priority score | `Topic View!E5` = demand x Base lift x 6.5/12 | `baseTopicPriority`, `model.ts:134-136`, per topic at `topics.ts:38` (D at `:37`, F at `:45`) | Same (541.67 both, demand 5,000, lift 20) |
| Four fixed rates | `Inputs!B16:B19` 47.5%, 20%, 6.4%, 11.4% | Read from the synced sheet config (`sheet/current.ts:68`). `MODEL_RATES` (`model.ts:11-16`) is the built-in fallback (`sheet/config.ts:25-26`) | Same values |
| Renaissance demo, Low | `Monthly Model!E17:G17` 1,412.7 / 90.4 / 10.3, `D17` 41.2% | `model.test.ts:48` | Reproduced: 1,412.71 / 90.41 / 10.31 / 41.18%. Base and High: `sheet/renaissance.test.ts`, on the workbook's own formulas |

## 2. How it was proven

A throwaway script typed the workbook's `Model Data` and `Monthly Model` formulas literally (including `SUMIF`,
`COUNTIF` and `ISNUMBER` behavior) and ran them next to `allocateDemand`, `groupEvidence` and `projectScenario` from
`origin/dev`. It ran 5 demand cases:

1. A Profound term shared by 3 prompts, with case and spacing differences.
2. A Profound term with no Profound data and one shared Ahrefs keyword.
3. The same, with only one prompt holding an Ahrefs keyword.
4. The same, with two different Ahrefs keywords.
5. The Renaissance shape: Ahrefs only, plus one unmatched prompt with no visibility.

It also ran 7 projection cases, including a 100% cap, all zeros and a 100-point lift. Demand and coverage
matched in all 5 cases, with one condition explained in W3 below. Projections matched to 1.8e-16. The script stayed in
the session scratchpad and was not committed.

Since then the repo has a read-only check that runs the workbook itself, on the sheet's own rates and lifts
(`scripts/aeo-model-sheet-parity.mts`, described in `docs/contracts/aeo-opportunity-model/README.md`). On 2026-12-09 it
read 136 cells: 115 passed, 0 failed, 21 not counted, each with the reason the sheet can't be compared yet. On 2026-12-16
`--corrected` filled the sheet's blank cells in memory and all 136 passed.

## 3. Where the workbook is wrong and the code is right

| # | Workbook | What it does | Code | Brief line that backs the code |
| --- | --- | --- | --- | --- |
| W1 | `Monthly Model!J5:W16`, `Model Data!R5:S5` | Base and High read `Inputs!C16:D21`, which are blank, so Base and High show "-" | One set of rates for all three scenarios, from the synced sheet config (`sheet/current.ts:68`), `MODEL_RATES` the fallback (`model.ts:11-16`) | p.1-2: four standardized values, "not per-prospect scenario controls" |
| W2 | `Monthly Model!H5:I17`, `Summary` | `Inputs!B20:B21` hold instruction text, so value cells show #VALUE! | Required: a blank is refused at Assumptions, never read as 0 (`inputs.ts:20-26`, `step-assumptions.tsx:319-328`). Without them the model returns null (`model.ts:128-129`), shown as a dash (`presentation.ts:135`) | p.5 priority 3: fix the #VALUE! cells. p.5: don't treat unavailable inputs as zero |
| W3 | `Model Data!I5`, `L5` | A Profound term with no Profound row makes `SUMIF` return 0, so the prompt counts as Profound 0 and never falls back to Ahrefs | Falls back to Ahrefs (`model.ts:42-43`) | p.5: Ahrefs is the fallback "when Profound demand is missing". The workbook only falls back if the analyst leaves `H` blank. With that, all 5 cases match exactly |
| W4 | `Topic View!D5:F7` | Reads blank Base rate cells, so every topic shows "-" | Uses the shared rates (`topics.ts:38`, `:45`, `baseTopicPriority` at `model.ts:134-136`) | Same as W1 |

## 4. Where the tool differs from the workbook on purpose

| Difference | Workbook | Code | Why |
| --- | --- | --- | --- |
| Market and horizon picked, not typed | `Inputs!B7` and `B9` editable | The country is the Peec pitch's: U.S., UK or Canada (`markets.ts`). The length is 6, 12, 18 or 24 months (`HORIZONS`, `model.ts`) | A typed country could disagree with the evidence, and the gate refuses that. `docs/superpowers/specs/2026-12-15-aeo-opportunity-horizon-market-design.md` |
| Evidence comes from APIs | Pasted into `Peec Snapshot`, `Profound Demand`, `Ahrefs Context` | Read live (`load.ts`, `vendors/`) | Decisions doc, "Evidence intake", `docs/official-feedback/aeo-opportunity-model-tool-decisions-for-approval.md:9` |
| Profound scope | Whatever the analyst pastes into `Profound Demand` | ChatGPT, the pitch's country and monthly rows only (`readProfoundVolume`, `vendors/profound.ts`) | The tool reads one platform, one country and one month, so a pasted mix can't creep in |
| Shared demand pools | One pool per text: `Model Data!N5` takes `H5` when present, else `J5`, and `O5` = `1/COUNTIF($N$5:$N$104,N5)`. So a Profound term in one row and the same text as an Ahrefs keyword in another share one pool. A row with `H5` always reads as Profound (`I5` is a `SUMIF`, a number even with no match, W3), so it stays in its `H5` pool | One pool per source and term (`model.ts:57`). After the app's Ahrefs fallback (W3) a row pools under its Ahrefs keyword | A Profound volume and an Ahrefs volume for the same text are different numbers, and a pool holds one volume (`model.ts:59-61` refuses a conflict) |
| Row limit | 100 prompts (`Model Data!5:104`) | 500 (`load.ts:11`) | More room. The math is the same |

LTV and CPC are not a difference: both are required, as in the workbook (section 3, W2).

## 5. Brief requirement by requirement

| Brief | Requirement | Code | Workbook | Status |
| --- | --- | --- | --- | --- |
| p.1-2 | Four rates fixed, visible, attributed, not editable | From the synced sheet config (`sheet/current.ts:68`), `MODEL_RATES` the fallback (`sheet/config.ts:25-26`). No field edits them. Read only with sources in Assumptions (`step-assumptions.tsx:336-338`) and the sources panel (`sources-panel.tsx:40`, `RATE_SOURCES` at `contract.ts:38`). Methodology `presentation.ts:270-275` | `Inputs!B16:E19` | Met |
| p.2 | LTV and CPC entered once, with source guidance | `step-assumptions.tsx:319-328`, guidance text `sheet/config.ts:28-30` | `Inputs!B20:E21` | Met |
| p.2 | Low/Base/High lift, set against competitors and headroom | Lift fields `step-assumptions.tsx:325`, guidance `:345`, competitor line `:48`, `:321`, mark `:250`. Blank lifts open filled in and stay editable (new business call, 2026-12-16): the gap to the top competitor, two thirds and one third of it, or the sheet's own lifts, `suggested-lifts.ts`, tested in `suggested-lifts.test.ts`, line `:344`. 100% cap line `step-results.tsx:344` | `Inputs!B15:E15` note, `Model Data!G` competitor visibility | Met (hub work, section 7, G2) |
| p.2-3 | Three input classes kept apart | Prospect `step-prospect.tsx:34-36`, Evidence `step-evidence.tsx`, Assumptions `step-assumptions.tsx` | `Inputs`, the three evidence tabs | Met |
| p.2 | Show source coverage and data freshness | Source periods `evidence.ts:255-257`. More than a day old `step-evidence.tsx:321-322`, `:397`. Old sources flagged on Evidence and Results (a Peec window ended over 30 days ago, a Profound month older than the newest full month, Ahrefs checked over 30 days ago): `freshness.ts`, `stale-notes.tsx` | `Peec Snapshot!H`, `Profound Demand!D` | Met |
| p.3 step 1 | Create an opportunity, save a draft or return to one | Fields `step-prospect.tsx:34-36`. Drafts `drafts-store.ts`, Continue from the hub `hub.tsx:266-268` | `Inputs!B4:B10` | Met (hub work, section 7) |
| p.3 step 2 | Flag missing, unmapped or incomplete evidence | Not matched group `evidence.ts:230`. Zero vs missing `model.ts:81-82`. Unchecked matches `match-table.tsx` | `Model Data!L` "Missing" | Met |
| p.4 step 3 | Clear which values are required and which are model-managed | Required marks `step-assumptions.tsx:304`, `:319`, `:325`, Set by the model `step-assumptions.tsx:336-338`. LTV and CPC required (`inputs.ts:20-26`) | `Inputs!E` notes | Met (hub work, section 7, G4) |
| p.4 step 4 | Current visibility and coverage | `presentation.ts:227`, `:231` | `Summary!B8:B9` | Met |
| p.4 step 4 | Low/Base/High side by side, selected one marked | Picker `step-results.tsx:289-291`, comparison `:333-362`, mark `:341` | `Summary!A19:F22`, `B7` | Met |
| p.4 step 4 | Final visibility and ramp | `step-results.tsx:316`, chart `:321` | `Monthly Model!D` | Met |
| p.4 step 4 | Exposure, visits, customers, value, search value | `presentation.ts:262-266`. The value is shown as "Incremental modeled value", not the brief's "modeled commercial value" (new business call, 2026-12-16): it counts only what is added on top of today's visibility. Older versions show the new name and keep their bytes, `shownHeadline` in `messages.ts`. The PDF prints the LTV used in the line under it, `pdfValueLine` | `Summary!B10:B14` | Met |
| p.4 step 4 | Topics contributing most | By Peec topic, `topics.ts:26-49`, table `step-results.tsx:367` | `Topic View!A4:F7` | Met (hub work, section 7, G1) |
| p.4 step 4 | Assumptions and sources panel, observed vs entered vs fixed | `sources-panel.tsx:32-44`, shown at `step-results.tsx:398` and `preview.tsx:167`. Closed at first, opens and closes (new business call, 2026-12-16) | `Method & Sources` | Met (hub work, section 7, G4) |
| p.4 step 5 | Switch scenario, results update, clean screenshare | `step-results.tsx:289-291` | `Inputs!B8` | Met (hub work, section 7, B1 to B3) |
| p.4 step 5 | A branded export to send after the call ("a useful next step") | Download PDF on a saved version: `pdf-button.tsx`, `app/api/export/aeo-opportunity-model/pdf/route.ts`, `report-pdf.tsx`. Not before the matches are checked and someone marks the version reviewed (`pdfBlock` in `pdf.ts`, `pdf-review.tsx`). It leaves out assumptions and sources, which stay on the saved page. Staff send it themselves | n/a | Met |
| p.4 | Fast, first pass with no analyst help | Suggested matches (`suggest.ts:130`), on only with `AEO_OPPORTUNITY_SUGGEST=1` (`suggest.ts:19`) | `Model Data!H` typed by an analyst | Met where the switch is on, which it is on staging. Off by default, so production types its matches until `AEO_OPPORTUNITY_SUGGEST=1` is set there |
| p.4 | Caveat next to results | `step-results.tsx:342`, `:382`, `topics-table.tsx:90` (above the table in the PDF, `:64`) | `Summary!A26:B29` | Met |
| p.5 | Don't fill in missing values or show them as zero | `presentation.ts:135`, `model.ts:128-129` | n/a (the workbook shows 0) | Met |
| p.5 | One-time snapshot, not a trend | One mean (`vendors/peec.ts:198`) | `Inputs!B10` | Met |
| p.5 | Profound first, Ahrefs fallback x 20% | `model.ts:42-43`, `:69` | `Model Data!L5,Q5` | Met (see W3) |
| p.5 | Split shared demand to avoid double counting | `model.ts:57-70` | `Model Data!N5:P5` | Met, pooled by source and term (section 4) |
| p.5 priority 1 | Model logic separate from the screens | `lib/aeo-opportunity-model/model.ts` holds no UI code | n/a | Met |
| p.5 priority 2 | Agreed input contract | `contract.ts`, gate rules `gate.ts:36`, `:106` | Tab headers row 4 | Met (hub work, section 7) |
| p.5 priority 3 | Fix #VALUE! before polish | W1, W2 | | Met |
| p.5 priority 4 | Renaissance plus one real prospect | `sheet/renaissance.test.ts`: both brands through the workbook's own formulas, all three scenarios. Live, with the blanks filled in memory: 136 of 136 cells (`docs/findings/2026-12-16-aeo-renaissance-corrected-workbook.md`). Now Sports live read (`2026-12-03-aeo-opportunity-model-tool.md:188`) | `Monthly Model!17` | Met. The team still has to agree the Renaissance LTV and CPC (issue 711) |
| p.6 priority 5 | Rates kept in one place | The synced sheet is the one source (`sheet/current.ts:68`). `MODEL_RATES` (`model.ts:11-16`) is only the fallback (`sheet/config.ts:25-26`) | `Inputs!B16:B19` | Met |

## 6. Gaps to close before Tina sees it again

The Evidence column cites `origin/dev` at `4607c78a`, where each gap was found. Section 7 cites the fix.

| # | Gap | Evidence | Brief |
| --- | --- | --- | --- |
| G1 | Topic priorities rank matched demand terms, not Peec topics. No topic visibility, demand or Base value column | `presentation.ts:165-168` vs `Topic View!B5:F5`. The plan asked for topic grouping (`2026-12-03-aeo-opportunity-model-tool.md:94`) | p.4 |
| G2 | Competitor visibility is never read or shown, so High can't be checked against the leader | Only hint text `preview.tsx:371`. Decisions doc said "Show the competitor gap where available" (`aeo-opportunity-model-tool-decisions-for-approval.md:12`) | p.2 |
| G3 | A prompt with only an Ahrefs keyword can't be saved. The workbook allows it, and the Renaissance demo is built that way | `setup.ts:41` (M7). The model math handles it (section 2, case 5) | p.5 |
| G4 | No single panel separates observed evidence, entered values and fixed rates | `preview.tsx:154` is one text block | p.4 |
| G5 | Matching is manual, so only Now Sports loads | `evidence-step.tsx:189` | p.4 |
| B1 | Black space under the projection card | Row does not stretch cards to the same height (`preview.tsx:342`) | p.4 |
| B2 | Sidebar opens the tool in a new tab | `components/layout/sidebar.tsx:973` | p.4 |
| B3 | Card collapses to black while a lift is being typed | Projection drops out while the number is invalid | p.4 |

All of G1, G2 (read-only check), G4, G5 and B1 to B3 are in the hub work (`feat/aeo-opportunity-hub`), section 7. G3 is approved
(spec H14) and is in the hub work too.

## 7. The hub work, row by row

Spec: `docs/superpowers/specs/2026-12-08-aeo-opportunity-hub-design.md` (cited as spec §N). A row is **Met** only when a
test and a screenshot are both cited. Screenshots are in `docs/qa/aeo-opportunity-model-hub-screens/`, taken 2026-12-09 on a local dev server against the dev
database with the QA sample draft, at 1440px and 375px. **Tested, no screenshot** means the behaviour is pinned by a test
but only a real prospect's pitch shows it on screen, and I don't commit screenshots of a real prospect's evidence.
No screenshot here shows a real prospect. The hub views are filtered by a search for the sample (`1440-01`, `1440-03`)
or cropped above any other row (`1440-17`, `375-01`, `375-02`).

| Brief | Requirement | Test | Screenshot | Status |
| --- | --- | --- | --- | --- |
| p.1, p.3 | Hub: start new, resume, open saved | `components/aeo-opportunity-model/hub.test.tsx:39`, `:56`, `:67`, `:91`, `:234`, `app/tools/new-business/aeo-opportunity-model/page.test.tsx:63` | `1440-01` to `1440-05`, `375-02` | Met |
| p.3 step 1 | Save a draft and return to it | `lib/aeo-opportunity-model/drafts-store.test.ts:39`, `:65`, `:77`, `page.test.tsx:137`, `:160` | `1440-16`, `1440-18`, `375-04`, `375-05` | Met |
| p.3 | Guided path: Prospect, Evidence, Assumptions, Results | `components/aeo-opportunity-model/flow.test.tsx:40`, `:106`, `:144` | `1440-06` to `1440-11` | Met |
| p.4 | First pass with no analyst help (G5) | `lib/aeo-opportunity-model/suggest.test.ts`, suggest not clicked (OpenAI data controls not confirmed). Off unless `AEO_OPPORTUNITY_SUGGEST=1` (Paul review fix 1) | none | Tested, no screenshot |
| p.3 step 2 | Flag unchecked matches | `components/aeo-opportunity-model/match-table.test.tsx:30`, `:55`, `preview.test.tsx:173` | none (only a real pitch has a match table) | Tested, no screenshot |
| p.4 step 4 | Topics contributing most, by Peec topic (G1) | `lib/aeo-opportunity-model/topics.test.ts:56`, `:65`, `presentation.test.ts:157` | `1440-11`, `375-08` | Met |
| p.4 step 4, p.2-3 | One panel: observed, entered, fixed with sources (G4) | `components/aeo-opportunity-model/sources-panel.test.tsx:13`, `:30`, opens and closes `:65`, `presentation.test.ts:50` | `1440-15`, `375-08` | Met |
| p.2 | Competitor headroom (G2) | `components/aeo-opportunity-model/step-assumptions.test.tsx:123`, `:155`, `:168`, `lib/aeo-opportunity-model/evidence.test.ts:102` to `:131` | none: the sample shows no competitor line by design (`step-assumptions.test.tsx:139`) | Tested, no screenshot |
| p.5 | Ahrefs-only match allowed (G3) | `match-table.test.tsx:161`, `:170`, `:186` | none (only a real pitch has a match table) | Tested, no screenshot |
| p.5 priority 2 | One input contract and gate | `lib/aeo-opportunity-model/contract.test.ts`, `gate.test.ts:68`, `:245` | `1440-09` (blank LTV and CPC refused, See results off), `1440-10` | Met |
| p.4 step 5 | Clean screenshare (B1 to B3) | `components/aeo-opportunity-model/preview.test.tsx:21`, `:79`, `saved/[versionId]/page.test.tsx:35` | `1440-16`, `1440-18`, `375-03` | Met |
| p.1 | Admins reach Settings from the tool (PR #715 folded in) | `hub.test.tsx:48`, sidebar entry `components/layout/sidebar-tools.test.tsx:10` | `1440-01`, `1440-17`, `1440-19` | Met |

What the click-through found. Items 1 to 3 are fixed in this PR, each with tests and screenshots (`fix-1440-*`,
`fix-375-*`). Item 4 is left for its own PR.

1. **Fixed (136c3a62).** A draft's step 1 said to pick the pitch, but the picker shows only on `…/new`. A draft's step 1
   now says to enter or check the prospect, and a saved version's draft says its prospect can't be changed
   (`flow.test.tsx`, `fix-1440-02`, `fix-1440-04`, `fix-375-02`, `fix-375-04`).
2. **Fixed (19f96698).** A sample's Evidence said "Click Get evidence" and showed a card holding only "Sample data". It now
   says there's no evidence to get, and "Sample data" labels the one card, What came back, as on Results
   (`flow.test.tsx`, `step-evidence.test.tsx`, `fix-1440-03`, `fix-375-03`).
3. **Fixed (db311571).** The pitch list pushed the fields down when it loaded. One box of a fixed height now holds the
   loading line, the list, a no-match line or the error, so the fields stay put (`step-prospect.test.tsx`,
   `fix-1440-01`, `fix-375-01`).
4. At 375px the shared app sidebar opens on every full page load and leaves the tool about 120px (`375-01`). It is the
   app-wide sidebar, the AEO Outbound Snapshot does the same, and once collapsed nothing in the tool runs off the screen.
   Its search box runs about 46px past the right edge on the hub (`375-02`).
