# AEO on the Organic Social look: section analysis boxes, kit styling, a start month, and faster loading

Status: draft for Paul's approval, 2026-12-10. Requested by Paul. Read against `origin/dev` `20d6a0f5`.
Tabs: AEO Overview v2 (`docs/superpowers/specs/2026-11-24-aeo-overview-v2-design.md`), Content Impact (redesigned in
`2026-11-17-aeo-content-tab-redesign-design.md`) and Technical Audit. Builder check done; its findings are applied.

## 1. What was asked, and why

Paul, 10 Dec: look at the new Organic Social tabs Thomas made and match, on the new AEO tabs, the branding and the fact
that commentary goes per section. Then, on the follow-up questions: "it should match the way organic does it", "it should
also match their styling", and "just like organic where the already existing dashboard views with commentary on it don't
change, but the new ones from now on do". Then: Content Impact is in scope too, and why do these pages load so much slower
than the others?

So a client who moves between Organic Social and AEO sees one product, commentary sits next to what it explains, and no
report a client already has changes.

## 2. Where things stand (checked 2026-12-10)

- **Organic Social.** An Insights box on top, an Analysis box under each chart, a Recommendations box at the bottom
  (Overview and platform tabs). The look is the design kit in `components/report-sections/organic-social/design/`. A client
  gets the new look and the chart boxes only on months on or after its `designFrom` (`lib/organic-social/design-from.ts`);
  an earlier month draws the old parts, unchanged.
- **The new Overview, Content Impact and Technical Audit are on `dev` and `staging`, not on `main`.** Production has the v1
  Overview with one Insights box: that is the "existing view" to protect.
- **`main` also has older versions of Content Impact and Technical Audit**, shown to any client whose `hidden_reports` doesn't
  list them. Their redesigns already replaced that code on `dev`, for every date, before this design. Who can see them in
  production today was not checked (5.6).
- **AEO has no locked months.** Organic Social decides old or new from the month on screen. The AEO Overview has a free
  date range, so it needs its own way to decide (section 5). Technical Audit shows one dated snapshot.
- Page background, card color, font and the 16px card corner already match on the Overview (`app/globals.css`).

## 3. Goals, non-goals, anti-goals

**Goals**

1. All three tabs carry Organic's three kinds of box: Insights on top, one Analysis box per numbered section, Recommendations
   at the bottom.
2. All three tabs are drawn with the Organic Social design kit.
3. Existing Overview and Content Impact views stay exactly as they are. Periods from a per-client start month on get the new
   page.
4. A section shows as soon as its own data is in. No section waits for another section's data (section 8).

**Non-goals**

- PR Influence. It keeps today's look and single box until it is redesigned; it then follows this design, with the same
  start month.
- A month picker for the AEO Overview, or any change to the Compare to and Show deltas controls.
- Organic's "Preview as client" toggle.
- Any number or data source. Any change to how Organic Social looks or behaves.

**Anti-goals**

- A report a client has already been sent looks different or loses its commentary.
- A page that mixes the old and new look.
- Analysis that reads as if it were about the dates on screen when it is about another month.

## 4. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | **A start month, decided by the last day of the dates on screen** | Closest match to Organic's rule without changing the date picker. The v1 parts stay in the code for old dates | **Picked** (Claude's call, from Paul's "just like organic") |
| B | Give AEO Organic's locked months | An exact copy of Organic's behavior, but it removes the free date range and breaks Compare to, which Tina asked for | Rejected |
| C | Switch every date to the new page at once, as the v2 spec planned | Less code to keep, but views clients already have would change | Rejected by Paul's instruction |

## 5. Old view or new view

### 5.1 The rule (Overview and Content Impact)

Each client can have a start month, `designFrom` (`YYYY-MM`), in `report_section_config['peec-ai']`. The page takes the
last day of the selected range, resolved exactly as the data fetchers resolve it (`parseDateRange`).

| Last day of the range | Page |
|---|---|
| Before the start month | **Old view.** Overview: today's production page, with its stored layout, look and single Insights box. Content Impact: the tab as it is on `dev` today, with its single box |
| In or after the start month | **New view:** the new layout (Overview), kit look and all three kinds of box |
| No start month set, or an invalid one | Old view. An invalid value is also logged |

Example with a December 2026 start: "October" and "Nov 1 to 30" show the old page; "last 30 days" opened on 10 December
shows the new one, and so does a range from October into December.

The rule is one function, used everywhere the layout is resolved today: both report pages (which also choose the Compare
to options from it), `PeecAIReport`, and the PDF and bulk export through it. All of them must pass the same range, so the
header, page and PDF can't disagree. The portal's direct link page (`app/portal/[clientSlug]/reports/[reportSlug]/page.tsx`)
passes no range today, so it ignores its own date picker; it must pass the range. That is the one change a client with no
start month could see, and nothing in the app links to that page.

