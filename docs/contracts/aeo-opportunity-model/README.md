# AEO Opportunity Model: data contract

This is the data contract for an AEO Opportunity Model result (spec section 10, decision H7). It lists every field a result carries, from the prospect and the evidence to the numbers Results shows, and names the brief line and the workbook cell each one comes from.

- **Generated, not hand-written.** Everything in this folder except this README comes from `lib/aeo-opportunity-model/contract.ts` through `renderContractFiles()` in `contract-yaml.ts`. `contract-yaml.test.ts` fails if a file is edited by hand, differs from the generated one, or a stray file shows up. To change it, I edit `contract.ts`, run `npx tsx scripts/gen-aeo-opportunity-contract.ts` from the repo root (it rewrites this folder), and commit both.
- **Enforced in the app, in TypeScript.** contract-core is a Python library, so it can't run here. The gate in `lib/aeo-opportunity-model/gate.ts` (`runGate`) checks every field against the contract and adds the rules a field list can't express: the null chain (a missing number stays null, never 0), the 13 point ramp, the selected scenario, the panel entries and their sources, the caveat, the suggested label and the coverage warning. It also reruns the model and the topic grouping on the same evidence and inputs and checks the result and topic rows match, so a number can't be swapped for a 0. `GATE_RULES` lists each rule in plain English with the spec line it implements, and `gate.test.ts` proves each one fires.
- **Where the sources come from.** The brief is the AEO Opportunity Model Brief (PDF, pages 1 to 5 read 2026-12-08). The workbook cells were read from the sheet on 2026-12-08. A field whose workbook cell says "none" has no matching cell in the sheet, and the comment says so.
- **Not checked with contract-core yet.** I haven't run `contract lint` on these files. The layout copies the AEO Informed Social contract, which was linted with contract-core v0.7.0.

Every boundary is in `observe` mode. The gate is what refuses a bad result.

## Checking the app against the workbook

`scripts/aeo-model-sheet-parity.mts` reads the workbook's 100 Model Data rows and its expected cells read-only, runs the rows through the app's own code (`liveReportSource`, `allocateDemand`, `projectScenario` and `reportTopics`, with `MODEL_RATES` and `DEFAULT_LIFTS`), and prints pass or fail for each cell. It checks every row of Model Data!Q5:Q104, Summary!B8:B9, Monthly Model!D17:G17, K17:N17 and R17:U17, and Topic View!B5:C7. The cell list is `PARITY_RANGES` in `lib/aeo-opportunity-model/sheet/parity.ts`. Neither file holds a figure from the workbook, and the output never prints a row, a term, a topic name or a visibility that matched.

It runs on request, never in CI. From the repo root, with `GOOGLE_SERVICE_ACCOUNT_KEY` in `.env.local`:

```bash
AEO_MODEL_SHEET_ID=<model workbook id> npx tsx --env-file=.env.local scripts/aeo-model-sheet-parity.mts
```

Exit 0 means every counted cell matched. Exit 1 means a cell failed, the read failed, or a cell was blank or not a number; the message names the cell. While the workbook's Inputs!C16:D19 are blank, Base and High exposure, visits and customers read 0 in the sheet, so a mismatch there prints as `gap` and is left out of the exit code.
