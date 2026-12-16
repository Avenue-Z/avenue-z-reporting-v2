// The YouTube tab's video lists (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.5, elements V1, V2, C1 to
// C11, M1 to M17): two kit blocks of cards with YouTube's own metrics, badges, byline, New York time and More stats.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, within } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'

vi.mock('@/app/actions/organic-social', () => ({ setDesignationAction: vi.fn(async () => ({ ok: true })) }))
const { getYoutubeVideoAnswer } = vi.hoisted(() => ({ getYoutubeVideoAnswer: vi.fn() }))
vi.mock('@/lib/organic-social/youtube/videos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/organic-social/youtube/videos')>()), getYoutubeVideoAnswer,
}))
const { fetchTopContentFrozenWithAuthors } = vi.hoisted(() => ({ fetchTopContentFrozenWithAuthors: vi.fn() }))
vi.mock('@/lib/organic-social/top-content-authors', () => ({ fetchTopContentFrozenWithAuthors }))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn(async () => null) }))

import { moreStats } from '@/lib/organic-social/youtube/contract'
import type { YoutubeVideo } from '@/lib/organic-social/youtube/videos'
import { CONTENT_HEIGHT } from '@/lib/export/render-pdf'
import { ExportModeProvider } from '@/components/export/export-mode'
import { YoutubeVideoLists, publishedLabel, lengthLabel } from './youtube-videos'
import { topContentV4 } from './parts/posts-kit'
import { FIXTURE_ORGANIC_SOCIAL_CTX } from './parts/__fixtures__/organic-social-ctx'
import pk from './posts-kit.module.css'
import kit from './design/kit.module.css'

const video = (id: number, extra: Partial<YoutubeVideo> = {}): YoutubeVideo => ({
  id, views: 1000 * id, engagements: 10 * id, avgViewDuration: 754, length: 754, isShort: false,
  caption: `Video ${id} description`, publishedAt: '2026-11-03T14:05:00Z', thumbnail: `https://cdn.example.com/${id}.jpg`,
  url: `https://youtube.com/watch?v=${id}`, account: { name: 'Brand Name', avatar: 'https://cdn.example.com/a.jpg' },
  more: Object.fromEntries(moreStats().map((e) => [e.id, null])), ...extra,
})
const TEN = Array.from({ length: 10 }, (_, i) => video(10 - i))
/** The title row of printed cards without its More stats rows, and one stat row, as Chromium lays them out (px). */
const PRINTED_ROW_WITHOUT_STATS = 445
const PRINTED_STAT_ROW = 15
const blocks = (el: HTMLElement) => [...el.querySelectorAll('[data-yt-list]')] as HTMLElement[]
/** Each card's wrapper (it carries the id); the kit frame is checked inside it. */
const cardsOf = (b: HTMLElement) => [...b.querySelectorAll('[data-post-id]')] as HTMLElement[]

