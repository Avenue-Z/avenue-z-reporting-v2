# Savannah's staging feedback, 2026-12-01: scorecard

Savannah (Organic Social) clicked through Social Listening on staging (staging.reporting.avenuez.com) on 2026-12-01 and
sent her feedback on Slack. She uploaded the November brand and industry exports to staging as a test before
sending it, so her screenshots show November. This doc maps every item to the code that produces it and says what
kind of change it is. **No code changes in this doc.** Each fix gets its own branch off `dev` and its own PR once I
approve the list.

This repo is public, so this doc carries no client numbers. The values, probe output and screenshots sit in my private
work folder.

## Baseline

Every `file:line` below was read at **staging `8f0885bf`** (tree `f726cbb6`). `dev` (`c777569d`) has the same code for
every file cited here (`git diff origin/dev origin/staging` is empty). `main` and production are not touched.

## Legend

- **BUG:** the code does something wrong.
- **DESIGN:** works as built; she wants it different.
- **DATA:** an entry, a setting or an upload. No code.
- **AS-DESIGNED:** already intended. Explain it.
- **Renaissance:** whether the change reaches Renaissance's page. Social Listening is on for A Place For Mom only, so
  only item 6a can, and only if the chart axes are included.

## Scorecard

| # | Her ask (short) | Area | Type | Code | Proposed fix | Renaissance |
|---|---|---|---|---|---|---|
| 1 | "check if this is pulling in themes correctly" (Trends in keyword themes) | SL brand, Themes | AS-DESIGNED, optional DESIGN | `lib/organic-social/social-listening/trends.ts:2-3,13,17-26`; `components/report-sections/organic-social/social-listening/trends.tsx:14,31,78,86`; `social-listening/brand.tsx:242-245` | Nothing is pulled: the export has no trends, staff type them. A: she types November. B: accept a pasted Talkwalker widget. C: clearer card line | No |
| 2 | "remove the positive, neutral, and negative breakdown from industry. this data tab isnt needed" | SL industry, Data | DESIGN | `social-listening/industry.tsx:22-33`; `lib/organic-social/social-listening/view-model.ts:147-152` | Stop drawing the industry Data section (or only its three share tiles). Sample line moves; `i-kpis` box id kept | No |
| 3 | "adjust this to where it color codes based on sentiment" (industry cloud) | SL industry, Themes | DATA (code already built) | `industry.tsx:64-74`; `view-model.ts:171-173,190-191`; `lib/organic-social/social-listening/colors.ts:31-40` | Set the industry Themes widget to sentiment colours in Talkwalker, re-export November industry, re-upload | No |
| 4 | "remove the gray text" in Keyword themes | SL brand + industry, Themes | DESIGN | `industry.tsx:66,71-72`; `brand.tsx:237`; `components/report-sections/organic-social/design/frames.tsx:27-37` | Drop the "Size = share of results" line and the "Colour is decoration" note from the Keyword themes card | No |
| 5 | "keyword appendix, side by side in proportionate boxes", keywords in one, source inclusions in the other | SL brand + industry, Keyword appendix | DESIGN | `social-listening/analysis.tsx:34-37,53-57,110-133`; `brand.tsx:106-109,263`; `industry.tsx:80`; `lib/organic-social/social-listening/analysis-text.ts:11-19`; `design/kit.module.css:180-184` | Split the appendix text at each heading into two equal boxes side by side. Display only; the stored text does not change | No |
| 6a | A reach over one billion shown in millions: "not correct. make sure this is done right" (Potential reach) | SL tiles, authors table | BUG | `brand.tsx:51,63`; `industry.tsx:26`; `social-listening/authors.tsx:18,49,86-87`; `design/charts.tsx:26,158,426,454`; `lib/organic-social/social-listening/format.ts:10` | One shared formatter with K, M and B, used by the tiles and the authors table | Only if `charts.tsx` is included |
| 6b | Our change vs Talkwalker's change on the same tile | SL brand tiles | AS-DESIGNED | `lib/organic-social/social-listening/compare.ts:2-3,11-23,50-53`; `view-model.ts:135,145`; `brand.tsx:57` | Keep the rule (vs what the October report showed) and explain the difference | No |

