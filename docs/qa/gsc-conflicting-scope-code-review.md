# GSC contradictory scope rows (PR #631) — Code Review

Reviewed: **PR #631** (`fix(technical-audit): refuse GSC exports with contradictory scope rows`), branch
`fix/gsc-conflicting-scope-rows` into `dev`, head `bf975039`. It closes Thomas's non-blocking follow-up on #617
(inline at `gsc-export.ts:215`, carried on #620 at `docs/qa/gsc-parsers-code-review.md:257`). Review scope is exactly
the diff `71f1d690..bf975039` (`71f1d690` is the merge-base, the #617 merge on `dev`), one commit, no merges:

- `bf975039` fix(technical-audit): refuse GSC exports with contradictory scope rows
  (`lib/technical-audit/gsc-export.ts`, `gsc-export.test.ts`)

2 files, +31 / −4, no unrelated code.

This document is the review record (comprehension gate per `CLAUDE.md` §"Branch Flow & Promotion Pipeline",
Stage 1). **No code is changed here.**

---

## 1. How it works (comprehension summary)

**What Metadata decides.** Every Search Console export carries a `Metadata` sheet of `Property | Value` rows. The
parser reads two keys from it, and both decide *scope*, not numbers:

- **`Sitemap`** (Page indexing): the counts are only property-wide when it says `All known pages`. Missing or empty
  → refused UNSCOPED; a sitemap URL → refused FILTERED (`gsc-export.ts:221-223`).
- **`Device`** (Core Web Vitals): picks the mobile or desktop slot in `kindOf` (`gsc-export.ts:134-135`). Anything
  else → `cwv_unknown` → refused NO_DEVICE in `parseGscCwv` (`:246`) and not detected by `detectGscReport` (`:144`).

**The bug.** `metadata()` built a map with `out.set(key, value)` per row, so a repeated key kept the **last** value.
A Page indexing workbook with `Sitemap = https://…/sitemap.xml` then `Sitemap = All known pages` was accepted as
property-wide; the reverse order was refused. Same last-wins read for `Device`.

**The fix.** `metadata()` (`gsc-export.ts:113-123`) now returns `Map<string, string | null>`. When a key repeats with
a value that differs ignoring case, the key maps to `null` and stays `null` for any later row (`:120`). Callers are
unchanged and already treat a falsy value as "not stated":

| Metadata | Before | After |
|---|---|---|
| `Sitemap` = map URL, then `All known pages` | accepted (last wins) | refused UNSCOPED |
| `Sitemap` = `All known pages`, then map URL | refused FILTERED | refused UNSCOPED |
| `Sitemap` = `All known pages`, then `all known pages` | accepted | accepted |
| `Device` = Mobile, then Desktop (either order) | slot of the last row | refused NO_DEVICE / not detected |
| `Device` = Mobile, then Mobile | mobile | mobile |

A client-facing answer: *the page only uses a GSC indexing export when its Metadata says, unambiguously, that it
covers All known pages; if the file contradicts itself, it is refused and the uploader is told to export again.*

## 2. Verification method

- **Static:** each line anchor above confirmed on `bf975039`.
- **Executed:** the two new tests (`gsc-export.test.ts:137`, `:227`) run each contradiction in both row orders plus
  the identical repeat. Both failed on `71f1d690` (Sitemap: accepted in one order; Device: wrong slot named) and pass
  on `bf975039`. `lib/technical-audit/` 245 tests pass; `tsc --noEmit` and eslint on both files are clean.
- **Real fixtures:** the three committed Renaissance exports (`__fixtures__/gsc-*.xlsx`) have one `Sitemap` / one
  `Device` row each and still parse to the same totals (covered by the existing fixture tests in the same run).

## 3. Findings

| # | Sev | Status | Location | Finding |
|---|---|---|---|---|
| 1 | ○ | CONFIRMED | `gsc-export.ts:222` | Contradictory Sitemap rows reuse the UNSCOPED message ("doesn't say which pages it covers"), not a message naming the contradiction. |
| 2 | ○ | CONFIRMED | `gsc-export.ts:120` | An empty `Sitemap` value followed by `All known pages` counts as a contradiction and is refused. |

Sev legend: **●** correctness, **○** cleanup/convention. No ● findings.

## 4. Detail

**#1 — Message reuse.** The uploader's fix is the same either way (export again with All known pages), so a new
string would add a third near-identical refusal for no change in action. Suggested: keep as is.

**#2 — Empty then filled.** `''` and `All known pages` differ, so the key becomes `null`. A real export never writes
an empty Sitemap row next to a filled one; refusing an inconsistent file is the fail-closed direction. Suggested:
keep as is.

## 5. Follow-ups

None required. Both findings are recorded decisions, not fixes. Other Metadata keys are not read, so duplicate
values there have no effect (declined in the commit body).

**Verdict:** no blockers. #631 can merge to `dev` once this record is approved.