describe('YoutubeVideoLists', () => {
  test('two blocks with the outline titles, six kit cards each: top in Dash order, lowest from the end', () => {
    const el = render(<YoutubeVideoLists videos={TEN} look="kit" />).container
    const [top, low] = blocks(el)
    expect(within(top).getByRole('heading').textContent).toBe('Top Performing Posts')
    expect(within(low).getByRole('heading').textContent).toBe('Lowest Performing Posts')
    expect(cardsOf(top).map((c) => c.getAttribute('data-post-id'))).toEqual(['10', '9', '8', '7', '6', '5'])
    expect(cardsOf(top).every((c) => c.querySelector(`.${pk.frame}`))).toBe(true)
    expect(cardsOf(low).map((c) => c.getAttribute('data-post-id'))).toEqual(['1', '2', '3', '4', '5', '6'])
  })

  test("a card: YouTube's three metrics, length badge, account, New York time, link; no organic toggle", () => {
    const el = render(<YoutubeVideoLists videos={[video(3)]} look="kit" />).container
    const card = cardsOf(blocks(el)[0])[0]
    const rows = [...card.querySelectorAll('[data-metric]')].map((li) => [li.getAttribute('data-metric'), li.textContent])
    expect(rows).toEqual([['avgViewDuration', 'Avg. View Duration12m:34s'], ['engagements', 'Engagements30'], ['views', 'Video Views3,000']])
    expect(within(card).getByText('12:34')).toBeTruthy()
    expect(card.querySelector('[aria-label="Short"]')).toBeNull()
    expect(card.querySelector('[aria-label="Video"]')).not.toBeNull()
    expect(within(card).getByText('Nov 3, 2026 9:05 AM')).toBeTruthy()
    expect(within(card).getByText('Brand Name')).toBeTruthy()
    expect(card.querySelector('img[src="https://cdn.example.com/a.jpg"]')).not.toBeNull()
    expect(card.querySelector('a[href="https://youtube.com/watch?v=3"]')).not.toBeNull()
    expect(card.textContent).not.toMatch(/Organic|Influencer/)
  })

  test('the Shorts icon only on a Short', () => {
    const el = render(<YoutubeVideoLists videos={[video(1, { isShort: true }), video(2)]} look="kit" />).container
    expect(el.querySelectorAll('[aria-label="Short"]').length).toBe(2) // the one Short, in both lists
    expect(el.querySelectorAll('[aria-label="Video"]').length).toBe(2)
  })

  test('More stats: a closed details with all 17 rows in contract order, formatted, a blank mark for null', () => {
    const more = { ...video(1).more, M1: 0.0123, M2: 1234, M9: 3725, M17: 1.2475 }
    const el = render(<YoutubeVideoLists videos={[video(1, { more })]} look="kit" />).container
    const d = blocks(el)[0].querySelector('details')!
    expect(d.open).toBe(false)
    expect(d.querySelector('summary')!.textContent).toBe('More stats')
    const rows = [...d.querySelectorAll('[data-more]')]
    expect(rows.map((r) => r.getAttribute('data-more'))).toEqual(moreStats().map((e) => e.id))
    const val = (id: string) => d.querySelector(`[data-more="${id}"] dd`)!.textContent
    expect(val('M1')).toBe('1.23%') // two decimals, as the outline's export prints them
    expect(val('M2')).toBe('1,234')
    expect(val('M9')).toBe('1h:2m')
    expect(val('M17')).toBe('124.75%')
    expect(val('M3')).toBe('—')
    expect(d.querySelector('[data-more="M1"] dt')!.textContent).toBe('Card Click Rate')
  })

  test('in the PDF export More stats print open', () => {
    const el = render(<ExportModeProvider><YoutubeVideoLists videos={[video(1)]} look="kit" /></ExportModeProvider>).container
    expect([...el.querySelectorAll('details')].every((d) => d.open)).toBe(true)
    expect(el.querySelectorAll('details').length).toBe(2)
  })

  // Measured in Chromium, 2026-12-15: at 4:3 with spaced stat rows a row of cards was 790px tall on a 739px page, so every
  // row left its last lines on a page of their own. jsdom has no layout, so this pins what makes the row fit.
  test('in the PDF export a row of cards fits one page: a 16:9 thumbnail and unspaced stat rows', () => {
    const el = render(<ExportModeProvider><YoutubeVideoLists videos={[video(1)]} look="kit" /></ExportModeProvider>).container
    const card = cardsOf(blocks(el)[0])[0]
    expect(card.querySelector('img[src="https://cdn.example.com/1.jpg"]')!.className).toContain('aspect-video')
    expect(card.querySelector('dl')!.className).not.toContain('space-y')
    expect(PRINTED_ROW_WITHOUT_STATS + moreStats().length * PRINTED_STAT_ROW).toBeLessThanOrEqual(CONTENT_HEIGHT)
  })

  test('in the PDF export a video with no thumbnail keeps the same 16:9 height', () => {
    const el = render(<ExportModeProvider><YoutubeVideoLists videos={[video(1, { thumbnail: null })]} look="kit" /></ExportModeProvider>).container
    const box = within(cardsOf(blocks(el)[0])[0]).getByText('creative no longer available')
    expect(box.className).toContain('aspect-video')
  })

  test('in the PDF export the thumbnail is the whole picture: asked for by width, never cropped by the image service', () => {
    const src = 'https://images.dashsocial.com/abc=?w=640&h=640&fit=cover'
    const el = render(<ExportModeProvider><YoutubeVideoLists videos={[video(1, { thumbnail: src })]} look="kit" /></ExportModeProvider>).container
    const img = cardsOf(blocks(el)[0])[0].querySelector('img[src^="https://images.dashsocial.com/abc="]')!
    expect(Object.fromEntries(new URL(img.getAttribute('src')!).searchParams)).toEqual({ w: '640', format: 'jpeg', quality: '70' })
  })

  test('in the PDF export a long web address in a caption wraps instead of being cut at the card edge', () => {
    const el = render(<ExportModeProvider><YoutubeVideoLists videos={[video(1, { caption: `https://example.com/${'a'.repeat(90)}` })]} look="kit" /></ExportModeProvider>).container
    expect(cardsOf(blocks(el)[0])[0].querySelector('p.line-clamp-3')!.className).toContain('break-words')
  })

  // The kit sizes every svg under it to its box (kit.module.css `.root svg`), which drew the 12px badge icon at 24px.
  test.each([[false, 'Video'], [true, 'Short']])('the badge icon keeps its 12px size inside the kit (short: %s)', (isShort, name) => {
    const el = render(<YoutubeVideoLists videos={[video(1, { isShort })]} look="kit" />).container
    const icon = cardsOf(blocks(el)[0])[0].querySelector<SVGElement>(`[aria-label="${name}"]`)!
    expect([icon.style.width, icon.style.height]).toEqual(['12px', '12px'])
  })

  test('on screen nothing changes: a square thumbnail and spaced stat rows', () => {
    const card = cardsOf(blocks(render(<YoutubeVideoLists videos={[video(1)]} look="kit" />).container)[0])[0]
    expect(card.querySelector('img[src="https://cdn.example.com/1.jpg"]')!.className).toContain('aspect-square')
    expect(card.querySelector('dl')!.className).toContain('space-y-0.5')
  })

  test('no videos: each block shows the empty state', () => {
    const el = render(<YoutubeVideoLists videos={[]} look="kit" />).container
    for (const b of blocks(el)) expect(b.textContent).toContain('No data for this period.')
  })

  test('labels', () => {
    expect(publishedLabel('2026-11-03T14:05:00Z')).toBe('Nov 3, 2026 9:05 AM')
    expect(publishedLabel('2026-07-04T00:30:00+00:00')).toBe('Jul 3, 2026 8:30 PM')
    expect(publishedLabel('')).toBe('')
    expect(lengthLabel(754)).toBe('12:34')
    expect(lengthLabel(31)).toBe('0:31')
    expect(lengthLabel(3725)).toBe('1:02:05')
    expect(lengthLabel(null)).toBeNull()
  })
})

