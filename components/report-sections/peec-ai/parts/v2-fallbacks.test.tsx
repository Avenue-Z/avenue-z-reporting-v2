import { expect, test, vi } from 'vitest'
import { act, render } from '@testing-library/react'

// Each section's data stays pending, so the part shows its Suspense fallback, as on a cold PDF export.
const { pending } = vi.hoisted(() => ({
  pending: async () => {
    const { use } = await import('react')
    const never = new Promise<never>(() => {})
    return () => use(never)
  },
}))
vi.mock('../v2/brand-table-section', async () => ({ BrandTableV2Section: await pending() }))
vi.mock('../v2/visibility-v2-section', async () => ({ VisibilityV2Section: await pending() }))
vi.mock('../v2/models-section', async () => ({ ModelsSection: await pending() }))
vi.mock('../v2/topics-section', async () => ({ TopicMatrixSection: await pending(), PromptPerformanceSection: await pending() }))

import { brandRankingsV2 } from './brand-rankings.v2'
import { visibilityChartV2 } from './visibility-chart.v2'
import { llmBreakdownV2 } from './llm-breakdown.v2'
import { topicMatrixV1 } from './topic-matrix'
import { promptPerformanceV1 } from './prompt-performance'
import { FIXTURE_PEEC_CTX } from './__fixtures__/peec-ctx'

// The PDF export waits only on `[data-export-pending]` (lib/export/readiness.ts). Without it on these placeholders, a
// cold export could print section 02's or 04's grey boxes instead of the chart and tables (#642's v2 parts).
test.each([
  ['visibility-chart@2', visibilityChartV2],
  ['brand-rankings@2', brandRankingsV2],
  ['llm-breakdown@2', llmBreakdownV2],
  ['topic-matrix@1', topicMatrixV1],
  ['prompt-performance@1', promptPerformanceV1],
])('%s: the loading placeholder holds the PDF export', async (_name, part) => {
  const { container } = await act(async () => render(<>{part.render(FIXTURE_PEEC_CTX, { id: part.id, version: part.version, label: part.defaultLabel })}</>))
  const pending = container.querySelectorAll('[data-export-pending]')
  expect(pending).toHaveLength(1)
  expect(pending[0].className).toContain('animate-pulse')
})
