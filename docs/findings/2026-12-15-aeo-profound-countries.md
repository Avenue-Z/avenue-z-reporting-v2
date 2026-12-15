# Which countries Profound has ChatGPT volume for

Trial T1 of `docs/superpowers/specs/2026-12-15-aeo-opportunity-horizon-market-design.md`. One request, 2026-12-15: keyword "running
shoes", phrase match, `chatgpt.com`, November 2026, `regions` left out. The answer was complete (`truncated` false).

**Answer:** 38 countries came back with a monthly volume, and the U.S., UK and Canada are the top three English speaking markets.

USA, IND, UK, CAN, AUS, NLD, PHL, ESP, DEU, JPN, VNM, FRA, BRA, PAK, SGP, IDN, NZL, ARE, ZAF, BGD, COL, SWE, ITA, MAR, MEX, TUR, PRT,
BEL, HKG, SAU, POL, ROU, IRL, TWN, UKR, PER, KOR, DNK

**The UK comes back as `UK`, not `GBR`.** Profound's docs describe `regions` as ISO alpha-3 codes, and every other country here follows
that. The tool refuses a row whose `country_code` isn't the one it asked for (`vendors/profound.ts:87`), so a `GBR` row in the markets table
would fail every UK pitch.

**Still open, for the country PR:** which code to send for the UK, `UK` or `GBR`. This request sent none, so it can't say. One more
request settles it. A country missing here may still have data for other keywords: this was one keyword in one month.
