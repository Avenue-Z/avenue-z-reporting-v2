# Savannah's 12-1 staging feedback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native: I implement every task in this
> session; subagents are off on this project except the one fresh-eyes review). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Fix the code items in Savannah's 2026-12-01 Social Listening feedback as three standalone PRs into `dev`.

**Architecture:** Display-only changes to the Social Listening tab: no schema, no migration, no stored data changes.
PR A changes the page layout and copy (items 4, 2 and 1C). PR B splits the keyword appendix into side by side boxes
(item 5). PR C adds billions to the number formatter (item 6a). Items 1A, 3 and 6b are not code (see "No code").

**Tech Stack:** Next.js 16 server and client components, CSS modules (`design/kit.module.css`), Vitest + Testing Library.

**Spec:** `docs/qa/2026-12-01-savannah-staging-feedback-scorecard.md` (the item numbers, open questions Q1 to Q7 and
every `file:line` below come from it, read at staging `8f0885bf`; `dev` `c777569d` is identical for these files).

## Global Constraints

- Social Listening only. Every file touched is named in a task. `design/charts.tsx` stays as it is (Q6).
- Renaissance has no Social Listening; nothing here reaches its pages.
- No database writes, no migrations, no stored text changes.
- Test first: each test is written and seen failing before the code that passes it.
- Each PR is cut from `dev`, stands alone, and merges cleanly in any order with the other two (Task 8 proves it).
- Copy and comments: no em or en dashes, plain English, no client numbers (the repo is public; tests use made-up values).
- Before each PR: `npm test`, `npx tsc --noEmit`, `npm run check:rsc`, all clean. Self-review comment and the
  `self-reviewed` label after opening. Nothing merges or promotes without my go.
- Every command is bounded: `perl -e 'alarm N; exec @ARGV or die "exec failed: $!\n"' -- <cmd>`.

## Gates (a task starts only once its question is answered)

| Task | Gate | Default if answered as my lean | If answered the other way |
|---|---|---|---|
| 1 | Q4 | Brand and industry cards | Skip the `brand.tsx:237` edit and its test |
| 2 | Q2 | Remove the whole industry Data section | Keep the section; draw only tiles with `unit !== '%'` (Results) and keep `i-kpis` drawn |
| 3 | Q1 | Reword the trends card line | Drop Task 3 |
| 5, 6 | Q5 | "1.2B" (one decimal, like K and M) | Billions drop a trailing ".0" ("1B", "1.2B"); K and M unchanged |

## Review Focus

- An industry client with no `industrySample`: the Sentiment heading is a plain heading with no line. Test in Task 2.
- An industry export in sentiment colours (Unit H): the key still shows and no gray line comes back. Test in Task 1.
- A keyword appendix with one heading or none (a team member who never typed `# `): one box, exactly as today. Test in Task 4.
- Text typed above the first heading: it stays in the first box, never a box of its own without a heading. Test in Task 4.
- The real page passes props from server to client components: the column switch must use the plain `viewKey`
  string, never object identity. Tested through `isKeywordAppendix` in Task 4.
- The PDF of the appendix: export mode prints the same two boxes. Test in Task 4.
- Values on a unit boundary (999,950 and 999,950,000): they move up a unit instead of printing "1000.0". Test in Task 5.

---

## PR A: `fix/sl-themes-and-industry-data` (items 4, 2, 1C)

One PR because all three rewrite the same lines of
`components/report-sections/organic-social/social-listening/__snapshots__/section.snapshot.test.tsx.snap`; as separate PRs
they would conflict.

Worktree: `git -C ~/code/reporting-ren-add-overview worktree add ~/code/worktrees/reporting-ren-add-overview-fix-sl-themes-and-industry-data -b fix/sl-themes-and-industry-data origin/dev`, then `npm ci`.

### Task 1: No gray text on the Keyword themes card (item 4, gate Q4)

