// lib/organic-social/youtube/ungated-getters.test.ts
// PR 779 review: the older tiles and posts parts read Dash through getters with no contract check. They refuse YouTube, so a
// client whose parts are not the ones the tab was built with gets an error card and a log line, never an unchecked number.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const { dashClientFor, getReportsData, getContent } = vi.hoisted(() => ({ dashClientFor: vi.fn(), getReportsData: vi.fn(), getContent: vi.fn() }))
vi.mock('../base', async (importOriginal) => ({ ...(await importOriginal<typeof import('../base')>()), dashClientFor }))

import { getPlatformHeadlines } from '../headlines'
import { fetchTopContent } from '../top-content'

const RANGE = 'custom:2026-11-01,2026-11-30'
let error: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
  getReportsData.mockReset(); getContent.mockReset(); dashClientFor.mockReset()
  getReportsData.mockResolvedValue({ data: { 7: { metrics: {} } } }); getContent.mockResolvedValue({ data: { content: [] } })
  dashClientFor.mockResolvedValue({ client: { getReportsData, getContent }, brandId: 7, channels: ['FACEBOOK', 'YOUTUBE'] })
})
afterEach(() => error.mockRestore())

test('both refuse YouTube before any request, and say which part to pin', async () => {
  await expect(getPlatformHeadlines('yt', RANGE, null, 'YOUTUBE')).rejects.toThrow('platform-headlines')
  await expect(fetchTopContent('yt', RANGE, 'YOUTUBE')).rejects.toThrow('top-content')
  expect(getReportsData).not.toHaveBeenCalled()
  expect(getContent).not.toHaveBeenCalled()
  expect(error.mock.calls.map((c: unknown[]) => c.join(' '))).toEqual([
    '[organic-social] youtube part failed slug=yt channel=YOUTUBE part=platform-headlines status=unchecked-part-version',
    '[organic-social] youtube part failed slug=yt channel=YOUTUBE part=top-content status=unchecked-part-version',
  ])
})

test('Facebook and Overview for the same client are served as before', async () => {
  await getPlatformHeadlines('yt', RANGE, null, null)
  await fetchTopContent('yt', RANGE, 'FACEBOOK')
  await fetchTopContent('yt', RANGE, null)
  expect(getReportsData).toHaveBeenCalledTimes(1)
  expect(getContent).toHaveBeenCalledTimes(2)
  expect(error).not.toHaveBeenCalled()
})