## Open questions

| # | Item | Question | Who answers | My lean | Answer |
|---|---|---|---|---|---|
| Q1 | 1 | Type November's trends by hand (A), or also build a paste-from-Talkwalker path (B) and the clearer card line (C)? | Me | A now, C with it; B only after a 10 minute trial with a real clipboard | Open |
| Q2 | 2 | Remove the whole industry Data section (Results too), or only the Positive, Neutral and Negative tiles? | Savannah | Whole section: the shares are already on Share of sentiment, the total on Results over time | **Only the three sentiment tiles** (Savannah, Slack, 2026-12-01). Results, the sample line and the analysis box stay |
| Q3 | 3 | Can Talkwalker colour the industry Themes widget by sentiment? (The brand widget does.) | Savannah | Ask her to switch it and re-export November industry | **Pending.** She set the widget and re-uploaded; the cloud did not switch. Both November industry uploads on staging are the same file with one-off colours. Reading her November file next |
| Q4 | 4 | The gray lines on the brand Keyword themes card too, or industry only? | Savannah | Both, so the two clouds match | **Industry only** (Savannah). The brand card keeps its line |
| Q5 | 6a | Billions as "1.0B" or as Talkwalker's "1B"? | Savannah | "1.0B", to match the one decimal on K and M | **"1B"** (Savannah). Billions drop a trailing ".0"; K and M unchanged |
| Q6 | 6a | Include the chart axis labels in `design/charts.tsx`? It is the design kit every Organic Social client uses, Renaissance included. Output only changes at 1 billion and up | Me | Leave it out of this round | Open |
| Q7 | 6b | Keep comparing with what last month's report showed, or change the basis? | Me and Jasmine | Keep | Open |

Also from Savannah: she asked whether she can type each theme's % change too, since themes won't match month to month. Yes,
already: each line is a theme and its change (`senior care -13.6%`), kept as typed (`lib/organic-social/social-listening/trends.ts:13`).
Why the trends can't be pulled: the export's Themes sheets hold only `Group, Item, Hit percentage, Item Color` (checked on
the October brand and industry exports), with no emerging, decreasing, new or change columns.

## Item detail

### 1. Trends in keyword themes: "check if this is pulling in themes correctly"

Her screenshots: our staff editor for Trends in keyword themes, open and empty, card line "vs October, from
Talkwalker" (so November), next to Talkwalker's Themes widget for November with its emerging, decreasing and new
themes.

**How it works.**
- Nothing is pulled. `trends.ts:2-3`: Talkwalker's export does not hold the trends, so staff type them per month. The
  spec says the same (`docs/superpowers/specs/2026-11-19-social-listening-tab-design.md:205`), and the export coverage
  check found them on the dashboard only (`docs/social-listening/export-coverage.md`).
- One theme per line, with an optional change at the end: a sign, a number, an optional K or M, then `%`
  (`trends.ts:13`). Her widget's values fit that pattern as written.
- A Decreasing change typed without a sign is shown with a minus, an Emerging one with a plus (`trends.tsx:14,31`). New
  themes show as chips with no change (`trends.tsx:38`), which matches her widget.
- Why she asked: the card line says "from Talkwalker" (`brand.tsx:243`), which reads like a feed. The line that says
  to type them, "Not entered yet. Type the trends from the Talkwalker dashboard." (`trends.tsx:86`), is hidden while the
  editor is open.
- November can be saved now (`lib/organic-social/social-listening/upload-month.ts:22` only refuses a month in
  progress). It saves a draft; clients see approved lists only (`view-model.ts:242`, `trends.ts:54-58`).

**Risk, unverified.** If the widget is copied rather than typed, the clipboard may put each change on its own line,
which `trends.ts:15-16` turns into a theme with no change. I have not tried a real copy from Talkwalker.

**Fix options.** A: she types November, an approver approves (DATA). B: accept a change line that follows its theme
and drop arrow characters, after a short trial with a real clipboard. C: card line "vs October, typed from the
Talkwalker dashboard". Pulling the trends automatically would need Talkwalker's API and is out of scope.

