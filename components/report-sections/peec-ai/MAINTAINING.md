# Maintaining the AEO (peec-ai) section

This section renders from a registry of **versioned parts** resolved against a per-client
config + a shared template. Full design: `docs/superpowers/specs/2026-06-30-per-client-report-sections-design.md`.
This repo runs **posture A: composition freeze** — read this before changing a part.

## The one rule

**Editing in place is normal. A new version is only for coexisting looks.**

| You want to… | Do this | New version? |
|---|---|---|
| Fix a bug / correct data / restyle for **everyone** | Edit the part (or the shared leaf) in place, then `npm test -- <part>.golden` and `-u` the snapshot after reviewing the diff | **No** |
| Change a client's parts, order, labels, thresholds | Edit that client's `report_section_config` (no code) | No |
| Give **one client a different rendering** of a part while others keep the old one | Author a **new version** (below) and pin that client to it | **Yes** |
| A component only one client needs | Add a **bespoke** part in `parts/bespoke/` and reference it in that client's `extraParts` | (versioned, but isolated) |

Goldens are **updatable regression checks**, not an immutability lock. A red golden means
"this part's output changed — intended?" If intended, review the diff and `-u`. If not, fix
the code.

## Making a new version (only for durable coexisting looks)

Worked example: `parts/visibility-chart.v2.tsx`.

1. New file `parts/<name>.v<N>.tsx` exporting a `PartImpl` with `version: N`, `published: true`,
   and its `render`. **Leave the old version's file untouched.** If it changes a shared leaf's
   look, render a forked/parameterized leaf so older versions are unaffected.
2. Register it in `parts/registry.ts`: `'<name>': { 1: v1, 2: v2 }`.
3. Add `parts/<name>.v<N>.golden.test.tsx`.
4. Adopt via config only: pin clients (`versions: { '<name>': N }`) or `promoteToTemplate`
   to make it the default. **Promote is the only thing that changes the template** — skip it
   and the template (and other clients) stay put.

## Keep versions from piling up

A version only needs to exist while some template row or client config pins it. After a
change is promoted and stragglers migrated, **delete the now-unreferenced old version file +
its golden**. The existence guard (`guard.test.ts`) lists what's still referenced; anything
not referenced is safe to delete. Steady state is ~one version per part.

## Isolation invariant

Rendering a client reads **that client's own** `report_section_config`. There's no shared
mutable state, so customizing client X can never affect client Y. `promoteToTemplate` is the
only write that touches shared state (the template).

## The start month (new Overview and Content Impact view)

A client gets the new look on the Overview and Content Impact tabs from a per-client start month on:
`report_section_config['peec-ai'].designFrom`, `YYYY-MM`. Design: `docs/superpowers/specs/2026-12-10-aeo-organic-look-design.md`.

- A page uses the new view when the month of its **last day** is on or after the start month. Earlier pages, and every
  client with no `designFrom`, keep the old view. So does a range that is not two real dates in order. A missing or
  malformed value (`2026-13`, `null`) means the old view; one line is logged with the slug and the bad value, nothing crashes. The rule is in `lib/report-sections/aeo-design-from.ts`.
- Commentary follows the same split: the old view hides entries whose `periodEnd` is in the start month or later, and a
  save that would be hidden is refused with a reason. The new view of both tabs draws its own boxes (below).
- The new Overview's layout overrides live under `report_section_config['peec-ai:v2']`; the KPI choice stays under
  `['peec-ai'].kpis`. The old view's `versions`, `order`, `hidden` and `extraParts` under `['peec-ai']` are untouched
  by the start month.
- The settings save refuses `designFrom`. Only the script writes it:

```
npx tsx --env-file=.env.local scripts/set-aeo-design-from.ts <slug> <YYYY-MM> [--apply]
```

  Without `--apply` it prints the database host and database name, the old and new value, and writes nothing. Check both
  against the Neon branch you meant before `--apply`: neither names the branch by itself. It refuses a month that is
  not `YYYY-MM`, a client that already has a `designFrom` (moving it is its own change), and a start month at or before the
  end of any approved, undeleted Overview or Content Impact commentary (the old view would hide it). With `--apply` it sets
  that one jsonb path and nothing else, and the write itself re-checks the last two, so commentary approved while the
  script runs still blocks it. The page can take up to five minutes to change (the `db` cache).
  No `CACHE_DISABLE=1` is needed: the script imports only the db client, the schema, `lib/date-range` and types.
