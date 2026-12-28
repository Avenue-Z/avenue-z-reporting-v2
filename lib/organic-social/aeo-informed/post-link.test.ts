// lib/organic-social/aeo-informed/post-link.test.ts
// Every link shape the spec's R3 and R6 name (docs/superpowers/specs/2026-12-28-aeo-tab-concept-rebuild.md, 4.3), with made-up links.
import { expect, it } from 'vitest'
import { PLATFORM_LABEL, httpHref, platformLabel, postLinkOf } from './post-link'

it.each([
  // [link, isPost, format]
  ['https://www.linkedin.com/company/acme', false, 'LinkedIn page'],
  ['https://www.linkedin.com/in/a-person/', false, 'LinkedIn page'],
  ['https://www.linkedin.com/pulse/a-guide-acme-x1', true, 'LinkedIn article'],
  ['https://www.linkedin.com/posts/acme_benefits-activity-1', true, 'LinkedIn post'],
  ['https://www.linkedin.com/feed/update/urn:li:activity:1', true, 'LinkedIn post'],
  ['https://www.linkedin.com/newsletters/acme-1', false, 'LinkedIn page'],      // no format matches: a page, not a post
  ['https://www.youtube.com/@acme', false, 'YouTube page'],
  ['https://www.youtube.com/channel/UC1', false, 'YouTube page'],
  ['https://www.youtube.com/watch?v=1', true, 'YouTube video'],
  ['https://youtu.be/1', true, 'YouTube video'],
  ['https://www.youtube.com/live/1', true, 'YouTube video'],
  ['https://www.youtube.com/shorts/1', true, 'YouTube Short'],
  ['https://www.reddit.com/r/benefits/', false, 'Reddit page'],
  ['https://www.reddit.com/r/benefits/comments/1/a_title/', true, 'Reddit thread'],
  ['https://www.instagram.com/acme/', false, 'Instagram page'],
  ['https://www.instagram.com/p/1/', true, 'Instagram post'],
  ['https://www.instagram.com/acme/reel/1/', true, 'Instagram reel'],
  ['https://www.facebook.com/acme', false, 'Facebook page'],
  ['https://www.facebook.com/profile.php?id=1', false, 'Facebook page'],
  ['https://www.facebook.com/acme/posts/1', true, 'Facebook post'],
  ['https://www.facebook.com/permalink.php?story_fbid=1', true, 'Facebook post'],
  ['https://www.facebook.com/photo.php?fbid=1', true, 'Facebook post'],
  ['https://www.facebook.com/photo?fbid=1', true, 'Facebook post'],
  ['https://m.facebook.com/story.php?story_fbid=1', true, 'Facebook post'],
  ['https://www.facebook.com/watch/?v=1', true, 'Facebook video'],
  ['https://www.facebook.com/acme/videos/1', true, 'Facebook video'],
  ['https://www.tiktok.com/@acme', false, 'TikTok page'],
  ['https://www.tiktok.com/@acme/video/1', true, 'TikTok post'],
  ['https://medium.com/@acme', false, 'Medium page'],
  ['https://medium.com/@acme/a-story-1', true, 'Medium article'],
  ['https://acme.medium.com/', false, 'Medium page'],
  ['https://acme.medium.com/a-story-1', true, 'Medium article'],
  ['https://www.quora.com/profile/A-Person', false, 'Quora page'],
  ['https://www.quora.com/What-is-a-benefit', true, 'Quora question'],
  // Pages that are neither a profile nor a post (Paul, PR 861).
  ['https://www.facebook.com/acme/about', false, 'Facebook page'],
  ['https://www.facebook.com/acme/reviews', false, 'Facebook page'],
  ['https://www.youtube.com/playlist?list=PL1', false, 'YouTube page'],
  ['https://www.youtube.com/acme', false, 'YouTube page'],
  ['https://www.linkedin.com/jobs/view/1', false, 'LinkedIn page'],
  ['https://www.reddit.com/r/benefits/wiki/index', false, 'Reddit page'],
  // A tab that lists posts is not one: the format's word needs something after it.
  ['https://www.facebook.com/acme/videos', false, 'Facebook page'],
  ['https://www.facebook.com/acme/photos/', false, 'Facebook page'],
  ['https://www.facebook.com/groups/acme', false, 'Facebook page'],
  ['https://www.instagram.com/acme/reels/', false, 'Instagram page'],
  ['https://www.reddit.com/user/a-person/comments/', false, 'Reddit page'],
  ['https://www.reddit.com/r/s/wiki/index', false, 'Reddit page'],
  ['https://youtu.be/', false, 'YouTube page'],
  // Share links and other addresses of a real post.
  ['https://www.reddit.com/r/benefits/s/AbC1', true, 'Reddit thread'],
  ['https://www.facebook.com/share/p/1/', true, 'Facebook post'],
  ['https://www.facebook.com/share/1/', true, 'Facebook post'],
  ['https://www.facebook.com/share/v/1/', true, 'Facebook video'],
  ['https://www.facebook.com/share/r/1/', true, 'Facebook video'],
  ['https://www.facebook.com/reel/1', true, 'Facebook video'],
  ['https://www.facebook.com/acme/photos/a.1/2', true, 'Facebook post'],
  ['https://www.facebook.com/groups/acme/posts/1', true, 'Facebook post'],
  ['https://www.facebook.com/groups/acme/permalink/1', true, 'Facebook post'],
  ['https://www.youtube.com/embed/1', true, 'YouTube video'],
  ['https://vm.tiktok.com/1/', true, 'TikTok post'],
  ['https://www.tiktok.com/t/1/', true, 'TikTok post'],
  ['https://example.com/a', true, 'Web page'],
  ['not a link', true, 'Web page'],
])('%s', (url, isPost, format) => expect(postLinkOf(url)).toMatchObject({ isPost, format }))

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
