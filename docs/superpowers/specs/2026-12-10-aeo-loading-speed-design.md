# AEO loading speed: sections that don't wait, and AEO data in BigQuery

Status: draft for Paul's approval, 2026-12-10. Requested by Paul. Read against `origin/dev` `f36664b8` and
`Avenue-Z/data-warehouse` `main` `5af4ce4`.
Tabs: AEO Overview v2 and Content Impact. Technical Audit reads only our own database and is not slow.
The look, commentary boxes and start month are a separate design: `2026-12-10-aeo-organic-look-design.md`.

## 1. What was asked, and why

Paul, 10 Dec: "I also notice these pages load way slower compared to the rest of the page, why is that?", then "would
leveraging bigquery as i did for other connections help in speed this up?"

**Yes, BigQuery helps, and it is the only fix for a date range nobody has opened yet.** It is not the first thing to do:
about half the wait on Content Impact comes from how the page is built, and that can be fixed in this repo in days.

## 2. Why the pages are slow

Measured 10 Dec 2026 on `dev` code, last 30 days, nothing cached, run locally and read-only, one or two runs each.

| Tab | First section appears | Whole page done |
|---|---|---|
| Content Impact, Peec client | 22 s (26 s with a comparison on) | the same: it all appears at once |
| Overview v2, Peec client | 8 to 9 s | 16 to 17 s |
| Overview v2, Profound client | 12.6 s | 40 s |

1. **Peec and Profound are slow to ask.** GA4 requests took about 1 s each. Peec's took 5 to 23 s, because results come in
   pages read one after another; prompt coverage (`getCoverageProjection`) alone took 18 to 23 s. Profound allows us three
   requests at once, so the Overview's requests queue.
2. **Sections wait for data they don't use.** Content Impact waits for all of its requests before drawing anything. On the
   Overview, sections 02 to 05 don't start until the v1 overview request, which only the KPI tiles read, has finished.
3. **Staging is never warmed.** Production loads every report's last-30-days view hourly (`/api/cache-warm`). Vercel runs
   scheduled jobs on production only, and the after-deploy warmer is limited to production.

So in production the default view is usually served from the cache, and any other range or a comparison is slow the first
time each day.

## 3. Does the data fit BigQuery?

Checked 10 Dec by pulling single days, adding them up, and comparing with what the vendor returns for the whole range.

| Figure | How it is rebuilt from daily rows | Result |
|---|---|---|
| Peec brand counts (visibility, mentions, position, sentiment) | Add up by brand, prompt and model | 0 differences |
| Peec share of voice | Mentions ÷ all mentions | 0 of 29 brands off |
| Peec cited pages and domains | Add up by page, prompt and model; domains by answer | 0 of 2,291 pages, 0 of 892 domains off |
| Profound mentions | Add up by brand, prompt and model | 0 of 2,865 brands off |
| Profound visibility | Mentions ÷ all answers | 0 of 2,865 off |
| Profound share of voice | Mentions ÷ all mentions | 1 of 2,865 off, by 0.06 points |
| Profound average position | Average weighted by mentions | 0 of 546 off |
| Profound citation counts | Add up by page and model | 0 of 1,346 sites off |
| Profound citation share | Each AI model's own share, averaged over the models | 0 of 2,517 sites off, 30 days |
| Profound topic by model by brand grid | Join mentions to the day's answers | 0 of 27 cells off |
| Peec page by prompt by model counts | Add up the days | 0 of 17,668 rows off, 7 days |
| Peec page by tag | Give each prompt's pages that prompt's tags | 0 of 36,172 rows off |
| Peec page type and title | The newest day's own value | 0 of 8,351 page types off; titles to confirm in the comparison |
| Peec brands mentioned on a page | Every brand seen on any day | 0 of 8,351 pages off |

**Speed.** Reads of marts we already have took 1.1 to 2.1 s each from a laptop, and they run side by side with no vendor
limit. That puts an uncached Overview section at roughly 2 to 4 s. This is an estimate until the AEO tables exist. A made-up
result the size of Renaissance's 30-day coverage (50,570 rows) came back in 1.7 s when packed into a few rows, and 4 s unpacked.

**Where Peec is slow** (10 Dec, cold, one request group at a time, current and comparison period):

| Peec request | 30 days | 90 days | Why |
|---|---|---|---|
| Prompt coverage | 9 to 14 s | 24 to 30 s | Up to 12 pages of 10,000 rows, one after another |
| The client's cited pages | 4 to 8 s | 11 to 21 s | The same |
| Cited Sources | 3 to 5 s | 8 to 13 s | The same |
| Brand table and trend | 10 to 16 s | 7 to 12 s | The yearly trend is read 500 rows at a time: 6 to 10 s, against 1 to 2 s in pages of 10,000 |
| Models, topics | 2 to 3 s | 2 to 4 s | One to a few pages |

So the trend needs a bigger page size, not BigQuery. The three page lists need BigQuery: at 90 days Renaissance's coverage hits
the 12-page limit, so it can't show a number at all.

