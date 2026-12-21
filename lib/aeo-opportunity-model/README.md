# AEO Opportunity Model: current status

**As of December 18, 2026.** Paul, start here. I'm out next week, and this is everything you need to pick the tool up.
I checked every line against the code at `5bcf1a60` on `dev`, the dev and staging databases, GitHub and Vercel that day. Anything I
couldn't prove is listed under [Not proven yet](#not-proven-yet). File paths are from this folder unless they start with `app/`,
`components/`, `lib/`, `docs/`, `scripts/` or `drizzle/`.

To run it and find your way around the code, read [`ENGINEERS.md`](./ENGINEERS.md) next.

## In short

- **It's built and on staging.** All four steps, saved versions, the review and the PDF are there.
- **It isn't in production.** `main` has no files for this tool.
- **Nothing is half done.** No open PR touches it, and every code change is on `dev` and `staging`.
- **It's waiting on Tina.** I told Tina on December 17 that the feedback changes were on staging. I have no sign-off yet.
- **The biggest job left is getting to production.** `staging` doesn't merge cleanly into `main` right now. See [Going live](#going-live).

You don't have to do anything unless Tina asks for a change, something breaks on staging, or I ask you to take it live.

## Where it's running

| | Dev | Staging | Production |
|---|---|---|---|
| Tool code | Yes | Yes, the same code as `dev` | None |
| Branch on December 18 | `5bcf1a60` | `d1591d1b`, deployed December 17 | `dd74baa4` |
| Database changes `0035` to `0040` | Applied | Applied | Not checked. I haven't read that database |
| Rates in use | From the model sheet | From the model sheet | Nothing yet |
| Open problems with the sheet | None (checked December 16) | None (checked December 17) | Nothing yet |
| Settings missing in Vercel | `AHREFS_API_KEY`, `AEO_OPPORTUNITY_SUGGEST`, `AEO_OPPORTUNITY_OPENAI_API_KEY` (these are the Preview settings) | None | `AHREFS_API_KEY`, `AEO_OPPORTUNITY_SUGGEST` |

Staging: https://staging.reporting.avenuez.com/tools/new-business/aeo-opportunity-model

**On staging now:** two saved versions and no drafts. One is Tina's and one is from the new business call. Please don't delete them.
Neither can ever make a PDF, because each was saved with 15 suggested matches nobody had checked, and saved numbers don't change. To get a PDF, open
"Check matches" on the saved page (it starts a new draft), check them, get the evidence again, save a new version and mark that one reviewed.

## What it does, step by step

It's an internal sales tool. It estimates in dollars what better visibility in AI answers could be worth to a prospect.

### 1. Prospect

- Lists Peec pitches that have ended (`vendors/peec.ts:80`), for the U.S., UK and Canada only (`markets.ts:8`). A pitch with no country counts
  as U.S. (`markets.ts:35`).
- The country comes from the pitch. Nobody types it.
- "Try it with sample data" runs the whole flow with no live accounts.

### 2. Evidence

- **Visibility, from Peec:** for each question, the AI answers that name the brand divided by all its answers (`vendors/peec.ts:256`), then the
  average across every question with answers (`vendors/peec.ts:271`).
- **Search terms, from AI:** suggests a term for each question that has none. The question text (cut to 300 characters) and its
  topic go to OpenAI (`suggest.ts:153`). It only runs when `AEO_OPPORTUNITY_SUGGEST` is `1` (`suggest.ts:21`). Each one is saved as "suggested" until a person
  checks it.
- **Demand, from Profound first:** ChatGPT only, phrase match, for one finished month (`vendors/profound.ts:7-8`, `:49-51`).
- **Demand, from Ahrefs second:** only when a question has no Profound term or Profound has no number for it (`vendors/demand.ts:145`). If
  Profound fails with an error, the load stops and no Ahrefs money is spent.
