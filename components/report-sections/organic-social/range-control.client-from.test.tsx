import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { auth } from '@/auth'
import { OrganicRangeControl } from './range-control'
import { MonthPicker } from './month-picker'

// Jasmine 2026-12-04: clients keep every month from September 2026 on (spec 2026-12-06-client-months-from-design.md).
// Its own file, beside range-control.test.tsx, so this PR and #659 never edit the same test file.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-20T15:00:00Z')); vi.mocked(auth).mockReset() })
afterEach(() => vi.useRealTimers())

async function pickerProps(a: Parameters<typeof OrganicRangeControl>[0]) {
  const el = await OrganicRangeControl(a)
  expect(el?.type).toBe(MonthPicker)
  return el!.props as { months: { key: string; tag: string | null }[]; value: string | null; emptyText: string | null }
}

test('clientFromMonth: a client keeps every month from September; the team sees August tagged', async () => {
  const from = { dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08', clientMonths: 2, clientFromMonth: '2026-09' } } }
  const client = await pickerProps({ client: from, requested: undefined, role: 'CLIENT_VIEWER' })
  expect(client.months.map((m) => m.key)).toEqual(['2026-11', '2026-10', '2026-09'])
  const team = await pickerProps({ client: from, requested: undefined, role: 'INTERNAL_ADMIN' })
  expect(team.months.map((m) => m.key)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09', '2026-08'])
  expect(team.months.find((m) => m.key === '2026-08')?.tag).toBe('Not shown to clients')
})
