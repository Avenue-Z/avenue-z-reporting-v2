import { expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import BotVsHumanScatter from './bot-vs-human-scatter'
import { computeBotVsHumanScatter } from '@/lib/peec/bot-vs-human-scatter'

const withData = computeBotVsHumanScatter({
  pathBots: new Map([['/a', 5], ['/b', 1]]),
  pathHumans: new Map([['/a', 3], ['/b', 9]]),
})
const noBots = computeBotVsHumanScatter({ pathBots: new Map(), pathHumans: new Map([['/a', 3]]) })

test('a site not in Profound says crawler data is not set up, even with GA4 pages', () => {
  render(<BotVsHumanScatter data={noBots} crawlerState="not-connected" crawlerFrom={null} humansError={false} clientDomain="acme.com" />)
  expect(screen.getByText(/isn't set up for this site yet/)).toBeTruthy()
})

test('a failed Profound fetch says it could not load, never that there were no visits', () => {
  render(<BotVsHumanScatter data={withData} crawlerState="error" crawlerFrom={null} humansError={false} clientDomain="acme.com" />)
  expect(screen.getByText(/couldn't be loaded/)).toBeTruthy()
  expect(screen.queryByText(/No AI crawler visits/)).toBeNull()
})

test('a connected site with no crawler visits in the range says so', () => {
  render(<BotVsHumanScatter data={noBots} crawlerState="ok" crawlerFrom={null} humansError={false} clientDomain="acme.com" />)
  expect(screen.getByText(/No AI crawler visits in the selected period/)).toBeTruthy()
})

test('a range that ends before Profound tracking starts names the start date', () => {
  render(<BotVsHumanScatter data={noBots} crawlerState="not-tracked-yet" crawlerFrom="2026-11-20" humansError={false} clientDomain="" />)
  expect(screen.getByText(/starts on Nov 20, 2026, after the selected period/)).toBeTruthy()
  expect(screen.queryByText(/No AI crawler visits/)).toBeNull()
})

test('a range that starts before tracking says the chart covers tracking start onward', () => {
  render(<BotVsHumanScatter data={withData} crawlerState="ok" crawlerFrom="2026-11-20" humansError={false} clientDomain="acme.com" />)
  expect(screen.getByText(/so both axes cover Nov 20, 2026 onward/)).toBeTruthy()
})

test('a failed GA4 query says human data could not load, never that there were no sessions', () => {
  render(<BotVsHumanScatter data={noBots} crawlerState="ok" crawlerFrom={null} humansError clientDomain="acme.com" />)
  expect(screen.getByText(/Human visit data \(GA4\) couldn't be loaded/)).toBeTruthy()
  expect(screen.queryByText(/No human GA4 sessions/)).toBeNull()
})