- **Profound numbers are kept for 30 days** so the same term isn't asked for twice. It's 1 day when fetched in the first 7 days after the month ended
  (`profound-volume-store.ts:6-22`).
- **Limits on one load:** 500 questions, 200 Profound terms, 200 Ahrefs keywords, 8 Ahrefs requests and 180 seconds (`load.ts:12-15`).

### 3. Assumptions

- Low, Base and High are filled in. High is the gap to the top tracked competitor, never past 100%. Base is two thirds of it and Low is one third
  (`suggested-lifts.ts:21-22`). With no competitor ahead, they come from the model sheet. Staff can change them.
- Staff enter LTV and CPC in U.S. dollars. Both are required.
- Forecast length is 6, 12, 18 or 24 months. The default is 12 (`model.ts:2-4`).

### 4. Results

All in `projectScenario` (`model.ts:106`) and `allocateDemand` (`model.ts:55`):

1. Monthly demand is the Profound number, or 20% of the Ahrefs number. Questions that share the exact same term from the same source split it, so
   it isn't counted twice.
2. Demand grows 47.5% a year. Visibility climbs in a straight line to today plus the lift, and stops at 100%.
3. Extra exposure is each month's demand times the visibility gained, added up.
4. Visits are 6.4% of exposure. Customers are 11.4% of visits.
5. Incremental modeled value is customers times LTV. Equivalent search value is visits times CPC.

A missing number shows as a dash or words like "Not available". It's never shown as 0.

**Saving:** the server works everything out again and refuses the save if anything is off. There are 19 checks (`gate.ts:37-57`): 18 block the save
and 1 is only a warning. It also refuses evidence over 24 hours old, evidence whose matches have changed since, and any save where the sheet's rates
changed while the page was open (reloading fixes that one). It's all in `saveOpportunityVersionAction` (`app/actions/aeo-opportunity-model.ts:162`).
A saved version's numbers never change. Only its "presented" and "reviewed" marks do.

### The PDF

It's refused unless every match was checked before the version was saved, and someone has clicked "Mark reviewed" (`pdf.ts:27-31`). The saved page, the review button, the download
and the print page all use that one rule. Only a sample skips it, and its PDF says it's sample data.

### The model sheet

The four rates and the default lifts come from the team's Google Sheet, read only. A valid change is picked up by itself. If the sheet's layout changes or a
value is wrong, the tool keeps the last good rates. Where you'd see that:

| Problem | Notice in the tool | New Business Settings (admins) | Slack |
|---|---|---|---|
| Layout changed, or a tab or range is missing | Yes | Yes | Yes |
| Sheet can't be read, 3 checks in a row | Yes | Yes | Yes |
| **A value is wrong** | **No** (`sheet/current.ts:15`) | Yes | Yes |

- **When it checks:** every hour in production (`vercel.json`). Everywhere, also when someone opens the main list and the last check is over an hour old. Admins can run it
  any time from New Business Settings.
- **Slack alerts** need `AEO_MODEL_SLACK_CHANNEL_ID` and `SLACK_BOT_TOKEN`, which are only set in production. So dev and staging never post.

### Who can open it

Any signed-in staff member with an @avenuez.com email (`access.ts:22`). Clients can't.

## How we know it works

| What | Proof |
|---|---|
| The whole test suite | 12,022 tests in 789 files passed on December 18, on the same tool code ([PR 853](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/853)) |
| A fresh copy of the repo | Installed, type-checked and passed the tool's tests on December 18, with no settings file. I didn't start the app from it |
| The math against the model sheet | 136 of 136 cells match for Low, Base and High at 12 months, with the sheet's blank cells filled in memory ([finding](../../docs/findings/2026-12-16-aeo-renaissance-corrected-workbook.md)) |
| Live numbers on staging | One U.S. pitch matched the checked sample on every figure on December 8 ([finding](../../docs/findings/2026-12-08-aeo-opportunity-model-staging-check.md)) |
| The PDF on staging | December 16, on a real U.S. pitch: refused before the matches were checked, refused before the review, then downloaded with the saved numbers |
| The last fixes on staging | I clicked through them on December 17, before telling Tina |

