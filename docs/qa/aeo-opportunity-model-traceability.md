# AEO Opportunity Model: brief, code and workbook map

What this is: every requirement in the brief, the code that does it, and the workbook cell it comes from. Written
2026-12-08 against `origin/dev` at `4607c78a`. No code is changed in this doc.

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
| Current visibility | `Summary!B8` = `AVERAGE('Model Data'!E5:E104)` (blanks skipped, zeros counted) | `vendors/peec.ts:155` mean of observed prompts, zeros counted (`:154`) | Same rule. Now Sports live read matched Peec's report, 14.3861% (plan `2026-12-03-aeo-opportunity-model-tool.md:188`) |
| Per-prompt visibility | Typed in from a Peec export (`Peec Snapshot!E`) | `vendors/peec.ts:140` visible chats / total chats | Matched Peec's own report on Now Sports (same plan line) |
| Demand source | `Model Data!L5`: Profound if a number, else Ahrefs, else Missing | `model.ts:34-36` | Same in all 5 test cases (section 2) |
| Ahrefs factor | `Model Data!Q5` = volume x `Inputs!B17` (20%) when not Profound | `model.ts:61`, rate `model.ts:5` | Same |
| Shared demand split | `Model Data!O5` = 1 / count of prompts with the same key (`N5`) | `model.ts:39-57`, keys `evidence.ts:135-136` | Same in all 5 cases |
| Starting monthly demand | `SUM('Model Data'!Q5:Q104)` | `model.ts:75-76` | Same |
| Demand coverage | `Summary!B9` = prompts with demand above 0 / all prompts | `model.ts:73`, shown at `presentation.ts:136` | Same in all 5 cases |
| Monthly demand | `Monthly Model!C5` = start x (1 + 47.5%)^(month/12) | `model.ts:101` | Worst difference 1.8e-16 across 7 cases x 6 outputs |
| Visibility ramp | `Monthly Model!D5` = MIN(1, baseline + lift x month/12) | `model.ts:94-97` | Same |
| Incremental exposure | `Monthly Model!E5` = demand x MAX(0, visibility - baseline), summed in `E17` | `model.ts:100-103` | Same |
| Visits | `F5` = exposure x `Inputs!B18` (6.4%) | `model.ts:104` | Same |
| Customers | `G5` = visits x `Inputs!B19` (11.4%) | `model.ts:105` | Same |
| Commercial value | `H5` = customers x `Inputs!B20` (LTV) | `model.ts:114` | Same |
| Equivalent search value | `I5` = visits x `Inputs!B21` (CPC) | `model.ts:115` | Same |
| Final visibility | `Monthly Model!D17` = month 12 | `model.ts:98` | Same |
| Topic priority score | `Topic View!E5` = demand x Base lift x 6.5/12 | `model.ts:119-122` | Same (541.67 both, demand 5,000, lift 20) |
| Four fixed rates | `Inputs!B16:B19` 47.5%, 20%, 6.4%, 11.4% | `model.ts:3-8`, one place only | Same values |
| Renaissance demo, Low | `Monthly Model!E17:G17` 1,412.7 / 90.4 / 10.3, `D17` 41.2% | `model.test.ts:48` | Reproduced: 1,412.71 / 90.41 / 10.31 / 41.18% |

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

## 3. Where the workbook is wrong and the code is right

| # | Workbook | What it does | Code | Brief line that backs the code |
| --- | --- | --- | --- | --- |
| W1 | `Monthly Model!J5:W16`, `Model Data!R5:S5` | Base and High read `Inputs!C16:D21`, which are blank, so Base and High show "-" | One set of fixed rates for all three scenarios (`model.ts:3-8`) | p.1-2: four standardized values, "not per-prospect scenario controls" |
| W2 | `Monthly Model!H5:I17`, `Summary` | `Inputs!B20:B21` hold instruction text, so value cells show #VALUE! | Number or blank. Blank shows a dash, never 0 (`presentation.ts:105`, `model.ts:114-115`) | p.5 priority 3: fix the #VALUE! cells. p.5: don't treat unavailable inputs as zero |
| W3 | `Model Data!I5`, `L5` | A Profound term with no Profound row makes `SUMIF` return 0, so the prompt counts as Profound 0 and never falls back to Ahrefs | Falls back to Ahrefs (`model.ts:34-35`) | p.5: Ahrefs is the fallback "when Profound demand is missing". The workbook only falls back if the analyst leaves `H` blank. With that, all 5 cases match exactly |
| W4 | `Topic View!D5:F7` | Reads blank Base rate cells, so every topic shows "-" | Uses the fixed rates (`model.ts:119-122`) | Same as W1 |

