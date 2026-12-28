# AEO Informed Social Tab Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the body of the AEO Informed Social tab with Jasmine's concept layout, in our design, filled from live Peec data, for any client.

**Architecture:** The adapter keeps its tables, graphs and 50 gate rules, and gains three lists, a competitor trend, title lookups and a quiet-day check, each recounted by new gate rules. The tab then stores and shows only `{ lists, trend, totals, meta }`. Recommended actions are ordinary commentary entries under a new key prefix, so there is no migration.

**Tech Stack:** Next.js 16 App Router (RSC), TypeScript strict, Vitest, Recharts 3, lucide-react, the Organic Social design kit, Peec Customer API.

**Spec:** `docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md`. Read it first. "R8", "4.5" and "edge 9" below are its rules, sections and edge cases. Its path shorthands apply here: `adapter/`, `tab/`, `ui/`, `os/`.

## Global Constraints

- **Public repo.** No client figure, link, competitor name or Peec id in code, tests, docs or commits. Fixtures use invented brands (the test world's Example, Acme, Globex).
- Only Organic Social's AEO tab changes. Every other tab and department renders as before.
- Per-client behaviour is a config key with a default. Never branch on a slug.
- Peec is read only. The one new path is `POST /sources/urls/content`.
- `FieldSpec`, `validateRows` and their exports don't change (`lib/aeo-opportunity-model` imports them).
- Stored note and box keys don't change: `aeo-used-as-source`, `<range>:used-as-source`.
- Titles, stored pages and links from Peec are untrusted: rendered as text, never as HTML, and never written to a log.
- `kit.root` on every month, never `.tight`, in every `ui/` file.
- No em dash, en dash or arrow in any text a person reads. `EMPTY_MARK` is the one exception, as today.
- Test: `npx vitest run <path>`. Types: `npx tsc --noEmit`. RSC props: `npm run check:rsc`. Bound each with `perl -e 'alarm N; exec @ARGV or die "exec failed: $!\n"' --`.
- Commit and push after every task, on `feat/os-aeo-concept`. A commit that touches the Peec boundary carries its edge-case list, each item marked fix, file or decline.

## Review Focus

1. **One link in two lists.** A competitor's post that names competitors and not the client is in both `competitor` and `gaps`. It is looked up once, counted once, and has the same title in both. Task 4.
2. **A page with no usable text.** A cookie banner, a sign-in wall or a page with no line that is just the channel's name never becomes a title. Task 4.
3. **A platform filter while the list is open.** Picking a platform goes back to 3 rows, and a platform with 3 or fewer has no button. Task 10.
4. **An action on a month clients can't open yet.** Staff see it. The PDF prints neither the action nor the words "with a recommended organic social action". Task 11.
5. **An old saved or shared link with `aeomin=4`.** The page and the PDF open normally and use the client's setting. Task 12.

## Files

| File | Job |
|---|---|
| `adapter/post-link.ts` (new) | Platform label, profile or post, format, safe href. Pure |
| `adapter/lists.ts` (new) | The three lists and their totals |
| `adapter/trend.ts` (new) | Client and competitor weekly shares |
| `adapter/titles.ts` (new) | R8 and the lookups |
| `adapter/quiet-days.ts` (new) | Which days are missing, and the untagged check |
| `tab/actions.ts`, `tab/action-key.ts` (new) | The action key: pattern (pure), hash (server) |
| `tab/gap-view.ts` (new) | R7: what the gap list shows. Pure |
| `ui/trend-chart.tsx` (from `graphs.tsx`), `ui/aeo-post-card.tsx`, `ui/owned-posts.tsx`, `ui/post-list.tsx`, `ui/gap-list.tsx`, `ui/gap-actions.tsx`, `ui/sources-panel.tsx` (new) | One block each |
| Deleted in Task 12 | `ui/aeo-table.tsx`, `ui/graphs.tsx`, `tab/top-rows.ts`, their tests and `ui/__snapshots__` |

---

### Task 1: Link shapes

**Files:** Create `adapter/post-link.ts`, `adapter/post-link.test.ts`.

**Interfaces:**
- Consumes: `peecPlatformOf(url)`, `PeecPlatform` (`adapter/platform.ts`).
- Produces:
```ts
export const PLATFORM_LABEL: Record<PeecPlatform, string>            // 'LinkedIn', 'YouTube', 'TikTok', ...
export function platformLabel(p: PeecPlatform | null): string        // null is 'Web'
export function postLinkOf(url: string): { platform: PeecPlatform | null; isProfile: boolean; format: string }
export function httpHref(url: string): string | null                 // the url when http or https, else null
```

- [ ] **Step 1: Set up the worktree.** `npm ci` in `~/code/worktrees/reporting-ren-add-overview-feat-os-aeo-concept` (it has no `node_modules`), then `npx vitest run lib/organic-social/aeo-informed lib/organic-social/aeo-tab components/report-sections/organic-social/aeo-informed`. Expected: all pass, so every later failure is ours.
- [ ] **Step 2: Write the failing test**, one row per shape in the spec's R6 table plus the review's extras:
```ts
it.each([
  // [link, isProfile, format]
  ['https://www.linkedin.com/company/acme', true, 'LinkedIn page'],
  ['https://www.linkedin.com/in/a-person/', true, 'LinkedIn page'],
  ['https://www.linkedin.com/pulse/a-guide-acme-x1', false, 'LinkedIn article'],
  ['https://www.linkedin.com/posts/acme_benefits-activity-1', false, 'LinkedIn post'],
  ['https://www.linkedin.com/feed/update/urn:li:activity:1', false, 'LinkedIn post'],
  ['https://www.linkedin.com/newsletters/acme-1', false, 'LinkedIn page'],      // no column matches: a page, not a profile
  ['https://www.youtube.com/@acme', true, 'YouTube page'],
  ['https://www.youtube.com/channel/UC1', true, 'YouTube page'],
  ['https://www.youtube.com/watch?v=1', false, 'YouTube video'],
  ['https://youtu.be/1', false, 'YouTube video'],
  ['https://www.youtube.com/live/1', false, 'YouTube video'],
  ['https://www.youtube.com/shorts/1', false, 'YouTube Short'],
  ['https://www.reddit.com/r/benefits/', true, 'Reddit page'],
  ['https://www.reddit.com/r/benefits/comments/1/a_title/', false, 'Reddit thread'],
  ['https://www.instagram.com/acme/', true, 'Instagram page'],
  ['https://www.instagram.com/p/1/', false, 'Instagram post'],
  ['https://www.instagram.com/acme/reel/1/', false, 'Instagram reel'],
  ['https://www.facebook.com/acme', true, 'Facebook page'],
  ['https://www.facebook.com/profile.php?id=1', true, 'Facebook page'],
  ['https://www.facebook.com/acme/posts/1', false, 'Facebook post'],
  ['https://www.facebook.com/permalink.php?story_fbid=1', false, 'Facebook post'],
  ['https://www.facebook.com/photo.php?fbid=1', false, 'Facebook post'],
  ['https://www.facebook.com/photo?fbid=1', false, 'Facebook post'],
  ['https://m.facebook.com/story.php?story_fbid=1', false, 'Facebook post'],
  ['https://www.facebook.com/watch/?v=1', false, 'Facebook video'],
  ['https://www.facebook.com/acme/videos/1', false, 'Facebook video'],
  ['https://www.tiktok.com/@acme', true, 'TikTok page'],
  ['https://www.tiktok.com/@acme/video/1', false, 'TikTok post'],
  ['https://medium.com/@acme', true, 'Medium page'],
  ['https://medium.com/@acme/a-story-1', false, 'Medium article'],
  ['https://acme.medium.com/', true, 'Medium page'],
  ['https://acme.medium.com/a-story-1', false, 'Medium article'],
  ['https://www.quora.com/profile/A-Person', true, 'Quora page'],
  ['https://www.quora.com/What-is-a-benefit', false, 'Quora question'],
  ['https://example.com/a', false, 'Web page'],
  ['not a link', false, 'Web page'],
])('%s', (url, isProfile, format) => expect(postLinkOf(url)).toMatchObject({ isProfile, format }))

it('httpHref lets through http and https only', () => {
  expect(httpHref('https://example.com/a')).toBe('https://example.com/a')
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://a', '//a.com', '']) expect(httpHref(bad)).toBeNull()
})
```
- [ ] **Step 3: Run it.** `npx vitest run lib/organic-social/aeo-informed/post-link.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 4: Implement** the four exports. Path parts are lowercased and empty parts dropped. A format match is tried before the profile rule.
- [ ] **Step 5: Run it.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(organic-social): read a social link's format and whether it is a profile`.

### Task 2: The leave-out list and the two settings

**Files:** Modify `adapter/ownership.ts`, `adapter/index.ts` (`AeoInformedInput`, `validate`, the `buildBrandChannels` call), `tab/setting.ts`. Test: `ownership.test.ts`, `index.test.ts`, `setting.test.ts`.

**Interfaces:**
- Produces:
```ts
export type BrandChannels = { id: string; name: string; isOwn: boolean; platforms: string[]; leaveOut?: readonly string[] }
export function buildBrandChannels(brands: PeecBrand[], channels: PeecSocialChannel[], leaveOut?: readonly string[]): BrandChannels[]
export function competitorName(channelTitle: string | null, brandName: string): string   // T6
// AeoInformedInput gains
leaveOutChannels?: readonly string[]
// AeoInformedSetting gains, defaults filled
minCompetitors: number            // 1 to 5, default 2
leaveOutChannels: string[]        // normalized, deduped, sorted; default []
```

- [ ] **Step 1: Write the failing tests.**
```ts
// ownership.test.ts
const channels = [{ brand_id: 'b', platform: 'LINKEDIN', channel_handle: 'acme' }]
const brand = [{ id: 'b', name: 'Acme', is_own: false, color: null }]
const row = (channelTitle: string) => ({ url: 'https://www.linkedin.com/posts/x', channelTitle })
it('a channel on the leave-out list has no owner; the brand and its other channels keep theirs', () => {
  const b = buildBrandChannels(brand, channels, ['Acme Cyber'])
  expect(ownerOf(row('ACME, Cyber'), b)).toBeNull()          // compared normalized
  expect(ownerOf(row('Acme Cyber Labs'), b)).toBe('b')       // whole name only
  expect(ownerOf(row('Acme'), b)).toBe('b')
})
it('without a list the brands are exactly as before', () => expect(buildBrandChannels(brand, channels)[0]).not.toHaveProperty('leaveOut'))
it('competitorName: the brand when the channel is the brand, else the channel', () => {
  expect(competitorName('ACME', 'Acme')).toBe('Acme')
  expect(competitorName('Acme Gulf', 'Acme')).toBe('Acme Gulf')
  expect(competitorName(null, 'Acme')).toBe('Acme')
})
// setting.test.ts
const on = { enabled: true, allTimeFrom: '2026-01-22' }
it('fills the defaults', () => expect(parseAeoInformedSetting(on)).toMatchObject({ kind: 'ok', setting: { minCompetitors: 2, leaveOutChannels: [] } }))
it('normalizes, dedupes and sorts the leave-out list', () =>
  expect(parseAeoInformedSetting({ ...on, leaveOutChannels: ['Zed Co', 'ACME cyber', 'Acme, Cyber'] })).toMatchObject({ setting: { leaveOutChannels: ['acme cyber', 'zed co'] } }))
it.each([
  { minCompetitors: 0 }, { minCompetitors: 6 }, { minCompetitors: 1.5 }, { minCompetitors: '2' },
  { leaveOutChannels: 'Acme' }, { leaveOutChannels: [''] }, { leaveOutChannels: ['!!'] }, { leaveOutChannels: [1] },
  { leaveOutChannels: Array.from({ length: 51 }, (_, i) => `c${i}`) },
])('refuses %o', (bad) => expect(parseAeoInformedSetting({ ...on, ...bad }).kind).toBe('malformed'))
it('still accepts design, fourthGraph and hideFourthGraph', () =>
  expect(parseAeoInformedSetting({ ...on, design: 'kit', fourthGraph: 'tiktok', hideFourthGraph: true }).kind).toBe('ok'))
// index.test.ts: end to end, the same world with and without the list
it('a left-out channel leaves the competitor table, and the gate agrees', async () => {
  const before = await getAeoInformedSocial(input(world().reader))
  const channel = before.socialsCompetitor[0].channelTitle!
  const after = await getAeoInformedSocial(input(world().reader, { leaveOutChannels: [channel] }))
  expect(before.socialsCompetitor.some((r) => r.channelTitle === channel)).toBe(true)
  expect(after.socialsCompetitor.some((r) => r.channelTitle === channel)).toBe(false)
})
```
- [ ] **Step 2: Run them.** Expected: FAIL on every new case.
- [ ] **Step 3: Implement.** `leaveOut` holds normalized names and is set only when the list isn't empty. `ownerOf` returns null when any brand's `leaveOut` holds the row's normalized title. Reasons in `setting.ts` name the key, never the value. `setting.ts` may import `normalizeName`: `ownership.ts` is pure.
- [ ] **Step 4: Run** `npx vitest run lib/organic-social/aeo-informed lib/organic-social/aeo-tab`, then `npx tsc --noEmit`. Expected: PASS. Test fixtures typed `AeoInformedSetting` gain the two defaults.
- [ ] **Step 5: Commit** `feat(organic-social): a leave-out list and a min competitors setting for the AEO tab`.

### Task 3: Lists and trend

**Files:** Create `adapter/lists.ts`, `adapter/trend.ts` and their tests. Modify `adapter/graphs.ts` (export `bucketsFor`, nothing else).

**Interfaces:**
- Consumes: Tasks 1 and 2, `SocialsRow`, `GapRow`, `bucketsFor`, `platformOf`, `ownerOf`.
- Produces: `PostRow`, `Lists`, `Trend` exactly as spec 4.2, and:
```ts
// lists.ts
export const LIST_CAP = 20
export type TitleAsk = { url: string; title: string | null; channelTitle: string | null }
export function buildLists(i: { own: SocialsRow[]; competitor: SocialsRow[]; gaps: GapRow[]; brands: BrandChannels[] }): { lists: Lists; asks: TitleAsk[] }
export function withTitles(lists: Lists, titles: ReadonlyMap<string, { title: string; titleSource: PostRow['titleSource'] }>): Lists
// trend.ts
export const TREND_COMPETITORS = 5
export function buildTrend(i: { brands: BrandChannels[]; rows: PeecUrlRow[]; chatsByDay: Map<string, number>; from: string; weeks: number; asOf: string }): Trend
export type TrendPoint = { brandId: string; series: string; isOwn: boolean; weekStart: string; weekEnd: string; value: number | null; partial: boolean }
export function flattenTrend(t: Trend): TrendPoint[]
```
`asks` holds every listed row, own then competitor then gaps, in rank order, each link once. Until Task 4 `buildLists` sets `title` to Peec's title, or the link without `https://`.

- [ ] **Step 1: Write the failing list tests.** Rows come from two small builders, `soc(url, citations, retrievals, over?)` and `gap(...)`.
```ts
it('orders by citations, then retrievals, then link', () =>
  expect(own([soc(post('b'), 5, 9), soc(post('a'), 5, 9), soc(post('c'), 5, 10), soc(post('d'), 6, 1)])).toEqual([post('d'), post('c'), post('a'), post('b')]))
it('own holds cited posts only, never a profile, and counts them all', () => {
  const { lists } = build({ own: [soc(PROFILE, 99, 99), soc(post('zero'), 0, 5), ...many(23)] })
  expect(lists.own).toHaveLength(20); expect(lists.ownTotal).toBe(23)
  expect(lists.own.map((r) => r.rank)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
})
it('competitor keeps posts with no citations, and names them by T6', () => { /* brand 'Acme', channels 'ACME' and 'Acme Gulf' */ 
  expect(build({ competitor: [soc(post('a'), 1, 1, { channelTitle: 'ACME' }), soc(post('b'), 0, 1, { channelTitle: 'Acme Gulf' })] }).lists.competitor.map((r) => r.owner)).toEqual(['Acme', 'Acme Gulf']) })
it('a repeated gap link keeps the first row in order and never adds up', () => {
  const { lists } = build({ gaps: [gap(post('a'), 2, 3), gap(post('a'), 5, 4), gap(post('b'), 3, 3)] })
  expect(lists.gaps.map((r) => [r.url, r.citations, r.retrievals])).toEqual([[post('a'), 5, 4], [post('b'), 3, 3]])
  expect(lists.gapsTotal).toBe(2)
})
it('gaps keep profiles, and hold the first 20 overall plus the first 20 of each platform, in rank order', () => {
  const { lists } = build({ gaps: [...linkedinGaps(30), ...redditGaps(25), gap('https://example.com/x', 0, 1)] }) // every Reddit row ranks after every LinkedIn row
  expect(lists.gaps).toHaveLength(41); expect(lists.gapsTotal).toBe(56)
  expect(lists.gapsByPlatform).toEqual([{ platform: 'linkedin', total: 30 }, { platform: 'reddit', total: 25 }, { platform: null, total: 1 }])
  expect(lists.gaps.map((r) => r.rank)).toEqual([...lists.gaps.map((r) => r.rank)].sort((a, b) => a - b))
  expect(lists.gaps.find((r) => r.platform === 'reddit')!.rank).toBe(31)
})
it('a link in both the competitor and the gap list is asked for once', () => {
  const { asks } = build({ competitor: [soc(post('a'), 1, 1)], gaps: [gap(post('a'), 1, 1)] })
  expect(asks.map((a) => a.url)).toEqual([post('a')])
})
it('no rows give empty lists and zero totals', () => expect(build({}).lists).toEqual({ own: [], ownTotal: 0, competitor: [], competitorTotal: 0, gaps: [], gapsTotal: 0, gapsByPlatform: [] }))
```
- [ ] **Step 2: Write the failing trend tests**, with chat rows from `urlRow`:
```ts
it('counts a chat once per brand and week, over every chat that week')            // 2 posts of one brand in 1 chat of 10: 0.1
it('the client is first, then competitors by chats used, then by name')
it('at most five competitors, and one never used is left out')
it('a week with chats and no use is 0; a week with no chats is null')
it('the client is there with every value null when never used')
it('only the five graph platforms count')                                         // a Facebook row changes nothing
it('a week that crosses asOf is partial and stops at asOf')
it("the client's values equal buildUsedAsSource for the same input")
```
Each asserts the full `series` array for its input.
- [ ] **Step 3: Run both.** Expected: FAIL, modules not found.
- [ ] **Step 4: Implement.** `gapsByPlatform` is ordered by total, then platform name, `null` last on a tie. The client's own rows show the own brand's name.
- [ ] **Step 5: Run both.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(organic-social): build the AEO post lists and the competitor trend`.

### Task 4: Titles

**Files:** Create `adapter/titles.ts`, `adapter/titles.test.ts`. Modify `adapter/peec-read.ts:8` (allowlist and header comment), `adapter/shape.ts` (`parseUrlContent`), `adapter/lists.ts` (use `baseTitle`), `adapter/test-world.ts` (`content` option). Test: `peec-read.test.ts`, `shape.test.ts`.

**Interfaces:**
- Consumes: `TitleAsk`, `PeecReader`, `PeecHttpError`, `normalizeName`.
- Produces:
```ts
export const MAX_LOOKUPS = 24
export const LOOKUP_BUDGET_MS = 20_000
export type TitleCounts = { asked: number; resolved: number; unresolved: number; failed: number }
export function cleanTitle(raw: string, channelTitle: string | null): string                     // R8 step 1
export function isOnlyHashtags(s: string): boolean
export function openingLine(content: string, peecTitle: string, channelTitle: string | null): string | null   // R8 step 3
export function baseTitle(a: TitleAsk): { title: string; titleSource: 'peec' | 'link'; needsLookup: boolean }
export function resolveTitles(asks: TitleAsk[], reader: PeecReader, budgetMs?: number): Promise<{ titles: Map<string, { title: string; titleSource: 'page' | 'opening' }>; counts: TitleCounts }>
// shape.ts
export function parseUrlContent(body: unknown): { title: string | null; content: string | null; channelTitle: string | null }
// test-world.ts: world({ content: Record<string, { title?: string | null; content?: string | null; channel_title?: string | null } | number> })  a number is a status; no entry is a 404
```

- [ ] **Step 1: Write the failing rule tests.**
```ts
it.each([
  ['A guide | Acme | LinkedIn', 'Acme', 'A guide'],
  ['A guide | Acme posted on the topic | LinkedIn', 'Acme', 'A guide'],
  ['A guide | 12 comments', null, 'A guide'],
  ['A guide | 1 comment', null, 'A guide'],
  ['Acme | LinkedIn', 'Acme', 'Acme'],                       // text must remain before a part that goes
  ['Plans | Dental', 'Acme', 'Plans | Dental'],
  ['#a #b | Acme | LinkedIn', 'Acme', '#a #b'],
])('cleanTitle %s', (raw, channel, want) => expect(cleanTitle(raw, channel)).toBe(want))
it('no Peec title is the link, with no lookup', () =>
  expect(baseTitle({ url: 'https://example.com/a', title: '  ', channelTitle: null })).toEqual({ title: 'example.com/a', titleSource: 'link', needsLookup: false }))
it('control characters go and 200 characters is the limit', () => {
  expect(baseTitle({ url: 'https://a.com', title: `a\u0000b${'x'.repeat(300)}`, channelTitle: null }).title).toBe(`ab${'x'.repeat(198)}`)
})
const PAGE = ['Accept cookies to see more of this site', 'Sign in', '[Acme](https://a.com)', '1,204 followers', '3d', 'Our new plan helps small teams save time', '#benefits #hr'].join('\n')
it('the opening line starts after the channel name', () => expect(openingLine(PAGE, '#benefits #hr', 'Acme')).toBe('Our new plan helps small teams save time'))
it('text before the hashtag on its own line counts', () => expect(openingLine('Acme\nA long enough opening line here #benefits', '#benefits', 'Acme')).toBe('A long enough opening line here'))
it('a hashtag heading at the top of the page is not the post', () => expect(openingLine(`# #benefits #hr\n${PAGE}`, '#benefits #hr', 'Acme')).toBe('Our new plan helps small teams save time'))
it.each([['no line with just the channel name', PAGE.replace('[Acme](https://a.com)', 'Acme and friends')], ['a sign-in wall', 'Sign in to continue to this website\nJoin now']])
  ('%s gives nothing, never cookie or sign-in text', (_n, page) => expect(openingLine(page, '#benefits #hr', 'Acme')).toBeNull())
it('no channel at all gives nothing', () => expect(openingLine(PAGE, '#benefits #hr', null)).toBeNull())
```
- [ ] **Step 2: Write the failing lookup tests.**
```ts
it('asks only for hashtag titles, own then competitor then gaps, and at most 24')     // 30 hashtag asks: 24 calls, in order; the rest keep their hashtags
it('sends { url, max_length: 60000 } to /sources/urls/content')
it('a good page title is resolved as page; a hashtag page title falls to the opening line, as opening')
it('a 404, and a good answer with nothing usable, are unresolved')
it.each([500, 403, 0])('status %i is failed, and the others still resolve')
it('a body of the wrong shape is failed')
it('a lookup past the budget is failed, and resolveTitles returns at the budget')     // fake timers, one reader call that never settles
it('counts add up: asked = resolved + unresolved + failed')
it('one link asked twice is looked up once')                                          // Review Focus 1: same title in both lists through withTitles
```
- [ ] **Step 3: Write the failing boundary tests.** `peec-read.test.ts`: the pinned allowlist gains exactly `/sources/urls/content`. `shape.test.ts`: `parseUrlContent({ data: { title: 'a' } })` gives nulls for the rest; `data` as an array, a string or missing throws `PeecShapeError`; a number `title` throws and the message has no value in it.
- [ ] **Step 4: Run them.** Expected: FAIL.
- [ ] **Step 5: Implement** to spec R8 and 4.4. The reader's 450 ms gate paces the calls, so 24 all start within 11 s and none needs cancelling. A 404 is `PeecHttpError` with `status === 404`. The offline trial of this exact rule is in my private folder (`rule-r8-offline.mts`, 11 of 12 real pages); run it against `titles.ts` before committing.
- [ ] **Step 6: Run them.** Expected: PASS, and the offline run still gives 11 of 12.
- [ ] **Step 7: Commit** `feat(organic-social): find a real title for a post Peec titles with hashtags only`, with the edge-case list.

### Task 5: Quiet days

**Files:** Create `adapter/quiet-days.ts` and its test. Modify `adapter/test-world.ts` (`untagged` option).

**Interfaces:**
- Produces:
```ts
export const MAX_DAY_CHECKS = 10
export type DayCheck = { day: string; rows: number | null }                      // null: the call failed
export function missingDays(windows: Window[], dayRows: PeecBrandDayRow[]): string[]   // distinct, sorted, from the first day with data
export function checkDays(days: string[], reader: PeecReader): Promise<DayCheck[]>      // [] when there are more than MAX_DAY_CHECKS
// test-world.ts: world({ untagged: Record<string, number | 'fail'> })  rows for an untagged one-day call; default 1
```

- [ ] **Step 1: Write the failing tests.**
```ts
it('lists each missing day once across windows, and none before the first day with data')
it('sends one untagged call per day: that day only, limit 1, no filters')
it('no row is 0, a row is 1, a failed call is null')
it('eleven missing days make no call')
```
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement**, with `parseUrlRows` reading the answer. **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(organic-social): tell a day Peec has nothing for from a day it lost`.

### Task 6: Wire it in, gate it, contract it

**Files:** Modify `adapter/index.ts`, `adapter/gate.ts`, `adapter/contract.ts`, `adapter/contract-yaml.ts`, `tab/load.ts` (`toTabResult` only), `docs/contracts/aeo-informed-social/**` (generated). Test: `index.test.ts`, `gate.test.ts`, `contract.test.ts`, `contract-yaml.test.ts`, `tab/aeo-lock-key-pin.test.ts`.

**Interfaces:**
- `AeoInformedResult` gains `lists: Lists` and `trend: Trend`. `Meta` gains `quietDays: string[]` and `titles: TitleCounts`. `GateRaw` gains `dayChecks: DayCheck[]`.
- `OUTPUTS` gains `post_list` and `trend_points`. `RAW` gains `url_content_response` with a new optional marker `single: true` (its `data` is one object). `CONTRACT_VERSION = '2.0.0'`.
- `AeoTabResult` still carries the old fields too, until Task 12.

- [ ] **Step 1: Write the failing gate tests.** Add to `MUTATIONS`; the file already fails if a rule has no test:

| Rule | Corruptions, each its own entry |
|---|---|
| `lists.complete` | drop the last own row; `gapsTotal += 1`; swap two `gapsByPlatform` totals; an uncited post in `own` |
| `lists.order` | swap two rows; `rank` of row 1 set to 2 |
| `lists.no-profile` | an own row's link set to a profile |
| `lists.one-per-link` | a gap row repeated |
| `lists.row` | `title = ' '`; `format = ''`; `citations += 1`; `citationRate = null` with retrievals |
| `trend.recount` | a competitor's week `+ 0.01` |
| `trend.own` | the client's week `+ 0.01` |
| `trend.series` | client second; a sixth competitor; a competitor with every value 0; the most used competitor missing |
| `meta.titles` | `asked = 25`; `resolved += 1` |

  And, separately: `view.chat-days` doesn't fire and `view.quiet-days` warns for a missing day whose check has 0 rows; `view.chat-days` fires for 1 row, for `null`, for a day with no check, and for a quiet day in the previous window whose check has a row; `quietDays` missing a quiet day of the shown window, or holding a day from another one, fires `view.chat-days`.
- [ ] **Step 2: Write the failing end-to-end tests** in `index.test.ts`: a good world returns lists and trend and passes; a hashtag title is replaced and `meta.titles` counts it; `meta.counts.requests` includes lookups and day checks; a quiet day in the shown window is in `meta.quietDays` and one in the previous window isn't; a day with sources is refused; a failed lookup still returns the view; **thin months**: no cited competitor posts, no competitor posts at all, no gaps, one own post.
- [ ] **Step 3: Write the failing contract tests.** Field lists in spec order; `contract-yaml.test.ts` expects 7 raw, 1 input and 11 outputs (19 `mode: observe`), `@2` refs, and `url_content_response` rendered with `data` as an object.
- [ ] **Step 4: Run** `npx vitest run lib/organic-social/aeo-informed`. Expected: FAIL.
- [ ] **Step 5: Implement.**
  - Order in `buildAeoInformed`: day checks after `dayRows`, tables, `buildLists`, `resolveTitles`, `withTitles`, trend. `pulledAt` is still taken when the last call has finished.
  - The gate re-derives each list from the checked tables and each trend point from `raw.chatRows`. It may call the shared link and owner rules (`postLinkOf`, `ownerOf`, `platformOf`, as it does today), never `buildLists` or `buildTrend`.
  - `no-nan` scans `lists` and `trend`. Contract rows: three lists as `post_list`, `flattenTrend(trend)` as `trend_points`, both closed.
  - YAML refs take the contract's major version instead of a fixed `@1`. Run `npx tsx scripts/gen-aeo-contract.ts` and `git rm` the `1.1.0.yaml` files.
  - Update the plain-English rule count wherever a test or doc states 50. The count is 60.
- [ ] **Step 6: Re-pin `aeo-lock-key-pin.test.ts`** for the version, with a dated comment: production has no AEO lock row and staging's saved months are pulled again (checked 2026-12-28, spec M1 and 4.7).
- [ ] **Step 7: Run** the adapter and tab folders and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 8: Commit** `feat(organic-social): gate the AEO lists, trend, titles and quiet days`, with the edge-case list.

### Task 7: Lock key, cache and storing rules

**Files:** Modify `tab/data.ts`, `tab/load.ts`. Test: `data.test.ts`, `load.test.ts`, `aeo-lock-key-pin.test.ts`.

**Interfaces:**
- `getAeoTabData` and `loadAeoTab` lose their `min` argument and read `setting.minCompetitors`. `PullArgs` gains `leaveOut: string[]`; its `min` stays. `aeoLockKey` gains `leaveOut: string[]`. Both caches are `version: 'v3'`.

- [ ] **Step 1: Write the failing tests.**
```ts
it('the key changes with the leave-out list and with minCompetitors')
it('the adapter gets the leave-out list, live and on a lock capture')
it('both live caches are version v3')
it('a locked month with a failed title lookup is served, not stored, and logs the count and no link')   // locked: false, writeLock not called
it('a locked month with an unresolved title is stored')
it('a locked month with a quiet day is stored, with one line naming the number of days')
```
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** Log lines: `lock skipped (title lookups failed) <tag> failed=N` and `quiet days stored <tag> days=N`. A live pull with failures logs `title lookups failed slug= range= failed=N`.
- [ ] **Step 4: Re-pin the lock keys** (same comment, second line). **Step 5: Run** the tab folder. Expected: PASS.
- [ ] **Step 6: Commit** `feat(organic-social): key and store AEO months by the client's own settings`.

### Task 8: Commentary keys and words

**Files:** Create `tab/actions.ts`, `tab/action-key.ts` and tests. Modify `lib/commentary/views.ts`, `lib/commentary/labels.ts`, `components/report-sections/shared/parts/registry.tsx`, `os/social-listening/analysis.tsx:211`. Test: `lib/commentary/views.test.ts`, the registry's test, `analysis` tests.

**Interfaces:**
```ts
// tab/actions.ts, pure
export const AEO_GAP_ACTION_PREFIX = 'organic-social:aeo-informed:gap:' as const
export type AeoGapActionViewKey = `${typeof AEO_GAP_ACTION_PREFIX}${string}`
export function isAeoGapActionViewKey(v: string): v is AeoGapActionViewKey      // prefix + exactly 32 of [0-9a-f]
// tab/action-key.ts, server only
export function aeoGapActionViewKey(url: string): AeoGapActionViewKey           // SHA-256 of the link, first 32 hex
// labels.ts
CommentaryLabels gains remove?: string
export const AEO_ANALYSIS_LABELS: CommentaryLabels = { title: 'Analysis', noun: 'analysis', outline: INSIGHTS_OUTLINE }
export const GAP_ACTION_LABELS: CommentaryLabels = { title: 'Recommended action', noun: 'recommended action', outline: null, remove: 'Remove action' }
```
`CommentaryViewKey` gains `AeoGapActionViewKey`. `COMMENTARY_VIEWS` is typed `Record<Exclude<CommentaryViewKey, AeoGapActionViewKey>, ...>`, since these keys have no registry row.

- [ ] **Step 1: Write the failing tests.**
```ts
const HEX = 'a'.repeat(32)
it('accepts the exact action key', () => expect(isCommentaryViewKey(`organic-social:aeo-informed:gap:${HEX}`)).toBe(true))
it.each([HEX.slice(1), `${HEX}a`, HEX.toUpperCase(), `${HEX}:recommendations`, `${HEX}\n`, 'g'.repeat(32), ''])('refuses %j', (h) =>
  expect(isCommentaryViewKey(`organic-social:aeo-informed:gap:${h}`)).toBe(false))
it('refuses the hash under another prefix', () => expect(isCommentaryViewKey(`organic-social:gap:${HEX}`)).toBe(false))
it('an action has no Recommendations key', () => expect(recommendationsViewKeyFor(`organic-social:aeo-informed:gap:${HEX}`)).toBeNull())
it('the key is stable and depends on the whole link', () => { /* same link twice equal; a different query string differs; isCommentaryViewKey true */ })
it('the top box is Analysis on this tab and Insights on every other view')            // registry, @1 and @2, for 'organic-social:aeo-informed', 'organic-social', 'peec-ai'
it("the box's remove button reads labels.remove, and 'Remove analysis' without one")
```
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run lib/commentary components/report-sections/commentary components/report-sections/shared components/report-sections/organic-social/social-listening`, then `npx tsc --noEmit`. Expected: PASS, no existing test edited.
- [ ] **Step 5: Commit** `feat(organic-social): commentary keys for recommended actions on AEO gaps`, with the edge-case list.

### Task 9: Words, tiles and the chart

**Files:** Modify `ui/copy.ts`, `ui/tiles.tsx`. Create `ui/trend-chart.tsx` (moving `drawnMarks`, `MarkLabel` and the chart styling out of `ui/graphs.tsx`) and its test. Test: `tiles.test.tsx`, new `copy.test.ts`.

**Interfaces:**
```ts
// copy.ts: every phrase in the spec's section 6 table, as constants or functions of (brand, n), and
export const countText = (n: number, one: string): string                      // '1 citation', '1,204 citations'
export const rateText = (rate: number | null): string                          // '91% citation rate'; EMPTY_MARK + ' citation rate' for null
export const aeoPct = (fraction: number): string                               // gains '<0.1%' for a share above 0 that would read 0.0%
export const listLine = (total: number, kind: 'cited posts' | 'competitor posts'): string
export const quietDaysLine = (n: number): string                               // 'Peec has no data for 1 day in this period.'
// trend-chart.tsx
export function trendSummary(t: Trend): string
export function AeoTrendChart({ trend, marks, below }: { trend: Trend; marks?: readonly AeoMark[]; below?: ReactNode })
// tiles.tsx
export function AeoTiles({ totals, previousDays }: { totals: AeoTotals; previousDays: number | null })   // always KpiTile
```

- [ ] **Step 1: Load the dataviz and frontend:brand-coherence skills** before writing the chart.
- [ ] **Step 2: Write the failing tests.** Exact strings from the spec for every function, with n = 0, 1, 20, 21 and 1,204. `aeoPct(0.0004)` is `<0.1%`, `aeoPct(0)` is `0%`, `aeoPct(1.23)` is `123%`. Three tiles in order URLs cited, Total citations, Total retrievals, label `vs. prior 30 days`, whole-percent change, none for YTD, none when the previous value is 0. Chart: title, line, note, tooltip text; one legend entry per series, client first; `NO_SOURCE_DATA` when every value is null; a mark on a week not drawn is dropped; `trendSummary` reads `Example: 7.5% in the week of Nov 1, 5.1% in the week of Nov 29.` per series, first and last week with a value, and is in the page for a screen reader; the chart and `below` share one `data-export-block`.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement.** The client's line is brand green, solid and thicker. Competitors take five palette colors from `lib/constants.ts` in list order, each with its own dash pattern, so color is never the only cue. Check the set on the kit's black surface with the dataviz validator. The partial week is named in the tooltip, as today.
- [ ] **Step 5: Run.** Expected: PASS. **Step 6: Commit** `feat(organic-social): the AEO tab's three tiles and competitor chart`.

`ui/graphs.tsx` and the old copy stay until Task 12, so the tab keeps building.

### Task 10: Posts and gaps

**Files:** Create `ui/platform-color.ts`, `ui/aeo-post-card.tsx`, `ui/owned-posts.tsx`, `ui/post-list.tsx`, `ui/gap-list.tsx`, `tab/gap-view.ts` and tests. Modify `os/social-listening/notes-panel.imports.test.ts`.

**Interfaces:**
```ts
// tab/gap-view.ts, pure
export type GapFilter = 'all' | PeecPlatform | 'web'
export const GAPS_CLOSED = 3
export function gapView(l: Pick<Lists, 'gaps' | 'gapsTotal' | 'gapsByPlatform'>, filter: GapFilter, open: boolean): { rows: PostRow[]; label: string; canToggle: boolean }
// ui/platform-color.ts, pure
export const PLATFORM_COLOR: Record<PeecPlatform, string>
export const platformColor = (p: PeecPlatform | null): string       // null is CHART_COLORS.blended
// ui
export function AeoPostCard({ post, badge }: { post: PostRow; badge?: boolean })
export function OwnedPosts({ lists, brand }: { lists: Lists; brand: string })                    // bars, then cards, or the sentence
export function PostList({ title, line, posts, open }: { title: string; line: string; posts: PostRow[]; open: boolean })
export function GapList({ lists, brand, minCompetitors, actions, hasAction, exporting }: {       // 'use client'
  lists: Pick<Lists, 'gaps' | 'gapsTotal' | 'gapsByPlatform'>; brand: string; minCompetitors: number
  actions: Record<string, ReactNode>; hasAction: boolean; exporting: boolean })                  // actions keyed by link
```

- [ ] **Step 1: Write the failing `gapView` tests.**
```ts
it('closed shows 3 of 20, and names the full count when there are more', () => expect(gapView(l91, 'all', false)).toMatchObject({ label: 'Showing 3 of 20 (top 20 of 91)', canToggle: true }))
it('open shows 20', () => expect(gapView(l91, 'all', true).rows).toHaveLength(20))
it('all is the first 20 by rank, not every row sent')                               // rows sent for a platform only are not in 'all'
it('a platform counts its own gaps and keeps each rank', () => { /* reddit: 'Showing 3 of 4', ranks 31, 32, 33 */ })
it('3 or fewer has no button', () => expect(gapView(l3, 'all', false)).toMatchObject({ label: 'Showing 3 of 3', canToggle: false }))
```
- [ ] **Step 2: Write the failing component tests.**
```ts
// card: format, title, owner and platform, '165 citations', '182 retrievals', '91% citation rate'
it('links open in a new tab with noopener noreferrer; a javascript: link is plain text')
it('markup in a title is text', () => { /* title '<img src=x onerror=alert(1)>': no img in the page, the text is */ })
it('each platform color equals CHANNEL_COLOR for the platforms both have, so they cannot drift')
it('the full title is on hover')                                                     // title attribute
it.each(['LinkedIn article', 'LinkedIn post', 'YouTube video', 'Reddit thread', 'Web page'])('%s has its own icon')
// owned posts
it('four bars, the first full width, each citations over the first'); it('"Top 2 posts" when there are two')
it('no cited posts: the sentence, no bars, no cards')
// post list
it('closed on the page, open when asked, and every card is a data-export-block')
// gap list
it('picking a platform goes back to three rows')                                     // Review Focus 3: open, choose Reddit, 3 rows
it('the filter lists only platforms with gaps; no gaps: the sentence and no filter')
it('exporting: 20 rows over all platforms, filter and button data-export-hide, each row data-export-row')
it('the line names a recommended action only when hasAction')
it('the filter and the button work from the keyboard, and the count is announced')   // labelled select, button, aria-live
// imports
it('the gap list and the trend chart never load the database client or node:crypto in the browser')
```
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement**, on the kit's classes and tokens. Icons by the format's last word from `lucide-react`: article `FileText`, post `MessageSquareText`, video, reel and Short `CirclePlay`, thread and question `MessagesSquare`, page `Globe`. The cover takes `platformColor`. It can't import `CHANNEL_COLOR`: `os/trends.tsx` is a browser module, so a server-rendered card would get a reference and no color, and that file is on every other tab's path, so it stays untouched. Titles clamp at two lines on the page and print in full in the PDF. Four cards across on desktop, two on a tablet, one on a phone.
- [ ] **Step 5: Run.** Expected: PASS. **Step 6: Commit** `feat(organic-social): the AEO tab's post cards, lists and gap list`.

### Task 11: Recommended actions

**Files:** Create `ui/gap-actions.tsx`, `ui/gap-actions.test.tsx`.

**Interfaces:**
- Consumes: Task 8's key and labels, `getCommentaryForViewPrefix`, `monthlyCommentary`, `SlAnalysis`, `clientMonthEntry`, `visibleEntries`, `monthOfEntry`, `AeoViewer`.
- Produces:
```ts
export async function aeoGapActions(i: { client: { id: string; slug: string; dashSocialConfig?: unknown }; slug: string; viewer: AeoViewer; servedRange: string; urls: readonly string[] }):
  Promise<{ nodes: Record<string, ReactNode>; hasAction: boolean }>
```

- [ ] **Step 1: Write the failing tests**, on the pattern of `graph-boxes.test.tsx`:
```ts
it('one read by the action prefix, however many gaps')
it('staff who can edit get "Add recommended action" on every gap')
it.each(['a client', 'Preview as client', 'the PDF'])('%s sees an approved action and never a draft or a button')
it("an entry of another month doesn't show")
it('hasAction is true with one approved action on show, false with only drafts')
it('a month clients cannot open yet: staff see it and hasAction is true; exporting, it is data-export-hide and hasAction is false')   // Review Focus 4
it('a failed read gives no nodes and one log line with the slug, never a link')
```
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** A cell a client has nothing in carries `data-export-hide`, as `ChartBoxCell` does; don't use `ChartBoxCell` itself, it adds `.tight`. At most 180 boxes: `gaps` is the first 20 of each of at most nine platform groups, and the first 20 overall are among them. State that ceiling in the file.
- [ ] **Step 4: Run.** Expected: PASS. **Step 5: Commit** `feat(organic-social): the team writes a recommended action on each AEO gap`.

### Task 12: Switch the tab over

**Files:** Create `ui/sources-panel.tsx`. Modify `ui/section.tsx`, `ui/controls.tsx`, `ui/graph-boxes.tsx` (called for `used_as_source_all` only, no code change expected), `tab/load.ts`, `tab/params.ts`, `tab/graph-titles.ts`, `os/index.tsx`, `os/parts/version-parity.ts` (comment) and its test, `components/export-pdf-button.tsx`, `components/export/report-element.tsx`, `lib/export/{request,bulk}.ts`, the dashboard, portal and export report pages. Delete the files listed under Files.

**Interfaces:**
- `AeoTabResult = Pick<AeoInformedResult, 'lists' | 'trend' | 'totals' | 'meta'>`.
- `AeoInformedSection` loses `aeoMin`. `AeoViewSettings` loses `min`. `parseAeoMin`, `AeoMinControl` and `drawnGraphIds` go.
- `SourcesPanel()` is a closed `<details>` with the spec's text, `data-export-hide`.

- [ ] **Step 1: Rewrite `section.test.tsx`'s failing expectations.**
```ts
it('in order: controls, visibility (tiles, chart, own posts, additional posts), opportunities (gaps, top five, competitor posts)')
it('Visibility and Opportunities links reach their sections')                         // href="#aeo-visibility", "#aeo-opportunities"
it('the top five are cited posts only; with none, the sentence, and the competitor list still shows')
it('the quiet-day line shows for a day in the shown window, and not for one in the previous window')
it('a month before designFrom: the kit look and the glow, no notes, boxes or actions')
it('a month from designFrom, with a viewer: notes and one box under the chart, and actions')
it('notes and the box keep their stored keys')                                        // 'aeo-used-as-source', '<range>:used-as-source'
it('YTD and All time show no change'); it('a locked and a live result render the same way')
it('exporting: lists open, no section is itself a data-export-block, headings keep with next')
it.each(['not started', 'before data', 'no chats', 'timeout', 'error'])('%s reads as it does today')
it("a failed notes, box or action read still draws the page")
```
- [ ] **Step 2: Update the route and export tests.** `aeomin=4` in the URL, or `aeoMin: 4` in an export request, is accepted and changes nothing: the read gets the setting's value (Review Focus 5). The Suspense key is `:aeo=<range>`.
- [ ] **Step 3: Run** the AEO, export and route tests. Expected: FAIL.
- [ ] **Step 4: Implement.** Rewrite `kit.test.tsx` (its old-look cases go, its glow, spacing and note-mark cases stay), `controls.test.tsx`, `params.test.ts` and `graph-titles.test.ts` for what's left, and point `notes-panel.imports.test.ts`'s graphs case at `trend-chart.tsx`. In `section.tsx`, `kit.root` and `GlowMark` always; `const editing = kitActive(client, monthKey)` decides notes, boxes and actions. Note weeks come from `trend.weeks`. Empty sentences use `NoData`. Then delete the old files, the old copy and `version-parity.test.tsx`'s AEO table case.
- [ ] **Step 5: Check nothing is left.** `grep -rniE "aeomin|AeoTable|capRows|AeoGraphs|drawnGraphIds|parseAeoMin" app components lib --include='*.ts' --include='*.tsx'` finds only the tests that prove `aeomin` is ignored.
- [ ] **Step 6: Run** `npx vitest run`, `npx tsc --noEmit`, `npm run check:rsc`, `npx eslint` on the changed folders. Expected: all clean.
- [ ] **Step 7: Commit** `feat(organic-social): the AEO tab takes the concept's layout`, with the edge-case list.

### Task 13: Prove it, document it, open it for review

**Files:** Modify `adapter/ENGINEERS.md`, `docs/contracts/aeo-informed-social/README.md`, `README.md:32`, the AEO entries in `CLAUDE.md`, PR #861's body. Private: `golden-run.mts` in my concept folder.

- [ ] **Step 1: Golden run, read only.** `golden-run.mts` calls the real adapter for the concept's month, twice.
  - With full data: the 3 tiles and their changes, and citations, retrievals and rate on all 35 of the concept's rows.
  - With the rules fed only the 14 rows per table our PDF printed: its 5 orders exactly, and its 13 and 8 formats.

  Expected: every line `ok`. A number Peec has since revised is reported to me with both values, never waved through.
- [ ] **Step 2: See it.** Run the app locally and look at the tab in the browser at 1440, 834 and 390 px, MoM, YTD and All time, staff and Preview as client, beside the concept. The dev database has no client on this tab, so this needs my yes for a dev-only setting first; without it, the look happens on staging.
- [ ] **Step 3: Docs.** The new outputs, rules (60), Peec path, settings, the "add the keys only once the code is live" order, and edges 14 and 16 as follow-ups. Close the `CLAUDE.md` entries this makes obsolete.
- [ ] **Step 4: Prove the merge.** `git merge-tree` against `dev` and every open PR into it, both orders for #646 and #843.
- [ ] **Step 5: Full run** after merging today's `dev` in: suite, `tsc`, `check:rsc`. The diff touches no test of another tab. The snapshot check of Renaissance's other tabs runs before and after the staging promotion (spec 9 and 10). Post the raw output on #861 with the self-review.
- [ ] **Step 6: Hand over.** Every CI check green, `self-reviewed` label, out of draft, then the review request to Paul for my yes.

Rollout after approval is spec section 10. It is not part of this plan.

## Accepted, on purpose

| Item | Why |
|---|---|
| A link whose lookup always fails keeps its month from being stored | It is pulled again each view and logged each time, so it can be found. Hashtags saved forever are worse |
| Up to 20 s of lookups inside the PDF's 30 s limit | Only on a view nobody has opened yet. The pull still finishes for the cache, so the next export works |
| A lookup cut off at 20 s keeps running | It is one read, and nothing waits for it |
| The lists repeat the cards above them | The concept does the same |
| The top box keeps its old look before `designFrom` | It is the shared box, on its own rule |