### 2. Industry Data section: "remove the positive, neutral, and negative breakdown from industry. this data tab isnt needed. confirm."

Her screenshot: the industry Data section with the Results tile, the three sentiment share tiles with their points
changes, the line "The industry topic is a 10% sample of the conversation, by design." and "+ Add analysis".

**How it works.** `industry.tsx:22-33` draws the section: the four tiles, the sample line (`view.sampleLine`, from the
client's `industrySample` setting, `view-model.ts:234`) and the `i-kpis` analysis box. The tiles are built at
`view-model.ts:147-152`. The same three shares and their changes are already on the Share of sentiment card
(`industry.tsx:46-49`), and the results total is on the Results over time card line (`industry.tsx:36`).

**Fix.** Stop drawing the section. Move the sample line onto the Sentiment heading (Results over time has no heading to carry it, `design/frames.tsx:15`). Keep `i-kpis` in the box id list, as
was done for `i-ytd` (`industry.tsx:43-45`), so any text written there keeps its key. The view model's tiles stay;
only the page stops drawing them. Remove the `industry:results` tooltip only if Results goes
(`lib/organic-social/social-listening/tooltips.ts:33`). Q2 decides whether Results goes too.

**Tests first.** The industry page draws no Data section (or no share tiles), the sample line still shows, brand's Data
section is unchanged.

### 3. Industry Keyword themes colours: "adjust this to where it color codes based on sentiment"

**How it works.** Already built for exactly this in the November 24 round (plan
`docs/superpowers/plans/2026-11-24-social-listening-feedback.md:52,258`, Unit H). The industry cloud reads sentiment
only when every theme colour in the export is one of Talkwalker's five sentiment colours (`view-model.ts:171-173`,
`colors.ts:35-37`). Then `industry.tsx:64-69` draws it the way brand's cloud is drawn, with the Mostly positive,
neutral and negative key.

**Why it hasn't switched.** A read-only check of staging on 2026-12-01: November's industry upload has one colour per
theme and none of them is a sentiment colour. October's was the same. So the industry Themes widget is still on its
default colouring. The November brand upload is all sentiment colours.

**Fix.** DATA. Savannah switches the industry Themes widget to colour by sentiment, exports November industry again
and uploads it. No code. Unverified: that Talkwalker offers it on that widget (Q3).

### 4. Keyword themes gray text: "remove the gray text"

She confirmed it is the gray text in the Keyword themes card: the card line "Size = share of results" and the note
"Colour is decoration on the industry cloud. It does not mean sentiment."

**How it works.** `SlCard` draws `meta` as the gray line beside the title and `note` as the gray line under the body,
each only when given (`frames.tsx:27-37`). The industry card passes "Size = share of results" in both of its versions
(`industry.tsx:66,71`) and the decoration note in its decoration version (`industry.tsx:72`). The brand card passes the
same "Size = share of results" line (`brand.tsx:237`).

**Fix.** Drop `meta` from the Keyword themes cards and the `note` from the industry one. The title, the "?" tooltip
and the sentiment key stay. Q4 decides whether brand's card is included. Item 3 removes the decoration note on its own
once the export switches, but this removes it now either way.

### 5. Keyword appendix: "side by side in proportionate boxes", keywords in one box, source inclusions in the other

Her screenshot: the brand Keyword appendix, "Keywords in this topic", carried from October, one narrow column with a
Keywords heading and one keyword per line.

**How it works.**
- The appendix is an analysis-only section (`brand.tsx:106-109`, used at `brand.tsx:263` and `industry.tsx:80`) holding
  one analysis box with the keyword labels (`lib/commentary/labels.ts:30`).
- Staff type plain text: a line starting `# ` is a heading, every other line a paragraph (`analysis-text.ts:11-19`). It
  is stored as `<h3>` and `<p>` and shown as one block (`analysis.tsx:34-37`) capped at 80 characters wide
  (`kit.module.css:180`), which is why it is one narrow column.
- It carries forward: November shows October's approved text with "From October 2026. Edit to write this month's."
  (`analysis.tsx:114`).
- On staging, both appendices (brand and industry) are a Keywords heading then a Source Inclusions heading, each
  followed by its lines.

