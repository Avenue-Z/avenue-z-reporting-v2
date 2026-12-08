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
  render(<BotVsHumanScatter data={noBots} crawlerState="not-connected" clientDomain="acme.com" />)
  expect(screen.getByText(/isn't set up for this site yet/)).toBeTruthy()
})

test('a failed Profound fetch says it could not load, never that there were no visits', () => {
  render(<BotVsHumanScatter data={withData} crawlerState="error" clientDomain="acme.com" />)
  expect(screen.getByText(/couldn't be loaded/)).toBeTruthy()
  expect(screen.queryByText(/No AI crawler visits/)).toBeNull()
})

test('a connected site with no crawler visits in the range says so', () => {
  render(<BotVsHumanScatter data={noBots} crawlerState="ok" clientDomain="acme.com" />)
  expect(screen.getByText(/No AI crawler visits in the selected period/)).toBeTruthy()
})