- The database is authoritative for `designFrom`: every config save (`persist` in `app/actions/report-sections.ts`) keeps
  the stored value and never writes its own, so a save can neither overwrite a value the script set nor restore one
  removed in SQL, even from a five-minute-old cached row.
- Apply it to **staging Neon only** until the account lead approves, then production. Before turning a client on, save its
  current `peec-ai` overrides to a private note.

### The new Overview's commentary boxes

`PeecAIReport` draws these in the new view only; an old view, or a client with no start month, keeps the one shared
Insights box. The boxes are in `commentary/boxes.tsx`; how commentary itself works is in `lib/commentary/ENGINEERS.md`.

| Box | Where | View key |
|---|---|---|
| Insights | above the provider tabs | `peec-ai` (the key the old view uses too) |
| Analysis, one per section | after the section's last part | `peec-ai:section:kpis`, `:visibility`, `:models`, `:topics`, `:sources` (sections 01 to 05, `OVERVIEW_SECTION_BOX` in `v2/sections.ts`) |
| Recommendations | below the provider tabs | `peec-ai:recommendations` |

- One pin turns all of them on: `commentary` in `report_section_config['peec-ai'].sharedParts`.
- The text belongs to the section, not the provider: a client with Peec and Profound sees the same text under both tabs.
- A section that is not on the page has no box. If `order` splits a section in two, the box goes after the second half.
- The page's month is the month of its last day, and an entry's month is the month its period ends in. With nothing for
  the page's month, a box shows the newest earlier approved text, labelled with its month.
- The new view has one set of dates per render. `PeecAIReport` turns a preset such as Last 30 Days into fixed dates before
  it waits on anything, and the figures, the comparison and every box use those, so a render that midnight UTC passes
  through cannot show one month's figures beside another month's text (`overview-rollover.test.tsx`). An old view keeps the
  preset's name, which is part of the cache key it shares with Content Impact.
- Never rename a box id. It is part of the stored view key, so its text would no longer be found.
- The page's `audience` decides who the boxes are for (`boxViewer` in `index.tsx`). The portal and the PDF export are a client's
  page: approved text only and no buttons, even for staff. So staff write and approve on the dashboard, not in the portal. On
  the dashboard the session's role and email decide (`commentaryCapabilities`, `lib/commentary/permissions.ts`).

### How `order` works

`order` is **not** a final ordering of just the ids listed: `resolveSection` (`lib/report-sections/resolve.ts`) places the
listed ids first, then every other id in template order. So list **every id from the top of the page down to the last one
that has to move**. A new id (`extraParts`) that `order` doesn't list lands after every template id, below the footer.
This applies to the new Overview's overrides under `report_section_config['peec-ai:v2']` as well as to the old view's
`['peec-ai']`.

### Staging rules

- Never hand-edit `kpis` (see Section 01 below): `saveReportSectionConfig` rejects it, and `setAeoKpis` is the only writer.
- Before applying a staging override, save the client's current `peec-ai` override (and its `peec-ai:v2` override when
  the override is for the new view). Revert by restoring that saved value (or
  remove only the entries you added); do not delete the key, which would also drop any pre-existing override.
- Edit with the SQL editor on the staging branch.
- Do not run `db:seed`: it overwrites `enabled_reports` (see the Neon migrate and seed warnings).

### Section 01 · Snapshot KPIs

- The KPI choice lives in `report_section_config['peec-ai'].kpis`, for both the old view and the new one. Melena sets it with
  **Edit KPIs** on the dashboard; the staff-only action `setAeoKpis` (`app/actions/aeo-kpis.ts`) saves it. Never hand-edit it
  in SQL: `saveReportSectionConfig` rejects a `kpis` key and preserves the stored one. Absent `kpis` = the default five.
