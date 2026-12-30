# Social Listening: the "Without brand-owned" view

Status: approved 2026-12-29 and built. Branch `feat/savannah-round-2-social-listening`, PR #871 into `dev`.
Every claim about the code was read at 65d72805 (same tree as `dev`). Client figures and file names are kept out of this public repo;
"the seven exports" are the real May to November 2026 files, measured on 2026-12-29 in a private note.

Short paths: `L/` is `lib/organic-social/social-listening/`, `C/` is `components/report-sections/organic-social/social-listening/`.

## 1. What it does

The Brand page gets one switch at the top: **All results** or **Without brand-owned**. "All results" is today's page, unchanged. The new
view draws the same charts from a second monthly Talkwalker export that leaves out results from the brand's own channels. The content
owner asked for it on 2026-12-29 and settled six questions in writing the same day.

| Decided | By |
|---|---|
| One switch for the page, not one per chart | Content owner |
| 15 metrics plus the four "most active / most influential" cards; nothing else | Content owner |
| Three-word keyword themes in the new view; the current page keeps two-word | Content owner |
| Exports are used as filtered: no account is removed by us | Content owner |
| Year to date starts in July 2026, from five monthly files (July to November). Changed after the build, it was May: her written answer leaves May and June out, and I agreed. No code change, the charts start at the first month loaded | Content owner |
| It goes in the November report clients already have | Content owner |
| Clients see it only once I turn it on, after she approves it | Mine; she didn't object |

## 2. What each view shows

| Section (`C/brand.tsx`) | All results | Without brand-owned | Analysis box in the new view |
|---|---|---|---|
| Tiles: results, unique authors, engagement, potential reach | yes | yes | `bu-kpis` |
| Results over time | yes | yes | `bu-daily` |
| Share of sentiment | yes | yes | `bu-sent` |
| Donut "Without brand-owned channels" | yes, stays | no | none |
| Sentiment by media type | yes | yes | `bu-cross` |
| Sentiment, year to date | yes | yes | `bu-ytd` |
| Positive + neutral combined | yes | yes | `bu-posneu` |
| Reddit sentiment | yes | yes | `bu-reddit` |
| Share of media types | yes | yes | `bu-media` |
| Share of media types by sentiment | yes | yes | `bu-mediasent` |
| Keyword themes | two-word | three-word | `bu-themes` |
| Trends in keyword themes | typed | typed, its own lists | `bu-trends` |
| Most active / most influential cards | yes | yes | none (as today) |
| Top influencers table | yes | yes | `bu-authors` |
| Top conversation themes, most relevant posts, key takeaways, keyword appendix | yes | no | none |

That is 12 new analysis boxes. Industry and Paid Ads Sentiment don't change.

## 3. The switch

- **Where:** a two-button group (All results, Without brand-owned) at the top of the Brand page, on the Brand pill only.
- **URL:** `slbrand=unowned`. Anything else, or nothing, is All results. It is written with `nextHref` (`C/pending-url.ts`), like every
  other control on the tab, so a fast second click keeps the first.
- **Remount:** the value joins the `<Suspense key>` on both report pages (dashboard `reports/page.tsx:395`, portal `:398`), next to `sl`
  and `slPreview`. Without it, half-typed trends or an upload error would carry from one view into the other.
- **Kept:** through the month picker, the pills, and the locked-month redirects that already carry `slcols` (dashboard `:271`, portal
  `:224`, `:259`). The deep-link routes ignore it, as they ignore `slcols`.
