import { expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import BotVsHumanScatter, { resolvePointUrl } from './bot-vs-human-scatter'
import { computeBotVsHumanScatter, type BotVsHumanScatterView } from '@/lib/peec/bot-vs-human-scatter'

const withData = computeBotVsHumanScatter({
  pathBots: new Map([['/a', 5], ['/b', 1]]),
  pathHumans: new Map([['/a', 3], ['/b', 9]]),
})
const noBots = computeBotVsHumanScatter({ pathBots: new Map(), pathHumans: new Map([['/a', 3]]) })
const view = (over: Partial<BotVsHumanScatterView>): BotVsHumanScatterView => ({
  data: withData, crawlerState: 'ok', crawlerFrom: null, crawlerTo: null, humansError: false, clientDomain: 'acme.com', ...over,
})

test('a site not in Profound says crawler data is not set up, even with GA4 pages', () => {
  render(<BotVsHumanScatter {...view({ data: noBots, crawlerState: 'not-connected', clientDomain: '' })} />)
  expect(screen.getByText(/isn't set up for this site yet/)).toBeTruthy()
})

test('a failed Profound fetch says it could not load, never that there were no visits', () => {
  render(<BotVsHumanScatter {...view({ crawlerState: 'error' })} />)
  expect(screen.getByText(/couldn't be loaded/)).toBeTruthy()
  expect(screen.queryByText(/No AI crawler visits/)).toBeNull()
})

test('a connected site with no crawler visits in the range says so', () => {
  render(<BotVsHumanScatter {...view({ data: noBots })} />)
  expect(screen.getByText(/No AI crawler visits in the selected period/)).toBeTruthy()
})

test('a range that ends before Profound tracking starts names the start date', () => {
  render(<BotVsHumanScatter {...view({ data: noBots, crawlerState: 'not-tracked-yet', crawlerFrom: '2026-11-20', clientDomain: '' })} />)
  expect(screen.getByText(/starts on Nov 20, 2026, after the selected period/)).toBeTruthy()
  expect(screen.queryByText(/No AI crawler visits/)).toBeNull()
})

test('a feed that stopped before the range names its last day, never "no visits"', () => {
  render(<BotVsHumanScatter {...view({ data: noBots, crawlerState: 'stopped', crawlerTo: '2026-10-15', clientDomain: '' })} />)
  expect(screen.getByText(/stops on Oct 15, 2026, before the selected period/)).toBeTruthy()
  expect(screen.queryByText(/No AI crawler visits/)).toBeNull()
})

test('a site Profound has never logged an AI crawler on says so, never "no visits"', () => {
  render(<BotVsHumanScatter {...view({ data: noBots, crawlerState: 'no-data', clientDomain: '' })} />)
  expect(screen.getByText(/hasn't recorded any AI crawler visits for this site yet/)).toBeTruthy()
  expect(screen.queryByText(/No AI crawler visits/)).toBeNull()
})

test('a range that starts before tracking says the chart covers tracking start onward', () => {
  render(<BotVsHumanScatter {...view({ crawlerFrom: '2026-11-20' })} />)
  expect(screen.getByText(/so both axes cover Nov 20, 2026 onward/)).toBeTruthy()
})

test('a feed that stopped inside the range says both axes stop there', () => {
  render(<BotVsHumanScatter {...view({ crawlerTo: '2026-11-20' })} />)
  expect(screen.getByText(/stops on Nov 20, 2026, so both axes stop there/)).toBeTruthy()
})

test('a failed GA4 query says human data could not load, never that there were no sessions', () => {
  render(<BotVsHumanScatter {...view({ data: noBots, humansError: true })} />)
  expect(screen.getByText(/Human visit data \(GA4\) couldn't be loaded/)).toBeTruthy()
  expect(screen.queryByText(/No human GA4 sessions/)).toBeNull()
})

test('a capped chart says how many of how many pages it shows', () => {
  const bots = new Map(Array.from({ length: 30 }, (_, i) => [`/p${i}`, i + 1] as [string, number]))
  const data = computeBotVsHumanScatter({ pathBots: bots, pathHumans: new Map(bots), maxPoints: 10 })
  render(<BotVsHumanScatter {...view({ data })} />)
  expect(screen.getByText(/Showing 10 of 30 pages/)).toBeTruthy()
  expect(screen.getByText(/medians of all 30/)).toBeTruthy()
})

test('an uncapped chart has no sampling caption', () => {
  render(<BotVsHumanScatter {...view({})} />)
  expect(screen.queryByText(/Showing \d+ of/)).toBeNull()
})

test('the quadrant labels sit in the chart box, not over the captions below it', () => {
  render(<BotVsHumanScatter {...view({})} />)
  const label = screen.getByText('Low Bot, Low Human')
  const caption = screen.getByText(/How to read it/)
  const overlayBox = label.closest('.relative')!
  expect(overlayBox).toBeTruthy()
  expect(overlayBox.contains(caption)).toBe(false)
})

test.each([
  ['/blog/post', 'https://acme.com/blog/post'],
  ['blog/post', 'https://acme.com/blog/post'],
  ['//evil.example/login', 'https://acme.com/evil.example/login'], // a crawled path can't leave the client's site
  ['/\\evil.example', 'https://acme.com/evil.example'],
  ['https://evil.example/x', 'https://acme.com/https://evil.example/x'],
])('a point link for %s stays on the client domain', (path, url) => {
  expect(resolvePointUrl(path, 'acme.com')).toBe(url)
})

test('no path or no domain means no link', () => {
  expect(resolvePointUrl(undefined, 'acme.com')).toBeNull()
  expect(resolvePointUrl('/a', '')).toBeNull()
})

test('the reader is told both axes are log scale', () => {
  render(<BotVsHumanScatter {...view({})} />)
  expect(screen.getByText(/both axes use a log scale/)).toBeTruthy()
})
