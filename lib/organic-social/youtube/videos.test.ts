// lib/organic-social/youtube/videos.test.ts
// The YouTube posts getter (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.5): one CONTENT request ranked by
// TOTAL_VIDEO_VIEWS, Dash's DESC order kept; top is the first six, lowest the last six reversed. Synthetic answers only.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const { dashClientFor, getContent } = vi.hoisted(() => ({ dashClientFor: vi.fn(), getContent: vi.fn() }))
vi.mock('../base', async (importOriginal) => ({ ...(await importOriginal<typeof import('../base')>()), dashClientFor }))
const { fetchTopContentFrozen } = vi.hoisted(() => ({ fetchTopContentFrozen: vi.fn(async () => []) }))
vi.mock('../frozen', () => ({ fetchTopContentFrozen }))

import { moreStats } from './contract'
import { getYoutubeVideoAnswer, toTopContentPost, youtubeLists, type YoutubeVideo } from './videos'
import { graphPosts } from '../graph-posts'

const BRAND = 7
const RANGE = 'custom:2026-11-01,2026-11-30'
const raw = (id: number, views: number, extra: Record<string, unknown> = {}) => ({
  id, source: 'YOUTUBE', type: 'VIDEO', source_created_at: '2026-11-03T23:30:00+00:00',
  image: { sizes: { medium_square: { url: `https://cdn.example.com/m${id}.jpg` }, original: { url: `https://cdn.example.com/o${id}.jpg` } } },
  youtube: {
    ...Object.fromEntries(moreStats().map((e) => [e.source.field!.replace('youtube.', ''), null])),
    views, engagements: views / 10, avg_view_duration: 30.5, duration: 61, is_short: false, title: `Video ${id}`,
    caption: `Video ${id} The description`, youtube_link: `https://youtube.com/watch?v=${id}`,
    card_click_rate: 0.012, likes: 9, est_seconds_watched: 1200, ...extra,
  },
})
const answer = (posts: unknown[], brand: Record<string, unknown> | null = { name: 'Brand Name', avatar: 'https://cdn.example.com/a.jpg', data_type: 'BRAND' }) =>
  ({ data: { content: posts, ...(brand ? { [String(BRAND)]: brand } : {}) } })

beforeEach(() => {
  dashClientFor.mockReset(); getContent.mockReset(); fetchTopContentFrozen.mockClear()
  dashClientFor.mockResolvedValue({ client: { getContent }, brandId: BRAND, channels: ['INSTAGRAM', 'YOUTUBE'] })
})

describe('getYoutubeVideoAnswer', () => {
  test('one CONTENT request: TOTAL_VIDEO_VIEWS, DESC, limit 500, the T04 month window', async () => {
    getContent.mockResolvedValue(answer([]))
    await getYoutubeVideoAnswer('s1', RANGE)
    expect(getContent).toHaveBeenCalledTimes(1)
    expect(getContent.mock.calls[0][0]).toEqual({ brandId: BRAND, channel: 'YOUTUBE', metric: 'TOTAL_VIDEO_VIEWS',
      startDate: '2026-11-01T04:00:00Z', endDate: '2026-11-30T04:00:00Z', limit: 500, sortOrder: 'DESC' })
  })

  test('maps every field from the contract paths, in Dash order', async () => {
    getContent.mockResolvedValue(answer([raw(2, 900), raw(1, 40, { is_short: true })]))
    const [a, b] = await getYoutubeVideoAnswer('s2', RANGE)
    expect(a).toMatchObject({
      id: 2, views: 900, engagements: 90, avgViewDuration: 30.5, length: 61, isShort: false,
      caption: 'Video 2 The description', publishedAt: '2026-11-03T23:30:00+00:00', thumbnail: 'https://cdn.example.com/m2.jpg',
      url: 'https://youtube.com/watch?v=2', account: { name: 'Brand Name', avatar: 'https://cdn.example.com/a.jpg' },
    })
    expect(b.id).toBe(1)
    expect(b.isShort).toBe(true)
  })

  // Dash sends source_created_at with no offset; it is UTC (the golden check, 2026-12-14: 14:00:14 from Dash is 09:00:14 New
  // York in the dashboard's own export). Left bare, a browser reads it as its own local time.
  test('a publish time with no offset is marked UTC; one with an offset is kept as sent', async () => {
    getContent.mockResolvedValue(answer([{ ...raw(5, 9), source_created_at: '2026-12-10T14:00:14' }, raw(6, 3)]))
    const [a, b] = await getYoutubeVideoAnswer('s9', RANGE)
    expect(a.publishedAt).toBe('2026-12-10T14:00:14Z')
    expect(b.publishedAt).toBe('2026-11-03T23:30:00+00:00')
  })

  test('every More stats key is present; a null stays null; percentages keep the fraction', async () => {
    getContent.mockResolvedValue(answer([raw(3, 10)]))
    const [v] = await getYoutubeVideoAnswer('s3', RANGE)
    expect(Object.keys(v.more).sort()).toEqual(moreStats().map((e) => e.id).sort())
    expect(v.more.M1).toBe(0.012)
    expect(v.more.M11).toBe(9)
    expect(v.more.M9).toBe(1200)
    expect(v.more.M2).toBeNull()
    expect(v.more.M17).toBeNull()
  })

  test('no account name or avatar, no thumbnail, no link: nulls, never a guess', async () => {
    getContent.mockResolvedValue(answer([{ ...raw(4, 5), image: null, youtube: { ...raw(4, 5).youtube, engagements: null, avg_view_duration: null, duration: null, is_short: null, caption: null, youtube_link: null } }], { name: null, avatar: null }))
    const [v] = await getYoutubeVideoAnswer('s4', RANGE)
    expect(v).toMatchObject({ views: 5, engagements: null, avgViewDuration: null, length: null, isShort: false,
      caption: '', thumbnail: null, url: null, account: { name: null, avatar: null } })
  })

  // PR 779 review: nothing draws the title apart from the caption, which starts with it, so it is not read.
  test('the title is not carried', async () => {
    getContent.mockResolvedValue(answer([raw(2, 9)]))
    expect(Object.keys((await getYoutubeVideoAnswer('s10', RANGE))[0])).not.toContain('title')
  })

  test('videos out of view order are refused, since both lists are read off the order', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    getContent.mockResolvedValue(answer([raw(1, 5), raw(2, 9)]))
    await expect(getYoutubeVideoAnswer('s11', RANGE)).rejects.toThrow('element=V1 field=youtube.views rule=order')
    error.mockRestore()
  })

  test('an empty answer is an empty list', async () => {
    getContent.mockResolvedValue({ data: { content: [] } })
    expect(await getYoutubeVideoAnswer('s5', RANGE)).toEqual([])
  })

  test('a full 500 logs the cap with the slug and month', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    getContent.mockResolvedValue(answer(Array.from({ length: 500 }, (_, i) => raw(i + 1, 1000 - i))))
    await getYoutubeVideoAnswer('s6', RANGE)
    expect(warn).toHaveBeenCalledWith('[organic-social] youtube videos capped slug=s6 month=2026-11')
    warn.mockRestore()
  })

  test('a failed request throws (the part shows its fallback card)', async () => {
    getContent.mockRejectedValue(new Error('503'))
    await expect(getYoutubeVideoAnswer('s7', RANGE)).rejects.toThrow('503')
  })
})