### 5.2 Where the new layout lives

Today v2 is switched on by editing the client's `peec-ai` override, which would erase the old layout. Instead, the v2
layout becomes its own template in code, and the `peec-ai` template and override keep describing the old view untouched.

- Per-client changes to the new view (hide or reorder a part) go under their own config key, `peec-ai:v2`.
- The KPI choice stays where it is, in `report_section_config['peec-ai'].kpis`.
- `designFrom` is protected like `kpis`: `saveReportSectionConfig`, which a client admin can call, must neither accept nor
  wipe it. It is written only by the script below.

### 5.3 Turning it on

A guarded script sets `designFrom` for one client. It prints the change and writes only with `--apply`. It refuses a value
that isn't `YYYY-MM`, a client that already has one, and a start month that would redraw a month with approved
commentary on the Overview or Content Impact (an approved entry whose period ends in or after it).

The start month for a client is the month the new tabs go live for it in production, or the next month if that one already
has approved commentary. The account lead's approval is still required first, as in the v2 spec.

### 5.4 What this changes in the v2 plan

- **Slice 7 (flip script) is replaced** by the script above. One setting per client instead of rewriting templates.
- **Slice 8 (delete the v1 parts) is dropped.** Old views need them. The v1 parts are frozen, as Organic's old ones are.
- **Staging:** Renaissance and Avenue Z have v2 pinned straight into `peec-ai`. Their override goes back to the production
  one and they get `designFrom`, so Tina can QA both the old and the new view. `kpis` and `sharedParts` are kept.

### 5.5 Technical Audit

Every snapshot gets the new look and boxes, and no start month is read. The snapshot page itself is not in production, so
no client has seen a snapshot or commentary on one.

### 5.6 Before any of this is promoted to `main`

List the production clients that can see Content Impact or Technical Performance (`peec-ai` enabled, and the tab not in
`hidden_reports`). Both tabs are replaced for those clients as soon as the code reaches `main`, whatever the start month,
because of the earlier redesigns. For each such client, either hide the tab until it is ready or agree the change with the
account lead. This is a release step, not code.

## 6. Commentary

### 6.1 The boxes

```
[ INSIGHTS ]                          one per tab, as today
02 · VISIBILITY VS COMPETITORS
How has AI visibility grown this year?
[ trend chart ]
[ brand table ]
[ ANALYSIS ]                          one per numbered section, under its last card
...
[ RECOMMENDATIONS ]                   one per tab, at the bottom
```

| Tab | Section | View key |
|---|---|---|
| Overview | 01 Snapshot KPIs | `peec-ai:section:kpis` |
| | 02 Visibility vs Competitors | `peec-ai:section:visibility` |
| | 03 Performance by AI Model | `peec-ai:section:models` |
| | 04 Topics & Prompts | `peec-ai:section:topics` |
| | 05 Cited Sources | `peec-ai:section:sources` |
| | Recommendations | `peec-ai:recommendations` |
| Content Impact | How is content performing at a glance? | `peec-ai:content-impact:section:kpis` |
| | Content performance table | `peec-ai:content-impact:section:content` |
| | How quickly does new content get found? | `peec-ai:content-impact:section:discovery` |
| | Which pages are gaining or losing momentum? | `peec-ai:content-impact:section:momentum` |
| | AI crawler visits vs. human visits | `peec-ai:content-impact:section:crawlers` |
| | Recommendations | `peec-ai:content-impact:recommendations` |
| Technical Audit | 01 Health scores | `peec-ai:technical-audit:section:health` |
| | 02 Change over time | `peec-ai:technical-audit:section:change` |
| | 03 Issues to investigate | `peec-ai:technical-audit:section:issues` |
| | Recommendations | `peec-ai:technical-audit:recommendations` |

- Ids name the section, not its number, and never change once shipped: they are part of stored rows.
- Each key is registered in `COMMENTARY_VIEWS` with its tab's owner. Same table and same save, approve, revoke, delete and
  history actions as every other box. No migration.
- Boxes appear for a client that has commentary turned on for that tab (the existing `sharedParts` opt-in). No new switch.
- Content Impact's prompt gaps block gets no box: it is internal unless an admin switches it on for a client.
- A section that is hidden takes its box with it. A client with both Peec and Profound sees the same text under both
  provider tabs: the boxes are about the client, not the provider.
- Staff see "+ Add analysis" on an empty box. Clients see a box only when it has approved text.
- All of one tab's section boxes are read in one query, as on Organic.

