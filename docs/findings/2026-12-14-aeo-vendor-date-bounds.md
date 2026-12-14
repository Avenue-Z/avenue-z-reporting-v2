# AEO Opportunity Model: do Peec and Profound honor the dates we send? (2026-12-14)

One read-only probe per vendor, run from a scratch script outside the repo with the local keys. Nothing was written to
either vendor. The pitch is left out because this repo is public; the Profound keyword is a generic one.

## Peec (`POST /reports/brands`)

Own brand, US, a pitch whose only answers are 2026-09-01 to 2026-09-08.

| Request | Answer |
|---|---|
| 2026-09-01 to 2026-09-02, by date | Two rows: 09-01 (674 chats) and 09-02 (223). No row before 09-01 or after 09-02. |
| The full 400 days, by date | 09-01 674, 09-02 223, 09-03 225 |
| 2026-09-01 to 2026-09-02, by prompt (what the load asks) | 75 prompt rows summing to 897 chats, which is 674 + 223 |

**Settled:** `end_date` is inclusive, nothing outside the range comes back, and the per-prompt report covers exactly the
same days. Our requests send the saved dates unchanged, so no client-side date filter is needed. Which clock Peec uses to
cut a day is Peec's; the dates we show are the dates we sent.

## Profound (`POST /v2/prompt-volumes/volume/on-the-fly`)

October 2026, USA, chatgpt.com, phrase match.

| Window | Month row for October | Week rows |
|---|---|---|
| 2026-09-28 to 2026-10-31 (what `profoundMonthWindow` sends) | 347,884 | 09-28 91,947, 10-05 90,655, 10-12 67,695, 10-19 68,373, 10-26 80,057 |
| 2026-09-28 to 2026-10-30 | none | the same five weeks |
| 2026-10-01 to 2026-10-31 | 295,343 | the four weeks from 10-05 |

**Settled:** the Month row is the month's days only, with the weeks that cross its edges prorated by day:
91,947 x 4/7 + 90,655 + 67,695 + 68,373 + 80,057 x 6/7 = 347,884. Starting on the 1st drops October's share of the
week of 09-28 (295,343 = 347,884 - 91,947 x 4/7). Ending before the last day gives no Month row, so a partial month is
never returned as a month. Our window, from the Monday of the week holding the 1st to the last day, is therefore the
month exactly. The adapter reads only that month's Month row, so week rows and any other month's row are never used.

Because the window is a pure function of the month, the kept-volume store (#755) is keyed by month. Changing the window
rule would change the answers, so it must change the store's settings key in the same change.
`lib/aeo-opportunity-model/date-ranges.test.ts` pins the window for each kind of month.
