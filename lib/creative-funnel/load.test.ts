// @vitest-environment node
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { checkArgs, checkHost, describeLoad, failLine, readBundle, Refused, verifyLoad } from './load'

const by = 'me@example.com'
const html = '<p>Café 🌿</p>\n'
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const pulled = '2026-12-15T14:00:00Z'
let dir: string

function writePage(id: string, data: Buffer) {
  const sha256 = hash(data)
  const folder = join(dir, 'pages', 'a', id)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, `${sha256}.html`), data)
  return {
    id, label: `Range ${id}`, start: '2026-12-08', end: '2026-12-14', pulled_at: pulled,
    sha256, bytes: data.length,
  }
}

function bundle() {
  const ranges = [writePage('week', Buffer.from(html)), writePage('last_30', Buffer.from('<p>30</p>'))]
  return {
    schema_version: '1.0.0', source_commit: 'a'.repeat(40),
    clients: [{ slug: 'a', name: 'Client A', ranges }],
  }
}

let manifest: ReturnType<typeof bundle>
function read(slug = 'a') {
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
  return readBundle(dir, slug, by)
}

function refused(run: () => unknown, field: string) {
  const error = (() => {
    try { run() } catch (e) { return e }
  })()
  expect(error).toBeInstanceOf(Refused)
  const line = failLine(error)
  expect(line).toContain(field)
  expect(line).not.toContain('<p>')
  expect(line).not.toContain('db.invalid')
  expect(line).not.toContain('postgresql')
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'creative-funnel-'))
  manifest = bundle()
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test('one load keeps manifest order, exact text and a fresh shared id', () => {
  const pages = read()
  expect(pages).toHaveLength(2)
  expect(pages[0].loadId).toMatch(/^[0-9a-f-]{36}$/)
  expect(pages[0].loadId).not.toBe(read()[0].loadId)
  for (const [position, range] of manifest.clients[0].ranges.entries()) {
    expect(pages[position]).toEqual({
      loadId: pages[0].loadId, position, clientSlug: 'a', clientName: 'Client A',
      rangeKey: range.id, label: range.label, since: range.start, until: range.end,
      pulledAt: new Date(range.pulled_at), sha256: range.sha256, savedBy: by,
      html: position === 0 ? html : '<p>30</p>',
    })
  }
})

test('refuses a missing manifest and invalid JSON', () => {
  const run = () => readBundle(dir, 'a', by)
  refused(run, 'manifest.json')
  writeFileSync(join(dir, 'manifest.json'), html)
  refused(run, 'manifest.json')
})

test.each<[string, unknown]>([
  ['schema_version', '1.0.1'], ['source_commit', 'X'.repeat(40)], ['clients', []],
  ['clients', Array(51).fill({})], ['extra', html],
])('refuses invalid manifest field %s', (key, value) => {
  Object.assign(manifest, { [key]: value })
  refused(read, key === 'extra' ? 'manifest.json' : key)
})

test.each<[string, unknown]>([
  ['slug', '../a'], ['slug', 'a/b'], ['slug', '..'], ['slug', '-a'], ['slug', 'a'.repeat(41)],
  ['name', 7], ['name', ''], ['name', 'a'.repeat(61)], ['ranges', []], ['ranges', Array(13).fill({})],
  ['extra', html],
])('refuses invalid client field %s', (key, value) => {
  Object.assign(manifest.clients[0], { [key]: value })
  refused(read, key === 'extra' ? 'clients' : key)
})

test.each<[string, unknown]>([
  ['id', 'a/b'], ['id', '..'], ['id', 'a'.repeat(21)], ['id', 'A'],
  ['label', ''], ['label', 'a'.repeat(61)], ['start', '2025-02-29'], ['start', '2026-12-15'],
  ['end', '2026-13-04'], ['end', '2026-1-1'], ['pulled_at', '2026-12-15T14:00:00.123Z'],
  ['pulled_at', '2026-12-15T14:00:00+00:00'], ['pulled_at', '2026-02-30T14:00:00Z'],
  ['sha256', 'g'.repeat(64)], ['sha256', 'a'.repeat(63)], ['bytes', 0], ['bytes', 1.5],
  ['bytes', 4_000_001], ['extra', html],
])('refuses invalid range field %s', (key, value) => {
  Object.assign(manifest.clients[0].ranges[0], { [key]: value })
  refused(read, key === 'extra' ? 'ranges' : key)
})

test('checks every client before reading a page and rejects repeated slugs and ids', () => {
  const a = manifest.clients[0]
  manifest.clients.push(a)
  refused(read, 'slug')
  manifest.clients[1] = { ...a, slug: 'b', ranges: [a.ranges[0], a.ranges[0]] }
  refused(read, 'id')
  manifest.clients[1].ranges.pop()
  expect(read()).toHaveLength(2)
})

test('refuses an absent client or an unsafe requested slug', () => {
  refused(() => read('b'), 'client')
  refused(() => read('../a'), 'client')
})

