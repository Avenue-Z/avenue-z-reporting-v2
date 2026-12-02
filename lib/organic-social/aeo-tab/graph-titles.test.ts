import { expect, test } from 'vitest'
import { GRAPH_TITLE, drawnGraphIds } from './graph-titles'
import { GRAPH_TITLE as TAB_COPY_TITLE } from '@/components/report-sections/organic-social/aeo-informed/copy'

test('the graph titles live in lib, and the tab copy re-exports the very same object', () => {
  expect(TAB_COPY_TITLE).toBe(GRAPH_TITLE)
  expect(GRAPH_TITLE.citations_instagram).toBe('Citations on Instagram')
  expect(Object.keys(GRAPH_TITLE).sort()).toEqual(['citations_all', 'citations_instagram', 'citations_linkedin', 'citations_tiktok', 'used_as_source_all'])
})

test('the drawn graphs: four, or three without the fourth when hidden', () => {
  expect(drawnGraphIds('instagram')).toEqual(['used_as_source_all', 'citations_all', 'citations_linkedin', 'citations_instagram'])
  expect(drawnGraphIds('tiktok', true)).toEqual(['used_as_source_all', 'citations_all', 'citations_linkedin'])
})