**Fix.** For the two keyword appendix boxes only, split the stored text at each heading and draw each heading with its
lines as its own box: two equal columns of equal height, stacked on narrow screens. Same for staff, the client view and
the PDF (`analysis.tsx:53-57`). No heading or one heading: one box, as today. More than two: two per row. Editing
stays one text box with the same `# ` rule, so nothing stored changes and October's carried text gets the new layout
at once.

**Tests first.** The split helper (no heading, one, two, three, text before the first heading, escaped text left as
is); both boxes render for staff, client and export; every other analysis box is unchanged.

### 6a. Number format: a reach over one billion shown in millions, "not correct. make sure this is done right please."

**How it works.** `brand.tsx:51`: `short` divides by a million and adds M for anything from a million up. It has no
billions, so a value over one billion prints as thousands of millions (2,500,000,000 prints "2500.0M"). It is used for
brand Engagement and Potential reach (`brand.tsx:63`) and the industry Results tile (`industry.tsx:26`). The same line
is copied in `authors.tsx:18` (reach and reach per result, `authors.tsx:49,86-87`) and `design/charts.tsx:26` (axis
labels, `charts.tsx:158,426,454`). A compact formatter already exists in `format.ts:10` but no page uses it. Second
defect in the same rule: 999,950,000 prints "1000.0M".

**Fix.** One formatter in `format.ts`: K, M and B with one decimal, rounded first so it moves up a unit instead of
printing 1000.0. `brand.tsx` and `authors.tsx` import it. The "exact" line under the tile stays. `charts.tsx` only with
Q6.

**Tests first.** 999, 1,000, 12,345, 999,950,000, 1,234,567,890 and 2,500,000,000, and the tile shows billions with
its exact line unchanged.

### 6b. Our change vs Talkwalker's change

Her screenshots put our Potential reach change ("vs Oct report") next to Talkwalker's ("Compared to the previous
period"). They differ.

**How it works.** Our change compares with what the client was shown last month: the delivered October report's value
(spec decision D5, `compare.ts:2-3,11-23`, picked at `view-model.ts:135`, labelled "vs Oct report" at `brand.tsx:57`).
Talkwalker compares with its own previous period, recomputed live. October's reach in Talkwalker has moved since the
deck: the deck, the October export uploaded on Nov 20, and the value Talkwalker's percentage implies today are three
different numbers. The export does not carry Talkwalker's comparison: the October export's Potential Reach sheet holds
a single value. So no stored number reproduces Talkwalker's percentage.

**Fix.** None in code. Explain it to Savannah. Changing the basis is Q7.

## Guardrails for every fix

- Each fix on its own branch off `dev`, test first, then the full suite, `tsc` and `npm run check:rsc`. Each PR stands
  alone and merges in any order.
