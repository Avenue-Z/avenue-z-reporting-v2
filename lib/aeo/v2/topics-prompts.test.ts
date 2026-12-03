import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('@/lib/peec/topics-prompts-v2', () => ({ getPeecTopicsPromptsV2: vi.fn() }))
vi.mock('@/lib/profound/topics-prompts-v2', () => ({ getProfoundTopicsPromptsV2: vi.fn() }))

import { getPeecTopicsPromptsV2 } from '@/lib/peec/topics-prompts-v2'
import { getProfoundTopicsPromptsV2 } from '@/lib/profound/topics-prompts-v2'
import type { TopicsPromptsV2 } from './types'
import { getTopicsPromptsV2 } from './topics-prompts'

const marked = (you: string): TopicsPromptsV2 => ({ you, brands: [], cells: [], cellsPrior: [], topicAnswers: [], topicAnswersPrior: [], prompts: [], missingBrand: 'unmeasured' })

beforeEach(() => {
  vi.mocked(getPeecTopicsPromptsV2).mockReset().mockResolvedValue(marked('peec'))
  vi.mocked(getProfoundTopicsPromptsV2).mockReset().mockResolvedValue(marked('profound'))
})

test('Peec reads the Peec fetcher with the slug, range and comparison window', async () => {
  expect((await getTopicsPromptsV2('peec', 'renaissance', 'last_30_days', 'previous_year')).you).toBe('peec')
  expect(getPeecTopicsPromptsV2).toHaveBeenCalledWith('renaissance', 'last_30_days', 'previous_year')
  expect(getProfoundTopicsPromptsV2).not.toHaveBeenCalled()
})

test('Profound reads the Profound fetcher', async () => {
  expect((await getTopicsPromptsV2('profound', 'avenue-z', 'last_7_days', 'previous_period')).you).toBe('profound')
  expect(getProfoundTopicsPromptsV2).toHaveBeenCalledWith('avenue-z', 'last_7_days', 'previous_period')
  expect(getPeecTopicsPromptsV2).not.toHaveBeenCalled()
})
