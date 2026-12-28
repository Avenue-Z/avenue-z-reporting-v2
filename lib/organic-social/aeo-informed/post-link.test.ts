// lib/organic-social/aeo-informed/post-link.test.ts
// Every link shape the spec's R3 and R6 name (docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md, 4.3), with made-up links.
import { expect, it } from 'vitest'
import { PLATFORM_LABEL, httpHref, platformLabel, postLinkOf } from './post-link'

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

it('names the platform, and calls a link on none of the eight Web', () => {
  expect(postLinkOf('https://www.linkedin.com/posts/x').platform).toBe('linkedin')
  expect(postLinkOf('https://example.com/a').platform).toBeNull()
  expect(platformLabel('tiktok')).toBe('TikTok')
  expect(platformLabel(null)).toBe('Web')
  expect(Object.values(PLATFORM_LABEL).sort()).toEqual(['Facebook', 'Instagram', 'LinkedIn', 'Medium', 'Quora', 'Reddit', 'TikTok', 'YouTube'])
})
