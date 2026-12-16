# Which countries Profound has ChatGPT volume for

Trial T1 of `docs/superpowers/specs/2026-12-15-aeo-opportunity-horizon-market-design.md`. One request, 2026-12-15: keyword "running
shoes", phrase match, `chatgpt.com`, November 2026, `regions` left out. The answer was complete (`truncated` false).

**Answer:** 38 countries came back with a monthly volume, and the U.S., UK and Canada are the top three English speaking markets.

USA, IND, UK, CAN, AUS, NLD, PHL, ESP, DEU, JPN, VNM, FRA, BRA, PAK, SGP, IDN, NZL, ARE, ZAF, BGD, COL, SWE, ITA, MAR, MEX, TUR, PRT,
BEL, HKG, SAU, POL, ROU, IRL, TWN, UKR, PER, KOR, DNK

**The UK comes back as `UK`, not `GBR`.** Profound's docs describe `regions` as ISO alpha-3 codes, and every other country here follows
that. The tool refuses a row whose `country_code` isn't the one it asked for (the `country_code` check in `readProfoundVolume`, `vendors/profound.ts`), so a `GBR` row in the markets table
would fail every UK pitch.

**Settled 2026-12-16: send `UK`.** Two more requests, same keyword, for January 2026 with the window the tool sends (2025-12-29 to 2026-01-31):
`regions: ['UK']` was accepted and answered `UK`, and `['CAN']` answered `CAN`. Each gave one full `Month` row for January, so January 2026 works as
the first month for both. Profound counts only that month's days in the row (`2026-12-14-aeo-vendor-date-bounds.md`).

A country missing here may still have data for other keywords: this was one keyword in one month.