**Files:**
- Modify: `components/report-sections/organic-social/social-listening/industry.tsx:66,71-72`
- Modify: `components/report-sections/organic-social/social-listening/brand.tsx:237`
- Test: `components/report-sections/organic-social/social-listening/section.test.tsx` (inside `describe('industry keyword themes')`, `:461-482`, only)

- [ ] **Step 1: Write the failing tests.** In `describe('industry keyword themes')`:
  - Change `'an export in one-off colours keeps the decoration note and no sentiment key, as today'` to
    `'an export in one-off colours: no gray lines and no sentiment key'`, asserting
    `expect(container.textContent).not.toContain(DECO)`, `.not.toContain('Size = share of results')`,
    `.not.toContain('Mostly positive')`.
  - In the sentiment colours test add `expect(container.textContent).not.toContain('Size = share of results')`.
  - Add `test('brand: the Keyword themes card has no gray line, and keeps its key', ...)`: default brand `show()`,
    `not.toContain('Size = share of results')`, `toContain('Mostly positive')`.
- [ ] **Step 2: Run** `npx vitest run components/report-sections/organic-social/social-listening/section.test.tsx -t "keyword themes"`. Expected: the three assertions above FAIL.
- [ ] **Step 3: Implement.** Remove the `meta` prop from the three Keyword themes `SlCard`s and the `note` prop from
  the decoration one. Keep `title`, `box`, `tooltip`, the `Cloud` and the `Key`. Add one line to the comment at
  `industry.tsx:65` saying the card carries no gray lines (Savannah, 2026-12-01).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `fix(social-listening): no gray lines on the Keyword themes card`.

### Task 2: Industry Data section goes; the sample line moves to Sentiment (item 2, gate Q2)

**Files:**
- Modify: `components/report-sections/organic-social/social-listening/industry.tsx:1-4` (comment), `:22-33` (remove), `:42` (line)
- Test: `components/report-sections/organic-social/social-listening/section.test.tsx` (inside `describe('industry')`, `:189-205`, only)

**Interfaces:** `SlSection({ title, line, children })` (`design/frames.tsx:12`) draws `line` only beside a `title`.
`SL_INDUSTRY_BOX_IDS` (`lib/organic-social/social-listening/boxes.ts:16`) stays as it is: `i-kpis` stays listed and
undrawn, as `i-ytd` is (`industry.tsx:43-45`), so any text written there keeps its key. `view-model.ts` is not changed.
The `industry:results` tooltip (`lib/organic-social/social-listening/tooltips.ts:33`) stays: it is Savannah's text, pinned
by `tooltips.test.ts:8-10`, and is needed again if the tile comes back; `tooltips.ts` and its test are not touched.
**Placement:** the sample line goes on the Sentiment heading, not on Results over time: that section has no title
(`industry.tsx:35`) and `SlSection` draws `line` only beside a title (`design/frames.tsx:15`). Say so in the PR body.

- [ ] **Step 1: Write the failing tests.** In `'the industry sections in order, the sample line and points changes'`:
  `h2s()` equals `['Sentiment', 'Themes', 'Key takeaways', 'Keyword appendix']`; the sample line text is still found;
  `boxes(container)` equals `['i-daily', 'i-sent', 'i-sentday', 'i-cross', 'i-themes', 'i-conv', 'i-takeaways', 'i-keywords']`;
  `container.querySelectorAll(`.${kitCss.kpi}`).length` is `0`; the points assertion stays (the Share of sentiment
  legend carries the points changes). Add `test('industry without a sample setting: Sentiment has no line', ...)`
  with `client({ enabled: true, brandTopic: 'Made Up Brand', industryTopic: 'Made Up Industry' })`:
  `h2s()[0]` is `'Sentiment'` and `queryByText(/sample of the conversation/)` is null.