**Size.** For one client, about 8,900 Profound rows a day and, for the Peec lists we move, 5,000 to 6,000. That is small for BigQuery.

**History.** Peec holds data from 22 January 2026 for Renaissance and 28 March 2025 for Avenue Z. Profound's starts 13 March
2026 for Avenue Z.

### 3.1 A bug this turned up

Profound's visibility and citation reports **leave out the end date**: asked for 1 to 7 December they return 1 to 6. The app
sends its normal last day, so every Profound figure from those reports is missing the last day of its range, today, on
production as well. A one-day range fails outright (422). Profound's answer stream, used by Cited Sources, does include the
last day, so section 05's counts and its source categories cover different days. The sentiment report includes it too.

**It also breaks on 1 January 2027.** The year-to-date request would then start and end on the same day, which Profound
refuses (checked live 10 Dec), and one refused request fails the whole Profound Overview, old and new. The same fix covers it,
so it needs to be live before then.

**Profound's day is US Eastern** (found while building the fix, 11 Dec). It refuses the UTC date until midnight Eastern, so the
year-to-date request already fails every evening from 7 pm Eastern (8 pm in summer). The same fix covers that too.

This must be fixed before any BigQuery comparison, or every figure would read as a mismatch. It changes numbers clients can
see, so it ships on its own.

### 3.2 A second bug: Peec lists cut short

The Overview's yearly trend request stops at 10,000 rows. Avenue Z has 16,168, so its chart gets 213 of 344 days, and the
competitor line is off by up to 8.2 points. Renaissance has 9,367 and is still whole. The per-prompt request stops at 5,000 rows.
The rows it drops are the ones without a mention, so some prompts' visibility and share of voice read **too high**. (Corrected
11 Dec: this first said the cut lost some prompts' figures. Those prompts have no mentions.) Production sends the same requests.
Reading both lists whole fixes the numbers, and reading them in big pages also removes most of the wait on the Peec Overview.

## 4. Goals, non-goals, anti-goals

**Goals**

1. A section shows as soon as its own data is in.
2. An uncached range, including a comparison, shows its sections in seconds rather than tens of seconds.
3. Staging's default view is as fast as production's.

**Non-goals**

- PR Influence, Demand Overview, and the old Overview's own parts. They keep their live requests.
- The Profound sentiment tile and section 05's Profound pages. They use Profound reports with no daily equivalent and stay live.
- Peec's short requests (brands, models, topics, tags, and the capped page request behind momentum). They stay live.
- New metrics, or storing answer text.

**Anti-goals**

- Any number changing because it came from BigQuery, except a Peec list that is cut short today (6.2). 3.1 and 3.2 change
  numbers on purpose and are separate.
- A page that silently shows fewer days than it says.

## 5. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | **Fix the page first, then BigQuery, one provider at a time** | The quick part helps everyone within days; each provider is proven and switched on separately | **Recommended** |
| B | BigQuery only | Content Impact would still wait for its slowest request, and nothing improves until the warehouse work is finished | Rejected |
| C | Page fixes only | Quick and cheap, but a new range still takes 20 s or more to finish | Good first stop, not the end |
| D | Store finished months in our own database, as Organic Social does | Only helps whole months; AEO has a free date range and any comparison | Rejected |

Both providers go to BigQuery (Paul, 10 Dec: clients use Peec today). On the dev database two clients have these tabs: Avenue Z
(both providers) and Renaissance (Peec). Production's list is checked before the Peec history is filled.

## 6. Design

### 6.1 Page loading (this repo)

- **Content Impact.** Every request still starts at once and is made once. Each section waits only for what it uses, behind
  its own placeholder: GA4 tiles, citation tile, coverage tile, table, timing, momentum, crawler chart, prompt gaps.
- **Overview, new layout only.** Sections 02 to 05 start with the page. Section 01 waits for the overview request, and if it
  fails only section 01 shows a load-failed card. Old layouts don't change.
- **Staging warmer.** An hourly GitHub Actions job calls staging's `/api/cache-warm`.
- The PDF still waits for every section, as today.

### 6.2 AEO data in BigQuery

```
Profound / Peec  ->  connector job (nightly)  ->  raw  ->  dbt  ->  marts  ->  app, behind a switch per client
```

Same pipeline as Google Ads, Meta and LinkedIn, with two new sources.

- **Order: Profound, then Peec.** Profound is the slower of the two on the Overview, and most clients are moving to it (Paul,
  4 Dec). Peec follows because clients use it today and Content Impact has no other source. Neither waits for the other: Peec can
  go first if that suits.