### 6.2 Which text shows on the Overview and Content Impact

Organic ties each box to one month. These tabs do the same, with one rule everywhere: **a page's month is the month of its
last day, and an entry's month is the month its period ends in.**

- **Writing.** In a new view, all three kinds of box save for the whole month on screen, with no date fields, as Organic's
  chart boxes do. This includes Insights, so no new entry can cross two months. Old views keep today's date fields.
- **Reading.** Each box shows its entry for the month on screen. If there is none, it shows the newest earlier one. It
  never shows text about a later month. Clients get approved entries only.
- **The month is always printed on the box**, for clients and in the PDF too, for example "November 2026". Organic's
  clients only open finished months, while these tabs open on the last 30 days: early in December the newest text is
  November's. Without the fallback, clients would see no commentary for most of each month.
- **Earlier text is safe to edit.** When staff see an earlier month's entry, Edit starts a new draft for the month on
  screen, prefilled, and never changes the earlier one. Approve and Revoke aren't offered on it.
- **Old views.** The Insights box works as today but leaves out entries whose month is the start month or later, so new
  writing never appears on an old view.

**New work in shared components.** `SlAnalysis` handles an earlier entry (`carriedFrom`) only for staff and prints no month
for clients or the PDF. `CommentaryPanel`, which draws Insights and Recommendations, has no such handling: Edit there would
overwrite the earlier month's draft. Both need it, as options that Organic doesn't pass, so Organic's output stays the same.

### 6.3 Technical Audit

Every box is tied to the snapshot on screen, as its Insights box is today: an entry belongs to exactly one snapshot and
nothing carries over. The publish checklist's Commentary item is done when Insights is approved and no box on that
snapshot has an unapproved draft left; otherwise it says how many drafts are waiting.

### 6.4 Failure

If the box read fails, the sections draw without boxes and one line is logged with the client and tab, never the text. A
commentary failure never takes down a section.

## 7. Styling

Import the kit from where it is (`organic-social/design`, `components/charts`). Don't copy or move it, so a change to the
kit reaches both products.

- **Overview v2 parts and Technical Audit** are restyled in place: no old view draws them.
- **Content Impact** draws both looks from the same data, because its old view stays. The old look's output doesn't change.
- **`peec-ai/sortable-table.tsx` is shared** with the v1 Overview, PR Influence and the Profound tables. The kit look there
  is an option, off by default.

| Element | Becomes |
|---|---|
| Page | The kit's glow, and 40px between sections (replacing the line between them) |
| Overview section header | Tina's text and order kept. The `02 · VISIBILITY VS COMPETITORS` line takes the kit's section heading (14px, heavy, uppercase, grey; no monospace). The question is 18px bold |
| Content Impact headers | Titles, descriptions and order kept, in the kit's heading type. No numbers are added |
| Technical Audit headers | The same numbered header as the Overview, replacing the green icon tiles |
| Cards | The kit card: 16px corners, 20/24px padding, soft border, 18px bold titles |
| KPI and health tiles | The kit tile: 12px uppercase label, 30px value, 14px change line. Source badge, context line and the "?" hint stay |
| Trend chart | Dashed grid and no inner frame. The client's own line gets the shaded fill; competitors stay plain lines, since eight fills would hide each other |
| Gauges, topic matrix, bars | Kept as they are inside kit cards. Organic has no equivalent |
| Tables | The kit's header, row lines and spacing. Sorting, Δ columns, the highlighted client row and wrapping stay |
| Pills, switches, buttons | The kit's pill and small button |
| Insights and Recommendations | The kit's yellow-tinted box, with today's editor |
| Section Analysis | Organic's chart analysis box, 12px under the section's last card |

Brand colors in charts, the green and red of changes, and every word and number stay the same. The sticky section nav
stays, in the kit's type.

Today the kit look on commentary boxes is refused outside Organic Social (`isOrganicSocialViewKey` in
`commentary/index.tsx`). That check widens to the three AEO tabs in a new view only.

**PDF.** It prints the client's view, as today: approved text only, nothing for an empty box, each box unbroken. The same
range gives the same old or new view as on screen.

## 8. Loading speed

### 8.1 Why these pages are slow

Measured on 10 Dec 2026: `dev` code, Renaissance, last 30 days, nothing cached, run locally and read-only, one or two runs
each. Expect these to vary with Peec's speed.

| Tab | First section appears | Whole page done |
|---|---|---|
| Content Impact | 22 s (26 s with a comparison on) | the same: it all appears at once |
| Overview v2 | 8 to 9 s | 16 to 17 s |

