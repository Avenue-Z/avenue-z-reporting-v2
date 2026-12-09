# AEO Opportunity Model: audit against the brief and the sheet

Read-only audit. No product code, sheet, database or vendor was touched. Written 2026-12-08.

## 1. Scope

- **Code audited:** `origin/feat/aeo-opportunity-hub` at `0dc6d2d3a800b68686cdeffc8cabaf014f19979c` (checked out detached). Cited
  as `file:line` at that SHA.
- **Compared against `origin/staging`:** 44 commits touch the tool since staging (`git log origin/staging..0dc6d2d3` on
  `lib/aeo-opportunity-model`, `components/aeo-opportunity-model`, the app routes and the actions file). The model math in
  `lib/aeo-opportunity-model/model.ts` is unchanged since staging apart from taking the rates as an argument
  (`git diff origin/staging...0dc6d2d3 -- lib/aeo-opportunity-model/model.ts`). Everything else on screen (hub, four-step
  flow, Peec-topic table, sources panel, sheet sync, contract and gate, suggested matches) is new since staging.
- **Brief:** "AEO Opportunity Model: Product & Build Brief", 6 pages, read in full. Cited as `brief p.N`.
- **Sheet:** `1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w`, read 2026-12-08 through the read-only connector
  (`get_spreadsheet` and `get_values` only). Tabs read: README, Summary (A1:H40, values and formulas), Inputs (A1:H40,
  B4:D21 formulas), Peec Snapshot (A1:J6, G5:G104), Profound Demand (A1:J30, empty below the header), Ahrefs Context
  (A1:J6), Model Data (A1:Z6 formulas, B5:B104, E5:E104, H5:S104), Monthly Model (A1:W6 and A15:W20 formulas), Topic View
  (A1:F30 formulas), Method & Sources (A1:F60). Cited as `Tab!Cell`.
- **Context docs read as claims, then checked:** `docs/qa/aeo-opportunity-model-traceability.md`, the contract and gate
  code, and the sibling session notes.
- **Tests:** ran once, bounded:
  `npx vitest run lib/aeo-opportunity-model components/aeo-opportunity-model app/actions/aeo-opportunity-model app/tools/new-business/aeo-opportunity-model app/api/aeo-opportunity-model`.
  42 files, 879 tests, all passed, exit 0.
- **Parity run (throwaway, scratchpad only, not committed):** the sheet's 100 Renaissance rows (`Model Data!B5:B104`,
  `E5:E104`, `J5:K104`) fed through the code's own `liveReportSource`, `allocateDemand`, `projectScenario` and
  `reportTopics` with the built-in rates and lifts 10/20/30. Results in section 2.3.

## 2. What the sheet says today, and what the code gives for the same rows

### 2.1 The sheet's own state

- The four rates sit only in `Inputs!B16:B19` (0.475, 0.2, 0.064, 0.114). `Inputs!C16:D21` are blank.
- `Model Data!R5` and `S5` (Base and High AI demand) read `Inputs!$C$17` and `$D$17`, which are blank, so every Base and
  High demand cell is 0. `Monthly Model!J5:W16` read `Inputs!C16:D21`, so Base and High exposure, visits, customers and
  values are 0 (`Monthly Model!L17:P17`, `S17:W17` all 0).
- `Inputs!B8` (Selected Scenario) is `Base`, so the sheet's headline `Summary!B10:B14` reads 0 for exposure, visits,
  customers, value and search value.
- `Inputs!B20` and `B21` hold the text "Client's Industry Avg LTV" and "Client's Industry Avg CPC", so every Low value cell
  is `#VALUE!` (`Monthly Model!H5:I17`, `Summary!E20:F20`).
- `Topic View!D5` sums `Model Data!R` (Base demand, 0), and `E5`/`F5` read `Inputs!C15`, `C18:C20`, so `Topic View!D5:F7`
  are all 0.
- Only Low (`Monthly Model!C5:G17`) and the visibility ramps (`D`, `K`, `R`) carry non-zero numbers.

### 2.2 What reconciles to a sheet cell (exact)

