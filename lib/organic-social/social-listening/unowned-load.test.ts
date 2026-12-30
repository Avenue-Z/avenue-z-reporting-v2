// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest'
import { loadUnowned, type LoadArgs, type LoadRow } from './unowned-load'
import { presentedUpload } from './select'
import { buildUnownedWorkbook, buildWorkbook, TEST_OWNED_FILTER } from './test-workbook'

const config = (clientsSee = false, unowned: unknown = { filter: TEST_OWNED_FILTER, clientsSee }) => ({
  brandId: 1, reportingMonths: { firstMonth: '2026-08' },
  socialListening: { enabled: true, brandTopic: 'Made Up Brand', firstMonth: '2026-11', ...(unowned ? { unowned } : {}) },
})
let rows: LoadRow[]
let lines: string[]
let dash: unknown
const file = (month: string, uniqueAuthors = 41) => buildUnownedWorkbook({ topicName: 'Made Up Brand', month, overrides: { uniqueAuthors } })
const run = (over: Partial<LoadArgs> = {}, bytes = file(over.month ?? '2026-05')) => loadUnowned(
  { client: 'a-client', month: '2026-05', host: 'db.test', by: 'staff@avenuez.com', apply: true, ...over },
  {
    host: 'db.test', bytes, log: (l) => lines.push(l),
    findClient: async (slug) => (slug === 'a-client' ? { id: 'client-uuid', dashSocialConfig: dash } : null),
    newestSha: async (_c, month) => rows.filter((r) => r.month === month).at(-1)?.sha256 ?? null,
    insert: async (r) => { rows.push(r) },
  },
)
beforeEach(() => { rows = []; lines = []; dash = config(); vi.restoreAllMocks() })

test('an earlier month is stored for that client, as before clients could see it', async () => {
  expect(await run()).toBe('written')
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ clientId: 'client-uuid', month: '2026-05', beforeOpen: true, by: 'staff@avenuez.com', byteSize: rows[0].raw.length })
})
test('without apply nothing is written', async () => {
  expect(await run({ apply: false })).toBe('dry-run')
  expect(rows).toEqual([])
})
test('the same file twice adds nothing; a corrected one adds a row', async () => {
  await run()
  expect(await run()).toBe('unchanged')
  expect(await run({}, file('2026-05', 42))).toBe('written')
  expect(rows).toHaveLength(2)
})
test('a corrected early month becomes the baseline, released or not', async () => {
  for (const clientsSee of [false, true]) {
    rows = []; dash = config(clientsSee)
    await run()
    await run({}, file('2026-05', 42))
    const ups = rows.map((r, i) => ({ id: String(i), month: r.month, topic: 'brand' as const, data: r.data, beforeOpen: r.beforeOpen, uploadedAt: new Date(i + 1) }))
    expect(presentedUpload(ups)!.data.uniqueAuthors).toBe(42)
  }
})
test('the tab\'s first month only before the release; later months go through the page', async () => {
  expect(await run({ month: '2026-11' })).toBe('written')
  dash = config(true)
  await expect(run({ month: '2026-11' }, file('2026-11', 42))).rejects.toThrow('clients can already see 2026-11')
  await expect(run({ month: '2026-12' })).rejects.toThrow('upload 2026-12 from the page')
  expect(rows).toHaveLength(1)
})
test('refused: wrong host, unknown client, no setting, a non-staff email, the wrong file or month', async () => {
  await expect(run({ host: 'other.test' })).rejects.toThrow('the database host is db.test, not the --host given')
  await expect(run({ client: 'nobody' })).rejects.toThrow('no client nobody')
  await expect(run({ by: 'someone@example.com' })).rejects.toThrow('--by must be an @avenuez.com email')
  await expect(run({}, buildWorkbook({ topic: 'brand', topicName: 'Made Up Brand', month: '2026-05' }))).rejects.toThrow('This looks like the normal brand export')
  await expect(run({ month: '2026-06' }, file('2026-05'))).rejects.toThrow('This export covers May 2026, not June 2026.')
  dash = config(false, null)
  await expect(run()).rejects.toThrow('has no socialListening.unowned setting')
  expect(rows).toEqual([])
})
test('nothing printed holds the filter name or a theme', async () => {
  await run()
  await run({}, buildWorkbook({ topic: 'brand', topicName: 'Made Up Brand', month: '2026-05' })).catch((e: Error) => lines.push(e.message))
  expect(lines.join('\n')).not.toContain(TEST_OWNED_FILTER)
  expect(lines.join('\n')).not.toContain('small red boat')
})