1. **Peec is the slow source.** Each GA4 request took about 1 s. Peec's took 5 to 23 s, because its results come in pages
   that are read one after another. The slowest is prompt coverage (`getCoverageProjection`, 18 to 23 s).
2. **Sections wait for data they don't use.** Content Impact waits for every request before drawing anything, so its GA4
   tiles and the crawler chart, ready in about 2 s, wait for prompt coverage. On the Overview, sections 02 to 05 load
   their own data but don't start until the v1 overview request, which only the KPI tiles need, has finished.
3. **Staging is never warmed.** Production loads every report's last-30-days view hourly (`/api/cache-warm`), so most
   visits there are served from the cache. Vercel runs scheduled jobs on production only, and the after-deploy warmer is
   limited to production too. The cache key includes the day, so on staging the first visit each day to each date range and
   comparison pays the full wait. Every result measured is under Next's 2 MB limit, so caching itself works.

In production the default view should therefore be fast, but any other date range or a comparison is slow the first time.
Technical Audit reads only our database and has none of these problems.

### 8.2 What changes

- **Content Impact:** each section, and each KPI tile that has its own source, loads behind its own placeholder and waits
  only for the requests it uses. Shared requests are still made once.
- **Overview:** sections 02 to 05 start with the page instead of after the overview request. If that request fails, only the
  KPI tiles show a load-failed card; today the provider's whole tab does. Old views don't change.
- **Staging:** an hourly GitHub Actions job calls staging's `/api/cache-warm`. Staging already has a `CRON_SECRET`; the
  same value is needed as a GitHub secret, which Paul adds.
- The PDF still waits for every section, as today.

Not in this design: making the prompt coverage request itself faster (reading its pages in parallel could trip Peec's
rate limit), or storing finished months' AEO data in our database, as Organic does for locked months. The second is the
real fix for slow older ranges and deserves its own design.

## 9. How it ships

Six feature PRs into `dev`, in order, each with its own review record. No client's Overview or Content Impact gets the new
look until its start month is set; 5.6 covers what promotion alone changes.

| # | PR | Done when |
|---|---|---|
| 1 | Loading: Content Impact by section, Overview sections start at once, staging warmer | Same numbers before and after. Cold, Content Impact's first sections appear in about 3 s instead of 22 |
| 2 | Start month: the rule, the separate v2 layout, the protected setting and the script | With no start month every page is byte-identical to its goldens (except the direct link page, 5.1). With one, old dates still are and new dates draw the new view, in both portals and the PDF |
| 3 | Boxes on the Overview: 5 Analysis, Recommendations, the kit look, the month rules | The tests in section 10 pass |
| 4 | Overview styling | Same values and labels before and after on the same fixture. Checked in the browser beside an Organic tab, desktop and mobile, and as a PDF |
| 5 | Content Impact: styling, 5 Analysis boxes, Recommendations | As 3 and 4 |
| 6 | Technical Audit: styling, 3 Analysis boxes, Recommendations, checklist | As 3 and 4 |

## 10. Tests that matter most

- The rule: last day before, on and after the first of the start month; presets and custom ranges; absent and invalid.
- Old view with newer entries in the table: the newer text is not shown or sent to the browser.
- New view: the entry for the month on screen, else the newest earlier one, never a later one; the month printed.
- A client never receives drafts, staff emails or history in the page data.
- Editing carried text creates a new draft and leaves the earlier entry unchanged.
- A client admin's config save neither sets nor wipes `designFrom`.
- A failed box read still draws every section.
- A slow or failed Peec request leaves the GA4 sections of Content Impact drawn.
- Existing Organic Social, v1 Overview and old-look Content Impact snapshots stay unchanged.

## 11. Calls made while writing, for Paul to check

1. **Recommendations is included**, because Organic's main tabs have it. My earlier message to Paul left it out.
2. **One box per section, not per chart.** Organic does it per chart; Paul asked for per section, so a section with two
   cards has one box.
3. **An earlier month's text stays visible, labeled, until the new month's is approved** (6.2). Organic shows an empty
   month instead.
4. **The v1 Overview code stays** (5.4), so the planned cleanup is dropped.
5. **Technical Audit changes for all snapshots** (5.5), because no client has seen a snapshot.
6. **New Insights entries cover one whole month** (6.2). Today staff can type any dates.
7. **The loading work goes first** (8, 9). It also splits Content Impact into the sections the boxes attach to.

To tell others: Tina, because 5.4 changes the rollout she was told about and QA now covers two views. Melena, because the
Overview goes from one box to seven, and Danielle, because Content Impact does too. Thomas, because the kit gets a second user and his review covers these PRs.