| Sheet cell | Sheet value | Code, same rows | Where |
| --- | --- | --- | --- |
| `Summary!B8` average visibility | 0.3118449999999999 | 0.3118449999999999 | `vendors/peec.ts:169` (mean of observed) |
| `SUM('Model Data'!Q5:Q104)` (= `Monthly Model!C16` / 1.475) | 1652 | 1652 | `model.ts:83-84` |
| `Summary!B9` demand coverage | 0.64 | 64 of 100 | `model.ts:80-81`, `presentation.ts:189` |
| `Monthly Model!E17` Low exposure | 1412.7099690529185 | 1412.7099690529187 | `model.ts:109-112` |
| `Monthly Model!F17` Low visits | 90.41343801938677 | 90.4134380193868 | `model.ts:113` |
| `Monthly Model!G17` Low customers | 10.307131934210094 | 10.307131934210096 | `model.ts:114` |
| `Monthly Model!D17`, `K17`, `R17` final visibility | 0.411845, 0.511845, 0.611845 | same | `model.ts:103-107` |
| `Topic View!B5:B7` prompt count | 67, 8, 25 | 67, 8, 25 | `topics.ts:41` |
| `Topic View!C5:C7` current visibility | 0.4115119402985075, 0.26613749999999997, 0.05936400000000001 | same | `topics.ts:42` |

### 2.3 What does not reconcile to the sheet as it stands

| Output | Sheet today | Code, same rows |
| --- | --- | --- |
| Base exposure / visits / customers (`Monthly Model!L17:N17`) | 0 / 0 / 0 | 2825.42 / 180.83 / 20.61 |
| High exposure / visits / customers (`Monthly Model!S17:U17`) | 0 / 0 / 0 | 4238.13 / 271.24 / 30.92 |
| `Topic View!D5:D7` Base addressable demand | 0, 0, 0 | 1185.67, 320, 146.33 |
| `Topic View!E5:E7` Base incremental exposure | 0, 0, 0 | 128.45, 34.67, 15.85 |
| Any commercial or search value | `#VALUE!` (Low) or 0 (Base, High) | value when LTV or CPC entered, else "Not available" |

