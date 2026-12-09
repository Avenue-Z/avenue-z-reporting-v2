// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BUILTIN_CONFIG, BUILTIN_MODEL_ID, type ModelConfig } from './config'
import { modelId } from './model-id'
import type { SheetState } from './state-store'

const m = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('./state-store', () => ({ readSheetState: m.read }))
vi.mock('@/lib/db/client', () => ({ db: {} }))
import { readCurrentModel } from './current'

const CHECKED = new Date('2026-12-09T15:00:00Z')
const ACCEPTED = new Date('2026-12-08T15:00:00Z')
const sheetConfig: ModelConfig = {
  rates: { ...BUILTIN_CONFIG.rates, visitRate: 0.07 },
  lifts: { Low: 5, Base: 15, High: 25 },
  guidance: { lift: 'Sheet lift hint.', ltv: 'Sheet LTV hint.', cpc: 'Sheet CPC hint.' },
}
const row = (over: Partial<SheetState> = {}): SheetState => ({
  config: sheetConfig, modelId: modelId(sheetConfig.rates), acceptedAt: ACCEPTED, checkedAt: CHECKED, okAt: CHECKED,
  consecutiveFailures: 0, leaseUntil: null, structureHash: 'h', problems: [], postedProblemsHash: null, postedConfig: null,
  ...over,
})
const NOTICE = "The model sheet changed on Dec 9 in a way the tool can't follow yet. Results still use the model checked on Dec 8."
const UNREADABLE = "The tool hasn't been able to read the model sheet since Dec 9. Results still use the model checked on Dec 8."
const SINCE = '2026-12-09T15:00:00.000Z'

beforeEach(() => vi.stubEnv('AEO_MODEL_SHEET_SYNC', ''))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

it('gives the built-in config and id when nothing was checked yet', async () => {
  m.read.mockResolvedValue(null)
  expect(await readCurrentModel()).toEqual({ ok: true, config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, checkedAt: null })
})

it('gives the built-in config with the row checkedAt when no config was ever accepted', async () => {
  m.read.mockResolvedValue(row({ config: null, modelId: null, acceptedAt: null }))
  expect(await readCurrentModel()).toEqual({ ok: true, config: BUILTIN_CONFIG, id: BUILTIN_MODEL_ID, notice: null, checkedAt: CHECKED })
})

it('gives the accepted config and the id of its rates, computed in code', async () => {
  m.read.mockResolvedValue(row({ modelId: 'f'.repeat(64) }))
  expect(await readCurrentModel()).toEqual({ ok: true, config: sheetConfig, id: modelId(sheetConfig.rates), notice: null, checkedAt: CHECKED })
})

it('fails the read, with one fixed log line, when the store throws or holds a config that fails the schema', async () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  m.read.mockRejectedValue(new Error('relation "aeo_model_sheet_state" does not exist SELECT secret'))
  expect(await readCurrentModel()).toEqual({ ok: false })
  m.read.mockResolvedValue(row({ config: { rates: { visitRate: 'x' } } as never }))
  expect(await readCurrentModel()).toEqual({ ok: false })
  expect(spy.mock.calls).toEqual([['[aeo-model-sheet] current model read failed'], ['[aeo-model-sheet] current model read failed']])
  spy.mockRestore()
})

it('shows the staff notice for an open structure, range or unreadable problem, and none for a value problem', async () => {
  for (const kind of ['structure', 'range'] as const) {
    m.read.mockResolvedValue(row({ consecutiveFailures: 3, problems: [{ kind, key: 'k', message: 'm', detail: 'DEV-ONLY', since: SINCE }] }))
    expect(await readCurrentModel()).toMatchObject({ ok: true, notice: NOTICE })
  }
  m.read.mockResolvedValue(row({ consecutiveFailures: 3, problems: [{ kind: 'unreadable', key: 'k', message: 'm', since: SINCE }] }))
  expect(await readCurrentModel()).toMatchObject({ ok: true, notice: UNREADABLE })
  m.read.mockResolvedValue(row({ problems: [{ kind: 'value', key: 'k', message: 'm' }] }))
  expect(await readCurrentModel()).toMatchObject({ ok: true, notice: null })
})

it('gives no notice for an unreadable problem until the third failed check in a row', async () => {
  const problems = [{ kind: 'unreadable' as const, key: 'read', message: 'm', since: SINCE }]
  for (const consecutiveFailures of [1, 2]) {
    m.read.mockResolvedValue(row({ consecutiveFailures, problems }))
    expect(await readCurrentModel()).toMatchObject({ ok: true, notice: null })
  }
  m.read.mockResolvedValue(row({ consecutiveFailures: 3, problems }))
  expect(await readCurrentModel()).toMatchObject({ ok: true, notice: UNREADABLE })
})