- The start-month script (`scripts/set-aeo-design-from.ts`) changes only `['peec-ai'].designFrom` and leaves `kpis` untouched.
- `leads` follow `clients.ga4_config.leadEvents` when at least one lead event has a `sourceEvents` entry (`hasLeadEvents`), else
  GA4 key events (the choice lives in `summarizeAiKpis`, `lib/ga4/ai-kpis.ts`).
- Profound: visibility, share of voice and rank come from the visibility report (Visibility-type prompts by construction).
  Sentiment comes from `/v2/reports/sentiment` (Sentiment-type prompts by construction) through
  `lib/profound/sentiment-kpi.ts`, which reads category and brand from the client row only. "Used as a source %" is
  unavailable on Profound (no per-answer retrieval metric).
- The GA4 KPI and Profound sentiment fetches run only when the layout includes `kpi-cards@2`.

## How Content Impact loads

`content-impact.tsx` is only the page's frame. It starts every request at once with `startContentImpact`
(`content-impact-sections/requests.ts`), awaits none of them on a normal page, and draws each section behind its own error boundary and
placeholder. A slow or failed request affects only the sections that read it.

| Component (`content-impact-sections/`) | Awaits |
|---|---|
| `CitationShareTile` | `overview` |
| `PromptCoverageTile` | `coverage`, `coveragePrior`, `overview` |
| `AiReferralTile`, `OrganicTile` | `traffic`, `trafficPrior` |
| `ContentTableSection` | `calendar`, `calendarPages`, `ownedCitations`, `overview`, and `coverage`, `perPath`, `pathSource`, `pathChannel` with their priors |
| `DiscoverySection` | `calendar`, `calendarPages`, `firstVisits`, `clientRow` |
| `MomentumSection` | `pathSource`, `pathChannel`, `urlCitations`, with their priors |
| `CrawlersSection` | `scatter` (not fetched for a client it is hidden from) |
| `GapsSection` | `coverage`, `overview`, `clientRow`, `session`, and `coveragePrior` (compared with the previous period) or `coverageGapsPrior` (otherwise) |
| `NarrativeSection` (drawn only when `SHOW_AI_NARRATIVE` is on) | `overview`, `coverage`, `coveragePrior`, `traffic`, `trafficPrior`, `urlCitations` |

- **A new request goes in `requests.ts`**, through `settle()`, which logs a failure once however many sections read it. A
  section never fetches: it awaits fields of `requests`. `streaming.test.tsx` pins the table, so change both together.
- `calendarPages` and `ownedCitations` wait for the overview, and `firstVisits` for `calendarPages`, so a slow overview holds
  up the table and the timing cards too.
- **Every placeholder carries `data-export-pending`** (use `SectionSkeleton` or `KpiSkeleton`), or the PDF prints it.
- A client viewer with Prompt gaps switched off gets no placeholder for it: the frame decides, and `GapsSection` checks again.
- **Staff can hide the AI crawler section from one client** with its "Visible to client" switch, on the dashboard, in either look.
  Any internal staff may, analysts included (`setClientHidden` checks the role). It is the opposite default to Prompt gaps:
  `clientHidden: ['crawlers']` in `report_section_config['peec-ai:content-impact']` hides it, and no entry means shown. The frame
  decides once (`skipCrawlers`): a client's page and the PDF then have no section, placeholder or Analysis box, and the visits
  are not fetched. Staff still see it, marked "Hidden from client". The text of its Analysis box is kept for when it is shown again.
  It cannot catch what staff write elsewhere: check Insights and Recommendations for words about crawlers. The database is
  authoritative for `clientHidden`, as for `designFrom`: only the switch writes it, and every other config save keeps the stored value.
- **Two looks, one set of sections.** From the client's start month on (`aeoNewView`, decided once in the frame) every part is
  given `look="kit"`; before it, or with none, the tab is as it was, which `content-impact.golden.test.tsx` pins.
  `look.golden.test.tsx` holds the two to the same words, numbers and data. Placeholder heights are in `heights.ts`. The kit
  look's columns and heights go by the section's width (`@container`, `@2xl:`), not the window's: the sidebar takes about 230px.