describe('youtubeLists', () => {
  const v = (id: number): YoutubeVideo => ({ id } as YoutubeVideo)
  test('top is the first six in Dash order; lowest is the last six, lowest first', () => {
    const vids = Array.from({ length: 10 }, (_, i) => v(i + 1))
    const { top, lowest } = youtubeLists(vids)
    expect(top.map((x) => x.id)).toEqual([1, 2, 3, 4, 5, 6])
    expect(lowest.map((x) => x.id)).toEqual([10, 9, 8, 7, 6, 5])
  })
  test('four videos: all four in each, in opposite orders', () => {
    const { top, lowest } = youtubeLists([v(1), v(2), v(3), v(4)])
    expect(top.map((x) => x.id)).toEqual([1, 2, 3, 4])
    expect(lowest.map((x) => x.id)).toEqual([4, 3, 2, 1])
  })
  test('empty: two empty lists', () => {
    expect(youtubeLists([])).toEqual({ top: [], lowest: [] })
  })
  test('ties keep Dash order (no resort)', () => {
    const tie = [{ id: 9, views: 5 }, { id: 3, views: 5 }] as YoutubeVideo[]
    expect(youtubeLists(tie).top.map((x) => x.id)).toEqual([9, 3])
  })
})

describe('toTopContentPost', () => {
  test('the UTC day, the thumbnail as the creative, engagements for the peak match', async () => {
    getContent.mockResolvedValue(answer([raw(5, 300)]))
    const [v] = await getYoutubeVideoAnswer('s8', RANGE)
    expect(toTopContentPost(v)).toEqual({
      id: 5, channel: 'YOUTUBE', platform: 'YouTube', publishedAt: '2026-11-03', caption: 'Video 5 The description',
      url: 'https://youtube.com/watch?v=5', mediaType: 'VIDEO', mediaGroup: null,
      creative: { kind: 'image', thumb: 'https://cdn.example.com/m5.jpg', full: 'https://cdn.example.com/m5.jpg' },
      metrics: { effectiveness: null, engagementRate: null, engagements: 30, impressions: 300 }, sourceType: 'organic',
    })
  })
})

describe('graphPosts on YouTube', () => {
  test('every video of the month, through the YouTube getter, one CONTENT call; other channels unchanged', async () => {
    getContent.mockResolvedValue(answer(Array.from({ length: 14 }, (_, i) => raw(i + 1, 100 - i))))
    const posts = await graphPosts('s9', RANGE, 'YOUTUBE')
    expect(posts).toHaveLength(14)
    expect(posts[0].channel).toBe('YOUTUBE')
    expect(getContent).toHaveBeenCalledTimes(1)
    expect(fetchTopContentFrozen).not.toHaveBeenCalled()
    await graphPosts('s9', RANGE, 'INSTAGRAM')
    expect(fetchTopContentFrozen).toHaveBeenCalledTimes(1)
  })
})
