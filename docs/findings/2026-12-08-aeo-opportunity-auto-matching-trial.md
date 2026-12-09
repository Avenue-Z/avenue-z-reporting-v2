# Finding: auto matching sources on Now Sports (2026-12-08)

Question: which suggestion source lands closest to the hand-mapped Now Sports terms and still finds Profound demand?
Run: read-only. Staging setup row (1 SELECT), Peec pitch + visibility for the saved scope, one OpenAI call (1,750 tokens),
16 Profound lookups for October 2026, 0 Ahrefs units.

| Source | Distinct terms | Prompts with Profound demand > 0 | Same term as hand |
| --- | --- | --- | --- |
| Hand mapping (reference) | 9 | 18 of 20 | 20 of 20 |
| Peec topic names | 0 (this pitch has no topics) | 0 | 0 |
| Ahrefs matching-terms seeded by topic | 0 (no topic to seed) | 0 | 0 |
| AI pass on prompt text | 15 | 18 of 20 (1 prompt got no term) | 7 of 20 |

Starting demand from the distinct terms: hand 557,556; AI about 591,982. The AI terms are narrower
("protein powder brands", "protein powder types", "unflavored protein powder") and overlap under phrase match with
"protein powder", so the raw AI list double counts. Collapsing any term that contains another term in the set into the
shorter one would map all four protein prompts to "protein powder", as the hand mapping does.

Settled: Peec topics can't be the source (a pitch may have none). AI on prompt text is the only viable source, with a
deterministic overlap rule after it, and a gate for any prompt left without a term.

## Addendum, same day: the overlap rule, measured

Review round 1 found the rule underspecified, and the "maps all four protein prompts" claim was never measured. The rule is
now defined in the spec (section 6.2 step 4): split each normalised term into words; a term is rewritten when another term
of at least two words appears inside it as consecutive words, to the shortest such term; one-word terms never absorb.

Applied offline to the AI terms this trial recorded (no new calls; Profound volumes as recorded):

| Measure | AI before | AI after the rule | Hand mapping |
| --- | --- | --- | --- |
| Distinct terms | 14 | 10 | 9 |
| Profound demand, sum over distinct terms | 591,982 | 562,374 | 557,336 (557,556 with its one Ahrefs fallback) |
| Prompts with the same term as the hand mapping | 6 of 20 | 10 of 20 | 20 |
| Prompts with Profound demand | 18 | 19 | 18 |

Rewrites: "protein powder brands", "protein powder types" and "unflavored protein powder" to "protein powder";
"stim-free workout supplements" to "workout supplements". The earlier "7 of 20 identical" counted with different text
normalisation; this table uses lowercase exact match.