describe('top-content@4 on the YouTube tab', () => {
  const r = { id: 'x', version: 0, label: 'x' } as never
  const draw = async (ctx: object) => {
    const k = (topContentV4.render(ctx as never, r) as ReactElement<{ children: ReactElement<Record<string, unknown>> }>).props.children
    return render(<>{await (k.type as (p: object) => Promise<ReactNode>)(k.props)}</>).container
  }
  beforeEach(() => { getYoutubeVideoAnswer.mockReset(); fetchTopContentFrozenWithAuthors.mockReset() })

  test('reads the YouTube answer and draws both lists in the kit block; never the shared Top Content read', async () => {
    getYoutubeVideoAnswer.mockResolvedValue(TEN)
    const el = await draw({ ...FIXTURE_ORGANIC_SOCIAL_CTX, channel: 'YOUTUBE', dateRange: 'custom:2026-11-01,2026-11-30' })
    expect(getYoutubeVideoAnswer).toHaveBeenCalledWith(FIXTURE_ORGANIC_SOCIAL_CTX.clientSlug, 'custom:2026-11-01,2026-11-30')
    expect(fetchTopContentFrozenWithAuthors).not.toHaveBeenCalled()
    expect(el.firstElementChild!.className).toContain(kit.root)
    expect(blocks(el)).toHaveLength(2)
    expect(cardsOf(blocks(el)[0])).toHaveLength(6)
  })

  test('a failed read shows the fallback card', async () => {
    getYoutubeVideoAnswer.mockRejectedValue(new Error('503'))
    const el = await draw({ ...FIXTURE_ORGANIC_SOCIAL_CTX, channel: 'YOUTUBE', dateRange: 'custom:2026-11-01,2026-11-30' })
    expect(el.textContent).toContain("Couldn't load this section.")
  })
})
