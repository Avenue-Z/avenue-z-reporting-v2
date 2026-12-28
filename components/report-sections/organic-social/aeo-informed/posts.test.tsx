import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Lists, PostRow } from '@/lib/organic-social/aeo-informed/lists'
import { PLATFORM_LABEL } from '@/lib/organic-social/aeo-informed/post-link'
import type { PeecPlatform } from '@/lib/organic-social/aeo-informed/platform'
import { CHART_COLORS } from '@/lib/constants'
import { CHANNEL_COLOR } from '../trends'
import { AeoPostCard, PostCards } from './aeo-post-card'
import { OwnedPosts } from './owned-posts'
import { PostList } from './post-list'
import { PLATFORM_COLOR, platformColor } from './platform-color'
import { LIST_MAX, OWNED_NOTE, emptyOwned } from './copy'

const post = (over: Partial<PostRow> = {}): PostRow => ({
  rank: 1, url: 'https://www.linkedin.com/pulse/a-guide', title: 'A guide to plans', titleSource: 'peec', platform: 'linkedin', format: 'LinkedIn article', owner: 'Example',
  citations: 165, retrievals: 182, citationRate: 165 / 182, ...over,
})
const four = [165, 155, 76, 74].map((citations, i) => post({ rank: i + 1, url: `https://www.linkedin.com/pulse/${i}`, title: `Post ${i + 1}`, citations }))
const lists = (own: PostRow[], ownTotal = own.length): Lists => ({ own, ownTotal, competitor: [], competitorTotal: 0, gaps: [], gapsTotal: 0, gapsByPlatform: [] })

