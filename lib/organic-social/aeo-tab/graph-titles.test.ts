import { expect, test } from 'vitest'
import { GRAPH_TITLE } from './graph-titles'

// The labels of saved analysis boxes (boxes.ts), some of them under graphs the tab no longer draws.
test('every stored box still has its graph\'s title', () => {
  expect(GRAPH_TITLE.citations_instagram).toBe('Citations on Instagram')
  expect(Object.keys(GRAPH_TITLE).sort()).toEqual(['citations_all', 'citations_instagram', 'citations_linkedin', 'citations_tiktok', 'used_as_source_all'])
})
