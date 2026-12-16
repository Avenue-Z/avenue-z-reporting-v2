# AEO Opportunity Model: close the brief (plan)

**Goal:** country, the Renaissance check and the branded PDF join the forecast length in PR 803, so one review covers every open brief item.

**Why one PR.** Country edits the same lines as the forecast length (inputs, contract version, gate, hub query, methodology). The PDF prints the
length and the country. A separate PR for either would have to be stacked on this one, which I don't do.

**Specs:** `2026-12-15-aeo-opportunity-horizon-market-design.md` (section 4), `2026-12-16-aeo-opportunity-pdf-design.md`. The MINOR list in the
first one's review log is handled here, marked m1 to m13.

## Constraints

- A 12 month U.S. result is byte for byte what it is today: requests, settings key, labels, fingerprint, signed evidence.
- No migration. No new package. No edit to the client report export or to anything on a client's live path.
- The sheet is read only.
- Test first, one commit per task, pushed as it lands.

## Review focus

1. A UK pitch read with U.S. filters anywhere would look fine and be wrong. Every vendor call takes the market as a required argument, so the
   compiler finds a missed one.
2. A saved U.S. draft, version or signed evidence that stops opening.
3. A paid call made before a country mismatch is refused.
4. A PDF that shows a figure the saved page doesn't.
5. A sample or an unchecked match that reads as a finished prospect result in the PDF.

## Tasks

1. **`markets.ts`.** `MARKETS`, `MARKET_CODES`, `marketSchema`, `regionSchema`, `marketOf(peecCode)`, `marketOfRegion(region)`,
   `marketName(code)`. Codes proven 2026-12-16: Profound takes `UK` and answers `UK`, and January 2026 has a full month for UK and Canada (m8).
2. **Vendors.** Market required in `readProfoundVolume`, `profoundSettingsKey`, `readAhrefsVolumes`, `readMappedDemand`. Peec takes it from the pitch.
   Left-out pitches are logged from `listPitchesAction` only, count and codes (m3). A pitch that moved to an unsupported country says so (m2).
3. **Evidence, contract and gate.** Region codes at both definitions (m11), `liveReportSource` from the market, the fixed rates sentence outside the
   U.S., contract 1.2.0 with the old YAML deleted (m7), gate rule `market`.
4. **Load and suggest.** Both refusals before any Profound or Ahrefs call, and the country checked before the AI step (m1).
5. **Screens.** Step 1 takes the pitch's country in both branches of `pick()` (m9), and the hub shows it when not U.S. (m6). Label tests (m10).
6. **Renaissance.** An evaluator for the sheet's own formulas, a test that runs the pinned formulas on the Renaissance totals with the blank rates
   filled for Low, Base and High, and a `--corrected` mode on the read-only sheet check that fills the blanks in memory.
7. **PDF.** Route, page, button.
8. **Finish.** Docs, `make check`, sheet check, browser check on the dev database, independent review, PR body with rollback steps (m12, m13).