- **Under it**, in the new view, one line: "Excludes results from the brand's owned channels" (the words the current donut's card uses).

Who sees the switch:

| Viewer | Shown when |
|---|---|
| Any | the client has the `unowned` setting (section 4) and the served month is finished |
| Client | also: `clientsSee` is true, and the month has both a normal brand upload and an unowned upload |
| Staff | always, given the first row; a month with no unowned upload shows the upload control |
| Staff, Preview as client | as a client once released; before release the view still previews. Until release, staff on this view, editing or previewing, see the line "Clients can't see this view yet, and the PDF prints All results." |

If a link asks for a view this viewer can't have, the page serves All results. No error, no empty page.

## 4. The setting

`dash_social_config.socialListening.unowned`: `{ filter: string, clientsSee?: boolean }`. Absent: the client has no switch, no new table is
read, and the page is exactly today's.

- `filter`: the name of the saved Talkwalker filter that marks owned results, exactly one item of an export's `Filters:` line, compared
  after trimming (the real one has a trailing space). A non-empty string without a comma.
- `clientsSee`: default false. True is the release.
- Malformed (not an object, an unknown key, a bad type) makes the whole setting malformed, as every other key does (`L/setting.ts:86`).

**Order matters.** Deployed code that doesn't know `unowned` treats it as an unknown key and turns the whole tab off (`L/setting.ts:70,86`).
So the setting is written only after the code is live, and is removed before any code rollback.

## 5. Storage: three new tables, nothing altered

Migration `0045` (next free number today; regenerate it if another branch lands one first) only creates tables. Section 14 says how it is
applied while other tools' migrations are still pending:

| Table | Like | Difference |
|---|---|---|
| `social_listening_unowned_uploads` | `social_listening_uploads` (`lib/db/schema.ts:636`) | no `topic` column (always brand) |
| `social_listening_unowned_trends` | `social_listening_trends` | none: one row per client and month |
| `social_listening_unowned_picks` | `social_listening_picks` | none |

Same types, defaults, foreign keys and checks (month is a 1st, file at most 2 MB, known kinds and states), with their own constraint names.

**Why not a column on today's tables.** Older code would read an unowned upload as the month's newest brand upload and show the wrong
numbers without an error. A new `topic` value makes older code throw (`L/select.ts:48`). A second trends row breaks the unique key that
today's save relies on (`L/store.ts:488`). New tables are invisible to older code, so a code rollback is safe and needs no data change.

Analysis boxes and chart notes need no migration. They are rows under new keys: view keys `organic-social:social-listening:bu-*`, and note
charts `sl-bu-daily`, `sl-bu-ytd`, `sl-bu-posneu`, `sl-bu-reddit`.

## 6. The export and its rules

The parser (`L/export-parse.ts`) gets a mode for this export. Input: file bytes, topic name, month, the owned filter name. Output: the same
`SlExport` shape, or every failed rule. The rules are today's, with these differences, each measured on the seven exports:

| Rule | Today | Unowned export |
|---|---|---|
| V3, sentiment by media | wide sheet titled "Share of Sentiment" | wide sheet titled "Share of Sentiment" or "Sentiment"; exactly one (all seven say "Sentiment") |
| V3, themes | the one Themes widget with no three-word themes | the longest Themes widget that has three-word themes; none, or a tie, is refused (all seven: 25 and 120 rows, all three-word) |
| Owned donut | read when present | not read |
| **V10, new** | see below | every sheet we read has the `filter` item in its `Filters:` line |
| V1, V2, V4 to V9 | | the same |

**V10 keeps the two files apart:**
- New slot, a sheet we read lacks the filter: "The <widget> widget still includes brand-owned results. Check its filters in Talkwalker and
  export again." When none has it: "This looks like the normal brand export. Upload it on All results. If it already leaves out
  brand-owned results, check that the filter name in this client's setting still matches Talkwalker." A renamed or mistyped filter looks the
  same to the reader, so the message covers both.
- Normal brand slot, for a client with the setting, when the Results sheet has the filter: "This export leaves out brand-owned results.
  Upload it on Without brand-owned." Clients without the setting get no new check.

**What V10 can't prove.** It shows the filter is on, not which way it works: an export of *only* brand-owned results might carry the same text
(not verified). The seven files are the right way round: against the one unfiltered sheet in each, every file leaves out 19% to 24% of
results, September (the one with the odd file name) 22%, and November is within 3 results of the current page's donut. For later months,
staff see one line in the new view when this export's results differ from that donut's total (the month's newest normal upload) by more than
10% of the donut's total. Staff's own view only, never in Preview as client or the PDF: "The current page counts <n> results without
brand-owned channels and this export counts <n>. Check the export's filter." It doesn't block, because exports pulled on different days do differ.

**Sheets we don't read are ignored.** In all seven files "Share of media types by sentiment" came through without the owned filter. We
never read it: that chart, share of media types and Reddit all come from sentiment by media type, as on today's page. In all seven, that
sheet adds up to Results, to the media type sheet and to the Reddit sheet.

**Overview cards, both exports.** Today's reader expects each card's label in the second column (`:386`). When an author has a name and a
handle, Talkwalker adds a column and shifts that row (two of the seven files). The reader will find the known label in the row, then take
the network and value to its right, the unit above the value, and the name from the first column. A row that isn't shifted reads as today.
This also stops a normal export from being refused for the same reason.

The filter name in a message or log would come from the client's setting, so neither ever prints it. Messages name the widget only.

## 7. Uploading

- **On the page:** in the new view, the staff upload control reads "Upload the export without brand-owned results for <month>". It is the
  same action with a `view` field (`all` or `unowned`); anything else is refused. The month still comes from the server (`L/upload-month.ts`).
- **Months before the tab starts:** the tab's first month is November, so July to October have no page to upload from. A guarded script,
  `scripts/sl-load-unowned.ts`, loads one file per month through the same parser. It needs `--client`, `--month`, `--file` and `--host`, refuses
  a database whose host isn't `--host`, and only prints unless `--apply` is given (the pattern of `scripts/sl-enter-report.ts`). It skips a
  file whose hash is already that month's newest upload, so running it twice adds nothing. It takes only months before the tab's first month
  (plus the first one, only while `clientsSee` is false), and always stores `before_open` true. Those months have no page of their own, so a corrected
  file always replaces the earlier one in year to date and the changes, released or not.
- **`before_open`** means "saved before the client could see it". For this view that is: before the month opens, **or** while `clientsSee` is
  false. So corrections made before the release replace the earlier file everywhere, and after it the numbers a client saw stay the
  baseline, as today (`presentedUpload`, `L/select.ts:23`). Hiding the view again (section 14) makes a new upload the baseline again. That is
  intended: I'd only hide it to correct it.

## 8. Numbers

The new view builds the same `SlMonthData` from the three new tables, with **no history rows and no posts**, and passes it to the same
`buildTopicView`. No formula is new.

| Output | Source |
|---|---|
| Tiles, daily, split, media, themes, authors, cards | the month's newest unowned upload |
| Changes (tiles, sentiment, media, authors) | the month before's presented unowned upload; none: "n/a", or "new" for an author, as today |
| Year to date, positive + neutral, Reddit | each month's presented unowned upload, this month from its newest. A month without one is a gap, never a zero. Leading months without data aren't drawn, so 2026 starts in July (`fromFirst`, `C/brand.tsx:71`) |
| Trends | typed for this view, shown to clients once approved |

History rows are left out because they hold what the delivered reports said **with** brand-owned results. Mixing them in would be wrong.

Year to date restarts each January, as today. Nothing compares one view with the other, except the staff line in section 6.

**Wording that would be untrue in the new view changes there only:**

| Today | New view |
|---|---|
| "vs Oct report" (`C/brand.tsx:59`) | "vs Oct" |
| "Earlier months as presented in each month's report; November from this export" (`:200`) | "Each month from its own Talkwalker export" |
| "Changes compare with the October report as presented to the client." (`:126`) | "Changes compare with October's export without brand-owned results." |
| Share of sentiment card: "All results" (`:183`) | the month's result count, as "1,234 results" |

Tooltips reuse the content owner's definitions for the same charts. I write no new ones.

## 9. Editing, approving, picking

- **Boxes:** the 12 `bu-*` ids join `SL_BOX_IDS` (35 becomes 47) with labels like "Brand without brand-owned, results over time". Draft,
  approve, revoke and history work as for every box. Empty: staff see "+ Add analysis", clients see nothing.
- **Notes on graphs:** the four `sl-bu-*` charts follow the rules of their `sl-b-*` twins. Notes never cross views.
- **Trends and picks:** the save, approve and show/hide actions take the same `view` field and write to that view's table. A pick must name
  an author or card in **that view's** upload. The first five authors show by default, as today.
- **Line / Columns and the author sort** are shared by both views (`slcols`, `slsort`), so flipping the switch keeps them.

Permissions don't change. The upload, trends and picks actions (`app/actions/social-listening.ts`) re-check the session, the client and the
setting, and refuse `unowned` without it. Boxes and notes go through the shared commentary and chart note actions, which I don't change: they
check the role and the known key, as they do for today's `b-*` boxes. A `bu-*` row on a client without the setting is never shown.

## 10. PDF

The export request carries `slBrand: 'unowned'` through the button, request check, export page, and the bulk export for this tab only,
exactly as `slCols` travels (`lib/export/request.ts:25,87,102,121`, `lib/export/bulk.ts:69`). Any other value is refused.

**When it is sent:** one pure helper, used by both report pages, returns `unowned` only when the URL says `slbrand=unowned`, the open tab is
Social Listening, and the client has the `unowned` setting. Otherwise the field is absent and the request is byte for byte what it is
today. Whether the view may be printed is decided again on the export page by the section 3 rules, so a request never grants anything.

- The PDF prints the Brand page in the view the URL holds, under the heading "Brand, without brand-owned results". That is also true when it
  is started from the Industry or Paid pill: it prints the Brand view last chosen. Industry and Paid print after it, as today.
- **Before release it always prints All results,** whoever exports. A PDF is what gets sent to clients, and today's rule is that a staff
  PDF never holds anything a client can't see (`C/section.tsx:82`).

## 11. Failures and edge cases

| Case | What happens |
|---|---|
| New tables missing (migration not run) | treated as no data, one log line; the current page is unaffected |
| New tables can't be read, on All results | the page draws without the switch; one log line with slug, month and error code |
| New tables can't be read, on the new view | the tab's error card, same log line |
| Unowned upload but no normal upload | client: today's "not ready" text; staff can still open the new view |
| Client opens a December link before December's second file is uploaded | All results, no switch |
| October missing | tiles say "n/a", authors "new", the graphs show a gap |
| No Reddit results in a month | a gap in the Reddit graph |
| Huge change against a tiny month | printed as it is (test 16) |
| The wrong file, or a file for another month | refused by V10 or V4, nothing saved |
| Two people upload at once | both saved, the newest shows |
| The script writes while a page is cached | shows within 5 minutes (`L/store.ts`, `ttlSeconds: 300`) |

Logs carry the slug, view, month, rule ids and sizes. Never a file name, the filter name or a value from the file.

## 12. What must not change

- **Every client without the setting, Renaissance included:** no new query, no new markup, no new request field.
- **The current Brand page** for the client that gets the setting: same numbers, boxes, notes and PDF. The only addition is the switch.
- **Files Talkwalker exports today** parse to the same result.
- Nothing outside Organic Social, except the one optional export field.

`contract-core` is Python; this TypeScript app keeps its own export rules (section 6) as the guard at this boundary.

## 13. Tests (written first)

1. **Parser:** accepts a made-up unowned workbook and returns every field; refuses each broken rule on its own; both media titles; themes by
   most rows, and a tie; shifted and unshifted Overview rows; the filter missing on one sheet, on all, and on a sheet we don't read.
2. **Wrong slot:** each file refused in the other's slot; no check for a client without the setting.
3. **Setting:** absent, valid, each malformed form; the default of `clientsSee`.
4. **Numbers:** the view from unowned uploads only; history rows never used; the start at the first month loaded; a gap; January; `before_open` before and after
   release, with a correction each time.
5. **Visibility:** every row of the section 3 table, and a client link to a view it can't have.
6. **Page:** exactly the sections in section 2 for each view; the four wording changes; a test that All results renders the same markup as
   before, apart from the switch.
7. **Separation:** a box, note, trend or pick saved in one view never shows in the other; each action refuses a bad `view`.
8. **PDF:** the field travels end to end, a bad value is refused, no field gives today's request, before release prints All results.
9. **Store:** missing table is soft, any other error is not cached as "no data".
10. **Script:** wrong host refused, dry run writes nothing, second run adds nothing, a correction to a month before the tab's
    first becomes the baseline before and after release, the first month refused after release.
11. **No setting, no change:** the new tables are never queried and the request and markup are today's.
12. **Navigation:** the value is in the Suspense key; it survives the redirects, the pills and the month picker; the bulk export sends it for this
    tab only; the send helper's three conditions; an export from the Industry and Paid pills.
13. **A failed read** that isn't a missing table: no switch on All results, the error card on the new view, one log line each.
14. **Logs and messages** never hold the filter name, a file name or a value from the file.
15. **The 10% line:** shown past it, not at it, never to a client, not without a donut.
16. **A five-digit percent** in a tile doesn't overflow at the tile's narrowest width (browser check, before the PR is ready).

Outside the repo, read-only: all seven real files parse and match the totals I measured on 2026-12-29.

## 14. Rollout

Each database, in this order: migration, code, setting (`clientsSee` false), the July to November files (never May or June), check. Dev first for my own look, then staging
for the content owner, with snapshots of every other table before and after. Each database write waits for my go.

**The migration goes in alone.** `MIGRATIONS-PENDING.md` lists other tools' migrations (`0035` to `0044`) that some databases don't have yet, and
those aren't mine to ship. `scripts/migrate-http.ts` would apply all of them. So: a read-only check of that database's ledger and tables, then a
guarded script (`scripts/sl-apply-0045.ts`) that runs only `0045` and records its hash and journal time, then a read-back. From then on Drizzle's own migrator skips
the older pending ones there, because it goes by time. `migrate-http.ts` goes by hash and still applies them. `MIGRATIONS-PENDING.md` gets an entry
per database that says so, and names the two commands that would skip them silently: `npm run db:migrate` (also the manual production
workflow) and `npm run db:migrate:staging`.

1. Staging has `clientsSee` true, so she can review it as the client will see it. November goes in through the page there (the script refuses
   the tab's first month once clients can see the view).
2. Production starts false. The team writes the analysis and the November trends there.
3. She approves, I give the go, and `clientsSee` becomes true.

Undo: set `clientsSee` false (hides it from clients), or remove the setting (removes it for everyone). Nothing is deleted either way.

## 15. Not in this build

- Whether June's Reddit number on the **current** page is right. She should check it before release, because the switch puts the two side by side.
- Hiding the brand's own accounts that Talkwalker's filter still lets through. She chose to leave them. The team can hide any author or card
  for a month with the Show / Hide buttons.
- Uploading months before the tab's first month from the page.