You approved the main PRs. These went in without your review, so look here first if something seems odd:
[733](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/733), [736](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/736),
[738](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/738), [744](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/744),
[758](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/758), [780](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/780),
[783](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/783), [812](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/812),
[833](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/833) and [853](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/853) (docs only).

These got one more code change after you approved them, before I merged: [701](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/701),
[751](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/751), [754](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/754),
[755](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/755), [822](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/822) and
[839](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/839).

## Not proven yet

- **A real UK or Canada pitch.** None has been run from start to finish. Profound's codes for both were tested with real requests. The Ahrefs and Peec codes come from
  their docs (`markets.ts:1-4`). Compare the first one with the three dashboards before anyone shows it.
- **6, 18 and 24 months against the sheet.** The sheet only works out 12, so tests are all we have for the others. 18 and 24 also assume 47.5% growth carries on into a
  second year, and nobody on the business side has confirmed that in the repo.
- **What production's database has recorded.**
- **A retried save on the real database** ([#682](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/682)). Tests use a stand-in.
- **Your access.** You're an admin on the GitHub repo and an owner on Vercel. I couldn't check Neon, Peec, Profound, Ahrefs, the tool's OpenAI project or the
  model sheet, so try them before you need them.

## Open issues

None of these stops anyone using staging.

**Still open. I read the code behind each one:**

| Issue | What's left |
|---|---|
| [#680](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/680) | Old versions are read with today's rules (`store.ts:57`). **Read this before changing the report's shape**, or saved versions can stop opening |
| [#679](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/679) | The save check compares the formatted report from the browser and the server (`presentation.ts:317`). A browser that rounds differently would be refused |
| [#689](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/689) | Early in a month, Profound may not have last month's number yet. The tool then uses Ahrefs, which can understate demand (`vendors/profound.ts:99`). The issue says 25%, but the rate is 20% |
| [#688](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/688) | If Ahrefs sends a keyword back spelled differently, the load fails after it's paid for (`vendors/ahrefs.ts:95-99`) |
| [#690](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/690) | A question deleted in Peec might stop its pitch from loading (`vendors/peec.ts:240`). Needs an answer from Peec |
| [#691](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/691) | Peec errors are told apart by their message text (`vendors/peec.ts:53-60`), and nothing logs which lookup failed |
| [#682](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/682) | Needs one test against a real Neon database |
| [#725](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/725) | "Make a new version" creates a draft as soon as it's clicked |
| [#726](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/726) | The main list reads every saved version twice per load (`store.ts:196`), and loads twice when opened. Fine at today's size |
| [#730](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/730) | Two tabs on the same draft: a wasted Peec read, and maybe an OpenAI call |
| [#760](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/760) | Two people on the same pitch: one can see old dates on screen. The numbers are right |
| [#774](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/774) | Three small cleanups |

**Partly done:**

| Issue | Done | Left |
|---|---|---|
| [#711](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/711) | Base and High match the corrected workbook (`sheet/renaissance.test.ts`) | The team agrees the example LTV and CPC ($1,000 and $4 are placeholders), and the sheet's owner fills its blank cells |
| [#649](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/649) | Sidebar links to our own tools open in the same tab | The sidebar doesn't mark which tool is open |

**Already fixed in the code, but still open on GitHub:**

| Issue | Where it's fixed |
|---|---|
| [#692](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/692) | Limits at `load.ts:13-14`, and the spend is logged when a load fails. A retry still pays again |
| [#703](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/703) | `evidence.ts:204`, with a test |
| [#704](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/704) | `vendors/ahrefs.ts:104-105` and `load.ts:150-152`, with tests |
| [#705](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/705) | The server sends the saved matches back and the screen uses them (`components/aeo-opportunity-model/step-evidence.tsx:376`) |

## Going live

Checklist: [issue 852](https://github.com/Avenue-Z/avenue-z-reporting-v2/issues/852). **Don't start until Tina has signed off and I've said go.**

1. **Settings.** Add `AHREFS_API_KEY` and `AEO_OPPORTUNITY_SUGGEST` (set to `1`) in Vercel Production. The tool's other settings were there on December 18. I checked
   the names, not the values.
2. **Database, before the code.** Check what production has recorded, then run `scripts/migrate-http.ts` from a checkout of `staging`, with production's direct database URL set as
   `DATABASE_URL_UNPOOLED` for that one command. **It starts right away and doesn't ask first**, and with no URL set it uses your `.env.local`, so check the URL before and the
   `target host:` line it prints. It applies everything that's pending, in order. That includes `0041` (Creative Funnel), not only this tool's `0035` to `0040`, so make sure that's fine first. If `0041` ever goes on alone, the normal `db:migrate` skips
   `0035` to `0040` without an error. More in [`MIGRATIONS-PENDING.md`](../../MIGRATIONS-PENDING.md).
3. **Code. This is the hard part.** I tested merging `staging` into `main` on December 18 without saving anything: **47 files conflict.** None is in this tool's own folders, but six are files it
   needs: `lib/db/schema.ts`, `drizzle/meta/_journal.json`, `vercel.json`, `lib/constants.ts`, `lib/openai/chat.ts` and `components/charts/line-chart.tsx`. In the last two, keep
   `staging`'s `keyEnv` and `everyYTick`, or the tool uses the wrong OpenAI key and the PDF chart loses labels. `vitest.config.ts`, which lists this tool's tests, conflicts too. It would also send out everything else waiting on `staging`. There are two ways to do it:
   - **Promote all of `staging`.** Needs the conflicts settled and every other project on it ready.
   - **A release branch off `main` with only this tool**, as we did for Organic Social in [PR 671](https://github.com/Avenue-Z/avenue-z-reporting-v2/pull/671). It also needs the shared
     changes the tool uses, for example in `lib/openai/chat.ts`, `components/charts/line-chart.tsx`, `lib/aeo-outbound/peec.ts`, `lib/constants.ts` and `next.config.ts`.

   That choice is mine. Ask me before you start either one.
4. **Check it.** In production, run one pitch, save it, review it and download its PDF.

**To undo it:** redeploy the previous build. The new tables can stay. If all of `staging` went out together, this takes back everything else in that release too.

## Before you touch anything

- **This repo is public.** No client names, client data or keys in code, commits, issues or PRs.
- **Get evidence spends real money** on Peec, Profound, Ahrefs and OpenAI. Use the sample when you can.
- **On staging, the pitch with the same name as the built-in sample has 20 matches marked as checked. Nobody really read them.** I ticked them to test the PDF. Read them before using that pitch for real.
- **If the team changes the sheet's layout on purpose**, run `scripts/aeo-model-sheet-pin.mts` and commit the new `sheet/structure.json` in its own PR. Until then the tool keeps the old rates.
- **Emergency stop for the sheet:** set `AEO_MODEL_SHEET_SYNC` to `off` in Vercel and redeploy. The tool keeps its last good rates.
- **If the tool says the AI key is out of credit or broken**, it tells staff to contact me. While I'm out, that's you. Staff can still type the terms themselves.
- **A few small lines of copy are marked `UNVERIFIED` in the code.** They work. I just haven't approved the final wording.

## Who decides what

| Decision | Who |
|---|---|
| Is it right for the sales team, and the staging sign-off | Tina |
| Going to production, and every merge | Me |
| Code review | Paul |
| The example LTV and CPC | The project team |
| The model sheet's contents | The sheet's owner |

New work starts from `dev`, on its own branch, with its own PR into `dev`.
