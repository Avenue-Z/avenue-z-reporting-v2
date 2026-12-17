# Report Commentary — Engineering Overview

> How commentary actually works today. Read this before touching
> `lib/commentary/**`, `app/actions/commentary.ts`,
> `components/report-sections/commentary/**`, or
> `components/report-sections/shared/**`.
> Type definitions are the source of truth ([types.ts](./types.ts),
> [views.ts](./views.ts)); this doc explains how the pieces fit and *why*.
>
> The three dated specs under `docs/superpowers/specs/` are the **history** of how
> this was designed, not a description of what shipped. Where they differ, trust
> this doc and the code. See [History](#history).

---

## What it is

A human-written, client-ready summary rendered at the top of a report view. Avenue Z
service leads write it; an approver allowlist publishes it; clients see only what was
approved. It carries its **own reporting period**, decoupled from the dashboard's date
picker — commentary about June stays about June when someone changes the picker to July.

Body text is authored in Tiptap, stored as **sanitized HTML** (`sanitize.ts` — the
XSS boundary), and passes through a `draft → approved` flow before a client can see it.

Every view in scope, with its label and service owner, is in `COMMENTARY_VIEWS`
([views.ts](./views.ts)): AEO Overview, AEO PR Influence, AEO Content Impact, AEO Technical Audit, Paid
Search, Meta, LinkedIn, Organic Social, and one per Organic Social platform subpage
(Instagram / Facebook / X / LinkedIn / TikTok), generated from the canonical `CHANNELS` list so a
new Dash channel gets its view for free. A client only reaches the TikTok view if its channel
allowlist names TikTok.

The Social Listening tab adds one view per analysis box (26, `organic-social:social-listening:<box id>`, the fixed list
in `lib/organic-social/social-listening/boxes.ts`). The tab reads all of them in one query
(`getCommentaryForViewPrefix`) and hands each box its rows through `monthlyCommentary`'s `entries`.

The AEO tabs add one view per section box (`<tab>:section:<id>`) and one Recommendations box per tab
(`<tab>:recommendations`); the fixed list is in [aeo-sections.ts](./aeo-sections.ts). See
[The AEO boxes](#the-aeo-boxes).

---

## Render path — read this first

**Commentary is opt-in per client, per view. No opt-in, no block, no error.** This is
the single most surprising thing about the feature and the first place to look when
someone reports "commentary isn't showing up."

```
clients.report_section_config[viewKey].sharedParts   ← the opt-in pin lives here
  = [{ id: 'commentary', version: 1 }]
        │
        ▼
<SharedPartsHeader viewKey="meta-ads" clientSlug={slug} />   ← in each section's RSC
        │   shared-parts-header.tsx
        ▼
resolveSharedParts(pins, SHARED_PARTS)     ← pure; unknown pins silently dropped
        │   parts/resolve.ts
        ▼
lookup(SHARED_PARTS, 'commentary', 1) → commentaryPart.render(ctx)
        │   parts/registry.tsx
        ▼
<CommentarySection clientSlug viewKey />   ← wrapped in ReportErrorBoundary + Suspense
        │   components/report-sections/commentary/index.tsx
        ▼
<CommentaryPanel …props />                 ← client component
```

A client with no `sharedParts` pin renders nothing at all — `resolveSharedParts`
returns `[]` and `SharedPartsHeader` returns `null`. That is intended: commentary was
rolled out to Renaissance only (`scripts/enable-commentary-renaissance.ts`), and the
pin is how you enable it for anyone else.

To enable commentary for a client, add the pin to each view's entry in that client's
`report_section_config`. Use the rollout script as the reference for the shape.

**Organic Social is the one exception to per-view opt-in.** Its six views (Overview +
five platform subpages) opt in *once* under the base `organic-social` config key; the
per-channel keys (`organic-social:instagram`, …) carry commentary content but are **not**
read for opt-in. This differs from PEEC AI, where each subsection (`peec-ai`,
`peec-ai:pr-influence`, `peec-ai:content-impact`) has its own opt-in entry. Consequence:
adding an `organic-social:instagram` pin to a client's `reportSectionConfig` is a silent
no-op — the subpage still gates on `configKey="organic-social"` (see the header contract
just below). The upside is no per-client re-seeding when a channel is added.

Every section calls `SharedPartsHeader` as the first child of its returned JSX
(`meta-ads/index.tsx`, `linkedin-ads/index.tsx`, `paid-search/index.tsx`,
`organic-social/index.tsx`, `peec-ai/index.tsx`, `peec-ai/pr-influence.tsx`,
`peec-ai/content-impact.tsx`). The peec-ai Overview call is guarded on
`{clientSlug && …}` because that component's `clientSlug` prop is optional, and the new view of the AEO Overview
and of Content Impact draws its own boxes instead ([The AEO boxes](#the-aeo-boxes)).

`SharedPartsHeader` separates two identities: `viewKey` is the content identity the
commentary is keyed by, and `configKey` (defaults to `viewKey`) is where the per-client
opt-in pin is read from — `reportSectionConfig[configKey].sharedParts`. They match for
every section except Organic Social, whose one call site computes a per-channel `viewKey`
for the platform subpages while pinning `configKey="organic-social"`. That is why one call
site covers the Organic Social Overview and its platform subpages: they share one opt-in but keep
separate commentary streams.

### The AEO boxes

From a client's start month on, the AEO Overview and Content Impact do not call `SharedPartsHeader`. They draw the boxes in
`components/report-sections/peec-ai/commentary/boxes.tsx`: Insights on top, an Analysis box under each section, and
Recommendations at the bottom. Earlier pages, and clients with no start month, keep the render path above.

| Tab | Insights | Analysis | Recommendations |
|---|---|---|---|
| Overview | `peec-ai` | `peec-ai:section:<id>` | `peec-ai:recommendations` |
| Content Impact | `peec-ai:content-impact` | `peec-ai:content-impact:section:<id>` | `peec-ai:content-impact:recommendations` |

- **One pin per tab.** A tab's own `commentary` pin turns all of its boxes on, and no other tab's:
  `reportSectionConfig['peec-ai'].sharedParts` for the Overview, `reportSectionConfig['peec-ai:content-impact'].sharedParts`
  for Content Impact. A pin under a box's own key does nothing.
- **The month rule** ([aeo-month.ts](./aeo-month.ts)). A page's month is the month of its last day; an entry's month is the
  month its period **ends** in. A box shows the page month's own entry, else the newest earlier approved one, labelled with
  its month. Never a later one, never an earlier draft. Editing carried text starts a new draft for the page's month; the
  earlier entry keeps its text.
- **Box ids never change.** They are part of the stored `view_key`: renaming one orphans its rows.
- **Who a box is for.** A page passes `viewer="client"` and its boxes hold what a client gets, whoever is signed in. The Overview
  and Content Impact pass it from their `audience` (client in the portal and the PDF export), Technical Audit from the session's
  role and email and whether it is an export. So staff write and approve on the dashboard, not in the portal. On a staff page
  the session decides, by the one rule under [Permissions](#permissions).
- **Reads.** All of a tab's section boxes share one query (`getCommentaryForViewPrefix`).
- **Technical Audit** draws the same boxes on every snapshot, with no start month and no month rule: a box shows its own
  snapshot's text or nothing (`components/report-sections/peec-ai/MAINTAINING.md`).

> **Orphaned code:** `resolveCommentaryView(slug, subsection)` in [views.ts](./views.ts)
> is left over from the original page-level design, where the four route files mapped a
> route to a view key. Nothing in `app/` or `components/` calls it — only its own test
> does. The rest of `views.ts` is live (`CommentaryViewKey`, `COMMENTARY_VIEWS`, and
> `isCommentaryViewKey`, which `app/actions/commentary.ts` uses to validate a viewKey at
> runtime). Left in place deliberately; delete it only as its own change.

---

## Data model

One row per entry, `report_commentary` ([lib/db/schema.ts](../db/schema.ts)).
Many rows per `(client, viewKey)` form the version stream.

| Column | Note |
|---|---|
| `view_key` | Canonical key from [views.ts](./views.ts) — **not** a route slug |
| `body_html` | Sanitized on write |
| `period_start` / `period_end` | The commentary's own range, independent of the date picker |
| `status` | `draft` \| `approved` — no `deleted` status; see below |
| `deleted_at` / `deleted_by` | Soft delete (migration 0018) |
| `approved_by` / `approved_at` | Set on approve, nulled on revoke |

**Nothing is ever destroyed.** Three separate mechanisms rest on this:

- **Editing an approved entry forks a new draft row** rather than overwriting
  (`planCommentaryWrite`, [mutations.ts](./mutations.ts)). The client keeps reading the
  approved version while the edit is pending. Every version ever approved is still in
  the table.
- **Superseded rows are hidden at read time, not demoted or deleted.** Re-approving a
  period leaves the previous approved row untouched; `visibleEntries` simply shows the
  most recently approved one per period. This is what lets **revoke fall back** to the
  previously approved version with no row mutation.
- **Delete is soft.** `deleted_at` is set; the row stays for the approver history log
  and is recallable at the DB level.

**The `deleted ⇒ draft` CHECK constraint.** `report_commentary_no_deleted_approved`
(migration 0018) enforces `deleted_at IS NULL OR status = 'draft'` in the database,
mirroring the application rule that only drafts are deletable (`canDeleteDraft`). An
approved+deleted row is a state the history log has no way to describe, so the DB
forbids it. **This constraint is coupled to a race guard in the approve path** — see
[Write path](#write-path).

---

## Permissions

Two capabilities, derived per-request from the session by one rule, `commentaryCapabilities(session?.user)`
([permissions.ts](./permissions.ts)). It needs the role **and** the email:

| Capability | Who | What it allows |
|---|---|---|
| `canEdit` | An internal role (`INTERNAL_ADMIN`, `INTERNAL_ANALYST`) with an `@avenuez.com` address | write, edit, delete drafts, see drafts |
| `canApprove` | The same, and on the `COMMENTARY_APPROVERS` allowlist | approve, revoke, see the history log |

**A client role is a client, whatever its email.** Avenue Z is also a client in the app, so an `@avenuez.com` address can hold
`CLIENT_ADMIN` or `CLIENT_VIEWER`: it gets approved text only, and every action refuses it. `canEditCommentary` and
`canApproveCommentary` are only the email half of the rule, so never decide with them alone. The shared box, the AEO boxes and the
four actions use `commentaryCapabilities`. Organic Social checks the role itself before calling them (`monthly.tsx`,
`social-listening/section.tsx`, `slCapabilities`, `noteCapabilities`), with the same result.

`COMMENTARY_APPROVERS` is a comma-separated env var (see `.env.example`). An approver
must also be `@avenuez.com` — the allowlist narrows staff, it doesn't bypass the domain
check.

Among internal roles the role makes no difference: an `INTERNAL_ANALYST` can edit commentary as an `INTERNAL_ADMIN` can,
and an approver is a specific named person.
Some pages narrow this on the server: on a client's page the AEO boxes give neither capability, even to staff
([The AEO boxes](#the-aeo-boxes)).

Any editor may delete any draft — a deliberate product decision (2026-07-14). Deleting
is not a greater power than editing, since an editor can already gut a draft by editing it.

---

## The client-safety boundary

**The governing rule: props cross the RSC→client boundary regardless of what renders.**
A JSX gate like `{canEdit && <Attribution />}` does *not* stop the data reaching the
browser — every field on every entry serializes into the bundle. So everything a client
must not receive is stripped **server-side, in the RSC**, before it becomes a prop.

All of this lives in `components/report-sections/commentary/index.tsx` and, for the AEO boxes, in `boxFor`
(`components/report-sections/peec-ai/commentary/boxes.tsx`), with the same rules. Three
separate redactions, each protecting a different data class:

| What | Mechanism | Protects against |
|---|---|---|
| Deleted rows | `visibleEntries` filters `!deletedAt` first, for every viewer | A deleted draft reaching a client |
| Staff attribution | `toClientSafeEntry` blanks `updatedBy`/`updatedAt`/`approvedBy`/`approvedAt`/`deletedAt`/`deletedBy` for non-editors | Internal emails + timestamps leaking |
| The history log | `historyEntries` returns `[]` unless `canApprove` | Superseded/deleted **body text** leaking |

The history gate is the load-bearing one: those entries carry body text that a client —
*and a non-approver editor* — must never receive. It is enforced in the RSC, not the
panel. **Do not move it into `CommentaryPanel`.**

Two ordering constraints that are easy to break:

- `toClientSafeEntry` blanks `updatedAt` to `''`. It must only run **after** any sort
  that reads `updatedAt` — `pickDefaultEntry` runs on the un-redacted list. A redacted
  entry feeding an `updatedAt` sort would silently mis-order.
- `tagVersion` checks `deleted` **before** the live-winner test. Unreachable today (the
  CHECK forbids approved+deleted), but it keeps the function correct regardless of how a
  caller builds `liveIds`.

The Approved/Draft badge is likewise hidden from clients — `commentary-panel.tsx` gates
it behind `canEdit`. That one is cosmetic; the three above are not.

---

## Read path

`getCommentaryForView(clientId, viewKey)` ([lib/db/queries.ts](../db/queries.ts)) reads one view;
`getCommentaryForViewPrefix` reads every box of a tab at once. `React.cache`-wrapped for per-render dedup; freshness after writes comes from
`updateTag('db')`, which every action calls (it expires the tag at once, so the refresh after a save reads
the write; `revalidateTag('db', 'max')` would serve that refresh the stale entry from next 16.2 on).

Selection is pure and lives in [select.ts](./select.ts):

- `visibleEntries(entries, caps)` — drops deleted rows, dedupes to the most recently
  approved entry per period, then adds drafts for editors. **This is the only thing
  standing between a deleted draft and a client's screen**; every read path funnels
  through it.
- `pickDefaultEntry(entries)` — most recent period, tie-broken on `updatedAt`.
- `historyEntries(entries, caps)` — the full version stack grouped by period, tagged
  `live` / `superseded` / `deleted` / `draft`. Approvers only. Derived from the same
  `all` array, so it costs no extra query.

A client with nothing approved sees nothing (`index.tsx` returns `null`). Staff (internal role and email) always
get the panel, so they can write the first entry. The AEO boxes of a page that passes
`viewer="client"` are the exception: there staff get what a client gets
([The AEO boxes](#the-aeo-boxes)).

---

## Write path

Four server actions in `app/actions/commentary.ts`, all returning
`{ ok: true } | { ok: false; error: string }`. Each checks `commentaryCapabilities` first and answers `'forbidden'` before any
read or write: any signed-in browser can call an action, so a hidden button protects nothing. All four are `(clientSlug, …)`-scoped:
a row must belong to the client named in the request (`authorizeRowForClient`), or the
action refuses. Missing and foreign rows return the **same** `'not found'`, so a caller
cannot probe which ids exist by diffing responses.

| Action | Who | Notes |
|---|---|---|
| `saveCommentary` | editor | Sanitize → validate → fork-or-update. Always lands as draft |
| `approveCommentary` | approver | Publishes to clients |
| `revokeCommentary` | approver | Back to draft; falls back to the previously approved version |
| `deleteCommentaryDraft` | editor | Soft delete; drafts only. `deleted_by` is the **authenticated** actor, never a parameter |

### Why the writes re-check `deleted_at IS NULL`

The guards **read, then write**. A delete landing in that window would slip through, so
the three sensitive writes re-assert `isNull(deletedAt)` in their `WHERE` clause and
check `.returning()` for a hit.

This is not defensive boilerplate — it is **coupled to the CHECK constraint**:

> Approving a row deleted in that window violates
> `report_commentary_no_deleted_approved`, and the driver **throws out of the action**
> rather than returning a `Result`. Matching on the deleted state at write time closes
> the window: the UPDATE simply matches nothing.
>
> **If you change the constraint, re-check the guard, and vice versa.**

And because an `UPDATE` matching zero rows *succeeds*, `.returning()` is what turns a
lost race into an explicit `'not found'` instead of `{ ok: true }` for a write that did
nothing — which the UI would report as success.

`revokeCommentary` is deliberately exempt from the `isNull` guard: it only ever writes
`status='draft'`, which no deleted row can violate, so racing a delete there is a
harmless no-op. Its `.returning()` check exists only for uniform `'not found'` semantics.

---

## Testing

Covered: the pure logic — `select.test.ts`, `mutations.test.ts`, `permissions.test.ts`,
`sanitize.test.ts`, `views.test.ts` — plus the RSC boundary
(`components/report-sections/commentary/index.test.tsx`, which inspects the **props
payload** rather than the DOM, since the DOM can't show you what crossed the boundary)
and panel rendering across client/editor/approver (`commentary-panel.test.tsx`).

Who may call each action is in `app/actions/commentary.access.test.ts`, and the fork of an approved entry in
`commentary.fork.test.ts`.

**Known gap:** the server actions' client-scoping and race guards are unexercised. Tracked in
[`ENGINEERS.md`](../../ENGINEERS.md) under Open Issues / Tech Debt.

---

## History

Three dated specs designed this feature in sequence. They are point-in-time records;
where they differ from this doc, **this doc and the code win**.

| Spec | What it designed | Still accurate? |
|---|---|---|
| `2026-07-06-report-commentary-design.md` | The feature: schema, sanitizer, permissions, draft→approved flow, editor | Mostly — but its **render path is obsolete** (page-level, via `resolveCommentaryView`), and its "no delete UI" non-goal was reversed |
| `2026-07-07-shared-report-parts-commentary-design.md` | Shared parts; commentary as the first one. The render path above | Yes, with two deltas: `resolveSharedParts` takes the registry as a parameter, and `mergePreservingSharedParts` was added later to stop a body-only save dropping a client's pin |
| `2026-07-14-commentary-history-and-soft-delete-design.md` | Approver history log + draft soft-delete | Yes. The code is *stricter* than the doc — server-side attribution stripping and the race guards came after it |
