# AEO Opportunity Model: branded PDF (design)

Date: 2026-12-16. Part of PR 803. Brief p.4 step 5: "A concise branded export or follow-up report is a useful next step."

## 1. What it does

A saved opportunity gets a **Download PDF** button. It downloads a short Avenue Z branded report staff can send after the call.

- **Saved versions only.** A saved version is a snapshot staff chose to keep, so the PDF can't change under them. Drafts and Results have
  no button.
- **Nothing is sent.** Staff download the file, read it and send it themselves. That is the human review before a prospect sees it.
- **No number is worked out again.** The PDF shows the strings stored in the version, through the same components as the saved page.

## 2. What's in it, in order

US Letter landscape, dark, with the size, margins and fonts the client report PDFs use (`lib/export/render-pdf.ts`, `EXPORT_PAGE_CSS`;
`app/export/export-theme.css`).

| Block | Source | Notes |
|---|---|---|
| Header | Avenue Z logo, brand, domain, country, forecast length, saved date in New York time | The project name is left out: it's an internal label |
| Sample tag | `presentation.version === 1` | "Sample data", so a sample can't pass for a real prospect |
| Old source notes | `StaleNotes`, as the saved page | Live versions only |
| Three headline figures | `report.summary` | Same names as the saved page |
| Projection and chart | `report.results[scenario]` | The scenario the version was saved on, its caveat and the evidence note |
| Scenario comparison | `report.results` | Low, Base and High with the caveat |
| Topics | `report.evidence.topics` | First 10 in stored order. With more, a line says "Showing the top 10 of N topics." |
| Suggested label | `source.suggestedCount > 0` | Above the topics, as the saved page |
| Assumptions and sources | `panelEntries` | "How it's calculated" printed open |

Left out: the demand mapping table (one row per demand group, up to 500). It stays in the tool.

**Older versions.** With no stored topics, the topics block is left out. With no panel data (a sample, or a version saved without its
rates), the PDF shows Saved assumptions and the methodology in place of the panel.

## 3. Flow

1. The button posts `{ versionId }` to `POST /api/export/aeo-opportunity-model/pdf`.
2. The route checks `opportunityAccess` (Avenue Z staff only), then the body, then reads the version (`getSavedVersion`).
3. It opens `/export/aeo-opportunity-model/<versionId>` in the server's browser with the requester's own session cookie and prints it with
   `renderPdf`, unchanged.
4. That page checks access again by itself (`requireStaff`, `opportunityAccess`). The proxy already covers `/export/*`.
5. The answer is the file, named `AEO Opportunity - <brand> - <saved date>.pdf`, never cached.

The client report export (`/api/export/pdf`, `/export/[clientSlug]/[section]`) is **not edited**. It's on every client's live path. The new
route repeats its session cookie pattern, base URL rule and 4 MB limit, and says so in a comment. `next.config.ts` gets one more entry so the
server's browser ships with the new function.

`/export/aeo-opportunity-model` is a fixed path, so it wins over `/export/[clientSlug]`. No client may use that slug.

## 4. When it fails

| Case | Answer | Staff see |
|---|---|---|
| Not signed in, a client, or no access | 403 | "Couldn't make the PDF. Try again." (they can't reach the button) |
| Bad id or body | 400 | same |
| No such version | 404 | "This version is no longer available." |
| The version can't be read | 500, `step=read` | "Couldn't make the PDF. Try again." |
| The page isn't ready in 40 s | 504 | "The PDF took too long. Try again." |
| Render fails, or no base URL in production | 500 with the step | "Couldn't make the PDF. Try again." |
| Over 4 MB | 413 | "Couldn't make the PDF. Try again." |
| Double click | The button is off while it works | "Preparing PDF…" |

One log line per request: the version id, the outcome, the failed step and the time. Never the brand, the URL or the cookie.

## 5. Tests, written first

- Route: each row of section 4, a client session refused before the database is read, only the session cookie forwarded, the exact URL opened,
  the file name (quotes, slashes and non-English letters in a brand), `no-store`, and a log line with no brand in it.
- Page: refuses without access, 404 for a bad or unknown id, renders the stored strings for a 12 month U.S. version, a 24 month one and a UK
  one, shows "Sample data" only for a sample, leaves out the project name, prints the methodology open, says "top 10 of N" only past 10, and
  works for an older version with no topics or panel.
- The saved page: the button's working, error and done states. Nothing else on the page changes.
- By hand: a real PDF from a local server on the dev database, read page by page for cut tables and empty boxes.

## 6. Not included

Emailing it, a share link, a light version, and a PDF from a draft.
