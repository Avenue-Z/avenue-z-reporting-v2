import { expect, it } from 'vitest'
import { PAID_MODEL, PAID_PROMPT_VERSION } from './model'

it('the model and prompt version are pinned: changing either relabels every stored comment (D17), so bump them on purpose', () => {
  expect(PAID_MODEL).toBe('gpt-6.2-sol')
  expect(PAID_PROMPT_VERSION).toBe(1)
})
