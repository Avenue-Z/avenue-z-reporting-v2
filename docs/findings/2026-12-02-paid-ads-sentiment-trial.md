# Paid Ads Sentiment: timed trial (O6), 2026-12-02

Spec: `docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md`, open item O6. The trial code was throwaway and
lived outside the repo; the drafts it produced hold client comments and stay in a private note. Only the finding is here.

**Question.** Does one "Generate draft" on a real month fit the route's 300 s, with every model answer in its strict
JSON schema?

**Setup.** The real November 2026 ad comments as the sheet holds them today (the sheet stops on 2026-11-17, open item
O1): under 1,000 comments after D5 to D7. The spec's steps as written: label batches of 100, 4 at once; themes with the
even-spread first chunk (D14); examples from a 40 to 400 character band; one takeaways call. Chat Completions with
`response_format: json_schema, strict: true` and `reasoning_effort: low`. Sheet read with `valueRenderOption=UNFORMATTED_VALUE`.

| Model | Total | Calls | Retries | Failed checks | Median call | Slowest call |
|---|---|---|---|---|---|---|
| `gpt-5.5-2026-04-23` (dated) | 77 s | 15 | 0 | 0 | 12.0 s | 37.7 s |
| `gpt-6.2-sol` (no dated version) | 120 s | 15 | 0 | 0 | 23.5 s | 56.7 s |

**Settled.**
- One route call fits 300 s for a partial month on both models. A full month with about twice the comments scales to
  roughly 150 s on `gpt-5.5-2026-04-23` and 230 s on `gpt-6.2-sol` (label time grows with the count, the rest barely),
  so the dated model leaves room for retries and the other does not.
- Strict schemas held on every call on both models; the id checks never fired.
- A missing neighbour tab answers HTTP 400 from the values read, which the spec's "skipped" rule covers.
- The two models' splits differ by a few points on the same comments, so a run is a labelling, not a fixed truth:
  approval pins one run (8.1), and repeat runs of one model were not measured.

**New questions (for me, not repeated here):**
- Ranking themes by count (D9) puts generic reactions ("brief thanks", tagged friends) in the top 5; the October deck
  shows themes about the service and the care decision.
- Some candidate examples begin by tagging a private person's name; the deck's quotes never do.
- Takeaways quote comment counts; the deck's do not.