describe('a post card', () => {
  it('says the format, title, owner and platform, and the three numbers', () => {
    const { container } = render(<AeoPostCard post={post()} />)
    for (const t of ['LinkedIn article', 'A guide to plans', 'Example · LinkedIn', '165 citations', '182 retrievals', '91% citation rate']) expect(screen.getByText(t)).toBeTruthy()
    expect(container.querySelectorAll('[data-export-block]')).toHaveLength(1)
  })
  it('one of each reads as one, and no retrievals has no rate', () => {
    render(<AeoPostCard post={post({ citations: 1, retrievals: 1, citationRate: null })} />)
    for (const t of ['1 citation', '1 retrieval', '\u2014 citation rate']) expect(screen.getByText(t)).toBeTruthy()
  })
  it('no owner: the platform alone; no platform: Web', () => {
    render(<><AeoPostCard post={post({ owner: null })} /><AeoPostCard post={post({ owner: null, platform: null, format: 'Web page' })} /></>)
    for (const t of ['LinkedIn', 'Web']) expect(screen.getByText(t)).toBeTruthy()
  })
  it('links open in a new tab with noopener noreferrer; a javascript: link is plain text', () => {
    const { rerender } = render(<AeoPostCard post={post()} />)
    const a = screen.getByRole('link', { name: /A guide to plans/ })
    expect([a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')]).toEqual(['https://www.linkedin.com/pulse/a-guide', '_blank', 'noopener noreferrer'])
    rerender(<AeoPostCard post={post({ url: 'javascript:alert(1)' })} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('A guide to plans')).toBeTruthy()
  })
  it('ends with the "View post" link the other tabs\' cards have, for the mouse only: a screen reader and the keyboard meet the title\'s link', () => {
    const { container } = render(<AeoPostCard post={post({ url: 'https://www.linkedin.com/pulse/a-guide' })} />)
    const v = screen.getByText('View post')
    expect([v.getAttribute('href'), v.getAttribute('target'), v.getAttribute('rel'), v.getAttribute('aria-hidden'), v.tabIndex]).toEqual(['https://www.linkedin.com/pulse/a-guide', '_blank', 'noopener noreferrer', 'true', -1])
    expect(container.querySelector('[data-aeo-card]')!.lastElementChild!.lastElementChild).toBe(v)
    expect(render(<AeoPostCard post={post({ url: 'javascript:alert(1)' })} />).container.textContent).not.toContain('View post')
  })
  it('markup in a title is text', () => {
    const { container } = render(<AeoPostCard post={post({ title: '<img src=x onerror=alert(1)>' })} />)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy()
  })
  it('the full title is on hover', () => {
    render(<AeoPostCard post={post({ title: 'A very long title' })} />)
    expect(screen.getByTitle('A very long title')).toBeTruthy()
  })
  it('each kind of post has its own icon, hidden from a screen reader', () => {
    const icon = (format: string) => {
      const { container, unmount } = render(<AeoPostCard post={post({ format })} />)
      const svg = container.querySelector('svg')!
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      const html = svg.innerHTML
      unmount()
      return html
    }
    const kinds = ['LinkedIn article', 'LinkedIn post', 'YouTube video', 'Reddit thread', 'Web page'].map(icon)
    expect(new Set(kinds).size).toBe(5)
    expect(icon('YouTube Short')).toBe(kinds[2])
    expect(icon('Instagram reel')).toBe(kinds[2])
    expect(icon('Quora question')).toBe(kinds[3])
    expect(icon('Something new')).toBe(kinds[4])
  })
})

describe('platform colors', () => {
  it('each equals CHANNEL_COLOR for the platforms both have, so they cannot drift', () => {
    const shared = (Object.keys(PLATFORM_COLOR) as PeecPlatform[]).filter((p) => CHANNEL_COLOR[PLATFORM_LABEL[p]])
    expect(shared.sort()).toEqual(['facebook', 'instagram', 'linkedin', 'tiktok', 'youtube'])
    for (const p of shared) expect(PLATFORM_COLOR[p], p).toBe(CHANNEL_COLOR[PLATFORM_LABEL[p]])
  })
  it('every platform has its own, and no platform is white', () => {
    expect(new Set(Object.values(PLATFORM_COLOR)).size).toBe(8)
    expect([platformColor(null), platformColor('reddit')]).toEqual([CHART_COLORS.blended, CHART_COLORS.reddit])
  })
  it('the cover carries its platform\'s color', () => {
    const { container } = render(<AeoPostCard post={post({ platform: 'reddit' })} />)
    expect(container.querySelector<HTMLElement>('[data-cover]')!.style.getPropertyValue('--platform')).toBe(CHART_COLORS.reddit)
  })
  it('a server file can read them: neither the colors nor the card is a browser module', () => {
    for (const f of ['platform-color.ts', 'aeo-post-card.tsx', 'owned-posts.tsx', 'post-list.tsx']) {
      const src = readFileSync(`components/report-sections/organic-social/aeo-informed/${f}`, 'utf8')
      expect(src, f).not.toMatch(/^['"]use client['"]/m)
      expect(src, f).not.toMatch(/from '\.\.\/trends'/)
    }
  })
})

describe('the top cited posts of the client', () => {
  const widths = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('[data-bar]')].map((b) => Math.round(parseFloat(b.style.width)))
  it('four bars, the first full width, each its citations over the first\'s, then four cards', () => {
    const { container } = render(<OwnedPosts lists={lists([...four, post({ rank: 5, url: 'https://www.linkedin.com/pulse/5', title: 'Fifth', citations: 9 })])} brand="Example" />)
    expect(screen.getByRole('heading', { name: /^Top cited Example posts/ })).toBeTruthy()
    expect(screen.getByText('Top 4 posts · Bars show citations')).toBeTruthy()
    expect(screen.getByText(OWNED_NOTE)).toBeTruthy()
    expect(widths(container)).toEqual([100, 94, 46, 45])
    expect(container.querySelectorAll('[data-aeo-card]')).toHaveLength(4)
    expect(screen.queryByText('Fifth')).toBeNull()
  })
  it('two cited posts: "Top 2 posts"', () => {
    const { container } = render(<OwnedPosts lists={lists(four.slice(0, 2))} brand="Example" />)
    expect(screen.getByText('Top 2 posts · Bars show citations')).toBeTruthy()
    expect(widths(container)).toEqual([100, 94])
  })
  it('no cited posts: the sentence, no bars, no cards', () => {
    const { container } = render(<OwnedPosts lists={lists([])} brand="Example" />)
    expect(screen.getByText(emptyOwned('Example'))).toBeTruthy()
    expect(container.querySelectorAll('[data-bar],[data-aeo-card]')).toHaveLength(0)
    expect(screen.queryByText(/Bars show citations/)).toBeNull()
    expect(screen.queryByText(OWNED_NOTE)).toBeNull()
  })
})

describe('a list of posts', () => {
  const show = (open: boolean) => render(<PostList title="Additional Cited Posts" line="4 cited posts, ranked by citations." posts={four} open={open} />).container.querySelector('details')!
  it('closed on the page, open when asked, and every card is its own PDF block', () => {
    const d = show(false)
    expect(d.open).toBe(false)
    expect(d.querySelector('summary')!.textContent).toBe(`Additional Cited Posts${LIST_MAX}`)
    expect(d.textContent).toContain('4 cited posts, ranked by citations.')
    expect(d.querySelectorAll('[data-aeo-card][data-export-block]')).toHaveLength(4)
    expect(d.closest('[data-export-block]')).toBeNull()
    expect(show(true).open).toBe(true)
  })
  it('its heading and line stay with the cards in the PDF', () => expect(show(true).querySelectorAll('[data-export-keep-with-next]')).toHaveLength(2))
  it('nothing to list draws nothing', () => expect(render(<PostList title="t" line="l" posts={[]} open />).container.innerHTML).toBe(''))
  it('cards come in the order given', () => {
    render(<PostCards posts={four} />)
    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['Post 1', 'Post 2', 'Post 3', 'Post 4'])
  })
})
