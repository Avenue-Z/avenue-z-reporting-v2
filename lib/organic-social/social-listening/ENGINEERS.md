# Social Listening tab: how it works

The Social Listening tab under Organic Social replaces the monthly Talkwalker social listening deck. Staff upload the
brand and industry Talkwalker exports for a month, the page fills in, and the analyst adds an analysis box under any chart
or section, featured posts with screenshots, and theme trends. Clients see approved content only.

Spec: `docs/superpowers/specs/2026-11-19-social-listening-tab-design.md` (review log beside it). Plan:
`docs/superpowers/plans/2026-11-19-social-listening-tab.md`. Parser trial: `docs/findings/2026-11-19-social-listening-xls-parser.md`.

Opt in per client. No client has it on until the rollout below.

## The flow

```
setting (dash_social_config.socialListening)      setting.ts: parse, hasSocialListeningTab
   |
served month (the client's locked months)          components/report-sections/organic-social/index.tsx, OrganicSocialBody branch
   |
one read of the stored months + one of the boxes   store.ts getSlMonth, lib/db/queries.ts getCommentaryForViewPrefix
   |
view model: what shows, every number and change   view-model.ts buildTopicView, compare.ts
   |
brand or industry page                             components/report-sections/organic-social/social-listening/
```

## Files

| File | What it does |
|---|---|
| `types.ts` | The shared shapes (frozen, change only by a reviewed PR) |
| `setting.ts` | `{ enabled: true, brandTopic, industryTopic?, industrySample?, paidSheet?, firstMonth?, unowned? }`; the tab rule |
| `export-parse.ts` | Talkwalker `.xls` to `SlExport`, rules V1 to V9 (spec section 6) and V10, which keeps the two brand exports apart |
| `overview.ts` | The four Overview card labels, for the parser and the page |
| `unowned.ts` | The Brand page without brand-owned results: who sees the switch, what the PDF sends, the staff line about a wrong filter |
| `unowned-load.ts` | Loads that view's months before the tab starts (`scripts/sl-load-unowned.ts`) |
| `select.ts` | Current and presented upload (D5), row mappers |
| `store.ts` | The tab's tables: reads and writes, every write calls `updateTag('db')` |
| `compare.ts` | Changes and year to date (spec section 7) |
| `view-model.ts` | Everything one topic shows, for staff and for the client view |
| `upload-month.ts`, `capabilities.ts` | The upload's month (never from the form) and who may do what |
| `posts.ts`, `image-access.ts` | Post validation, JPEG checks, who may load a screenshot |
| `trends.ts` | Theme trend lines |
| `boxes.ts` | The 47 analysis box ids (commentary view keys) |
| `app/actions/social-listening.ts` | Upload, post, image and trend actions |
| `app/api/social-listening/image/[id]/route.ts` | Screenshots |

## Where every number comes from

All from the month's **current upload** (the newest one), parsed from these export widgets:

| On the page | Export widget | Field |
|---|---|---|
| Results, Unique authors, Engagement, Potential reach | Results, Unique Authors, Engagement, Potential Reach | `results`, `uniqueAuthors`, `engagement`, `potentialReach` |
| Results over time | Results over time | `daily` |
| Share of sentiment, industry share tiles | Share of Sentiment (split) | `sentiment` counts; shares = 100 x count / results, one decimal |
| Without brand-owned channels | Share of Sentiment - Without Brand Owned Channels (optional) | `ownedExcluded` |
| Sentiment by media type, Share of media types | Share of Sentiment (by media type) | `sentimentByMedia`; a type's total = pos + neu + neg |
| Keyword themes | Themes (the two-word list, D4) | `themes` |
| Top authors, overview cards | Top influencers, Overview | `influencers` (columns by header name), `overview` |
| Industry sentiment over time | Results over time by sentiment | `dailyBySentiment` |

**Changes** ("vs <previous month> report") compare with the previous month **as presented** (decision D5, `compare.ts`):

- The previous month's presented values are its history row if there is one, else its **presented upload**: the newest
  upload made before the month opened to the client (`before_open`, stored once at upload), else the first. A re-upload
  after the open date shows on that month's page but never changes what later months compare with.
- Tile change = 100 x (now / previous - 1), rounded by `KpiCard wholeDelta`. A previous value that is missing, null or 0
  shows the "no comparison" placeholder, never Infinity.
- Sentiment points = this month's share minus last month's. Against a history row (whole percents) this month's share is
  rounded to whole first (R2-14).