## 4. Where the tool differs from the workbook on purpose

| Difference | Workbook | Code | Why |
| --- | --- | --- | --- |
| Market and horizon fixed | `Inputs!B7` and `B9` editable | U.S. and 12 months (`model.ts:1`) | Pilot scope M2 in `docs/superpowers/specs/2026-12-08-aeo-opportunity-live-evidence-design.md:24` |
| Evidence comes from APIs | Pasted into `Peec Snapshot`, `Profound Demand`, `Ahrefs Context` | Read live (`load.ts`, `vendors/`) | Decisions doc, "Evidence intake", `docs/official-feedback/aeo-opportunity-model-tool-decisions-for-approval.md:9` |
| Row limit | 100 prompts (`Model Data!5:104`) | 500 (`load.ts:11`) | More room. The math is the same |
| LTV and CPC optional | Required (text placeholders) | Optional. Results show what the entered inputs support (`preview.tsx:375-380`) | p.4: outputs "as supported by available inputs" |

## 5. Brief requirement by requirement

| Brief | Requirement | Code | Workbook | Status |
| --- | --- | --- | --- | --- |
| p.1-2 | Four rates fixed, visible, attributed, not editable | `model.ts:3-8`. Text in Methodology (`presentation.ts:171-173`, `preview.tsx:154`) | `Inputs!B16:E19` | Met |
| p.2 | LTV and CPC entered once, with source guidance | `preview.tsx:376-379` (FirstPageSage, Shopify, WordStream hints) | `Inputs!B20:E21` | Met |
| p.2 | Low/Base/High lift, set against competitors and headroom | Inputs `preview.tsx:363`, hint `:371`, 100% cap flag `:187` | `Inputs!B15:E15` note, `Model Data!G` competitor visibility | Partly. No competitor visibility is read or shown (G2) |
| p.2-3 | Three input classes kept apart | Prospect setup `preview.tsx:321`, Evidence `evidence-step.tsx:283`, Assumptions `preview.tsx:359` | `Inputs`, the three evidence tabs | Met |
| p.2 | Show source coverage and data freshness | Loaded time, Profound month, Ahrefs date `evidence-step.tsx:391`. Out of date flag `:187`, `:401` | `Peec Snapshot!H`, `Profound Demand!D` | Met |
| p.3 step 1 | Create an opportunity, save a draft or return to one | Project, brand, domain `preview.tsx:321-330`. Evidence dates `evidence-step.tsx:302-304`. Saved versions only | `Inputs!B4:B10` | Partly. No drafts. The hub work adds them |
| p.3 step 2 | Flag missing, unmapped or incomplete evidence | Not matched group `evidence.ts:135,177`. Zero vs missing `model.ts:73-74` | `Model Data!L` "Missing" | Met |
| p.4 step 3 | Clear which values are required and which are model-managed | LTV/CPC marked Optional `preview.tsx:380`. Rates in Methodology only | `Inputs!E` notes | Partly. No single panel says "you enter / sources give / fixed" (G4) |
| p.4 step 4 | Current visibility and coverage | `presentation.ts:134-136` | `Summary!B8:B9` | Met |
| p.4 step 4 | Low/Base/High side by side, selected one marked | `preview.tsx:79`, toggle `:345` | `Summary!A19:F22`, `B7` | Met |
| p.4 step 4 | Final visibility and ramp | `preview.tsx:174-187` | `Monthly Model!D` | Met. Layout bug (B1) |
| p.4 step 4 | Exposure, visits, customers, value, search value | `presentation.ts:143-147` | `Summary!B10:B14` | Met |
| p.4 step 4 | Topics contributing most | `preview.tsx:142`, `presentation.ts:165-168` | `Topic View!A4:F7` | Partly. Ranked by matched demand term, not by Peec topic. No topic visibility or value column (G1) |
| p.4 step 4 | Assumptions and sources panel, observed vs entered vs fixed | Methodology `preview.tsx:154` | `Method & Sources` | Partly (G4) |
| p.4 step 5 | Switch scenario, results update, clean screenshare | `preview.tsx:345` | `Inputs!B8` | Partly. Three layout bugs (B1 to B3) |
| p.4 | Fast, first pass with no analyst help | Matches are typed per pitch | `Model Data!H` typed by an analyst | Not met. Only Now Sports has matches. Auto matching fixes it |
| p.4 | Caveat next to results | `preview.tsx:186` | `Summary!A26:B29` | Met |
| p.5 | Don't fill in missing values or show them as zero | `presentation.ts:105`, `model.ts:47` | n/a (the workbook shows 0) | Met |
| p.5 | One-time snapshot, not a trend | One mean (`vendors/peec.ts:155`) | `Inputs!B10` | Met |
| p.5 | Profound first, Ahrefs fallback x 20% | `model.ts:34-35,61` | `Model Data!L5,Q5` | Met (see W3) |
| p.5 | Split shared demand to avoid double counting | `model.ts:39-57` | `Model Data!N5:P5` | Met |
| p.5 priority 1 | Model logic separate from the screens | `lib/aeo-opportunity-model/model.ts` holds no UI code | n/a | Met |
| p.5 priority 2 | Agreed input contract | Field rules in `evidence.ts:28-61`, `setup.ts:39-41` | Tab headers row 4 | Partly. No single contract and gate yet. The hub work adds it |
| p.5 priority 3 | Fix #VALUE! before polish | W1, W2 | | Met |
| p.5 priority 4 | Renaissance plus one real prospect | `model.test.ts:48`. Now Sports live read (plan `:188`) | `Monthly Model!17` | Met |
| p.6 priority 5 | Rates kept in one place | `model.ts:3-8` | `Inputs!B16:B19` | Met |

