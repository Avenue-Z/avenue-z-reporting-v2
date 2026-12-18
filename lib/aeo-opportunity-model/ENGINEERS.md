# AEO Opportunity Model: start here

An internal sales tool. Staff pick a finished Peec pitch, and the tool estimates in dollars what better AI visibility could be worth to
that prospect. It isn't client facing and isn't a lead magnet. The only thing a prospect gets is a PDF that a person has reviewed.

Route: `/tools/new-business/aeo-opportunity-model`. Open to any signed-in staff member with an @avenuez.com email (`access.ts`).

## Where it stands (2026-12-18)

- **Dev and staging:** built, running, and the same code. Every migration is applied on both.
- **Production:** not live. `main` has none of this code. The steps are in [Going live](#going-live).
- **In flight:** nothing. No open code PR and no half-done branch. New work starts from `dev`.
- **Waiting on:** Tina's sign-off on staging.
- **Open work:** [issues with "AEO Opportunity Model" in the title](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues?q=is%3Aissue+is%3Aopen+%22AEO+Opportunity+Model%22+in%3Atitle).
  None blocks staging. Read #711 first (Base and High aren't reconciled to a corrected workbook yet), then #680 (a change to the report's
  shape can stop older saved versions from opening).

## Run it

```bash
git clone -b dev https://github.com/Avenue-Z/avenue-z-reporting-v2.git
cd avenue-z-reporting-v2
npm ci
npx vitest run aeo-opportunity-model
npm run typecheck
```

A fresh clone passed both checks on 2026-12-18 with no settings file. To open the app, copy `.env.example` to `.env.local`, fill it in from
Vercel, and run `npm run dev`. Make sure `DATABASE_URL` is the dev database (`ep-still-tree`) before you start it.

| Setting | What it's for | Without it |
|---|---|---|
| `PEEC_AI_CUSTOMER_TOKEN` | Pitches and visibility | No pitches load. "Try it with sample data" still works |
| `PROFOUND_AI_ACCESS_TOKEN` | Monthly demand | Get evidence fails |
| `AHREFS_API_KEY` | Demand where Profound has none | Get evidence fails when a term needs it |
| `AEO_OPPORTUNITY_SUGGEST=1` and `AEO_OPPORTUNITY_OPENAI_API_KEY` | AI suggests search terms | Staff type the terms themselves |
| `AEO_MODEL_SHEET_ID` and `GOOGLE_SERVICE_ACCOUNT_KEY` | Reads the rates from the model sheet | Keeps the last accepted rates, or the built-in ones |

Get evidence uses the company's real Peec, Profound, Ahrefs and OpenAI accounts. Use the sample for anything that doesn't need live data.

## How it works

| Step | What happens | Code |
|---|---|---|
| 1. Prospect | Lists finished Peec pitches in the U.S., UK and Canada | `vendors/peec.ts`, `markets.ts` |
| 2. Evidence | Suggests terms, then loads visibility (Peec) and demand (Profound, Ahrefs where Profound has none) | `suggest.ts`, `load.ts`, `vendors/demand.ts`, `evidence.ts` |
| 3. Assumptions | Suggests lifts from the gap to the top tracked competitor. Staff enter LTV and CPC | `suggested-lifts.ts` |
| 4. Results | Runs the model, then saves a frozen version | `model.ts`, `gate.ts`, `store.ts` |
| PDF | Refused until the matches are checked and someone marks the version reviewed | `pdf.ts`, `app/api/export/aeo-opportunity-model/pdf/route.ts` |

Screens are in `components/aeo-opportunity-model/`, server actions in `app/actions/aeo-opportunity-model.ts`, and the sheet check in `sheet/`.

## Don't break these

- **Saved versions are frozen.** They are read back through a strict schema (`presentation.ts`). If you change the report's shape, old versions
  still have to open (#680).
- **The rates come from the model sheet.** If the workbook changes on purpose, re-run `scripts/aeo-model-sheet-pin.mts` and commit the new pin
  in its own PR. Until then the tool keeps the last accepted rates.
- **Nothing reaches a prospect without a review.** `pdfBlock` is the one rule, and the page, the route and the export all use it.
- **Migrations go on before the code that needs them.**
- **This repo is public.** Never commit client names, client data or keys.

## Going live

Tracked in [issue 852](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/852). In order:

1. Tina signs off on staging, and I give the go-ahead.
2. Set `AHREFS_API_KEY` and `AEO_OPPORTUNITY_SUGGEST` in Vercel Production. They weren't there on 2026-12-18. The other settings above were.
3. Check which migrations production has recorded, then apply `0035` to `0040` in order, before the code arrives, from a checkout that has them. Use
   `scripts/migrate-http.ts`, then read the tables back. If `0041` (Creative Funnel) went on first, the normal `db:migrate` skips the older ones
   without an error. Details: [`MIGRATIONS-PENDING.md`](../../MIGRATIONS-PENDING.md).
4. Promote `staging` to `main`. That promotes everything on staging, not only this tool, so check what else is in it.
5. Open the tool in production, run one pitch, save it, review it and download its PDF.

To undo it, redeploy the previous build. The tables can stay, nothing else uses them.

## More detail

- [Traceability](../../docs/qa/aeo-opportunity-model-traceability.md): each line of the brief and where the code does it
- [Decisions](../../docs/official-feedback/aeo-opportunity-model-tool-decisions-for-approval.md)
- [Data contract](../../docs/contracts/aeo-opportunity-model/README.md)
- Specs and plans: `docs/superpowers/specs/` and `docs/superpowers/plans/`, files with `aeo-opportunity` in the name. They are dated
  history. Where they differ, trust the code.
