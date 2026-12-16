import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('@/lib/peec/models-v2', () => ({ getPeecModelsV2: vi.fn() }))
vi.mock('@/lib/profound/models-v2', () => ({ getProfoundModelsV2: vi.fn() }))

import { getPeecModelsV2 } from '@/lib/peec/models-v2'
import { getProfoundModelsV2 } from '@/lib/profound/models-v2'
import type { ModelsV2 } from './types'
import { getModelsV2 } from './models'

const PEEC: ModelsV2 = { you: null, models: [], usedAsSourceBasis: 'answers' }
const PROFOUND: ModelsV2 = { you: null, models: [], usedAsSourceBasis: 'citations' }

beforeEach(() => {
  vi.mocked(getPeecModelsV2).mockReset().mockResolvedValue(PEEC)
  vi.mocked(getProfoundModelsV2).mockReset().mockResolvedValue(PROFOUND)
})

test('peec reads the Peec fetcher with the same arguments, and never Profound', async () => {
  expect(await getModelsV2('peec', 'renaissance', 'last_90_days', 'previous_year')).toBe(PEEC)
  expect(getPeecModelsV2).toHaveBeenCalledWith('renaissance', 'last_90_days', 'previous_year')
  expect(getProfoundModelsV2).not.toHaveBeenCalled()
})

test('profound reads the Profound fetcher with the same arguments, and never Peec', async () => {
  expect(await getModelsV2('profound', 'avenue-z', 'last_30_days', 'previous_period')).toBe(PROFOUND)
  expect(getProfoundModelsV2).toHaveBeenCalledWith('avenue-z', 'last_30_days', 'previous_period')
  expect(getPeecModelsV2).not.toHaveBeenCalled()
})
