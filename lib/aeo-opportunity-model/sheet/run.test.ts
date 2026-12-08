// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock('./check', () => ({ runSheetCheck: m.run }))
vi.mock('@/lib/db/client', () => ({ db: {} }))
import { checkIfStale, checkModelSheet, parsePin } from './run'
import pinFile from './structure.json'

afterEach(() => vi.clearAllMocks())

const valid = { tabs: [{ title: 'Inputs', columns: 4 }], namedRanges: [], formulas: { 'Model Data!D': ['x'] }, values: { 'Inputs!B1': 1 }, overwritten: [] }

it('treats a null or malformed pin as no pin', () => {
  expect(parsePin(null)).toBeNull()
  expect(parsePin(undefined)).toBeNull()
  expect(parsePin('x')).toBeNull()
  expect(parsePin([])).toBeNull()
  expect(parsePin({})).toBeNull()
  expect(parsePin({ ...valid, tabs: 'no' })).toBeNull()
  expect(parsePin({ ...valid, overwritten: {} })).toBeNull()
  expect(parsePin({ ...valid, formulas: [] })).toBeNull()
  expect(parsePin({ ...valid, values: null })).toBeNull()
})

it('accepts a pin that has every Structure key', () => {
  expect(parsePin(valid)).toEqual(valid)
})

it('runs the check with the real wiring and the committed pin', async () => {
  m.run.mockResolvedValue({ outcome: 'unchanged', problems: 0, posted: 'none' })
  const now = new Date('2026-12-08T12:00:00Z')
  expect(await checkModelSheet(now)).toEqual({ outcome: 'unchanged', problems: 0, posted: 'none' })
  const [deps, at] = m.run.mock.calls[0]
  expect(at).toBe(now)
  // The committed pin reaches the check as is, so a pin the check would treat as missing fails here.
  expect(pinFile).not.toBeNull()
  expect(deps.pinned).toEqual(pinFile)
  expect(Object.keys(deps.env).sort()).toEqual(['AEO_MODEL_SHEET_ID', 'AEO_MODEL_SHEET_SYNC'])
  expect(Object.keys(deps.store).sort()).toEqual(['markPosted', 'readSheetState', 'releaseLease', 'takeLease', 'writeCheck'])
  expect(typeof deps.read).toBe('function')
  expect(typeof deps.post).toBe('function')
  expect(typeof deps.log).toBe('function')
})

it('logs a line to the console', async () => {
  m.run.mockResolvedValue({ outcome: 'unchanged', problems: 0, posted: 'none' })
  const spy = vi.spyOn(console, 'info').mockImplementation(() => {})
  await checkModelSheet()
  m.run.mock.calls[0][0].log('[aeo-model-sheet] hi')
  expect(spy).toHaveBeenCalledWith('[aeo-model-sheet] hi')
  spy.mockRestore()
})

it('is stale when never checked or older than an hour', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  expect(checkIfStale(null, now)).toBe(true)
  expect(checkIfStale(new Date('2026-12-08T10:59:59Z'), now)).toBe(true)
  expect(checkIfStale(new Date('2026-12-08T11:00:01Z'), now)).toBe(false)
})