- Media type change = percent change of the type's result count; influencer change = posts difference, matched by author
  id. Both against the previous presented **upload** only (history rows don't hold them); "n/a" or "new" otherwise.
- **Year to date** = January to the served month, whole percents, each share rounded on its own (a month can sum to 99 or
  101, as the deck charts them). Earlier months from presented values, the served month from its current upload. A month
  with neither is a gap, never zero. Reddit uses the Reddit row of sentiment by media type, or a history row's Reddit
  columns.

## Who sees what

- Staff (@avenuez.com) upload, write analysis, add and edit posts and trends. `COMMENTARY_APPROVERS` approve and revoke
  posts, trends and analysis (`capabilities.ts`, the analysis boxes are commentary).
- `clientView` = a client role **or any PDF export** (`section.tsx`). Under it: no controls, no drafts, no staff notes,
  analysis-only sections only with approved text, approved posts only (at most 12, 4 images each), approved trends only.
  A staff member's export therefore prints exactly what the client sees.
- No brand upload: staff get the upload control; a client sees only "This month's social listening report isn't ready
  yet." No industry upload: the client gets no Industry pill.
- The PDF prints brand then industry, whichever pill was open (R2-5). `sl=industry` opens the Industry pill on the page.
- Screenshots (`/api/social-listening/image/[id]`): staff see all; a client role only an approved, current post of its
  own client, with the tab on, in a month it may open. Anything else is 404. `?print=1` is the 60 KB print copy.

## Limits

Export 2 MB (server action body 3 MB, `next.config.ts`); screenshot 300 KB JPEG at 1,200 px and a 60 KB print copy at
600 px, made in the browser and checked again on the server by size, frame header and pixel size; 4 images a post;
12 approved posts a month; note 1,000 characters; links https only. The database checks the month (always the 1st) and
the file and image sizes too.

## Switching it on (each step needs Thomas's go)

1. Apply migration `drizzle/0030_social_listening.sql` (five new tables, nothing else changes) on the database, then
   `drizzle/0031_sl_history_media_authors.sql` (two nullable jsonb columns on `social_listening_history`, 2026-11-24). **0031
   must be on a database before code from 2026-11-24 or later runs against it:** the page reads both columns, so without
   them the tab errors. Then `drizzle/0032_sl_picks.sql` (one new table, `social_listening_picks`: the authors and overview
   cards the team shows or hides each month, Unit F). **0032 must be on a database before Unit F's code runs against it:**
   the page reads the table on every Social Listening render.
2. Set `dash_social_config.socialListening` for the client, for example
   `{ "enabled": true, "brandTopic": "<brand topic name>", "industryTopic": "<industry topic name>", "industrySample": 10 }`.
   The topic names must equal the first item of each export's filter line (rule V5). The client must be on locked months.
3. Backfill `social_listening_history` from the team's private history sheet (a guarded script outside this repo, dry run
   and rollback). The sheet's "Monthly history" tab has two tables: whole-percent sentiment by month (brand, Reddit,
   industry) and the headline numbers of the months that have them. Each month gives a brand row, plus an industry row
   when its industry columns are filled. Every value is as the client was shown it (the latest report's year-to-date
   charts, each month's own tiles), never a fresh Talkwalker pull. The headline percents must be within 1 of the
   sentiment table's whole percents (a deck charts points that add to 100), and a month is written only once Confirmed
   is ticked on the sheet. October is not uploaded: the tab starts with November,
   which compares with October's history row.
4. Staging, then production, as in spec section 13.

## The Brand page without brand-owned results (2026-12-29)

Spec: `docs/superpowers/specs/2026-12-29-social-listening-without-brand-owned-design.md`. One switch on the Brand page, All
results or Without brand-owned (`slbrand=unowned`), for a client with
`socialListening.unowned = { "filter": "<saved Talkwalker filter>", "clientsSee": false }`. Without that key nothing changes:
no switch, no new table read, no new request field.

- **Two brand files a month.** The normal one on All results, and a second one, exported with the owned filter on every
  widget, on Without brand-owned. V10 refuses each file in the other one's slot. The filter must be exactly one item of the
  export's `Filters:` line, and no message or log ever prints it. If a correct file is refused as the normal export, the
  filter was renamed in Talkwalker or mistyped in the setting.
- **Its own data.** Three tables (`social_listening_unowned_uploads`, `_trends`, `_picks`), twelve analysis boxes (`bu-*`) and
  four note charts (`sl-bu-*`). Nothing written on one view shows on the other.
- **Where the numbers come from.** The same widgets and rules as All results, with three differences: the media type sheet is
  titled "Sentiment", the themes are the longer three-word list, and there is no history row, so every change and every year
  to date month compares exports. The view leaves out the owned donut, conversation themes, posts, key takeaways and the
  keyword appendix.
- **Who sees it** (`unowned.ts brandSwitch`): staff always, on finished months. A client, only with `clientsSee: true` and
  both of the month's files. The PDF prints All results until then, whoever exports, and a staff line on the view says so.
- **The staff line** "Check the export's filter" shows when the file's results differ from the current page's owned donut by
  more than 10%.
- **Order.** Migration `0045` (`scripts/sl-apply-0045.ts`, a dry run unless `--apply`), then the code, then the setting. An
  older build doesn't know the `unowned` key and turns the whole tab off, so remove the setting before rolling the code back.
- **Release and undo.** `clientsSee: true` releases it, `false` hides it again, and removing `unowned` removes it for
  everyone. No row is deleted.
- **Months before the tab starts** can't be uploaded on the page. Load them with `scripts/sl-load-unowned.ts` (dry run unless
  `--apply`, and only against the host you name). They feed year to date and the changes.

## The Paid Ads Sentiment pill

A third pill (`sl=paid`), opt in with `socialListening.paidSheet`. Its own guide:
`lib/organic-social/paid-sentiment/ENGINEERS.md`. Brand and Industry read their own history topics only, so a paid history row
never reaches them.

## Private checks (outside this repo)

`~/.claude/organic-social-work/social-listening/real-export-check.mts` runs the parser on the real October exports and
compares every field with the earlier independent parse. Run it after any parser change. It holds client data, so it
never comes into this repo.

## A delivered report's media counts and top authors (2026-11-24, Unit D)

Every month-over-month change compares with what the client saw. For media types that is the delivered report's count per
type, stored on the report's history row (`media`), with last month's export only as the fallback (`mediaBaseline`,
`compare.ts`). When a type appears that was not split out last month, `Other` reads n/a, because that type's results were
inside last month's `Other`. The report's top five authors (`authors`) are stored the same way for the author change.

Enter them with `scripts/sl-enter-report.ts`, from a private file of the deck's numbers (never in this repo). It runs only
against the database host you name, checks every media name and author against that month's upload, prints what it would
write, and writes only with `--apply`, only into empty columns. Each write needs Thomas's go on the exact values.
