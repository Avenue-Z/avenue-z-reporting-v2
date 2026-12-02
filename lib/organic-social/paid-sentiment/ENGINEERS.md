# Paid Ads Sentiment pill: how it works

The third pill on the Social Listening tab. Staff press "Generate draft" for a finished month; a resumable job labels the
month's paid ad comments with OpenAI, finds and tags themes, picks example comments and drafts takeaways; code computes every
number. A person reviews and approves before a client sees anything.

Spec: `docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md` (review log beside it). Plan:
`docs/superpowers/plans/2026-12-02-paid-ads-sentiment-plan.md`. Findings: `docs/findings/2026-12-02-paid-ads-sentiment-trial.md`,
`docs/findings/2026-12-02-paid-ads-model-choice.md`.

Opt in per client with `dash_social_config.socialListening.paidSheet`. No client has it on when this ships.

## The flow

```
staff presses Generate        app/api/social-listening/paid/draft    checks, preflight, sheet read, startRun (worker.ts)
   |                                                                   run + comments + phase 1 steps in one batch
worker passes                 app/api/social-listening/paid/work     the page calls it 5 s after each answer
                              app/api/social-listening/paid/work-cron the cron fallback at :05 and :35
   |  claimSteps (store.ts): FOR UPDATE SKIP LOCKED, one pass per run at a time, claims only in the first 100 s
   |  phase 1 label, 2 propose themes, 3 tag, 4 examples, 5 takeaways, 6 finish (plan.ts, worker.ts)
finish step                   counts, ranks themes, writes 7 commentary drafts and the run link, run ready
   |
review                        commentary boxes (drafts), approvePaidRun (numbers), the labels CSV
client view                   section.tsx paid branch, paid.tsx: approved run and approved boxes only
```

## Files

| File | What it does |
|---|---|
| `types.ts` | Shared shapes and every failure code |
| `comments.ts` | Columns by header name, D5 to D7, order, SHA-256 of NFC text |
| `sheet.ts` | The read-only sheet read under one 20 s deadline; the cached coverage read |
| `model.ts` | `PAID_MODEL`, `PAID_PROMPT_VERSION` (both pinned by a test) and list prices |
| `prompts.ts`, `jobs.ts` | The model's jobs: requests with strict schemas, and code checks on every answer |
| `lib/openai/chat.ts` | One Chat Completions call and its retries (spec 7.6); the free preflight |
| `store.ts` | The job's tables: runs, steps, comments, stored labels and tags, run links |
| `plan.ts`, `worker.ts` | Which steps each phase needs; one pass; the finish |
| `numbers.ts`, `progress.ts` | Tiles, sentence, the status bar's percent and words |
| `view.ts` | Who sees the pill, which pill opens, the run link rule, the coverage warning |
| `drafts.ts` | The seven boxes' HTML, every string escaped |
| `csv.ts`, `messages.ts` | The labels CSV; every failure's staff message |
| `history-entry.ts` | The check behind `scripts/sl-enter-paid-history.ts` |

## Rules that keep it deterministic

- A comment is labelled once: its label is stored under interaction id, text hash, model and prompt version and reused.
- A month's theme list is frozen once proposed; tags are stored per list, model, prompt version and sentiment.
- A step's request is rebuilt only from stored input; a different hash fails the run `request-changed`.
- A result is written only by the holder of the step's lease; a finish run twice writes the drafts once.
- Changing `PAID_MODEL` or any prompt text means bumping `PAID_PROMPT_VERSION` on purpose: every comment is relabelled.

## Switching it on (each step on my go)

1. Apply `drizzle/0034_paid_ads_sentiment.sql` (six new tables and the history topic check; nothing else changes).
2. Put `OPENAI_API_KEY` (the "Paid Ads Sentiment" OpenAI project's service account key) in the environment.
   `npx tsx --env-file=<env file> scripts/paid-sentiment-check.ts` checks it for free.
3. Set `paidSheet` on the client: `{ "sheetId": "...", "brandName": "...", "definitions": "senior-care" }`; share the sheet
   with the app's service account (read-only).
4. Optionally enter last month's delivered split with `scripts/sl-enter-paid-history.ts` (only once step 1's code is deployed).
5. The reviewer must be on `COMMENTARY_APPROVERS` to approve runs and boxes.