- [ ] **Step 2: Run** `npx vitest run components/report-sections/organic-social/social-listening/section.test.tsx -t "industry"`. Expected: FAIL on `h2s`, `boxes` and the `.kpi` count.
- [ ] **Step 3: Implement.** Delete the Data `SlSection` (`industry.tsx:22-33`) and its now unused imports (`Kpi`,
  `slTileTooltip`, `short` if nothing else uses them; `fmt` stays for `:36`). Pass `line={view.sampleLine}` to
  `<SlSection title="Sentiment">`. Rewrite the header comment's first line so it no longer lists data tiles.
- [ ] **Step 4: Run** the same command, then the whole file. Expected: PASS; the brand order test (`:76`) unchanged.
- [ ] **Step 5: Commit** `fix(social-listening): industry has no Data section; the sample line heads Sentiment`.

### Task 3: The trends card says the trends are typed (item 1C, gate Q1)

**Files:**
- Modify: `components/report-sections/organic-social/social-listening/brand.tsx:243`
- Test: `components/report-sections/organic-social/social-listening/section.test.tsx` (inside `describe('industry keyword themes')` with Task 1's tests, renamed `describe('keyword themes cards')`)

- [ ] **Step 1: Write the failing test** `'the trends card says the trends are typed from the dashboard'`: default brand
  `show()` (October, so the line names September): `getByText('vs September, typed from the Talkwalker dashboard')`
  and `queryByText('vs September, from Talkwalker')` is null.
- [ ] **Step 2: Run** with `-t "typed from the dashboard"`. Expected: FAIL.
- [ ] **Step 3: Implement.** The `meta` becomes `` `vs ${monthName(prevKey(view.month))}, typed from the Talkwalker dashboard` ``.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `fix(social-listening): the trends card says they are typed from the Talkwalker dashboard`.

### Task A-final: snapshots, full checks, PR

- [ ] **Step 1:** `npx vitest run components/report-sections/organic-social/social-listening/section.snapshot.test.tsx -u`.
- [ ] **Step 2: Check the snapshot diff is only the intended change.** Each snapshot is one long line, so a line diff
  proves nothing. Run `git diff --word-diff=plain --word-diff-regex='<[^>]*>|[^<]+' -- '*.snap'` and confirm every
  `[-...-]` and `{+...+}` chunk is one of: the 6 "Size = share of results" meta spans removed (brand and industry);
  "vs September, from Talkwalker" becoming "vs September, typed from the Talkwalker dashboard" (2); in `staff, industry`
  and `export, industry` only, the Data section (its `secHead`, `Data` heading, sample line span and four `kpi` tiles)
  removed and a `secHead` with `Sentiment` and the sample line span added in place of the plain `Sentiment` heading.
  Any other chunk stops the task. Paste the word diff into the PR's self-review comment.
- [ ] **Step 3:** full suite, `tsc`, `check:rsc` (Global Constraints). Expected: all clean.
- [ ] **Step 4: Commit** `test(social-listening): snapshots for the themes and industry data changes`, push, open
  `fix(social-listening): Keyword themes gray text, industry Data, trends card line → dev`, self-review, label.

---

## PR B: `fix/sl-keyword-appendix-columns` (item 5)

Worktree as PR A, branch `fix/sl-keyword-appendix-columns`.

### Task 4: The keyword appendix in side by side boxes

**Files:**
- Modify: `lib/organic-social/social-listening/analysis-text.ts` (add `splitAtHeadings`)
- Modify: `components/report-sections/organic-social/social-listening/analysis.tsx:34-37,53-57,133`
- Modify: `components/report-sections/organic-social/design/kit.module.css` (after `:187`)
- Test: `lib/organic-social/social-listening/analysis-text.test.ts`, `components/report-sections/organic-social/social-listening/analysis.test.tsx`, `components/report-sections/organic-social/design/kit-round3-rules.test.ts`

**Interfaces:**
- Produces: `splitAtHeadings(html: string): string[]`: one part per `<h3` heading, each part running from its heading
  to the next. Text before the first heading stays with the first part (so it never becomes a box without a heading).
  No heading: one part, the whole HTML. `''` gives `[]`. `parts.join('') === html` always.
- Produces: `isKeywordAppendix(viewKey: string): boolean`: true only for view keys ending `:b-keywords` or
  `:i-keywords`. Both in `analysis-text.ts` (pure, safe in the client).
- Why not `labels === KEYWORD_LABELS`: `analysis.tsx` is `'use client'` and its `labels` come from server components
  (`components/report-sections/commentary/monthly.tsx:86,106,140`, `social-listening/carried-appendix.tsx:20`), so the
  client gets a serialized copy and `===` is always false on the real page. `viewKey` is a plain string and survives.
  (The labels themselves are chosen by `slBoxLabels`, `boxes.ts:65`.)
- `SlAnalysis` uses columns when `isKeywordAppendix(viewKey)` and `splitAtHeadings(html).length >= 2`.

- [ ] **Step 1: Write the failing helper tests** in `describe('analysis text')`, test `'splitAtHeadings: one part per heading, losing nothing'`:
  `splitAtHeadings('')` is `[]`; `('<p>a</p>')` is `['<p>a</p>']`;
  `('<h3>Keywords</h3><p>a</p><h3>Source Inclusions</h3><p>b</p>')` is
  `['<h3>Keywords</h3><p>a</p>', '<h3>Source Inclusions</h3><p>b</p>']`; `('<p>x</p><h3>K</h3><p>a</p>')` is
  `['<p>x</p><h3>K</h3><p>a</p>']`; `('<p>x</p><h3>K</h3><p>a</p><h3>S</h3><p>b</p>')` is
  `['<p>x</p><h3>K</h3><p>a</p>', '<h3>S</h3><p>b</p>']`; three headings give 3 parts;
  `('<p>&lt;h3&gt;not a heading</p>')` is one part; for each case `parts.join('')` equals the input. Test
  `'isKeywordAppendix: only the two appendix boxes'`: true for `organic-social:social-listening:b-keywords` and
  `...:i-keywords`; false for `...:b-kpis`, `...:i-takeaways` and `''`.
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/social-listening/analysis-text.test.ts`. Expected: FAIL, not exported.
- [ ] **Step 3: Implement** both: cut with `html.split(/(?=<h3[\s>])/i).filter(Boolean)`, then join a leading part that
  does not start with `<h3` onto the part after it.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Write the failing render tests** in `analysis.test.tsx` (add `import { KEYWORD_LABELS } from '@/lib/commentary/labels'`
  and `import kit from '../design/kit.module.css'`; under Vitest a CSS module returns the key as the class name) with an approved `b-keywords` entry whose body is
  `'<h3>Keywords</h3><p>made-up one</p><h3>Source Inclusions</h3><p>made-up two</p>'`, `viewKey="organic-social:social-listening:b-keywords"`
  and `labels={KEYWORD_LABELS}` (a new helper `keywordBox(bodyHtml, capabilities, extra?)`; the existing `box` and
  `carried` helpers stay as they are):
  - `'keyword appendix: one box per heading, side by side, for staff and a client'`: for `STAFF` and `CLIENT`,
    `container.querySelectorAll(`.${kit.appendixBox}`)` has length 2, the first contains `Keywords`, the second
    `Source Inclusions`, both inside one `.${kit.appendixGrid}`.
  - `'keyword appendix in the PDF: the same two boxes'`: inside `ExportModeProvider` with `clientEntryId` set, length 2.
  - `'keyword appendix with one heading: one box, as today'`: body `'<h3>Keywords</h3><p>a</p>'`, no `appendixGrid`.
  - `'an analysis box with two headings stays one block'`: same two-heading body on `viewKey="organic-social:social-listening:b-kpis"`, no `appendixGrid`.
  - `'carried appendix keeps its note and gets the columns'`: `keywordBox` with `carriedFrom="September 2026"` and the two-heading body: the "From September 2026" note shows and there are 2 boxes.
- [ ] **Step 6: Run** `npx vitest run components/report-sections/organic-social/social-listening/analysis.test.tsx`. Expected: the new tests FAIL.
- [ ] **Step 7: Implement.** `Body({ html, columns }: { html: string; columns: boolean })`: when `columns` and
  `splitAtHeadings(html).length >= 2`, render `<div className={s.appendixGrid}>` holding one
  `<div className={`${s.commBody} ${s.appendixBox}`}>` per part (same `dangerouslySetInnerHTML`, the HTML was sanitized
  on save); otherwise exactly today's single `commBody`. Pass `columns={isKeywordAppendix(viewKey)}` at both call sites
  (`:56`, `:133`).
- [ ] **Step 8: Add the CSS** after the `.commBody` rules:
  `.appendixGrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 10px; }`
  `.appendixBox { margin-top: 0; max-width: none; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1); background: var(--subtle); padding: 14px 16px; }`
  `@media (max-width: 720px) { .appendixGrid { grid-template-columns: minmax(0, 1fr); } }`
  and pin the first two in `kit-round3-rules.test.ts` with its `rule()` helper, test `'the appendix boxes: two equal columns, one per heading'`.
- [ ] **Step 9: Run** both test files and `kit-round3-rules.test.ts`. Expected: PASS.
- [ ] **Step 10:** full suite, `tsc`, `check:rsc`; `section.snapshot.test.tsx` passes without `-u` (its analysis boxes are mocked).
- [ ] **Step 11: Commit** `fix(social-listening): keyword appendix in side by side boxes, one per heading`, push, open
  `fix(social-listening): keyword appendix side by side → dev`, self-review, label.

---

## PR C: `fix/sl-billions-format` (item 6a)

Worktree as PR A, branch `fix/sl-billions-format`.

### Task 5: One formatter with billions (gate Q5)

**Files:**
- Modify: `lib/organic-social/social-listening/format.ts:9-12`
- Create: `lib/organic-social/social-listening/format.test.ts`

**Interfaces:** Produces `short(n: number): string`. Below 1,000: `Math.round(n).toLocaleString('en-US')`, as today.
From 1,000: the largest unit of K, M, B with `n >= unit`, text `(n / unit).toFixed(1)` plus the letter, exactly as
today's `brand.tsx:51`; only when that text is `'1000.0'` and a larger unit exists, use the larger unit instead
(`toFixed` rounding, not `Math.round`, so 1,150 stays "1.1K" as today). Same text as today for every value from 0 to
999,949 and from 1,000,000 to 999,949,999. Negative and non-finite values are not expected (reach, engagement and
results are counts); they keep today's behaviour (`toLocaleString`).

- [ ] **Step 1: Write the failing tests** `describe('short')`: `0` is `'0'`; `999` is `'999'`; `999.6` is `'1,000'`;
  `1000` is `'1.0K'`; `1150` is `'1.1K'`; `2350` is `'2.4K'`; `12345` is `'12.3K'`; `999950` is `'1.0M'`;
  `1234567` is `'1.2M'`; `999950000` is `'1.0B'`; `1234567890` is `'1.2B'`; `2500000000` is `'2.5B'`. Parity test: every
  multiple of 50 from 0 to 999,949, and every multiple of 50,000 from 1,000,000 to 999,949,999, gives the same text as
  the old rule copied into the test as `old`.
- [ ] **Step 2: Run** `npx vitest run lib/organic-social/social-listening/format.test.ts`. Expected: FAIL. Today's
  `format.ts:11` is `Intl` compact notation, which already prints "1.2B", so the failures are `'1,000'`, `'1.0K'`,
  `'1.1K'`, `'1.0M'`, `'1.0B'` and the parity test.
- [ ] **Step 3: Implement** `short` in `format.ts` and update its comment.
- [ ] **Step 4: Run** it and `components/report-sections/organic-social/social-listening/posts.test.tsx` (pins `'1.2M'`). Expected: PASS.
- [ ] **Step 5: Commit** `fix(social-listening): the number formatter has billions`.

### Task 6: Tiles and the authors table use it

**Files:**
- Modify: `components/report-sections/organic-social/social-listening/brand.tsx:51` (and its import block)
- Modify: `components/report-sections/organic-social/social-listening/authors.tsx:18` (and its import block)
- Test: `components/report-sections/organic-social/social-listening/section.test.tsx`, a new `describe('billions')` placed directly after `describe('the setting')` (`:207-220`), nowhere else

**Interfaces:** Consumes `short` from Task 5. `brand.tsx` keeps exporting `short` (`industry.tsx:5` imports it from
`./brand`), now as `import { short } from '@/lib/organic-social/social-listening/format'` plus `export { short }`.
Kept so PR C stands alone; once PR A has removed the industry tiles that export has no importer, which is harmless
and can go in a later tidy.

- [ ] **Step 1: Write the failing test** `'a reach over a billion shows as billions, with the exact number under it'`:
  brand upload `{ ...parsed('brand'), potentialReach: 1234567890 }` with its first influencer's `reach` set to
  `2500000000`: `getByText('1.2B')`, `getByText('1,234,567,890 exact')`, `getByText('2.5B')`, and
  `queryByText(/1234\.6M/)` is null.
- [ ] **Step 2: Run** with `-t "billions"`. Expected: FAIL (prints "1234.6M").
- [ ] **Step 3: Implement** the two imports and delete both local `short` lines.
- [ ] **Step 4: Run** the test, then `section.snapshot.test.tsx` without `-u`. Expected: PASS, snapshots unchanged.
- [ ] **Step 5:** full suite, `tsc`, `check:rsc`.
- [ ] **Step 6: Commit** `fix(social-listening): tiles and the authors table show billions`, push, open
  `fix(social-listening): billions on the tiles and authors table → dev`, self-review, label.

---

## Task 7: Staging check after the three merge (my go only)

- [ ] After I merge all three to `dev` and promote to `staging`, read the November brand and industry pages (staff and
  Preview as client) the way the pre-change snapshot did and compare. Expected differences only: no gray lines on
  Keyword themes; industry has no Data section and Sentiment carries the sample line; the trends card line; the
  appendix in two boxes; Potential reach in billions. Everything else identical.

## Task 8: Prove the three PRs merge in any order

- [ ] Each pair: `git merge-tree --write-tree origin/fix/sl-themes-and-industry-data origin/fix/sl-keyword-appendix-columns`
  (and the other two pairs) exits 0 and prints only a tree id.
- [ ] All three: `git worktree add --detach ~/code/worktrees/reporting-ren-add-overview-merge-proof origin/dev`, in it
  `git merge --no-ff --no-edit` the three branches one after another (each exits 0), run `npm ci`, the full suite and
  `tsc` there, then `git worktree remove ~/code/worktrees/reporting-ren-add-overview-merge-proof`. Nothing is pushed
  from it. Run once all three are pushed and again before merging any of them.

## No code (owner actions)

- **1A** (Q1): Savannah types November's trends in the editor; an approver approves.
- **1B**: not planned. Only after a 10 minute scratch trial pasting a real Talkwalker widget copy into `parseTrendLines`.
- **3** (Q3): Savannah sets the industry Themes widget to sentiment colours, exports November industry and uploads it.
  The code switches by itself (`view-model.ts:171-173`).
- **6b** (Q7): I explain to Savannah that the change compares with what the October report showed; Talkwalker
  compares with its own live previous period. No change unless Jasmine and I decide otherwise.

## Pre-change snapshot (taken 2026-12-01, kept in my private work folder)

Blob SHAs of every file above at `8f0885bf`; a read-only staging check (APFM and Renaissance client row hashes, uploads
and their theme colours, both appendix entries' heading shape and hash, no `i-kpis` text, no trends, no Social
Listening chart notes); the November brand and industry pages, staff and Preview as client, as rendered. The PDF was not
captured (it downloads a file); `section.snapshot.test.tsx` pins the export markup.