- **What Peec serves from BigQuery: the three page lists** (coverage, the client's cited pages, Cited Sources). Peec's other
  requests take one page and 1 to 2 s, about what BigQuery takes, so they stay live.
- **What is stored.** Daily counts, never rates, at the finest level the page reads (Profound citations by site and model,
  not by page, since section 05 stays live; Peec pages by prompt and model). Every rate is worked out when read, as in section 3.
- **How the app reads it.** One switch point per provider, where the app asks the vendor for report rows. BigQuery returns
  rows in the same shape, so every calculation after it is untouched.
- **Every day of a range must be on record as loaded.** Checking the first and the newest stored day is not enough: with
  8 and 10 December stored and the 9th missing, both checks pass and the total is silently a day short. The marts can't show it
  either, because a day with nothing to report has no rows, the same as a day that never loaded. So each provider gets a
  **days table**:
  - **The connector writes it last**, after that pull's data tables: one row per account and day, with the number of rows the
    vendor returned for each table. An empty day is a row with `0`. A pull that fails part way writes no days row.
  - **The warehouse publishes those counts** beside the data marts, and a nightly test fails when a mart doesn't match them.
  - **The app checks in the same query that returns the figures.** That query counts, day by day, the rows it is about to use,
    and compares them with the recorded counts. If any day has no record, a blank count or a different count, it returns the
    first such day and no figures, and the whole range goes to the vendor. The current and the comparison range are checked
    separately.
  - **Blank is never zero.** Only a recorded `0` means an empty day. A blank count means the day is unverified, so the vendor
    answers. A blank figure from the vendor fails the connector's run, because a sum would skip it without a word.
  - **The answer to "is it complete?" is never stored apart from the figures.** A saved list of loaded days could approve a range
    just before a rebuild drops a day, and the next read would come back short. Reading while the marts are being rebuilt is safe
    for the same reason: if a day's rows and its recorded count don't match yet, the vendor answers until they do.
  - Not caught: a re-pull that stops after changing values but not row counts. Every day is there, with some figures a night
    newer than others until the next run. That run has already failed and alerted.
- **When BigQuery can't answer exactly** (the range starts before our history, ends after the newest stored day, has a day in
  it that is not on record as loaded, or the query fails), that request goes to the vendor, as today, and one line is logged.
  The numbers are the same either way. This differs from Google Ads, Meta and LinkedIn, which show a notice because their vendor
  numbers did not match.
- **Ranges that include today** ("This month") therefore stay live, and slow, for now. The year-to-date trend does not: it
  ends yesterday on Profound already.
- **Corrections by the vendor.** Nightly re-pull of the last 35 days and a weekly re-pull of 120, as for the other sources.
- **Switching on.** Per provider and client, after three clean nights and a comparison of every figure on every range.
- **Long ranges get a number they lack today.** Where Peec's list hits our page limit, coverage shows `--` and Cited Sources says
  "Partial data for this period". BigQuery has every
  row, so it shows the figure. Peec also drops a few rows when it reorders mid-read (up to 62 of about 120,000 for Renaissance at
  90 days); daily pulls fit in one page, so they don't. These are the only allowed differences.

## 7. Risks

| Risk | What handles it |
|---|---|
| A vendor changes old data, or a tracked brand is added later | Weekly 120-day re-pull; a full refill after a Peec brand is added |
| A page of results is cut short or repeated | The connector fails the run instead of writing: Profound's row count must match; Peec gives none, so its two tables must add up to the same totals |
| A day in the middle of a range never loaded, or loaded in part | Day records checked inside each read (6.2): the vendor serves the range until the day is whole, and the log line names the first bad day |
| A rebuild drops a day after a range was already read | Nothing about completeness is remembered between reads (6.2), so the next read sees it |
| The nightly run fails | Same alerts as the other connectors; the app goes back to live requests |
| The API key leaks | Secret Manager only; never logged; not forwarded on a redirect |
| Pulls and page views share the vendor's rate limit | Pulls run at 05:45 and 06:00 UTC, one request at a time |

## 8. How it ships

| # | PR | Repo | Done when |
|---|---|---|---|
| 0 | Profound end date fix | dashboard | The last day is included; a one-day range works; live before 1 January |
| 0b | Peec lists read whole, in big pages | dashboard | Avenue Z's trend has every day; the Peec brand table in about 3 s, cold |
| 1 | Content Impact by section | dashboard | Same page as before once loaded; first section in about 3 s, cold |
| 2 | Overview sections start at once; staging warmer | dashboard | Sections 02 to 05 don't wait; staging's default view is warm |
| 3 | Profound connector and tables | warehouse | Three clean nights, history filled from 13 March 2026 |
| 4 | Profound read path, switched off | dashboard | Comparison shows no unexplained difference |
| 5 | Peec connector and tables | warehouse | As 3, for every client with a Peec project, from each one's first day |
| 6 | Peec read path, switched off | dashboard | As 4; coverage under 5 s cold, and complete at 90 days |

Each PR goes into `dev` with its own review record.

## 9. Calls made while writing, for Paul to check

1. **Profound before Peec**, both planned. Only Peec's three page lists move; its short requests stay live.
2. **When BigQuery can't answer, the page asks the vendor** instead of showing a notice.
3. **Section 01's Overview tiles stay live.** Today's overview request stops at 2,000 rows, so a full count from BigQuery
   would change numbers. Section 01 still takes as long as it does now, but nothing waits for it.
4. **The two number fixes (0 and 0b) ship alone and first**, because they change numbers clients see, on old views too. Someone
   should tell Melena.
