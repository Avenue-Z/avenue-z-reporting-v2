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

## Overview v2 layout (staging)

The redesigned AEO Overview is built as new parts (and new versions of existing parts) that reach
a client **only** through that client's `report_section_config['peec-ai']`:

- `extraParts`: new part ids the template doesn't have (`[{ "id": "...", "version": 1 }]`).
- `versions`: pin an existing part to a new version (`{ "<part>": 2 }`).
- `hidden`: part ids removed from the layout.
- `order`: the ids that go first, in this order. It is **not** a final ordering of just the ids
  listed: `resolveSection` (`lib/report-sections/resolve.ts`) places the listed ids first, then
  every other id in template order. So list **every id from the top of the page down to the last
  one that has to move**. `order: ["<new-part-id>"]` alone puts the new part above the synopsis.

Apply it to **staging Neon only** until the account lead approves. The production flip is slice 7
(spec section 4). Slice 1 added no parts: the compare/deltas
plumbing is live for every client but only honored on the v2 layout (v1 pages, cache keys and export bodies are unchanged, and the picker only writes `compareRange` when the user changes Compare to).

Staging override shape. `competitor-visibility` and `competitor-gaps` are the removals every v2
layout makes. Leave `domains-row` (the sources table) in place until slice 4 ships the URL table,
and hide it in that slice. Add the v1 part each later slice replaces as that slice lands, and list
its replacement in `extraParts`/`versions`/`order`. Omit `versions`/`extraParts`/`order` until a
slice adds a part.

Example: a slice adds `<new-part-id>` (v1) to sit right after the KPI cards, and moves
`kpi-cards` to v2. The new part is the last id that has to move, so `order` lists everything
above it too:

```json
{
  "peec-ai": {
    "hidden": ["competitor-visibility", "competitor-gaps"],
    "versions": { "kpi-cards": 2 },
    "extraParts": [{ "id": "<new-part-id>", "version": 1 }],
    "order": ["overview-synopsis", "kpi-cards", "<new-part-id>"]
  }
}
```

That resolves to `overview-synopsis@1 → kpi-cards@2 → <new-part-id>@1 → visibility-chart@1 →
llm-breakdown@1 → winners-losers@1 → brand-rankings@1 → domains-row@1 → footer@1`. With
`"order": ["<new-part-id>"]` it would resolve to `<new-part-id>@1 → overview-synopsis@1 → …`.

**Slice 2 (02 Visibility vs Competitors)** adds `visibility-chart@2` and `brand-rankings@2`, and moves the brand table
directly under the trend chart. **Read the client's current staging override first and add only these entries**: slices
4 and 6 edit the same JSON in parallel, so never paste over it. `brand-rankings` is the last id that moves, so `order` lists
every id down to it:

```json
{
  "peec-ai": {
    "hidden": ["competitor-visibility", "competitor-gaps"],
    "versions": { "visibility-chart": 2, "brand-rankings": 2 },
    "order": ["overview-synopsis", "kpi-cards", "visibility-chart", "brand-rankings"]
  }
}
```

That resolves to `overview-synopsis@1 → kpi-cards@1 → visibility-chart@2 → brand-rankings@2 → llm-breakdown@1 →
winners-losers@1 → domains-row@1 → footer@1`.

**Slice 3 (04 Topics & Prompts)** adds `topic-matrix@1` and `prompt-performance@1` (new ids, so `extraParts`) and replaces
`winners-losers`. Add only these entries to the current staging override: both ids in `extraParts`, `"winners-losers"` in
`hidden`, and the two new ids in `order` right after `llm-breakdown` (new ids not in `order` would land after the footer):

```json
{
  "peec-ai": {
    "hidden": ["competitor-visibility", "competitor-gaps", "winners-losers"],
    "versions": { "visibility-chart": 2, "brand-rankings": 2 },
    "extraParts": [{ "id": "topic-matrix", "version": 1 }, { "id": "prompt-performance", "version": 1 }],
    "order": ["overview-synopsis", "kpi-cards", "visibility-chart", "brand-rankings", "llm-breakdown", "topic-matrix", "prompt-performance"]
  }
}
```