## 6. Gaps to close before Tina sees it again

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

Spec: `docs/superpowers/specs/2026-12-08-aeo-opportunity-hub-design.md` (cited as spec §N). Nothing below is built yet, so
every status is **Planned** until a test and a screenshot are cited here. "Not in the workbook" marks what the workbook has
no cell for, with the brief line that asks for it.

| Brief | Requirement | Code | Workbook | Status |
| --- | --- | --- | --- | --- |
| p.1, p.3 | Hub: start new, resume, open saved | Planned, spec §4, §5.1 | Not in the workbook | Planned |
| p.3 step 1 | Save a draft and return to it | Planned, spec §9 (`aeo_opportunity_drafts`) | Not in the workbook | Planned |
| p.3 | Guided path: Prospect, Evidence, Assumptions, Results | Planned, spec §5.2 to §5.5 | Tab order Inputs, evidence tabs, Summary | Planned |
| p.4 | First pass with no analyst help (G5) | Planned, spec §6, auto matching | `Model Data!H4` typed by hand, `Profound Demand!A2` rule | Planned |
| p.3 step 2 | Flag unchecked matches | Planned, spec §6.4 (Suggested, Checked, Needs a term) | `Ahrefs Context!E4` "Mapping Status" | Planned |
| p.4 step 4 | Topics contributing most, by Peec topic (G1) | Planned, spec §5.5 | `Topic View!A4:F7` (formulas B5:F5 read 2026-12-08), `A7` "Uncategorized" | Planned |
| p.4 step 4, p.2-3 | One panel: observed, entered, fixed with sources (G4) | Planned, spec §5.5 | `Inputs!B15:E21`, `Method & Sources!A4:B11` | Planned |
| p.2 | Competitor headroom (G2) | Planned, spec §5.5 (H12, H16): a separate Peec competitor report, whose failure reads "Competitor visibility isn't available for this pitch." and never fails the load. Probe: `docs/findings/2026-12-08-aeo-opportunity-competitor-visibility-probe.md` | `Inputs!E15` note, `Model Data!G` | Planned |
| p.5 | Ahrefs-only match allowed (G3) | Planned, spec §6.6 (H14): `setup.ts:41` and `vendors/demand.ts:39` | `Model Data!N5` keys on J when H is blank | Planned |
| p.5 priority 2 | One input contract and gate | Planned, spec §10 | Tab headers row 4 | Planned |
| p.4 step 5 | Clean screenshare (B1 to B3) | Planned, spec §7, §8 | n/a | Planned |
| p.1 | Admins reach Settings from the tool (PR #715 folded in) | Planned, spec §5.1 | Not in the workbook | Planned |