it('clarity round 4: a sheet the tool could not read never says the sheet changed', async () => {
  const unreadable = { kind: 'unreadable' as const, key: 'read', message: 'm' }
  m.read.mockResolvedValue(row({ consecutiveFailures: 3, problems: [unreadable] }))
  expect(await readCurrentModel()).toMatchObject({
    notice: "The tool hasn't been able to read the model sheet. Results still use the model checked on Dec 8.",
  })
  m.read.mockResolvedValue(row({ config: null, modelId: null, acceptedAt: null, consecutiveFailures: 3, problems: [{ ...unreadable, since: SINCE }] }))
  expect(await readCurrentModel()).toMatchObject({
    notice: "The tool hasn't been able to read the model sheet since Dec 9. Results still use the built-in model.",
  })
})

it('clarity round 4: a change the tool cannot follow wins over an unreadable sheet, dated from the change', async () => {
  m.read.mockResolvedValue(row({
    consecutiveFailures: 3,
    problems: [
      { kind: 'unreadable', key: 'read', message: 'm', since: '2026-12-01T15:00:00.000Z' },
      { kind: 'structure', key: 'pin', message: 'm', since: SINCE },
    ],
  }))
  expect(await readCurrentModel()).toMatchObject({ notice: NOTICE })
})

it('dates the notice from when the problem opened, not from the last check', async () => {
  m.read.mockResolvedValue(row({
    checkedAt: new Date('2026-12-13T15:00:00Z'),
    problems: [{ kind: 'structure', key: 'pin', message: 'm', since: '2026-12-09T15:00:00.000Z' }],
  }))
  expect(await readCurrentModel()).toMatchObject({ notice: NOTICE })
})

it('dates the notice from the earliest problem that counts', async () => {
  m.read.mockResolvedValue(row({
    consecutiveFailures: 1,
    problems: [
      { kind: 'range', key: 'read', message: 'm', since: '2026-12-11T15:00:00.000Z' },
      { kind: 'structure', key: 'pin', message: 'm', since: '2026-12-09T15:00:00.000Z' },
      { kind: 'unreadable', key: 'read', message: 'm', since: '2026-12-01T15:00:00.000Z' },
    ],
  }))
  expect(await readCurrentModel()).toMatchObject({ notice: NOTICE })
})

it('keeps the dateless wording for a stored problem without since', async () => {
  m.read.mockResolvedValue(row({ problems: [{ kind: 'structure', key: 'pin', message: 'm' }] }))
  expect(await readCurrentModel()).toMatchObject({
    notice: "The model sheet changed in a way the tool can't follow yet. Results still use the model checked on Dec 8.",
  })
})

it('dates the notice on the New York calendar', async () => {
  m.read.mockResolvedValue(row({
    checkedAt: new Date('2026-12-10T03:00:00Z'), acceptedAt: new Date('2026-12-09T04:30:00Z'),
    problems: [{ kind: 'structure', key: 'pin', message: 'm', since: '2026-12-10T03:00:00Z' }],
  }))
  expect(await readCurrentModel()).toMatchObject({
    notice: "The model sheet changed on Dec 9 in a way the tool can't follow yet. Results still use the model checked on Dec 8.",
  })
})

it('names the built-in model when nothing was accepted yet', async () => {
  m.read.mockResolvedValue(row({ config: null, modelId: null, acceptedAt: null, problems: [{ kind: 'structure', key: 'pin', message: 'm', since: SINCE }] }))
  expect(await readCurrentModel()).toMatchObject({
    notice: "The model sheet changed on Dec 9 in a way the tool can't follow yet. Results still use the built-in model.",
  })
})

it('says sync is off when the kill switch is on, trimmed and in any case, over a problem notice', async () => {
  vi.stubEnv('AEO_MODEL_SHEET_SYNC', ' OFF ')
  m.read.mockResolvedValue(row({ problems: [{ kind: 'structure', key: 'pin', message: 'm' }] }))
  expect(await readCurrentModel()).toMatchObject({ ok: true, config: sheetConfig, notice: 'Model sync is switched off. Results use the model checked on Dec 8.' })
  m.read.mockResolvedValue(null)
  expect(await readCurrentModel()).toMatchObject({ ok: true, config: BUILTIN_CONFIG, notice: 'Model sync is switched off. Results use the built-in model.' })
  vi.stubEnv('AEO_MODEL_SHEET_SYNC', 'on')
  expect(await readCurrentModel()).toMatchObject({ notice: null })
})