test('refuses a missing page, wrong length, or wrong hash without echoing its contents', () => {
  const range = manifest.clients[0].ranges[0]
  const file = join(dir, 'pages', 'a', range.id, `${range.sha256}.html`)
  writeFileSync(file, html + 'x')
  refused(read, 'week')
  writeFileSync(file, html.replace('C', 'K'))
  refused(read, 'week')
  rmSync(file)
  refused(read, 'week')
})

test.each([Buffer.from([0xff]), Buffer.from([0]), Buffer.alloc(4_000_001, 65)])(
  'refuses invalid UTF-8, zero bytes or an oversized file even when the hash matches', (data) => {
    manifest.clients[0].ranges[0] = writePage('week', data)
    refused(read, data.length > 4_000_000 ? 'bytes' : 'week')
  },
)

test('preserves a UTF-8 byte order mark', () => {
  const bytes = Buffer.from('\uFEFF' + html)
  manifest.clients[0].ranges[0] = writePage('week', bytes)
  expect(Buffer.from(read()[0].html)).toEqual(bytes)
})

describe('describeLoad', () => {
  test('names new, changed, unchanged and disappearing ranges with pull dates', () => {
    const next = read()
    const old = { ...next[0], pulledAt: new Date('2026-12-10T04:00:00Z') }
    const result = describeLoad([...next, { ...next[0], rangeKey: 'year' }], [old, next[1], { ...old, rangeKey: 'past' }])
    expect(result.same).toBe(false)
    expect(result.lines).toEqual([
      'week: changed (2026-12-10T04:00:00.000Z to 2026-12-15T14:00:00.000Z)',
      'last_30: same (2026-12-15T14:00:00.000Z)',
      'year: new (2026-12-15T14:00:00.000Z)',
      'past: will disappear (2026-12-10T04:00:00.000Z)',
    ])
  })

  test('only word or date edits outside the HTML count as the same', () => {
    const next = read()
    const copy = next.map((page) => ({ ...page, label: 'Another', clientName: 'Client B', since: '2026-12-01' }))
    expect(describeLoad(copy, next).same).toBe(true)
  })

  test('adding, replacing or removing a range changes the load', () => {
    const next = read()
    expect(describeLoad(next, [next[0]]).same).toBe(false)
    expect(describeLoad([next[0]], next).same).toBe(false)
    expect(describeLoad(next, [{ ...next[0], rangeKey: 'year' }, next[1]]).same).toBe(false)
  })

  test('order alone matters', () => {
    const next = read()
    expect(describeLoad(next, [...next].reverse()).same).toBe(false)
  })

  test('a different hash matters', () => {
    const next = read()
    expect(describeLoad(next, [{ ...next[0], sha256: 'b'.repeat(64) }, next[1]]).same).toBe(false)
  })

  test('a different pull time on the same day matters', () => {
    const next = read()
    expect(describeLoad(next, [{ ...next[0], pulledAt: new Date('2026-12-15T14:00:01Z') }, next[1]]).same).toBe(false)
  })
})

test('checks the saved pages by client and range and flags missing or changed content', async () => {
  const next = read()
  const reports = next.map((page) => ({ ...page, id: page.rangeKey }))
  const other = { ...reports[0], id: 'other', clientSlug: 'b' }
  const get = vi.fn(async (id: string) => reports.find((r) => r.id === id)?.html ?? null)
  expect(await verifyLoad(next, [other, ...reports], get)).toBeNull()
  expect(get.mock.calls).toEqual([['week'], ['last_30']])
  expect(await verifyLoad(next, [reports[0]], get)).toBe('last_30')
  expect(await verifyLoad(next, reports, async () => null)).toBe('week')
  expect(await verifyLoad(next, reports, async () => html)).toBe('last_30')
})

test('requires dir, client and a valid email address', () => {
  const args = { dir, client: 'a', by }
  expect(checkArgs(args)).toEqual(args)
  for (const field of ['dir', 'client', 'by']) {
    refused(() => checkArgs({ ...args, [field]: undefined }), `--${field}`)
  }
  refused(() => checkArgs({ ...args, by: 'invalid' }), '--by')
})

test('only reveals a host once it matches', () => {
  const url = 'postgresql://ci:ci@db.invalid/ci'
  expect(checkHost(url, 'db.invalid')).toBe('db.invalid')
  refused(() => checkHost(undefined, 'db.invalid'), 'DATABASE_URL')
  refused(() => checkHost('invalid', 'db.invalid'), 'DATABASE_URL')
  refused(() => checkHost(url, undefined), '--host')
  refused(() => checkHost(url, 'other.invalid'), '--host')
})

test('only our own refusal sentences may reach output', () => {
  expect(failLine(new Refused('Missing manifest.json.'))).toBe('REFUSED: Missing manifest.json.')
  expect(failLine(new Error(html))).toBe('FAILED: Error')
  expect(failLine(Object.assign(new Error(html), { cause: { code: '42P01' } }))).toBe('FAILED: 42P01')
})
