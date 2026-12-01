// The tooltip table (plan 2026-11-24, Unit B, F2): Savannah's "Social Listening Tool Tips", brand and industry lists kept
// apart. These pin which spots carry a hint and which do not; the text itself was checked word for word against her doc.
import { expect, test } from 'vitest'
import { SL_TOOLTIPS, slCardTooltip, slOverviewTooltip, slTileTooltip } from './tooltips'

const sorted = (it: Iterable<string>) => [...it].sort()

test('the tiles with a hint: the four brand tiles and the industry Results tile', () => {
  expect(sorted(SL_TOOLTIPS.tiles.keys())).toEqual(sorted([
    'brand:results', 'brand:unique-authors', 'brand:engagement', 'brand:potential-reach', 'industry:results',
  ]))
})

test('the industry sentiment tiles have no text in her list, so they draw no hint', () => {
  for (const tile of ['positive', 'neutral', 'negative'] as const) expect(slTileTooltip('industry', tile)).toBeUndefined()
})

test('the chart cards with a hint: every brand and industry card her lists name', () => {
  expect(sorted(SL_TOOLTIPS.cards.keys())).toEqual(sorted([
    'b-daily', 'b-sent', 'b-owned', 'b-cross', 'b-ytd', 'b-posneu', 'b-reddit', 'b-media', 'b-mediasent', 'b-themes',
    'b-trends', 'b-authors',
    'i-daily', 'i-sent', 'i-sentday', 'i-cross', 'i-themes',
  ]))
})

test('the four overview cards each have a hint', () => {
  expect(sorted(SL_TOOLTIPS.overview.keys())).toEqual(sorted(['most-active-author', 'most-influential-author', 'most-active-site', 'most-influential-site']))
})

test('a name on both lists takes its own list\'s wording', () => {
  expect(slTileTooltip('brand', 'results')).toBe('The total number of mentions that match the selected topic keywords and filters, providing a snapshot of the volume of conversation about the brand.')
  expect(slTileTooltip('industry', 'results')).toBe('The total number of mentions that match the selected topic keywords and filters, providing a snapshot of the volume of conversation for the topic.')
  expect(slCardTooltip('b-sent')).toMatch(/toward the brand\.$/)
  expect(slCardTooltip('i-sent')).toMatch(/toward the topic\.$/)
  expect(slCardTooltip('b-themes')).toMatch(/associated with the brand\.$/)
  expect(slCardTooltip('i-themes')).toMatch(/associated with the topic\.$/)
})

test('every entry is trimmed text with no dashes', () => {
  const all = [...SL_TOOLTIPS.tiles.values(), ...SL_TOOLTIPS.cards.values(), ...SL_TOOLTIPS.overview.values()]
  for (const t of all) {
    expect(t).toBe(t.trim())
    expect(t.length).toBeGreaterThan(0)
    expect(t).not.toMatch(/[\u2013\u2014]/)
  }
})

test('a tile is looked up by topic and its fixed id, a card by its box id, an overview card by its fixed id', () => {
  const table = {
    tiles: new Map([['industry:results', 'Made-up tile text']]),
    cards: new Map([['b-ytd' as const, 'Made-up card text']]),
    overview: new Map([['most-active-site' as const, 'Made-up overview text']]),
  }
  expect(slTileTooltip('industry', 'results', table)).toBe('Made-up tile text')
  expect(slTileTooltip('brand', 'results', table)).toBeUndefined()
  expect(slCardTooltip('b-ytd', table)).toBe('Made-up card text')
  expect(slCardTooltip('i-ytd', table)).toBeUndefined()
  expect(slOverviewTooltip('most-active-site', table)).toBe('Made-up overview text')
  expect(slOverviewTooltip('most-active-author', table)).toBeUndefined()
  expect(slOverviewTooltip(null, table)).toBeUndefined()
})