- Social Listening only. Nothing outside the files named for an item. Renaissance has no Social Listening, and its
  pages are not touched (item 6a's chart axes only with Q6).
- No database writes. Items 1 and 3 are entries and uploads the team makes in the app or in Talkwalker.
- Nothing merges or promotes without my go.

## Pre-change snapshot (taken before the first fix branch, kept privately)

- Each file a fix touches, with its blob SHA at `8f0885bf`.
- A read-only staging check of what each item reads: APFM's uploads per month and topic and their theme colours, the
  two keyword appendix entries (shape and hash, never the text), any `i-kpis` text, and the trends rows.
- The rendered November brand and industry pages for staff, Preview as client and the PDF.

## Items from my call with Jasmine and Savannah (2026-12-01)

Added after the call, read-only, traced at staging `8f0885bf` (the `charts.tsx` lines are the same on `dev`). Nothing
built for these yet.

| # | From the call | Type | Code | Mechanism | Proposed fix | Renaissance |
|---|---|---|---|---|---|---|
| C1 | Some small sections don't show their Talkwalker numbers; they appear only on hover (06:53 to 07:31) | DESIGN | `components/report-sections/organic-social/design/charts.tsx:224` (Sentiment by media type), `:252` (Share of media types by sentiment), `:303` (Sentiment YTD columns), `:339` (Positive + neutral columns) | A bar segment prints its number only when it is at least 9% of the bar (`:224`, `:252`); a column segment only when it is at least 16px tall (`:303`, `:339`). Smaller ones keep the number in the hover tooltip (`title`) only | **Built in #567:** a line under each bar with every segment's share (the two bar charts at `:224` and `:252`). The YTD columns (`:303`, `:339`) stay: their line view, the default, already prints every number | No: these four components are imported only by `social-listening/brand.tsx` and `industry.tsx` |
| C2 | Keyword themes sized to look the way they do in Talkwalker (07:31) | DESIGN | `charts.tsx:474-490`, size at `:483`, `CLOUD_MAX = 25` at `:471` | Font size is `13 + 19 * sqrt((share - lo) / (hi - lo))` px: 13 to 32px with a square root, so big and small themes look closer than their shares are. Words are placed largest in the middle, alternating out | **Parked (my call, 2026-12-01): not a priority.** If picked up later, it needs a Talkwalker cloud screenshot to copy its rule | No (same reason as C1) |
| C3 | Keyword appendix "side by side, like proportional charts next to one another" (07:31 to 08:06) | DESIGN | Built in #568 | Two equal boxes side by side, one per heading | Confirm #568's two equal boxes are what I meant by "proportional", before it merges | No |
| C4 | Trends: "I just sent you a message about that" (07:31) | Covered | Item 1 above | Trends are typed; the export has none | Nothing new | No |
| C5 | Savannah entered November on staging (10:43) | DATA, checked | Staging, read-only, 16:00 | A third November industry upload at 15:03 ET is the same file again (same fingerprint, still one-off colours), so item 3 is still waiting on a new export. She also wrote 11 analysis drafts and 4 chart note drafts between 14:46 and 14:55 ET, on October. **Update, same day:** on my go the 11 analysis drafts were moved to November in the main Organic Social session (checked read-only afterwards); the keyword appendix stays on October and carries forward; the YTD notes already show on November; I left the Oct 7 note on Results over time where it is. All still drafts | Nothing more | No |
| C6 | DECISION (Jasmine): Social Listening goes live in production from November onward (11:02 to 11:13) | DECISION, rollout | `lib/organic-social/social-listening/setting.ts:22` (no start-month key); `components/report-sections/organic-social/social-listening/section.tsx:110,120`; `lib/organic-social/social-listening/view-model.ts:103,124-129` | Nothing in the setting says where Social Listening starts. A client month with no brand upload shows "This month's social listening report isn't ready yet." | **Decided (my call, 2026-12-01): November is the first month in production.** How is still open: (a) upload only November, so October and September show "isn't ready yet"; (b) a start month in the setting, so earlier months say Social Listening starts in November. The production plan follows (migration 0030 first, history rows, November opens to clients Dec 14) | No |
| C7 | An empty analysis box shows nothing to clients; September and October keep the old look, November onward the new (09:03 to 09:18, 11:17 to 11:49) | AS-DESIGNED | `social-listening/analysis.tsx:106-108` (no entry: nothing for a client) | Confirmed on the call | None | No |
| C8 | Social Listening ready before Thursday 12-03; ahead of the AEO tab (21:27 to 21:49) | Deadline | none | | Priority order for the remaining items | No |

## Status (2026-12-01, evening)

On `staging` (405893cf, promotion #573), after Paul approved each PR and I merged them into `dev`:
- #567: items 4, 2, 1C and C1, plus Paul's two fixes ("<1%" for tiny slices, labels level with their bars).
- #568: item 5.
- #569: item 6a.

Still open:
- Item 3: waits on a fresh November industry export from Savannah.
- C2: parked.
- C6: decided, production plan written.
- 1A: November trends to type.
- #568's PDF, checked on staging (one export, Social Listening only): brand's appendix is side by side and fits one page; the bar value lines print in the PDF. **Industry's appendix (28 keywords, 14 sources) is taller than a page and splits across two**, with the last 8 keywords and an empty right box on the next page. That's not new: the single column was longer still. Proposed: a box with many lines flows into two columns inside itself, so the boxes balance and fit one page. **Built in #574** (into dev, awaiting review).
