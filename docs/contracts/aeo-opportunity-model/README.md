# AEO Opportunity Model: data contract

This is the data contract for an AEO Opportunity Model result (spec section 10, decision H7). It lists every field a result carries, from the prospect and the evidence to the numbers Results shows, and names the brief line and the workbook cell each one comes from.

- **Generated, not hand-written.** Everything in this folder except this README comes from `lib/aeo-opportunity-model/contract.ts` through `renderContractFiles()` in `contract-yaml.ts`. `contract-yaml.test.ts` fails if a file is edited by hand, differs from the generated one, or a stray file shows up. To change it, I edit `contract.ts`, write the output of `renderContractFiles()` to this folder (each key is a path under it), and commit both.
- **Enforced in the app, in TypeScript.** contract-core is a Python library, so it can't run here. The gate in `lib/aeo-opportunity-model/gate.ts` (`runGate`) checks every field against the contract and adds the rules a field list can't express: the null chain (a missing number stays null, never 0), the 13 point ramp, the selected scenario, the panel entries, the caveat, the suggested label and the coverage warning. `GATE_RULES` lists each rule in plain English with the spec line it implements, and `gate.test.ts` proves each one fires.
- **Where the sources come from.** The brief is the AEO Opportunity Model Brief (PDF, pages 1 to 5 read 2026-12-08). The workbook cells were read from the sheet on 2026-12-08. A field whose workbook cell says "none" has no matching cell in the sheet, and the comment says so.
- **Not checked with contract-core yet.** I haven't run `contract lint` on these files. The layout copies the AEO Informed Social contract, which was linted with contract-core v0.7.0.

Every boundary is in `observe` mode. The gate is what refuses a bad result.