- **The new view has seven commentary boxes** (`commentary/boxes.tsx`), all for the month of its fixed dates: Insights on top
  (`peec-ai:content-impact`), an Analysis box under each section (`peec-ai:content-impact:section:` then `kpis`, `content`,
  `discovery`, `momentum` or `crawlers`) and Recommendations last (`peec-ai:content-impact:recommendations`). Prompt gaps has
  none. This tab's own pin turns them on: `commentary` in `report_section_config['peec-ai:content-impact'].sharedParts`. An old
  view keeps the one shared Insights box. A box goes beside its `Section`, in a block of its own, never inside:
  inside, the section's crash would take the box with it and the health check would miss that section.
- **The page's `audience` decides who those boxes are for** (`viewer`, in the props all seven share). The portal and the PDF export
  are a client's page: approved text only and no buttons, even for an email that may edit or approve. So staff write and approve
  on the dashboard, not in the portal. The old view's one shared box goes by the session: an internal role and the email.
- An old view asks for the overview by the range's preset name (`last_30_days`), never its dates: it is cached under that name
  and shared with the Overview tab. The new view fixes the dates before its first wait and gives every request those, as the new
  Overview does; only the owned-citations change still goes by the range's name (`planOwnedCitations`).
- A title and description live once, in `heads.ts`; those of the two blocks a client may not see in `gaps-head.ts` and
  `crawlers-head.ts`, which no `'use client'` file may import, even through another, or they reach that client's browser
  (`gaps-head.test.ts`). A chart's own labels ("AI crawler visits (log scale)") are in its client component, so they are in the
  portal's JavaScript files even when the section is hidden. They are fixed wording, never a client's data.
- A headline number is worked out once, in `derive.ts`.
- **The staff health check (`?health=1`) is the one case where the frame waits.** The probe reads what was fetched the moment
  the component returns, so while `isCollecting()` is true (`lib/health/collector.ts`) the frame waits for every request, then
  runs every section, whose crash the probe must see. It finds the sections by the `Section` wrapper, so put each new one in
  its own, as a single server component, and add it to the list in `health.test.tsx`.

## Technical Audit's commentary boxes

`technical-audit/index.tsx` draws the same boxes as the new Overview (`commentary/boxes.tsx`), on every snapshot: this tab reads
no start month.

| Box | Where | View key |
|---|---|---|
| Insights | above the sections | `peec-ai:technical-audit` (the key it always had) |
| Analysis, one per section | under the section | `peec-ai:technical-audit:section:health`, `:change`, `:issues` |
| Recommendations | below the sections | `peec-ai:technical-audit:recommendations` |

- One pin turns all of them on: `commentary` in `report_section_config['peec-ai:technical-audit'].sharedParts`.
- An entry belongs to exactly one snapshot: its period starts and ends on the snapshot's date. Nothing carries over, so a
  snapshot with no text of its own has empty boxes.
- The staff checklist's Commentary item is done when Insights is approved and none of the five boxes has a draft left on that
  snapshot. Otherwise it says how many drafts are waiting. The item never holds up publishing.
- An old draft beside a newer approved entry still counts. A section box shows one entry and has no list, so staff see its
  waiting draft before the approved text; with several drafts, the next one shows once the first is dealt with. Insights and
  Recommendations open on the newest entry, and an older draft is in their date list. Clients and the PDF always get the
  approved text.
- **Approving an old draft replaces the newer approved text** for clients. Unless that is wanted, remove the draft: Edit, then
  "Remove analysis" on a section box, "Delete draft" on Insights and Recommendations. Any editor can.
- The page decides who is looking and tells every box (`viewer`): a client role, an email outside Avenue Z or the PDF export is
  a client. The Overview and Content Impact pass `viewer` too, from their page's audience.
- The checklist has its own read (`loadTechAuditView`, staff only), awaited because the checklist is built from it. The staff
  health check sees `cached()` reads and a page that throws, and this is neither, so the failure is recorded by hand:
  `?health=1` says `down` and names the read. The check runs the page but never draws its boxes, so the boxes' own reads don't
  happen there. The hourly sweep doesn't open this tab; only staff who add `?health=1` by hand see it.
- A failed read never takes the page down. The boxes it was for are not drawn, or the checklist says it could not read the
  commentary. Each logs one line with the client, the tab and the error's name.
