# The Renaissance check with the workbook's blanks filled

**Question:** once the model workbook's blank cells are filled, do its Base, High and value cells match the app? (Brief p.5, priorities 3
and 4, and issue 711.)

**Answer, 2026-12-16: yes. 136 of 136 cells match, with no gaps.** Before this, 115 matched and 21 could not be compared.

## What was wrong with the sheet

- `Inputs!C16:D19` are blank, so every Base and High total read 0.
- `Inputs!B20:D21` (LTV and CPC) hold instruction text, so the value cells read `#VALUE!`.

The app was never affected: it uses one set of fixed rates for all three scenarios and refuses a blank LTV or CPC.

## How it was checked

`scripts/aeo-model-sheet-parity.mts --corrected`, read only. Nobody edited the sheet and nothing was written.

1. It reads the workbook's formulas and works them out itself (`lib/aeo-opportunity-model/sheet/workbook.ts`). All 2,114 formulas gave
   Google's own answer on the sheet as it is, errors included. With one mismatch the run stops, because the calculator can't be trusted.
2. It fills 14 cells in memory: Base and High rates from the Low column (one set of fixed rates, as the brief asks), and LTV and CPC.
3. It works the workbook out again and compares every cell the normal check knows, plus the 21 it couldn't.

`lib/aeo-opportunity-model/sheet/renaissance.test.ts` holds the same proof in CI without the network: the pinned formulas, filled in, give the
app's totals for Renaissance and, row by row, for a second brand (Now Sports, the built-in sample).

## Still open

- **LTV $1,000 and CPC $4 are illustrative.** The team has to agree the Renaissance numbers (issue 711). Any number gives the same match.
- **The sheet itself still has the blanks.** Its owner has to fill them. The app doesn't need it.
- The workbook only works out 12 months, so 6, 18 and 24 have no sheet to compare with. Their numbers are in section
  3.2 of `docs/superpowers/specs/2026-12-15-aeo-opportunity-horizon-market-design.md`, and `model.test.ts` pins them.