The code uses the B-column rate for all three scenarios (`model.ts:69`, `:110-114`, `topics.ts:45`). That follows brief
p.1-2 ("Four assumptions are now standardized", "not per-prospect scenario controls") and brief p.5 priority 3 ("verify/fix
the underlying formulas"). It is a fix of the sheet, not a copy of it. No sheet cell can confirm any Base or High number,
or any dollar figure, today. See finding 1.

## 3. Coverage map

Status words: **matches**, **differs**, **missing**, **unverified**.

### 3.1 Inputs

| Source | Requirement | Code | Status |
| --- | --- | --- | --- |
| brief p.2 class 1, `Inputs!B4` | Project name | `step-prospect.tsx:29`, `presentation.ts:14` | matches |
| brief p.2 class 1, `Inputs!B5` | Brand name | `step-prospect.tsx:30` | matches (label "Brand") |
| brief p.2 class 1, `Inputs!B6` | Domain | `step-prospect.tsx:31`, required by regex `presentation.ts:12` | matches (code requires it, sheet demo leaves it blank) |
| brief p.2 class 1, `Inputs!B7` | Market / country, `US` | Fixed to US, shown "United States" (`step-prospect.tsx:26`, `:222-223`), `presentation.ts:14` | matches the sheet value, not editable (finding 17) |
| brief p.2 class 1, `Inputs!B8` | Selected scenario, default Base | `drafts-store.ts:37` default Base, switch on Results `step-results.tsx:267-271` | matches |
| brief p.2 class 1, `Inputs!B9` | Forecast horizon 12 | `model.ts:1`, shown "12-month model." `step-prospect.tsx:226` | matches, not editable (finding 17) |
| brief p.3 step 1, `Inputs!B10` | Peec snapshot date | From the Peec load, `evidence.ts:238` | matches (captured at Evidence, not step 1) |
| brief p.2 table, `Inputs!B15:D15` | Lifts Low/Base/High in points, defaults 10/20/30 | `model.ts:20`, `config.ts:27`, sheet read `parse-inputs.ts:174-190` | matches |
| `Inputs!E15` | Lift guidance | Built-in paraphrase `config.ts:29`, or the sheet text once a sync is accepted (`parse-inputs.ts:148-171`) | differs (finding 14) |
| brief p.1-2, `Inputs!B16:B19` | Four fixed rates 47.5%, 20%, 6.4%, 11.4% | `model.ts:11-16`, read from sheet `parse-inputs.ts:192-195` | matches |
| `Inputs!E16:E19` | Rate sources | `contract.ts:38-43`, word for word, pinned by `contract.test.ts:10-23` | matches (text in code, finding 13) |
| brief p.2, `Inputs!A20`, `B20` | Industry average LTV ($) / "Revenue per converted customer ($)", required | "Lifetime revenue per customer", optional (`messages.ts:55`, `step-assumptions.tsx:259`) | differs (findings 3, 4) |
| brief p.2, `Inputs!A21`, `B21` | Industry average CPC ($) / "Equivalent search value per visit ($)", required | "Paid search cost per click", optional (`messages.ts:56`, `step-assumptions.tsx:265`) | differs (findings 3, 4) |
| `Inputs!E20:E21` | LTV and CPC guidance (FirstPageSage, Shopify, WordStream) | `config.ts:30-31` or the sheet text after sync | matches in meaning |
| brief p.2 class 2, `Peec Snapshot!A4:H4` | Prompt, topic, visibility, snapshot date | `vendors/peec.ts:138-146`, `evidence.ts:28-39` | matches |
| `Peec Snapshot!D4`, `F4` | Branded?, Citation Rate | Not read | missing (no sheet formula uses either: `Model Data!D`, `F` are links only, nothing reads them) |
| `Peec Snapshot!G4` | Competitor visibility per prompt (empty in the demo, `G5:G104`) | One top-competitor mean per pitch, `evidence.ts:134-137`, `vendors/peec.ts:150-159` | differs in shape (finding 16) |
| brief p.2 class 2, `Profound Demand!A4:D4` | Head term, monthly demand, market, period | `vendors/demand.ts:28-39`, `evidence.ts:53-58` | matches, scope narrowed (not in sources list) |
| brief p.2 class 2, `Ahrefs Context!C4:D4` | Proxy term, monthly volume | `vendors/demand.ts:41-51` | matches |
| `Ahrefs Context!E4` | Mapping status | `matchStatus` suggested/checked, `evidence.ts:38` | differs (different meaning, a contract note says so, `contract.ts:91`) |

### 3.2 Formulas

| Sheet cell | Formula | Code | Status |
| --- | --- | --- | --- |
| `Model Data!L5` | Profound if I is a number, else Ahrefs if K is a number, else Missing | `model.ts:36-45` | differs on one case: a Profound term with no Profound row (finding 9) |
| `Model Data!M5` | Demand volume, 0 when missing | `model.ts:70`, null when missing | matches in totals, null kept for display |
| `Model Data!N5` | Dedup key `IF(H5<>"",H5,J5)` | `source:keyword` key, `model.ts:57`, groups `evidence.ts:160` | differs (finding 9) |
| `Model Data!O5` | `1/COUNTIF($N$5:$N$104,N5)` | `model.ts:62-70` | matches on the Renaissance rows (section 2.2) |
| `Model Data!Q5` | `P5*IF(L5="Profound",1,Inputs!$B$17)` | `model.ts:69` | matches |
| `Model Data!R5`, `S5` | Same with `Inputs!$C$17`, `$D$17` (blank) | Uses `B17` for all scenarios | differs on purpose (finding 1) |
| `Monthly Model!C5` | `SUM(Q)*(1+Inputs!$B$16)^($B5/Inputs!$B$9)` | `model.ts:110-111` | matches |
| `Monthly Model!D5` | `MIN(1, AVERAGE(E) + Inputs!$B$15*($B5/Inputs!$B$9))` | `model.ts:103-106` | matches |
| `Monthly Model!E5` | `C5*MAX(0,D5-AVERAGE(E))` | `model.ts:111` | matches |
| `Monthly Model!F5`, `G5` | `E5*Inputs!$B$18`, `F5*Inputs!$B$19` | `model.ts:113-114` | matches |
| `Monthly Model!H5`, `I5` | `G5*Inputs!$B$20`, `F5*Inputs!$B$21` | `model.ts:123-124` | matches the formula, null when blank (sheet shows `#VALUE!`) |
| `Monthly Model!J5:W16` | Base and High read `Inputs!C16:D21` | One rate set | differs on purpose (finding 1) |
| `Monthly Model!D17`, `E17:I17` | Month 12, sums | `model.ts:107`, `:109` | matches |
| `Summary!B8` | `IFERROR(AVERAGE('Model Data'!E5:E104),0)` | `vendors/peec.ts:169`, null when no observation | matches |
| `Summary!B9` | `COUNTIF(M>0)/COUNTA(A)` | `model.ts:80-81`, shown "X of Y", not a percent (`presentation.ts:189`) | matches the number, differs in format |
| `Summary!B10:B15` | Selected scenario's row 17 | `step-results.tsx:206-207`, `:296-297` | matches |
| `Topic View!A5:A7` | Typed topic names | One row per Peec topic, blank topic to "Uncategorized" (`topics.ts:29`) | matches on the demo (section 2.2) |
| `Topic View!B5` | `COUNTIF` | `topics.ts:41` | matches |
| `Topic View!C5` | `IFERROR(AVERAGEIF(...),0)` | `topics.ts:42`, null instead of 0 | matches, null on purpose (`topics.ts:24`) |
| `Topic View!D5` | `SUMIF(B, A5, R)` (Base demand) | `topics.ts:36-37` sums each prompt's share after the factor | matches the corrected formula (section 2.3) |
| `Topic View!E5` | `D5*Inputs!$C$15*AVERAGE('Monthly Model'!B5:B16)/Inputs!$B$9` | `model.ts:129-131` (= demand x Base lift x 6.5/12), Base lift whatever the selected scenario (`presentation.ts:174`) | matches |
| `Topic View!F5` | `E5*Inputs!$C$18*$C$19*$C$20` | `topics.ts:45` with the B rates | matches the corrected formula |
| Topic order | Typed order (A, S, U) | Sorted by exposure, highest first (`topics.ts:49`) | differs (not in sources list) |

### 3.3 Outputs and wording

| Source | Requirement | Code | Status |
| --- | --- | --- | --- |
| brief p.4 step 4 | Current AI visibility and evidence coverage | KPI cards `step-results.tsx:238-252`, `messages.ts:90` | matches content, labels differ (finding 5) |
| brief p.4 step 4 | Low/Base/High comparison, selected marked | `step-results.tsx:312-335`, mark `messages.ts:105` | matches |
| brief p.4 step 4 | Final target visibility and ramp | `step-results.tsx:258-303` | matches content, label differs (finding 5) |
| brief p.4 step 4 | Incremental exposure, visits, customers, value, search value | `step-results.tsx:61-64` | matches content, exposure label differs (finding 5) |
| brief p.4 step 4, `Topic View!A4:F4` | Topics contributing most | `step-results.tsx:342-370`, headers `messages.ts:109-111` word for word | matches on Results, missing on the saved view (finding 2) |
| brief p.4 step 4 | Panel: observed, entered, fixed | `sources-panel.tsx:22-41` | matches on Results, missing on the saved view (finding 2) |
| brief p.4 Caveat-forward, `Summary!B26` | "modeled value at stake, not guaranteed" near results | `messages.ts:76`, shown `step-results.tsx:302` | differs (finding 6) |
| `Summary!B26:B27` | Lead with commercial value, else equivalent search value | Headline falls back value, then search, then visits (`presentation.ts:201-205`) | matches |
| brief p.4 step 3 | Mark required vs model-managed | "You set these" / "Set by the model", `messages.ts:46-47` | matches, but LTV/CPC say optional (finding 4) |
| brief p.4, p.5 | Fixed rates not routine controls | Read-only table `step-assumptions.tsx:274-294` | matches |
| brief p.5 | Missing not shown as zero | `presentation.ts:131`, `step-results.tsx:58` | matches for numbers, but the "unknown, not zero" copy is wrong (finding 3) |
| `Method & Sources!A4:B11` | Calculation definitions | `presentation.ts:226-231` | differs (finding 7) |

### 3.4 Flow

| Brief | Requirement | Code | Status |
| --- | --- | --- | --- |
| p.3 step 1 | Create, save a draft, return | Prospect step `step-prospect.tsx`, drafts `drafts-store.ts`, hub `hub.tsx` | matches |
| p.3 step 2 | Add evidence, show provided and missing, ready to calculate, flag stale and unmapped | Checklist `step-evidence.tsx:34-39`, suggested label `messages.ts:68`, day-old refusal `messages.ts:66` | matches, with a refusal the brief does not ask for (not in sources list) |
| p.3-4 step 3 | Lifts, LTV, CPC with helper text and units | `step-assumptions.tsx:229-272` | matches, labels and optional differ (findings 3, 4) |
| p.4 step 4-5 | Review, switch scenario, see results update | `step-results.tsx:267-271` | matches |
| Order | 1 to 5 in sequence | `flow.tsx:30` Prospect, Evidence, Assumptions, Results. Results without evidence shows no numbers and no Save (`step-results.tsx:217`) | matches |

### 3.5 Contract and gate

| Requirement | Code | Status |
| --- | --- | --- |
| brief p.5 priority 2: agreed input contract | `contract.ts:53-174`, YAML copy under `docs/contracts/aeo-opportunity-model/` | matches for the fields the math uses |
| Every Inputs, evidence and output field the sheet's formulas read | `project_details`, `evidence`, `demand_rows`, `user_inputs`, `fixed_rates`, `outputs`, `ramp_points`, `topics` groups | matches. `Peec Snapshot!D`, `F` not in the contract and not used by any formula |
| Gate refuses a missing number shown as 0 | `gate.ts:194-198`, `:233-237`, recount `:200-211`, `:238-251`, tested `gate.test.ts:180-182` | matches |
| Gate proves the numbers equal the sheet | The recount reruns the same code (`gate.ts:203`, `:239`), so it proves consistency with the code, not with the sheet | differs from what the name suggests (finding 8) |
| Fixed rates in range | `fixed_rates` fields are typed float with no range (`contract.ts:121`). The range lives in the sheet parser (`parse-inputs.ts:89-99`) | matches overall |

### 3.6 Tests that prove the sheet

| Claim | Test | Status |
| --- | --- | --- |
| Low reconciles to `Monthly Model!D17:G17` | `model.test.ts:48-54`, totals only (baseline 0.311845, demand 1652) | matches the sheet today |
| Base and High reconcile | `model.test.ts:56-61`, expected values computed with illustrative $1,000 and $4, not read from any cell | unverified against the sheet (finding 8) |
| Allocation and coverage on the real rows | No test feeds the sheet's rows. The parity run in section 2.2 is throwaway | missing (finding 8) |
| A test against the sheet's Topic View | None exists. `topics.test.ts:39-42` uses a made-up 5,000 demand. `contract.test.ts:68-71` and `step-results.test.tsx:165` check column names only | missing (finding 8) |

## 4. Findings

Sev: **BLOCKER** must be settled before Tina sees it. **MAJOR** visible to Tina or breaks the brief's words. **MINOR** a
small gap or a choice to confirm.

| # | Sev | Location | Source | Finding | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | BLOCKER | `model.ts:69`, `:110-114`, `topics.ts:45` | `Model Data!R5:S5`, `Monthly Model!J5:W16`, `Topic View!D5:F7`, `Inputs!C16:D21`, brief p.1-2 | The sheet's Base and High, and all of `Topic View!D:F`, are 0 today because they read blank C and D rate cells. The app shows real Base and High numbers (Base exposure 2,825 on the same rows). The app follows the brief, but the sheet, which the brief calls the source of truth, disagrees on every Base and High number, and Base is the sheet's selected scenario. Tina will see 0 in the sheet and non-zero in the app. Not a code change: either the sheet is fixed (C and D references to `$B$`, LTV and CPC to numbers) or Tina signs off that the app's Base and High are the intended reading. | Sections 2.1 and 2.3, parity run |
| 2 | MAJOR | `components/aeo-opportunity-model/preview.tsx:49`, `:119-133`, `:157`, `app/tools/new-business/aeo-opportunity-model/saved/[versionId]/page.tsx:8` | brief p.4 step 4, `Topic View!A4:F4` | The saved version view still renders the old "Base topic priorities" by demand term, not the Peec-topic table, and has no observed/entered/fixed panel. The stored `evidence.topics` (`presentation.ts:45-47`) is never rendered there. This is the G1 and G4 gap the traceability doc says the hub closes. It is closed on Results only. Its labels also differ from Results ("Incremental AI exposure", "Final visibility" vs "Extra AI exposure", "Visibility at month 12"). The other session's saved-page round may touch this, not verified. | grep of `preview.tsx` for `topics`, `SourcesPanel` finds none |
| 3 | MAJOR | `step-evidence.tsx:41`, `:299`, `messages.ts:96`, `step-results.tsx:241` | brief p.5 "do not ... imply that unavailable inputs are zero", `Model Data!M5`, `Summary!B9` | "N questions found no demand. They count as unknown, not zero" and "N unknown, not counted as zero" count total minus positive prompts. That includes prompts with a measured zero volume, which are known zeros, not unknown (Renaissance: 36 = 26 with no term + 10 with Ahrefs volume 0). And the total demand the projection uses adds nothing for them (`model.ts:83-84` sums pools only), which is the same as zero. The copy says the opposite of what the math does. | Parity run: 64 positive, 26 no term, 10 measured 0 |
| 4 | MAJOR | `messages.ts:50`, `step-assumptions.tsx:259`, `:265` | brief p.3 class 3, p.4 step 3, p.6 MVP and success definition, `Monthly Model!H5:I5` | LTV and CPC are marked "optional". The brief lists them among "the five user-entered commercial/scenario values" and the success definition has the user "enter ... industry LTV and CPC". The sheet's formulas need both. The brief's "as supported by available inputs" (p.4) is the only line that allows a blank. The traceability doc records this as on purpose (`traceability.md:73`). Needs Tina's yes, since it changes what is required. | |
| 5 | MAJOR | `messages.ts:55-56`, `:90`, `:100-101`, `presentation.ts:187-189` | brief p.2 input table, p.4 step 4, `Inputs!A20:A21`, `Summary!A8:A15` | Labels differ from both sources. LTV: "Lifetime revenue per customer" (brief "Industry average LTV ($)", sheet "Revenue per converted customer ($)"). CPC: "Paid search cost per click" (brief "Industry average CPC ($)", sheet "Equivalent search value per visit ($)"). "Extra AI exposure" (brief and `Summary!A10` "Incremental AI exposure"). "Visibility at month 12" (brief and `Summary!A15` "Final target visibility"). "Visibility today" (brief "Current AI visibility", `Summary!A8` "Average Peec visibility"). "Questions with demand" shown as "X of Y" (`Summary!A9` "Demand coverage", a percent). | |
| 6 | MAJOR | `messages.ts:76` | brief p.4 Caveat-forward, `Summary!B26`, `README!A4` | The caveat reads "These scenarios estimate potential value under the assumptions shown. Actual visits, customers, and revenue may differ." The brief asks to "Label outputs as modeled value at stake, not guaranteed traffic, customers, or revenue." The words "value at stake" and "not guaranteed" appear nowhere on the tool's screens (grep of the components and lib). | |
| 7 | MAJOR | `presentation.ts:228-230` | `Inputs!E16:E19`, brief p.1-2 table | The "How it's calculated" text adds claims neither source makes: the 20% factor "is close to Similarweb's ratio of AI chatbot to search audiences", Gartner's forecast is used "as a demand proxy", the 6.4% "is consistent with the observed visit rate in Profound's study of ChatGPT-introduced brand mentions" (drops the second source, "SimilarWeb's Downstream Impact of AI Visibility", `Inputs!E18`), and "Profound measures ChatGPT demand". Brief and sheet give only the source names. | |
| 8 | MAJOR | `model.test.ts:48-61`, no Topic View test | brief p.5 priority 4 "Compare app outputs against verified workbook calculations for each scenario" | Only Low reconciles to a sheet cell, and only from two totals (0.311845, 1652) typed into the test. Base and High expected values, and every dollar value, are computed from the code with illustrative $1,000 and $4, not read from the sheet. No test feeds the sheet's rows through `allocateDemand` and `reportTopics`, and no test compares against `Topic View`. The gate's recount (`gate.ts:203`, `:239`) reruns the same functions, so it proves self-consistency, not the sheet. The parity run here shows the code does match the sheet on every cell the sheet can confirm (section 2.2), but nothing in CI holds it. | Sections 2.2, 3.6 |
| 9 | MINOR | `model.ts:42-43`, `:57`, `vendors/demand.ts:39` | `Model Data!I5`, `L5`, `N5`, brief p.5 | Two dedup and fallback differences. (a) A prompt with a Profound term but no Profound row falls back to Ahrefs in the code, while the sheet counts it as Profound 0 (`SUMIF` returns 0, `ISNUMBER` is true). The code follows brief p.5, recorded as W3 in `traceability.md:63`. (b) The sheet's key ignores the source, so a Profound term on one prompt and the same word as an Ahrefs proxy on another share one pool in the sheet and two pools in the code. Also `Model Data!I5` sums every Profound row for a term, the code takes one observation. None occurs in the demo rows. | |
| 10 | MINOR | `model.ts:59-60` | `Model Data!P5` | The code throws when two prompts share a keyword with different volumes, while the sheet uses each row's own volume. Live reads return one volume per keyword, so unverified that it can happen. | |
| 11 | MINOR | `step-results.tsx:241`, `presentation.ts:187-189` | `Summary!B8:B9` | Results shows two prompt counts that can differ: "N AI questions, Peec" uses observed prompts, "X of Y" uses all prompts including unobserved ones. Both match their sheet formulas (`AVERAGE` skips blanks, `COUNTA` does not), but nothing on screen says why the numbers differ. | |
| 12 | MINOR | `vendors/peec.ts:136-146`, `scope-editor.tsx` | `Peec Snapshot!A2`, brief p.5 "one-time Peec snapshot" | Visibility is visible chats over total chats across a date window the user can change, not the "latest observed Peec visibility for each prompt" the sheet describes. Unverified whether a wide window changes the number materially. | |
| 13 | MINOR | `contract.ts:38-43` | brief p.6 priority 5, `Inputs!E16:E19` | The rates sync from the sheet, but their source notes are constants in code. A change to `Inputs!E16:E19` is caught as a structure change (the watch excludes only column B on those rows, `parse-inputs.ts:20-23`), which freezes the model, so it cannot go stale silently. The brief asks for values and notes held centrally, and the notes are not read from the sheet. | |
| 14 | MINOR | `config.ts:29-31` | `Inputs!E15`, `E20:E21` | The built-in lift, LTV and CPC hints are paraphrases of the sheet notes. The sheet text shows only after a sync is accepted. Which text is live on staging is unverified (that needs a database read). | |
| 15 | MINOR | `topics.ts:49` | `Topic View!A5:A7` | Topics are sorted by Base exposure, highest first, ties by name. The sheet lists them in a fixed typed order. The brief's "topics contributing most" supports a sort, but the rule itself is not in either source. | |
| 16 | MINOR | `evidence.ts:134-153`, `messages.ts:42` | `Peec Snapshot!G4`, `Inputs!E15` | The sheet has a per-prompt competitor visibility column (empty in the demo). The app reads one number, the highest competitor's mean over the pitch's prompts, and shows "Room to catch up". The `Inputs!E15` example ("5% and top competitor 50%, highest possible would be 45%") backs the subtraction. The per-prompt column is not used. | |
| 17 | MINOR | `presentation.ts:14`, `model.ts:1`, `parse-inputs.ts:198-210` | `Inputs!B7`, `B9`, brief p.2 class 1, p.5 "Reusable ... different markets" | Market is fixed to US and horizon to 12. The sheet lets both be typed. Documented as pilot scope (`traceability.md:70`), and the sheet sync refuses any other value. Limits the brief's "different markets". | |

Counts: 1 BLOCKER, 7 MAJOR, 9 MINOR.

## 5. Not in sources

Things the code does that neither the brief nor the sheet mentions, for Thomas to keep or drop.

1. Search terms suggested by OpenAI from the Peec prompt text, used in the numbers before a person checks them, with the
   label "Based on suggested matches, not yet checked." (`suggest.ts:9-17`, `messages.ts:68`). The brief asks only to flag
   unmapped coverage (p.3).
2. Evidence older than 24 hours is refused at save (`messages.ts:19`, `:66`). The brief asks to flag stale data, not to
   refuse it, and names no age.
3. Profound is read for ChatGPT only, U.S., phrase match (`evidence.ts:53-58`, `presentation.ts:154`). The sheet's
   Profound tab has free Market and Data Period columns.
4. The "Try it with sample data" example is a sports nutrition case from a live Now Sports read
   (`preview-example.ts:4-31`), not the sheet's Renaissance demo.
5. "Starting monthly AI demand" / "Monthly AI demand" KPI (`presentation.ts:188`, `messages.ts:90`). It is
   `SUM('Model Data'!Q5:Q104)`, which the sheet never displays as a number of its own.
6. The coverage warning when fewer than half the prompts have demand (`gate.ts:54`, `:254`).
7. The 100% cap line "Low reaches the 100% visibility cap." (`messages.ts:128`). The sheet caps in `Monthly Model!D5`
   but never says so.
8. The gate's error copy "This result is missing ... Tell engineering." (`messages.ts:80`).
9. The hourly sheet check, Slack posts and the "model has changed" notices (`sheet/*`, `messages.ts:129-131`). The brief
   asks only that the rates be centrally managed.
10. The Peec pooled line in the methodology, "visible chats out of total chats" (`presentation.ts:227`).
11. Customers shown with two decimals and everything else whole (`presentation.ts:198`). The sheet formats are not part
    of either source's requirements.

## 6. Sheet problems found while reading (not code, for the sheet's owner)

- `Model Data!R5:S5`, `Monthly Model!J5:W16`, `Topic View!E5:F7` read blank `Inputs!C16:D21` (finding 1).
- `Inputs!B20:B21` hold instruction text, so value cells are `#VALUE!` (the brief p.5 priority 3 already says so).
- `Method & Sources!B6` says the Ahrefs factor is "scenario-specific" and `B8` says "the scenario AI recommendation visit
  rate". `B18:B19` say the visit rate was 44.7% and conversion 3.0% with $1,000 revenue, "editable". All contradict
  `Inputs!B16:B19` and brief p.1-2.
- `Inputs!E15` says "low/medium/high", the rest of the sheet says Low/Base/High.

## 7. Verdict

Not ready for Tina yet. The math itself is right: on every cell the sheet can confirm (average visibility, demand,
coverage, Low exposure, visits, customers, all three final visibilities, Topic View counts and visibility) the code gives
the sheet's number. What stands in the way is what Tina will see next to the sheet.

Before Tina sees it:
1. Settle finding 1 with Tina: fix the sheet's C and D references (and put numbers in `B20:B21`), or get her sign-off that
   the app's Base and High are the intended numbers. Until then the sheet says Base is 0.
2. Fix the "unknown, not zero" copy (finding 3).
3. Use the brief's words for the inputs, outputs and caveat (findings 5, 6), and cut the methodology claims down to what
   `Inputs!E16:E19` says (finding 7).
4. Bring the saved version view in line with Results: Peec-topic table and sources panel (finding 2).
5. Get Tina's yes on LTV and CPC being optional (finding 4).
6. Add one test that feeds the sheet's demo rows (no prompt text needed: topic, visibility, term, volume) through the code
   and asserts the cells in section 2.2, so the parity holds in CI (finding 8).

The MINOR items and the "not in sources" list can wait for Paul's review, but each one is a choice Tina has not seen.
