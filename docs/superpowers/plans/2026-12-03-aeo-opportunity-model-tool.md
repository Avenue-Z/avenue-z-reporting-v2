# AEO Opportunity Model Tool Build Plan

**Asana task** AEO Opportunity Model Tool

**GitHub** [Draft PR #626](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/626)

Build a guided Avenue Z workspace for New Business to prepare a prospect-specific AEO opportunity estimate and explain it on a screenshare. The first release covers setup, evidence intake, three visibility-lift scenarios, LTV and CPC, and a results view that traces each result to its evidence and assumptions. The [v2 brief][brief-v2] sets the product scope. The [v1 brief][brief-v1] provides the original use cases and review history. The [model workbook][workbook] is the initial calculation reference, with the corrections and validation gates below.

## Final pilot scope

- Add **AEO Opportunity Model Tool** next to **AEO Outbound Snapshot** under **Tools → New Business**. Use the reporting site’s existing branding, layout, and controls. Designated New Business staff prepare one opportunity in the active session and present it on a staff-led screenshare.
- Staff supply **Peec Instant Pitch**, **Profound Prompt Volumes**, and **Ahrefs Keywords Explorer** evidence as separate exports. Preview the evidence and confirm the mappings. Peec supplies observed visibility. The model uses Profound demand when it has a match and Ahrefs as the fallback. Show source dates and coverage, including measured zeros, missing values, and unmapped rows. The workbook serves as calculation reference and demo. The pilot requires no vendor API keys or Google Sheets connection.
- Compare **Low, Base, and High** visibility lift over **12 months**, with shared assumptions and USD inputs for lifetime revenue per customer and paid-search CPC. Show the visibility ramp, incremental exposure, visits, customers, supported value estimates, and Base-only topic priorities with their assumptions and caveats.
- Saved runs, collaboration, PDF or emailed delivery, and a prospect share link are follow-up scope. See [section 8](#8-follow-up-prospect-share-link) for the proposed Snapshot-style share link and [section 9](#9-vendor-api-intake) for the long-term evidence intake.

## Build readiness

| When | What needs to be in place |
| --- | --- |
| Start the staff workspace and calculation engine | Implementation go-ahead. The brief, workbook, and worked examples already support this work. |
| Finalize the upload parsers | One representative export each from Peec, Profound, and Ahrefs in the format staff will use, with a usable Profound match, prompt-to-head-term and prompt-to-keyword mappings, and someone responsible for confirming them. Format-preserving redactions are fine. The workbook has Peec and Ahrefs demo rows and an empty Profound demand tab. See [evidence readiness](#evidence-and-validation-readiness). |
| Verify and sign off the pilot | Reconcile a separate corrected Renaissance workbook copy using agreed numeric LTV and CPC, which may be explicitly illustrative. Approve expected results for a Profound-first case that also exercises Ahrefs fallback, with the [worked synthetic case](#worked-cases-for-the-build) available for approval. Confirm pilot participants and their access rule, run local verification, and take the working pilot through Tina’s normal staging QA. |

No approval question for Tina is currently required before kickoff. Carry the 20% and 6.40% assumptions into the pilot with the research context in [section 3](#provenance-of-the-two-proxy-assumptions).

## 1. Staff workspace and user flow

- Add **AEO Opportunity Model Tool** after **AEO Outbound Snapshot** in the New Business entry in `TEAMS`. Use the proposed URL `/tools/new-business/aeo-opportunity-model`. The team card will count two tools and continue to open Snapshot at `/tools/new-business`. The new static path uses the existing team sidebar and takes precedence over Snapshot’s dynamic detail route. [Registry](../../../lib/constants.ts) · [Tools layout](../../../app/tools/layout.tsx) · [New Business sidebar](../../../components/layout/sidebar.tsx)
- **Set up the opportunity.** Capture project name, brand, domain, market or country, evidence date, and selected Low/Base/High scenario. Use the workbook’s 12-month horizon and Base-selected demo as the first reconciliation case. Show the horizon in the pilot setup and results.
- **Add evidence.** Show Peec, Profound, and Ahrefs separately, with row counts, source period or date, market, and mapping status. Preview accepted records and identify missing, stale, unmatched, or rejected evidence before the user presents results.
- **Enter assumptions.** Provide three visibility-lift fields in percentage points and one LTV and one CPC field per opportunity. Capture the source of each commercial input, whether prospect economics or an industry reference. Show fixed rates with attribution in Methodology.
- **Review results.** Lead with modeled commercial value when the LTV input supports it. Use equivalent search value when conversion economics are unavailable and CPC is supported. Show the observed baseline and coverage, Low/Base/High side by side, and the selected scenario clearly. Show the modeled ramp, final visibility, incremental AI exposure, visits, customers, and prioritized topics where inputs support them. Keep evidence rows and calculation details expandable. Label the result as modeled value at stake under stated assumptions and place that explanation next to the estimates. [Workbook sales interpretation][sales-interpretation]
- **Explore during a screenshare.** Switching scenarios updates the highlighted KPIs, chart, and relevant details from the same model run. Use a focused results layout with source detail available on demand. Use an authenticated staff route and the standard `requireStaff()` check before reading data. Any additional New Business role gate must apply to the page and its server entry points. [Page access](../../../lib/auth/page-access.ts) · [Protected-page test](../../../lib/auth/protected-pages.test.ts)

The approved pilot is for designated New Business staff. It keeps an opportunity in the active session and supports internal preparation and prospect-facing screenshares. Saved runs, collaboration, PDF exports, and prospect links are follow-up scope. Confirm the pilot participants and the access rule that grants them entry.

### Branding and prospect delivery

- **Match the current reporting site.** Use the existing New Business Tools shell and the reporting app’s current typography, colors, logo treatment, shared controls, and chart conventions. Use AEO Outbound Snapshot as the brief’s reference for interaction quality and polish. [Brand guide](../../../Guides/brand.md) · [Tools layout](../../../app/tools/layout.tsx) · [V2 brief][brief-v2]
- **Deliver the pilot through a staff-led screenshare.** The v2 brief calls for internal preparation and live prospect walkthroughs. It treats a concise branded export or follow-up report as a separately scoped next step. The v1 brief describes a branded PDF after the meeting. See [section 8](#8-follow-up-prospect-share-link) for the proposed share-link flow after the pilot. [V2 brief][brief-v2] · [V1 brief][brief-v1]

## 2. Workbook inventory and data contract

Both document tabs and all ten worksheet tabs were reviewed, including nonempty cells, formulas, notes, comment threads, and the workbook’s two Summary charts. The workbook is preloaded with Renaissance demo evidence. Use prospect-specific evidence for production opportunities.

| Worksheet | Reference range | Behavior to carry into the build |
| --- | --- | --- |
| README | [A1:C25][readme] | Guided setup, evidence intake, and review. Preserve the distinction between editable inputs, source evidence, and model output. |
| Summary | [A4:F29][summary] | Selected scenario and full comparison. Baseline and coverage are shared across cases. The charts cover the visibility ramp and commercial value by scenario. Equivalent search value is a useful alternative when LTV is unavailable and CPC is validated. |
| Inputs | [A3:E24][inputs] | Project fields in rows 4–10. Low/Base/High lift in B15:D15. Shared rates in B16:B19. One LTV and one CPC in B20:B21. |
| Peec Snapshot | [A4:I104][peec] | One row per prompt. Prompt ID, topic, prompt text, visibility, and snapshot date feed the first-pass model. Preserve optional branded status, citation rate, competitor visibility, and notes when supplied. The snapshot is an observation at one point in time. |
| Profound Demand | [A4:E5][profound] | Head term, estimated monthly demand, market or locale, latest complete data period, and notes. Demo has headers and guidance but zero data rows. Require a confirmed mapping from prompt to head term or topic. Treat demand as a directional topic estimate. |
| Ahrefs Context | [A4:H104][ahrefs] | Fallback rows keyed by prompt ID. Preserve topic, proxy term, monthly volume, mapping status, locale or market, source method, and notes. Distinguish missing volume, a mapped value of zero, and a legacy volume with unknown locale. |
| Model Data | [A4:T104][model] | Joins, source priority, demand group, allocation weights, and normalized monthly AI demand. The visible `H` column is the manual Profound mapping in the reference. The app needs one normalized demand input for all three scenarios. |
| Monthly Model | [A4:W17][monthly] | Monthly demand and visibility ramp for each scenario, then exposure, visits, customers, and two separate value measures. Sum flows across the horizon and take final visibility from the last month. |
| Topic View | [A4:F7][topics] | Topic prompt counts, mean visibility, base addressable demand, and directional Base opportunity. The workbook topic shortcut serves prioritization and uses a different calculation grain from Summary. |
| Method & Sources | [A3:B19][method] | Explain coverage, fallback, deduplication, ramp, rates, and caveats. Use the v2 assumption definitions when the workbook notes still describe v1 editable rates. |

The approved intake is individual staff-provided Peec Instant Pitch, Profound, and Ahrefs exports, with an evidence preview and confirmation of prompt-to-topic or proxy mappings. Confirm the accepted file formats, columns, and parsing rules against representative samples. Use the supplied Google Sheet as the calculation reference and demo. Live Google Sheets and vendor connections are follow-up scope.

## 3. Model inputs and rates

Represent percentages internally as fractions and label visibility-lift entry in percentage points. For example, a 20-point lift is 0.20 in the workbook and adds 20 points to the baseline. Validate the entered Low/Base/High sequence, the feasible visibility range, unique prompt IDs, numeric nonnegative monthly demand, compatible market and period, and finite nonnegative monetary inputs. Use USD for both monetary inputs in the pilot. Missing monetary inputs make only the dependent value estimate unavailable. When competitor visibility is available, show the competitor gap as guidance and flag targets above it for review. The model’s visibility cap remains 100%.

| Model-managed assumption | Value | Workbook source and interpretation |
| --- | ---: | --- |
| Annual AI demand growth | 47.50% | `Inputs!B16`. The cited Gartner number is a spending growth forecast. Its application to prompt demand is a modeling proxy. [Gartner forecast][gartner] |
| Ahrefs-to-AI demand factor | 20% | `Inputs!B17`. Original Base assumption carried into v2. Similarweb’s AI chatbot-to-search audience ratio is approximately 20% and provides a plausible rationale for the proxy. Apply it to Ahrefs fallback volume only. [Similarweb landscape][landscape] · [Report chart, p. 14][landscape-chart] |
| AI recommendation visit rate | 6.40% | `Inputs!B18`. Likely matches Profound’s 6.39% observed seven-day ChatGPT visit rate rounded to 6.4%. Use the brief’s fixed value as a modeled visits input. [Profound study, Table 1][mention] |
| AI referral traffic conversion rate | 11.4% | `Inputs!B19`. Similarweb’s public release reports an ecommerce estimate for visits referred by ChatGPT. Document the population when applying it as a shared model assumption. [Similarweb ecommerce release][ecommerce] |

Store these in one versioned configuration with source, rationale, and effective date. The three scenarios share the four rates, LTV, and CPC.

- **LTV input basis.** The brief and workbook use customer lifetime revenue per converted customer for modeled commercial value. First Page Sage publishes a separate **Customer Lifetime Revenue** column alongside its margin-adjusted LTV column. Use the revenue column when that source is an appropriate industry benchmark and record the basis of the entered value. [V2 brief][brief-v2] · [Workbook inputs][inputs] · [First Page Sage benchmark][ltv]
- **CPC input basis.** WordStream’s industry CPC values are medians in USD from US-based Google and Microsoft search ad campaigns running April 2025 through March 2026. Use a relevant industry value as an optional starting point for the user-entered equivalent search value per visit, and record the source and category. [WordStream benchmark and methodology][cpc]

### Provenance of the two proxy assumptions

- **20% Ahrefs factor.** Drive’s earliest available workbook revision on October 22, 2026 (revision 1), contains illustrative 10% / 20% / 30% fallback factors and identifies 20% as Base. October 30 (revision 14) retains that range. November 25 (revision 142) keeps 20% as the shared rate and adds the Similarweb citation. Similarweb’s July report gives 655 million average monthly AI chatbot web visitors on p. 6 and 3.3 billion for the Search category on p. 14, worldwide desktop and mobile web, June 2025–May 2026. Dividing 655 million by 3.3 billion gives about 19.8%, which rounds to 20%. The same ratio using the chart’s rounded labels is 19.7%. This is a comparison of category audiences, so applying it to Ahrefs monthly keyword search volume is a separate model assumption. The workbook history does not show that the author used this division. [Workbook][workbook] · [Similarweb landscape][landscape] · [Report chart, p. 14][landscape-chart]
- **6.40% visit rate.** The October workbook uses 44.7% as its Base and attributes it to the Renaissance sample. The November 25 revision replaces it with the shared 6.40% input and cites Profound and Similarweb. Profound’s Table 1 reports a 6.39% observed brand-site visit rate within seven days of a ChatGPT-introduced mention in its US panel, January–June 2026. That rounds to 6.4% at one decimal. Profound reports a 4.33% forecast baseline and a +2.07 percentage-point lift. The model uses the rounded observed rate as a proxy, so explain the distinction between observed visits and lift. Similarweb’s separate study provides context on downstream visits and gives brand-specific rates. The workbook does not document a weighted blend or other calculation combining the studies. [Workbook inputs][inputs] · [Profound study, Table 1][mention] · [Similarweb downstream research][downstream]

Use both as research-informed model assumptions for the pilot. The report figures and workbook values are verifiable. Their connection to the workbook’s original selection is inferred from the citations, the numerical matches, and revision history. No pre-pilot clarification is needed for that wording.

## 4. Calculation contract

1. **Baseline and coverage.** Average valid observed Peec visibility across the prompt set, including observed zeros. Report positive-demand coverage on the workbook basis of prompts with positive raw demand divided by included prompts. Also show mapped-zero, unavailable, unmapped, and stale rows separately. An absent baseline or total lack of usable demand makes the corresponding opportunity result unavailable.
2. **Map, choose, and allocate demand.** Join Ahrefs by prompt ID and Profound by approved head-term mapping. Use a valid Profound observation first, then a valid Ahrefs observation times 0.20. Count valid zero observations explicitly. Use one demand pool per approved group, with an equal share across the matching prompts. Treat unmatched or unresolved rows as missing. Define the key scope and conflict policy using market, period, source, and duplicate-term cases before freezing the parity fixture. The workbook uses the populated Profound term or Ahrefs term as its key and divides by its prompt count. `SUMIF` on an unmatched populated Profound term can produce a numeric zero and suppress the documented fallback. Require an actual matching observation before selecting Profound.
3. **Apply the shared monthly demand curve and scenario visibility ramp.** Use month indices 1 through 12 to reconcile the demo. Starting monthly demand is the sum of allocated normalized demand. For month `m`, demand is `startingDemand × (1 + annualGrowth)^(m / 12)` for the 12-month reference. Modeled visibility is `min(1, baseline + lift × m / horizonMonths)`. The sheet uses the configurable horizon as the growth exponent denominator while still supplying twelve rows. If variable horizons ship, keep annual compounding tied to elapsed months and specify the month-count and summary rules before implementation.
4. **Calculate additive outcomes.** Incremental exposure is `monthlyDemand × max(0, modeledVisibility − baseline)`. Visits equal exposure × recommendation visit rate. Customers equal visits × conversion rate. Commercial value equals customers × entered LTV. Equivalent search value equals visits × entered CPC. Keep full precision in computation and format only at presentation. Keep the two dollar measures separate and trace each to its input.
5. **Prioritize topics.** Group the mapped prompt rows by topic and expose prompt count, average observed visibility, associated demand and coverage. Preserve the workbook’s Base-only directional priority score for the pilot. It applies the Base lift and average ramp fraction to starting Base monthly demand. Label it as a Base topic priority measure so staff understand its period and purpose when comparing it with the Summary totals.

## 5. Workbook corrections and reconciliation

- **Shared references.** `Model Data!R5:S104` and Base/High monthly formulas reference blank `Inputs!C16:D21` cells after the assumptions were consolidated into column B. The displayed Base/High zeros are therefore unsuitable as expected results. Share B16:B21 equivalents across scenarios and retain B15:D15 as the three distinct lifts.
- **Numeric monetary inputs.** `Inputs!B20:B21` contain instructional strings. Low monthly value cells in columns H/I return 26 errors including their totals, and `Summary!E20:F20` relays those errors. Replace the placeholder strings with typed numeric fixtures in a disposable validation copy. Enter helper text beside the app inputs. Leave missing estimates unavailable by dependency.
- **Coverage and stale methodology.** The demo has 100 Peec prompts, 64 with positive Ahrefs volume, 10 mapped to zero and 26 unmapped. Twelve proxy rows retain legacy volumes with unknown locale. Profound is unpopulated, as are demo competitor-visibility, citation-rate, and branded-status data. The demo exercises the Ahrefs-only path. Use a second case containing real or explicitly synthetic Profound mappings, a mixed-source example, and separate cases with missing and confirmed zero observations. The legacy figures in Method & Sources belong to prior assumptions. Use v2 for the current methodology.
- **Independent 12-month diagnostic.** Applying the shared rates and the workbook’s equal allocation to the current demo yields 31.1845% baseline, 64% positive-demand coverage, and 1,652 starting monthly demand. The Low exposure, visits, and customer results below reproduce the workbook to display precision. Base/High show the effect of correcting shared-rate references. Dollar results require numeric LTV and CPC. Use a corrected workbook copy and an approved representative prospect to sign off the final test fixtures. [Demo evidence][peec] · [Proxy mappings][ahrefs] · [Monthly formulas][monthly]

| Case | Lift | Final visibility | Incremental exposure | Modeled visits | Modeled customers |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low | 10 pp | 41.1845% | 1,412.71 | 90.41 | 10.31 |
| Base | 20 pp | 51.1845% | 2,825.42 | 180.83 | 20.61 |
| High | 30 pp | 61.1845% | 4,238.13 | 271.24 | 30.92 |

### Evidence and validation readiness

The current brief, workbook, and worked examples are enough to begin the workspace and calculation engine when implementation is authorized. Finalizing upload parsers requires files in the actual formats staff will provide. Pilot acceptance also requires an agreed representative prospect case and expected results.

| Input | Available for planning | Needed for the build |
| --- | --- | --- |
| Peec Instant Pitch | 100 populated September 2026 Renaissance prompt snapshots from the demo workbook, including prompt IDs, topics, text, visibility, and date. [Peec demo tab][peec] | One unedited source export, or a redacted copy that preserves the original headers, column types, date formats, and structure. Include competitor visibility and related optional fields if the pilot export provides them. |
| Profound Prompt Volumes | The workbook documents head term, estimated monthly demand, locale, and data period. The tab has zero populated demand records. [Profound demo tab][profound] | One populated export for the latest complete period and its prompt-to-head-term mapping. The example needs at least one usable Profound match. |
| Ahrefs | 100 demo mapping rows, including 64 with positive volume, 10 measured zeros, and 26 unmapped prompts. The sheet records that it used Keywords Explorer Overview and Matching Terms alongside older inputs. [Ahrefs demo tab][ahrefs] | A representative unedited Keyword Explorer volume export in the staff workflow, plus how each keyword is matched to the Peec prompt ID. Confirm whether staff will use one Ahrefs export format or both. |

The [Asana task][asana-task] links the brief and workbook. The three raw vendor exports and the referenced `Sample AEO Forecast - v1.xlsx` turned up in neither the project Drive folders nor targeted checks of Drive, Slack, mail attachments, and the repo. `renaissancebenefits_com_summary.xlsx` and the repo’s Ahrefs fixtures contain site-audit data. The parser for this tool needs monthly keyword volumes. [Project folder][project-drive] · [Site-audit fixtures](../../../lib/technical-audit/__fixtures__)

### Pilot export and handoff checklist

Use Renaissance Benefits if its completed Instant Pitch is available, or one other approved pilot prospect. Base all three exports on that prospect’s Peec prompts and use the same target country. Gather one comparable set before collecting additional prospects.

1. **Peec AI → completed Instant Pitch → Prompts.** Select the prospect’s brand, target country, and the pitch run’s date range and engines. If the Prompts table offers **Export**, download it as a CSV with one row per prompt and the prospect’s **Visibility** metric. Keep prompt text, ID if exported, topic, and any optional branding, citation, or competitor fields available in that report. If the table has no export, use **Settings → Company → Projects → ⋯ on the pitch project → Export chats → Generate export**, then download the CSV. Include the dates, country, and engines selected in the Prompts view and a screenshot of its column headings if you send the chats export. Check the sample before deciding if it provides enough detail to reproduce the per-prompt visibility shown in Peec. An aggregate visibility chart does not provide the required prompt-level baseline. [Peec dashboard][peec-dashboard] · [Peec export documentation][peec-exports]
2. **Profound → Prompt Volumes → Bulk Analysis.** Paste the distinct short topic terms that correspond to the Peec prompts, such as `employee benefits` for a longer benefits question. Run the analysis for the prospect’s country and download the native CSV with head terms and estimated monthly AI prompt volumes. Use the latest complete month. If the export includes a time series, keep the original period columns. Record the period, region, platform filters, and match mode whenever the file omits them. If the target country or month is unavailable, record what the report offers so it can be checked against the pilot model. Include at least one term with usable volume that maps to a Peec prompt. [Profound Bulk Analysis CSV][profound-exports] · [Profound region filters][profound-regions]
3. **Ahrefs → Keywords Explorer → Overview.** Paste the final Google search keywords that best represent the Peec prompts, select the same country, and click **Search**. Export the resulting keyword metrics table to CSV from **Export** or **⋯**. Keep **Keyword** and country-level **Volume** (average searches per month), with country and export date noted separately if absent. Keep the CPC column if exported. Use **Matching terms** to find proxies if needed, then paste the chosen terms into Overview for this one sample. A global-volume column or a site audit will not supply the pilot’s country-level keyword volumes. [Ahrefs bulk keyword search][ahrefs-bulk] · [Ahrefs report export][ahrefs-exports] · [Ahrefs volume definition][ahrefs-volume]

**Handoff.** Upload the native exports to the existing [AEO Opportunity Model Tool shared Drive folder][project-drive] and use that folder’s existing access. Keep the original headers, blank cells, measured zeros, and file formatting. If redaction is needed, use the same replacements wherever the prompt or term is used and preserve the file structure. Keep the exports in Drive. The PR records the checklist only.

**Mapping and filter notes.** Add one small `prompt-mapping.csv`, use the existing workbook mappings where they match these files, or paste the mapping in the project chat. Use one row per Peec prompt with `peec_prompt_id` (exact prompt text if no ID is available), `profound_head_term`, and `ahrefs_keyword`. Copy the term as it appears in the corresponding export. Leave an unmatched source blank and retain genuine zeros in the original export. Include at least one Profound match and one prompt with only an Ahrefs match in the sample set. Provide the prospect/domain, country, Peec run dates and engines, Profound month and filters, and Ahrefs export date wherever these are missing from the files. Once uploaded, share the file names or Drive links in the same chat for inspection.

### Worked cases for the build

- **Renaissance workbook diagnostic.** The real demo inputs above verify the 12-month Ahrefs-fallback math through visits and customers once the shared-rate references are corrected. Its Profound tab is empty and its LTV and CPC fields are instructional text. With illustrative inputs of **$1,000 LTV** and **$4 CPC**, the independently calculated commercial value is **$10,307.13 / $20,614.26 / $30,921.40** for Low/Base/High. The equivalent search value is **$361.65 / $723.31 / $1,084.96**. These values are proposed regression expectations from the documented formulas. The source workbook remains a diagnostic until a corrected copy reconciles and the project team agrees on the fixture inputs.
- **Synthetic mixed-source case.** Use the six invented rows below to exercise Profound priority, equal allocation, Ahrefs fallback, a measured zero, and missing data. Use one consistent market and period, a 12-month horizon, lifts of 10 / 20 / 30 percentage points, and the same illustrative LTV and CPC. This case establishes expected calculation results. Actual vendor exports will establish the parser contract.

| Prompt | Observed visibility | Profound evidence | Ahrefs evidence | Expected monthly AI demand |
| --- | ---: | --- | --- | ---: |
| P1 | 10% | Shared head term A, 1,000 demand | 600 volume | 500 |
| P2 | 20% | Shared head term A, 1,000 demand | 700 volume | 500 |
| P3 | 30% | Entered head term has no matching observation | Shared proxy B, 500 volume | 50 |
| P4 | 0% | Matched head term Z, measured zero | 900 volume | 0 |
| P5 | 40% | Missing | Missing | Unavailable |
| P6 | 20% | Missing | Shared proxy B, 500 volume | 50 |

The synthetic case should start at **20% observed visibility** and **1,100 monthly AI demand**, with **four of six prompts** covered by positive demand, one measured zero, and one missing. The matched zero stays zero even with Ahrefs available. The unmatched Profound term on P3 uses the Ahrefs fallback. Both rows mapped to proxy B share the converted volume.

| Case | Final visibility | Incremental exposure | Modeled visits | Modeled customers | Commercial value | Equivalent search value |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Low | 30% | 940.67 | 60.20 | 6.86 | $6,863.10 | $240.81 |
| Base | 40% | 1,881.33 | 120.41 | 13.73 | $13,726.20 | $481.62 |
| High | 50% | 2,822.00 | 180.61 | 20.59 | $20,589.31 | $722.43 |

Use the same precision in the calculations for both cases and round only the displayed results. For the pilot, agree on the Renaissance monetary inputs and approve a representative Profound-first case with expected outputs. The synthetic case is ready for the arithmetic check and can serve as the representative case if the project team approves it. The populated Profound export remains necessary to validate the upload format.

## 6. Implementation and verification sequence

1. Once implementation is authorized, start the deterministic model in a feature module such as `lib/aeo-opportunity-model/`, with typed input, provenance, normalized evidence, per-scenario monthly results, and diagnostics. Keep UI and data parsing outside the arithmetic. Add the registry entry, guarded workspace route, and guided inputs and results in the same PR.
2. Gather representative export samples in parallel. Confirm the field contract and mapping behavior against them before finalizing parsers. Compare existing Peec code with the approved export shape before reusing any adapter. Scope any required server endpoints to the feature and add each to the repo’s route inventory. [Existing Peec pull](../../../lib/aeo-outbound/pull.ts) · [Route inventory](../../../lib/auth/api-routes.test.ts)
3. Build a corrected comparison workbook separately from the source and record accepted expected values for both worked cases. Use the pilot defaults below and verify benchmark wording against the available source notes.
4. Test source priority, joins, duplicate allocations, mixed sources, valid zeros, blanks, conflicting volume, missing money fields, decimal versus percentage-point entry, headroom, horizon, monthly reconciliation, and scenario switching. Verify observed data and model results are clearly distinguished. Exercise both tools from New Business, direct paths, Snapshot report and Settings paths, and signed-out, client, and allowed staff sessions.
5. Confirm Vitest discovers added tests. Run changed-file lint and `make check` locally on the PR head, including type checks, tests, Server Component boundary checks, and production build. Run a staff walkthrough with the approved prospective-user example before the draft moves to review. [Vitest](../../../vitest.config.ts) · [Local checks](../../../Makefile)

## 7. Confirmed requirements and open decisions

| Confirmed from the brief and workbook | Implication for the build |
| --- | --- |
| Visibility lift is the only assumption that varies across scenarios. LTV, CPC, and the four fixed rates are shared. [V2 brief][brief-v2] · [Workbook inputs][inputs] | Build three lift controls in percentage points, two commercial inputs, and a read-only methodology panel for the fixed rates. |
| Peec provides the observed baseline. Use Profound demand first, Ahrefs as fallback, and allocate shared demand across matched prompts. [V2 brief][brief-v2] · [Workbook methodology][method] | Build one normalized evidence set for all three scenarios. Show missing, stale, and unmapped evidence separately from observed zero. |
| The workbook leads with modeled commercial value and offers equivalent search value when conversion economics are unavailable. [Workbook sales interpretation][sales-interpretation] | Use that headline order. Keep supported non-monetary outcomes visible when an input needed for a value estimate is missing. |
| The workbook has a 12-month monthly model and a Base-only directional Topic View. [Monthly model][monthly] · [Topic View][topics] | Use 12 months and Base-only topic priorities for the pilot. |

The [decision log](../../official-feedback/aeo-opportunity-model-tool-decisions-for-approval.md) records the approved intake and pilot scope. USD, competitor-gap warnings, and visible evidence dates and coverage are planning defaults. Show the results the available evidence can support and raise a cutoff decision only if a pilot case requires one.

| Remaining work | How to close it |
| --- | --- |
| Export details and mapping | The project team gathers representative Peec Instant Pitch, Profound, and Ahrefs exports and identifies the mapping owner. |
| Validation fixtures | The project team supplies approved or explicitly illustrative LTV and CPC for Renaissance and a second worked case with Profound data and expected results. |
| Benchmark source notes | Use the provenance above and the [Decisions for Approval source notes][tina-decisions]. Describe both rates as research-informed model assumptions. Reopen attribution only if the pilot requires an exact account of how either figure was originally selected or a measured prospect-specific rate. |
| Stakeholder QA | Bring Tina the working pilot and reconciled examples through the repo’s normal staging QA. [Promotion process](../../../CLAUDE.md) |

## 8. Follow-up prospect share link

The pilot stays screenshare-only and keeps the opportunity in the active session. The share-link follow-up would let staff send a frozen, read-only version of an approved opportunity. Snapshot provides the reference workflow. Staff approve a particular report revision, copy a link that opens without login, and can revoke it later. Snapshot saves the final HTML and serves it from the token route. [Snapshot approval and revoke](../../../app/actions/aeo-outbound.ts) · [Snapshot share route](../../../app/snapshot/%5Btoken%5D/route.ts)

### Proposed staff and prospect flow

1. Staff run the model and open **Preview share report**. Show the exact prospect view with the selected scenario, Low/Base/High comparison, evidence dates and coverage, and modeled value-at-stake caveats. Use the existing reporting site’s branding. Keep raw vendor uploads, prompt-level evidence, internal notes, and staff controls inside the workspace. Include LTV, CPC or other sensitive business inputs only when the approved report view explicitly calls for them.
2. Staff **Approve and create link** after checking the prospect view. The server validates the approved result, freezes it, and creates an opaque link, for example `/opportunity-model/[token]`. Staff copy it and send it through their normal follow-up channel. Anyone holding an active link can open it without logging in, so it can also be forwarded.
3. Staff can find and revoke a published link. If inputs or assumptions change, preview and approve a new report. The previous link continues to show its original figures until it is revoked or expires under the selected policy.

### Implementation work for the follow-up

| Area | What it takes |
| --- | --- |
| Published report contract | Define the prospect-safe fields and store an immutable, versioned result separate from the working inputs. Preserve the approved scenario, displayed totals, evidence dates, and methodology version so future model updates cannot change a sent result. Server-validate or recompute the result before freezing it. |
| Persistence and link management | Add a feature-owned Postgres record for each published snapshot and its unique token, publisher, publication time, and revocation state. Store expiry only if the policy includes it. Retain enough staff-only metadata to list and manage links after the workspace session ends. This persistence can be built independently of saved drafts. Handle repeat publication attempts and revocation consistently. [Snapshot storage pattern](../../../lib/aeo-outbound/store.ts) · [Token pattern](../../../lib/aeo-outbound/token.ts) |
| Staff actions | Guard preview, publish, copy access, and revoke with the Opportunity Model staff permissions. Use the existing clipboard feedback behavior where it fits. Keep the intended recipient label staff-only if the team needs one for link management. [Copy link](../../../components/aeo-outbound/copy-link.tsx) |
| Prospect route | Serve only the frozen prospect report, with noindex and no-store behavior. Return the same unavailable response for invalid, revoked, or expired links. Use the configured environment origin for generated URLs and verify the deployment separates test and live links. Keep tokens and report content out of application logs. [Share origin](../../../lib/aeo-outbound/share-origin.ts) · [Route inventory](../../../lib/auth/api-routes.test.ts) |

Open tracking can be scoped separately from link delivery. Snapshot has best-effort tracking and filters some automated accesses. The first Opportunity Model link can focus on publish, copy, view, and revoke. Decide the public fields, publish permissions, expiry or revocation policy, and whether tracking is needed when this follow-up is scheduled. [Snapshot open tracking](../../../lib/aeo-outbound/opens.ts)

### Verification for the follow-up

Verify that the authenticated preview and the logged-out prospect view match, and that published figures survive changes to the working inputs and model defaults. Test denied publish and revoke attempts, retries, invalid and revoked links, expired links if supported, clipboard fallback, production and staging origins, response headers, and the prospect response for internal-data exposure. Check the viewer on mobile and confirm the pilot still works without any sharing workflow. Run changed-file lint and `make check` locally on the follow-up PR. Implementation belongs on its own feature branch and PR after the pilot, once authorized.

## 9. Vendor API intake

Use Peec, Profound, and Ahrefs APIs as the long-term evidence intake. Staff select a completed pitch, confirm the prompt-to-term mappings, and load an evidence snapshot into the same model used for the screenshare. The approved export-based pilot is the starting scope until API intake is authorized for implementation. The endpoint contracts below were checked against vendor documentation on December 3, 2026. See the [read-only API checks](#read-only-api-checks-on-december-3-2026) for verified account access and the remaining tests.

### Peec AI Customer API

**Access.** Base URL `https://api.peec.ai/customer/v1`. Send `X-API-Key` from `PEEC_AI_CUSTOMER_TOKEN`. Customer API access is included on agency plans and eligible brand plans. Use the existing company key for staff selecting among pitches and pass the selected `project_id` to project calls. A project-scoped key is suitable for validating one pitch with a known ID. Keep all calls server-side. [API access](https://docs.peec.ai/api/introduction) · [API authentication](https://docs.peec.ai/api/authentication) · [Repo transport](../../../lib/aeo-outbound/peec.ts)

| Call | Request and fields to keep |
| --- | --- |
| `GET /projects` | Use company scope and `limit`/`offset`. Keep `id`, `name`, `status`, and `country_code` as a market hint. Match Snapshot’s `PITCH` and `PITCH_ENDED` picker. Status identifies pitch type or lifecycle. Confirm that the selected run has completed and choose its actual reporting dates. [List projects](https://docs.peec.ai/api-reference/company/list-projects) · [Snapshot project picker](../../../lib/aeo-outbound/pull.ts) |
| `GET /brands` | Keep `id`, `name`, `is_own`, and `domains`. Resolve the one own-brand record for the selected pitch and confirm it against the prospect domain. Use the chosen competitor IDs if the opportunity shows headroom. [List brands](https://docs.peec.ai/api-reference/project/list-brands) |
| `GET /prompts` and `GET /topics` | Keep `id`, prompt text from `messages[].content`, `topic.id`, `user_location.country`, and `is_archived`. Join topic ID to `data[].id` and `name` from `/topics`. The prompt list defaults to active rows. Request `is_archived=true` separately when reconciling historical report rows. The prompt-list date filters apply to creation time, so use the date range on the report call for pitch observations. [List prompts](https://docs.peec.ai/api-reference/project/list-prompts) · [List topics](https://docs.peec.ai/api-reference/project/list-topics) |
| `GET /model-channels` | Resolve selected engine channel IDs and labels against the pitch view. Keep the historical selection with the snapshot. Use channel IDs in report filters. [List model channels](https://docs.peec.ai/api-reference/project/list-model-channels) |
| `POST /reports/brands` | Send `project_id`, pitch `start_date` and `end_date` as `YYYY-MM-DD`, `dimensions: ["prompt_id"]`, and `limit`/`offset`. In `filters`, use `country_code` and `model_channel_id` with `operator: "in"` and `values` for the selected population. Use the same form with `brand_id` in `having` to select the prospect and any chosen competitors after aggregation. Read `data[].brand.id`, `prompt.id`, `visibility`, `visibility_count`, and `visibility_total`. [Brands report](https://docs.peec.ai/api-reference/reports/get-brands-report) · [Report filtering](https://docs.peec.ai/api/filtering-and-dimensions) |

Join each prospect row to the prompt by ID. Keep observed visibility as a fraction. A zero with a positive observation count is measured zero. An absent row or zero `visibility_total` needs an unavailable state. If engine-level results are needed, request `model_channel_id` as an additional dimension and aggregate within each prompt with `Σ visibility_count / Σ visibility_total`. The model continues to calculate its baseline as the mean of the eligible per-prompt observations. Use `limit`/`offset` until complete and reject duplicate natural keys (brand and prompt, plus any additional dimensions). Use Peec's project-level rate headers and the existing bounded paging and retry behavior. Optional branded status can be joined through prompt tag IDs and `/tags`. Citation rates require their own validated denominator and are optional for the model. [Rate limits](https://docs.peec.ai/api/ratelimits) · [Tag metadata](https://docs.peec.ai/api-reference/project/list-tags)

### Profound Prompt Volumes API

**Access.** Base URL `https://api.tryprofound.com`. Use `X-API-Key` from `PROFOUND_AI_ACCESS_TOKEN`. Profound documents REST access on Enterprise and keys tied to a user’s organization access. Verify that the current organization is entitled to Prompt Volumes. Discover the organization with `GET /v1/org` as needed. Pass its UUID as `organization_id` when the key has multiple API-enabled organizations. This lookup uses an organization and a term. Reuse the existing client’s authentication configuration and decode the Prompt Volumes response with its own schema. [Authentication](https://docs.tryprofound.com/rest-api/authentication) · [REST schema](https://api.tryprofound.com/openapi.json) · [Repo client](../../../lib/profound/client.ts)

- **Request.** `POST /v2/prompt-volumes/volume/on-the-fly` once per distinct approved head term, country, match mode, period, and platform selection. Send `keyword`, `matching_type` (`phrase_match` or `exact_match`), `start_date`, `end_date`, and `regions` as an array with the ISO alpha-3 country code such as `USA`. Dates delimit the event weeks used by the query. Use a window that covers the latest complete reporting month and verify the boundary in the account. `platforms` is optional and currently accepts `chatgpt.com`, `gemini.google.com`, and `perplexity.ai`. Use the same match mode and platform settings as the comparison in the Profound UI. [Keyword Volume request](https://docs.tryprofound.com/rest-api/prompt-volumes/query-volume-v2)
- **Response.** Inspect `info.truncated` and `info.total_rows`. Keep `data[].country_code`, `platform`, `matching_type`, `frequency`, `date`, and `volume`, plus the requested term and filters. Use the `frequency: "Month"` row or rows for the verified month and market. The documented response is by country, platform, and period. Verify an all-platform rollup against the equivalent UI view before using it. If that cannot be reconciled, use an agreed single-platform slice with its scope shown, or mark that demand unavailable. Omitted or privacy-suppressed rows are unavailable. Preserve an explicit numeric zero and keep a truncated result out of the calculation. [Keyword Volume response](https://docs.tryprofound.com/rest-api/prompt-volumes/query-volume-v2)
- **Usage.** Profound documents 1,000 distinct keywords per organization per UTC day, with `429`, `Retry-After`, and quota headers at the cap. Deduplicate lookups, use bounded concurrency, and retain the accepted response when staff switch scenarios. On `query_too_broad`, reduce the request scope while preserving the required country and period. [Keyword Volume limits](https://docs.tryprofound.com/rest-api/prompt-volumes/query-volume-v2)

### Ahrefs Keywords Explorer API

**Access.** Base URL `https://api.ahrefs.com/v3`. Use `Authorization: Bearer` with `AHREFS_API_KEY` and verify the workspace has access to Keywords Explorer Overview. Ahrefs lists Lite or higher for country-specific queries. The repo’s existing Ahrefs integration calls Site Audit. Its environment variable is reusable if its key and allowance cover this endpoint. [API key setup](https://docs.ahrefs.com/en/api/docs/api-keys-creation-and-management) · [Overview entitlement](https://docs.ahrefs.com/en/api/reference/keywords-explorer/get-overview) · [Repo Site Audit client](../../../lib/technical-audit/ahrefs.ts)

- **Request.** `GET /keywords-explorer/overview` with `country=us` (substitute the selected ISO alpha-2 market), `keywords` as a URL-encoded comma-separated list of distinct approved Google keyword proxies, `select=keyword,country,volume`, and a `limit` covering the submitted batch. Batch by country and stay within practical URL lengths. Request `cpc` only if staff want an optional reference for their entered CPC. Use `GET /keywords-explorer/matching-terms` only for optional proxy discovery, with staff approval before a suggested keyword becomes a mapping. [Overview parameters](https://docs.ahrefs.com/en/api/reference/keywords-explorer/get-overview) · [Matching Terms](https://docs.ahrefs.com/en/api/reference/keywords-explorer/get-matching-terms)
- **Response.** Read `keywords[].keyword`, `country`, and `volume`. `volume` is the country-level average monthly Google volume over the latest known 12 months. Match it back to the requested proxy and keep the request date. Use the model’s 20% fallback factor once on a usable Ahrefs observation. Keep missing and `null` values unavailable and preserve a returned zero. If requested, store `cpc` as vendor evidence and convert USD cents to dollars for display. The model’s single paid-search CPC remains a staff-entered assumption. [Overview response fields](https://docs.ahrefs.com/en/api/reference/keywords-explorer/get-overview)
- **Usage.** Ahrefs charges by returned rows and selected fields, with a 50-unit minimum for an uncached Overview call. Batch lookups and read `x-api-units-cost-total-actual` and `x-api-cache`. Keep refresh deliberate and use bounded retries for `429`. Ahrefs documents a default limit of 60 requests per minute. [Unit consumption](https://docs.ahrefs.com/en/api/docs/limits-consumption) · [Rate limiting](https://docs.ahrefs.com/en/api/docs/introduction#rate-limiting)

### Application flow and account verification

1. **Load the pitch and confirm mappings.** Use the Peec prompt ID as the join key for the approved Profound head term and Ahrefs proxy. Start from matching workbook mappings when available. Pass the chosen market in each vendor’s country format and record the selected dates, platform scope, match mode, evidence retrieval time, and mapping version. Keep lifetime revenue and paid-search CPC as model inputs. Google Sheets remains the reference for parity.
2. **Fetch and normalize evidence on demand.** Run the API calls through an authenticated staff action, validate each response, and preview row counts and coverage before applying it to the model. Use Profound first and Ahrefs for rows with confirmed missing or unavailable Profound demand. A measured zero remains a usable observation. A failed, unauthorized, rate-limited, or incomplete request remains a source error. Retain any prior accepted snapshot with its original date. Scenario changes recalculate the accepted evidence in session. Staff explicitly refresh to make new API calls.
3. **Verify one small set with the existing server credentials.** Confirm a completed Peec pitch is accessible and reconcile its prompt count and individual visibility values to the pitch view using identical filters. Check at least one Profound head term in a complete month, including the API’s monthly bucket and platform rows against the same UI filters. Check two or three Ahrefs keywords with matching market and Volume, and record actual API units. Validate a Profound-first match, an Ahrefs fallback, a measured zero, and an unavailable row using the small set or documented test fixtures. Capture sanitized response examples for adapter tests. The representative vendor CSVs remain the file-format samples for the approved upload flow.
4. **Provision only a missing credential or entitlement.** The repo declares `PEEC_AI_CUSTOMER_TOKEN`, `PROFOUND_AI_ACCESS_TOKEN`, and `AHREFS_API_KEY`. Verify the existing server configuration has the required access before creating keys. If needed, use the team’s secret manager and the existing server-only variables. Check staff authorization before project discovery or refresh and keep credentials and raw vendor data out of logs and Git. Record sanitized errors, rate limits, and approved evidence totals for review. [Existing environment variable names](../../../.env.example)

### Read-only API checks on December 3, 2026

| Vendor | Verified | Still open |
| --- | --- | --- |
| Peec | The key from the local Outbound Snapshot checkout returned HTTP `200` on project discovery, prompt and brand lookup, observation-date lookup, and `POST /reports/brands`. For one completed U.S. pitch, all **20** report rows joined to distinct prompt IDs and matched `visibility_count / visibility_total`. **10** rows were measured zeros with observations. The original local reporting key returned `401`. The production Snapshot route independently listed completed pitches. [Brands Report](https://docs.peec.ai/api-reference/reports/get-brands-report) · [Snapshot project route](../../../app/api/aeo-outbound/projects/route.ts) | The prompt and aggregate comparison is complete for the [matched prospect](#matched-prospect-api-and-dashboard-check). |
| Profound | The existing `PROFOUND_AI_ACCESS_TOKEN` returned HTTP `200` from Prompt Volumes for `employee benefits`, US, `phrase_match`, October 2026. The response contained 15 rows with `info.truncated=false`. Three October monthly rows had positive numeric `volume`, one each for ChatGPT, Gemini, and Perplexity. [Prompt Volumes endpoint](https://docs.tryprofound.com/rest-api/prompt-volumes/query-volume-v2) | Reconcile the platform rows to the equivalent Profound UI view before adopting an all-platform figure. |
| Ahrefs | The key from the local AEO Signal Finder checkout returned HTTP `200` in one U.S. Keywords Explorer Overview request. Both `employee benefits` and `group health insurance` returned matching U.S. rows with usable numeric `volume`. The response reported **50 actual API units**. [Keywords Explorer Overview](https://docs.ahrefs.com/en/api/reference/keywords-explorer/get-overview) | The dashboard comparison is complete for the nine [matched prospect](#matched-prospect-api-and-dashboard-check) terms. Confirm the reporting environment has the intended key and allowance before enabling the integration. |

All three source endpoints returned the fields needed for the model in these small checks. Existing keys were read directly from their local files and used in memory. See the [matched prospect check](#matched-prospect-api-and-dashboard-check) for the combined model and dashboard comparison. The pilot export checklist continues to cover native upload formats.

### Matched prospect API and dashboard check

**December 3, 2026.** Used one completed U.S. sports nutrition pitch from November 24, 2026. Mapped all 20 Peec prompts to nine demand groups for this diagnostic. The mappings are analyst choices for this test. Use staff-approved mappings for the pilot. All three API pulls succeeded and the vendor dashboards agreed at displayed precision for the selected scope. The dashboard follow-up used existing reports, temporary filters, pagination, and an unsaved keyword search.

| Source | Verified on the matched prospect | Dashboard comparison |
| --- | --- | --- |
| Peec | The own brand had 20 of 20 prompts with valid observed visibility and 10 measured zeros. All 20 rows matched their numerator divided by observations. The model’s per-prompt mean was **14.3861%**. The pooled visibility across all chats was **85 / 586 = 14.5051%**. The Nov 24 snapshot covered U.S. ChatGPT, Gemini, and Google AI Overview observations. | The Nov 24 Prompts report showed **20 U.S. prompt rows** across two pages. All 20 joined by exact prompt text and matched the API to the nearest whole percentage point. The dashboard showed all **10** measured zeros and the group’s **15%** visibility matched the rounded pooled API value. The model uses the per-prompt mean for its baseline. |
| Profound | Nine U.S. phrase-match requests returned eight usable ChatGPT monthly values and one absent result for the certification term, with no truncation. Used October 2026, the latest month selectable in the account’s monthly dashboard. | **Eight numeric values matched at displayed precision**, and the certification term showed a dash in the dashboard and had no API observations. Compared Bulk Analysis in Phrase match mode with October 2026, United States, and ChatGPT selected. |
| Ahrefs | One U.S. Keywords Explorer Overview request returned a numeric `volume` for all nine mapped keywords and reported 108 actual API units. The certification proxy `nsf certified supplements` returned 1,100. | The Google, United States Keywords Explorer Overview matched **all nine** API `volume` values at the displayed precision of the **SV** column. The fallback term showed **1.1K**. |

**Profound month boundary.** With all other request settings fixed, the October U.S. ChatGPT `protein powder` volume was **286,293** with `start_date=2026-10-01` and **336,993** with `start_date=2026-09-28`. Both requests ended on November 15. The dashboard showed **337k** for October. For monthly reconciliation, include the event week that overlaps the start of the month, retain the returned `frequency: "Month"` row for the selected month, and verify a complete selectable month. Verify this behavior on another month before freezing a date helper. Using the wider request window, the matching rows were:

| Head term | Prompts | Profound API | Profound UI | Ahrefs keyword | Ahrefs API | Ahrefs UI |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| amino acid supplements | 1 | 31,317 | 31.3k | amino acid supplements | 6,800 | 6.8K |
| sports nutrition brands | 6 | 23,491 | 23.5k | sports nutrition brands | 150 | 150 |
| protein powder | 4 | 336,993 | 337k | protein powder | 1,010,000 | 1.0M |
| workout recovery supplements | 1 | 20,199 | 20.2k | post workout supplements | 1,000 | 1.0K |
| banned substance tested sports supplements | 2 | Unavailable | — | nsf certified supplements | 1,100 | 1.1K |
| electrolyte supplements | 1 | 35,043 | 35k | electrolyte supplements | 3,000 | 3.0K |
| workout supplements | 3 | 58,576 | 58.6k | workout supplements | 2,800 | 2.8K |
| endurance supplements | 1 | 31,439 | 31.4k | endurance supplements | 600 | 600 |
| muscle building supplements | 1 | 20,278 | 20.3k | muscle building supplements | 3,700 | 3.7K |

**Model diagnostic.** Profound supplied eight shared demand pools covering 18 prompts. The two certification prompts shared `1,100 × 20% = 220` Ahrefs-derived demand, or 110 per prompt. The nine pools totaled **557,556** starting monthly demand after deduplication. This run uses the observed Peec baseline across three engines and the verified ChatGPT-only Profound demand slice. Treat it as a diagnostic case with that scope shown. The illustrative lifts below use the documented 12-month ramp and shared rates. Monetary outputs require agreed lifetime revenue and cost per click.

| Scenario | Visibility lift | Final visibility | Incremental exposure | Modeled visits | Modeled customers |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low | 10 pp | 24.3861% | 476,794.75 | 30,514.86 | 3,478.69 |
| Base | 20 pp | 34.3861% | 953,589.49 | 61,029.73 | 6,957.39 |
| High | 30 pp | 44.3861% | 1,430,384.24 | 91,544.59 | 10,436.08 |

Keep any additional dashboard evidence in the project’s existing restricted evidence location. The PR records aggregate diagnostics and generic terms. Raw prompt text, project IDs, and credentials stay within their source environments.

[brief-v2]: https://docs.google.com/document/d/1DJW1qEn6JZGV0QTEZMD_NG8SE-FxU2aqv8V4aUy0jdU/edit?tab=t.r8ksrnwi6a49
[brief-v1]: https://docs.google.com/document/d/1DJW1qEn6JZGV0QTEZMD_NG8SE-FxU2aqv8V4aUy0jdU/edit?tab=t.0
[workbook]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit
[asana-task]: https://app.asana.com/1/1206889221989604/project/1214248716977220/task/1220906609288979
[project-drive]: https://drive.google.com/drive/folders/1i2sfW8hnHXwP7DNvlYKgez0mI1d-UtOs
[peec-dashboard]: https://help.peec.ai/article/part-4-reading-your-dashboard-phist06f5krvh02d6snjrvbc
[peec-exports]: https://help.peec.ai/article/where-can-i-export-my-data-and-can-i-get-full-urls
[profound-exports]: https://www.tryprofound.com/blog/prompt-volumes-bulk-analysis
[profound-regions]: https://www.tryprofound.com/features/prompt-volumes?tab=data
[ahrefs-bulk]: https://help.ahrefs.com/en/articles/1346260-how-to-bulk-search-keywords-in-keywords-explorer
[ahrefs-exports]: https://help.ahrefs.com/en/articles/4934988-how-can-we-export-an-ahrefs-report
[ahrefs-volume]: https://help.ahrefs.com/en/articles/1077603-how-often-is-the-data-in-keywords-explorer-and-site-explorer-updated
[readme]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=692983900&range=A1:C25
[summary]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=835369201&range=A4:F29
[sales-interpretation]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=835369201&range=A25:B29
[inputs]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=1837355990&range=A3:E24
[peec]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=590553394&range=A4:I104
[profound]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=1376000034&range=A4:E5
[ahrefs]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=1755274572&range=A4:H104
[model]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=1750157817&range=A4:T104
[monthly]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=352664151&range=A4:W17
[topics]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=1987444564&range=A4:F7
[method]: https://docs.google.com/spreadsheets/d/1OfisQmfsBmVMhw8ZyAbnrKXtcyXIdcIyBofaRVqTl8w/edit#gid=489900621&range=A3:B19
[gartner]: https://www.gartner.com/en/newsroom/press-releases/2026-11-12-gartner-forecasts-artificial-intelligence-infrastructure-spending-to-represent-59-percent-of-total-global-artificial-intelligence-spending-in-2027
[landscape]: https://www.similarweb.com/corp/reports/2026-generative-ai-landscape/
[landscape-chart]: https://brandplatform.by/wp-content/uploads/2026/09/similarweb_genai-landscape_ai-search_2026.pdf#page=14
[mention]: https://www.tryprofound.com/blog/the-ai-mention-effect
[downstream]: https://aisearch.similarweb.com/blog/after-ai-recommends-your-brand/
[ecommerce]: https://ir.similarweb.com/news-events/press-releases/detail/132/similarwebs-3rd-annual-global-ecommerce-report-growth-shifts-to-apps-and-ai
[ltv]: https://firstpagesage.com/reports/average-customer-lifetime-value-ltv-clv-for-a-services-company-fc/
[cpc]: https://www.wordstream.com/blog/2026-google-ads-benchmarks
[tina-decisions]: https://docs.google.com/document/d/1TEhJCLzfuU5xTqxSLt85SIiwVUQS3Ayl-wJS2_Uga5k/edit