That resolves to `… → brand-rankings@2 → llm-breakdown@1 → topic-matrix@1 → prompt-performance@1 → domains-row@1 → footer@1`.

**Slice 5 (03 Performance by AI Model)** adds `llm-breakdown@2` (one gauge per AI model). Add only `"llm-breakdown": 2`
to `versions` in the current staging override; `llm-breakdown` already sits between 02 and 04, so `order` is unchanged:

```json
{
  "peec-ai": {
    "hidden": ["competitor-visibility", "competitor-gaps", "winners-losers"],
    "versions": { "visibility-chart": 2, "brand-rankings": 2, "llm-breakdown": 2 },
    "extraParts": [{ "id": "topic-matrix", "version": 1 }, { "id": "prompt-performance", "version": 1 }],
    "order": ["overview-synopsis", "kpi-cards", "visibility-chart", "brand-rankings", "llm-breakdown", "topic-matrix", "prompt-performance"]
  }
}
```

**Two "Citation share" numbers on a Profound client (Avenue Z) until slice 6.** Until slice 6 replaces `kpi-cards@1`, a
Profound client on the v2 layout sees two different figures with similar names, and they are not expected to agree:

- the v1 **Citation Share** KPI tile (`kpi-cards@1`): the client's share of citation counts across **all** prompts,
  matching the client's `clients.domain` exactly;
- the brand table's **Citation share %** (`brand-rankings@2`): the share of citations from **Visibility** prompts that point
  at any of the brand's Profound asset domains (website and alternate domains, subdomains included).

Say so to anyone QAing the staging page.

**Slice 4 (05 · Cited Sources).** `cited-sources@1` replaces `domains-row`: add `domains-row` to
`hidden` and `cited-sources` to `extraParts`. An extra id that `order` doesn't list lands after
every template id, i.e. below the footer, so `order` lists every id down to `cited-sources`. With
slice 4 alone:

```json
{
  "peec-ai": {
    "hidden": ["competitor-visibility", "competitor-gaps", "domains-row"],
    "extraParts": [{ "id": "cited-sources", "version": 1 }],
    "order": ["overview-synopsis", "kpi-cards", "visibility-chart", "llm-breakdown",
              "winners-losers", "brand-rankings", "cited-sources"]
  }
}
```

That resolves to `overview-synopsis@1 → … → brand-rankings@1 → cited-sources@1 → footer@1`.
Merge it with the other slices' entries (their ids keep their own place in `order`). Slice 4 makes
no template change, so production stays on `domains-row@1` until the flip (slice 7).

Before applying a staging override, save the client's current `peec-ai` override. Revert by restoring that saved value (or remove only the v2 entries); do not delete the key, which would also drop any pre-existing override. Edit with the SQL editor on the staging branch
(see the Neon migrate and seed warnings: do not run `db:seed`, it overwrites `enabled_reports`).

### Section 01 · Snapshot KPIs

- Turn it on with `versions: { "kpi-cards": 2 }` in the client's `report_section_config['peec-ai']` (staging Neon only until the account lead approves).
- The KPI choice lives in the same override's `kpis`. Melena sets it with **Edit KPIs** on the staging dashboard; the staff-only action `setAeoKpis` (`app/actions/aeo-kpis.ts`) saves it. Never hand-edit it in SQL: `saveReportSectionConfig` rejects a `kpis` key and preserves the stored one. Absent `kpis` = the default five.
- Slice 7's flip script must leave `kpis` untouched (it clears only `versions`, `order`, `hidden` and `extraParts` entries).
- `leads` follow `clients.ga4_config.leadEvents` when at least one lead event has a `sourceEvents` entry (`hasLeadEvents`), else GA4 key events (the choice lives in `summarizeAiKpis`, `lib/ga4/ai-kpis.ts`).
- Profound: visibility, share of voice and rank come from the visibility report (Visibility-type prompts by construction). Sentiment comes from `/v2/reports/sentiment` (Sentiment-type prompts by construction) through `lib/profound/sentiment-kpi.ts`, which reads category and brand from the client row only. "Used as a source %" is unavailable on Profound (no per-answer retrieval metric).
- The GA4 KPI and Profound sentiment fetches run only when the layout includes `kpi-cards@2`.
