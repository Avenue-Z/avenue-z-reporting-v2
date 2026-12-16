# AEO Opportunity Model: branded PDF (design)

Date: 2026-12-16. Part of PR 803. Brief p.4 step 5: "A concise branded export or follow-up report is a useful next step."

**Replaced in part, 2026-12-16** by `2026-12-16-aeo-opportunity-call-feedback-design.md`, section 5: the PDF no longer has Assumptions and sources, or the Saved
assumptions and Methodology printed in its place, so "Entered by Avenue Z" and the panel's print marks are gone too. Each part below that this changes says so.

## 1. What it does

A saved opportunity gets a **Download PDF** button. It downloads a short Avenue Z branded report staff can send after the call.

- **Saved versions only.** A saved version is a snapshot staff chose to keep, so the PDF can't change under them. Drafts and Results have
  no button.
- **Nothing is sent.** Staff download the file, read it and send it themselves.
- **Someone reviews it first, and the version says who.** A live version has no PDF until its matches are checked and a staff member marks it
  reviewed (`2026-12-16-aeo-opportunity-review-follow-ups-design.md`, from PR 803's review). A sample holds no AI output and needs neither.
- **No number is worked out again.** The PDF shows the same figures as the saved page, through the same components. Both round some stored
  strings for display with the same helpers (`roundShown`, `tableFigure`).

## 2. What's in it, in order

US Letter landscape, dark, with the size, margins and fonts the client report PDFs use (`lib/export/render-pdf.ts`, `EXPORT_PAGE_CSS`;
`app/export/export-theme.css`).

| Block | Source | Notes |
|---|---|---|
| Header | Avenue Z logo, the fixed title "AEO Opportunity Report", brand, domain, country (`report.market`), forecast length, saved date in New York time | The project name and `report.label` (a live version's Peec pitch name) are left out: both are internal labels |
| Sample tag | `presentation.version === 1` | "Sample data", so a sample can't pass for a real prospect |
| Suggested label | `source.suggestedCount > 0` | A version like this has no PDF (section 4), so this is a safety net. Under the header, beside the Sample tag, whether or not there are topics: the suggested matches feed every figure |
| Old source notes | `StaleNotes`, as the saved page | Live versions only |
| Three headline figures | `report.summary` | Same names as the saved page |
| Projection and chart | `report.results[scenario]` | The scenario the version was saved on, its caveat and the evidence note. The chart is 150 px tall, not 224, so page 1 holds the header, the headline figures and this |
| Scenario comparison | `report.results` | Low, Base and High with the caveat |
| Topics | `report.evidence.topics` | First 10 in stored order. With more, a line says "Showing the top 10 of N topics." Left out when the only topic is Uncategorized |
| Assumptions and sources (replaced: left out of the PDF) | `panelEntries` | "How it's calculated" printed open. The group the saved page titles "You entered" reads "Entered by Avenue Z" here, in the title and in each line's source, because the reader is the prospect. The stored entries, the saved page and the gate don't change |

Left out: the demand mapping table (one row per demand group, up to 500). It stays in the tool.

**Older versions.** With no stored topics, the topics block is left out. (Replaced: nothing stands in for the panel now.) With no panel data (a sample, or a version saved without its
rates), the PDF shows Saved assumptions and the methodology in place of the panel.

**Page breaks.** (Replaced for the panel, Saved assumptions and the methodology, which are no longer printed.) The print rules in `export-theme.css` only act on marked elements. `data-export-block` (never split) goes on the header,
the headline figures, the projection, the comparison, Saved assumptions and the methodology. `data-export-table` and `data-export-row` (split
only between rows) go on the topics and panel tables, and the topics header row repeats. `data-export-keep-with-next` goes on each title over
a table and on the topics note. `TopicsTable` and `SourcesPanel` are shared with Results and the saved page, so their marks, the open
methodology and "Entered by Avenue Z" come through one optional `print` prop that is off by default. Neither page's HTML changes.
Added 2026-12-16: the topics table now ends the PDF, so in the PDF only its caveat sits above the table (with the topics note's mark) and its
last three rows stay together (`data-export-table-more`). Otherwise the last page could hold one line or one row.

## 3. Flow

1. The button posts `{ versionId }` to `POST /api/export/aeo-opportunity-model/pdf`.
2. The route checks `opportunityAccess` (Avenue Z staff only), then the body, then reads the version (`getSavedVersion`) and asks `pdfBlock`
   whether it may be a PDF.
3. It opens `/export/aeo-opportunity-model/<versionId>` in the server's browser with the requester's own session cookie and prints it with
   `renderPdf`, unchanged.
4. That page checks access again by itself (`requireStaff`, `opportunityAccess`), in its own body and never inside a
   Suspense. The proxy already covers `/export/*`. It answers in ways
   the renderer can tell apart, so an error page is never printed as a PDF: no access redirects to `/unauthorized` (the renderer stops at
   `auth`), a bad or unknown id, or a version `pdfBlock` stops, is `notFound()` (404), and a failed read throws (500). It wraps the report in the same shell as the client
   export page: `.export-theme` at `CONTENT_WIDTH`, `EXPORT_PAGE_CSS` inline, the same fallback fonts link, `ExportModeProvider` (a still
   chart) and `ExportReadyReporter` (without it nothing is ever printed).
5. The answer is the file, named `AEO Opportunity - <brand> - <YYYY-MM-DD>.pdf`, never cached. A sample is named
   `AEO Opportunity - Sample - <brand> - <YYYY-MM-DD>.pdf`. Characters a filesystem rejects are removed. The date is the day it was
   saved in New York (`localDay`).

The client report export (`/api/export/pdf`, `/export/[clientSlug]/[section]`) is **not edited**. It's on every client's live path. The new
route repeats its session cookie pattern, base URL rule, 4 MB limit, runtime and 60 s ceiling, and says so in a comment. `next.config.ts` gets
one more entry so the server's browser ships with the new function.

`/export/aeo-opportunity-model` is a fixed path, so it wins over `/export/[clientSlug]`. No client may use that slug.

## 4. When it fails

| Case | Answer | Staff see |
|---|---|---|
| Not signed in, a client, or no access | 403 | "You don't have access to this PDF." (a session that ended with the page open) |
| Bad id or body | 400 | "Couldn't make the PDF. Try again." |
| No such version | 404 | "This version is no longer available." |
| Suggested matches nobody checked, or a version that doesn't say | 409 `not-checked`, nothing rendered | "Check the matches before making a PDF." |
| Nobody marked it reviewed | 409 `not-reviewed`, nothing rendered | "Someone needs to mark this version reviewed first." |
| The version can't be read | 500, `step=read` | "Couldn't make the PDF. Try again." |
| The page isn't ready in 40 s | 504 | "The PDF took too long. Try again." |
| Render fails, or no base URL in production | 500 with the step | "Couldn't make the PDF. Try again." |
| Over 4 MB | 413 | "This report is too large to export as a PDF." |
| The connection drops, or no answer in 70 s | none | "Couldn't make the PDF. Try again." |
| Double click | The button is off while it works | "Preparing PDF…" |

One log line per request: the version id, the outcome, the failed step and the time. Never the brand, the URL or the cookie.

## 5. Tests, written first

- Route: each row of section 4, a client session refused before the database is read, only the session cookie forwarded, the exact URL opened,
  the file name (quotes, slashes and non-English letters in a brand), `no-store`, and a log line with no brand in it.
- Page (replaced for the panel, its stand-in and the open methodology: the PDF has none of them): refuses without access, 404 for a bad or unknown id, renders the stored strings for a 12 month U.S. version, a 24 month one and a UK
  one, shows "Sample data" only for a sample, leaves out the project name and the pitch name, prints the methodology open, says "top 10 of N" only past 10, leaves the
  topics out when Uncategorized is the only one and keeps a mix that has one, and
  works for an older version with no topics or panel (Saved assumptions and the methodology in their place). The suggested label shows with and
  without topics, and never on a sample. The panel says "Entered by Avenue Z" and never "You entered". The page break marks of section 2 and
  each part of the shell in section 3 are there. Old source notes, the scenario's caveat and evidence note, the New York saved date. A failed
  read throws and no access redirects.
- The saved page: the button's working, error and done states. Nothing else on the page changes: its HTML, button aside, is compared once, byte
  for byte, with the HTML recorded before the change (kept out of CI, where it would fail on every later copy edit).
- `next.config.ts` ships the server's browser with the new route.
- By hand: a real PDF from a local server on the dev database, read page by page for cut tables and empty boxes.

## 6. Not included

Emailing it, a share link, a light version, and a PDF from a draft.
