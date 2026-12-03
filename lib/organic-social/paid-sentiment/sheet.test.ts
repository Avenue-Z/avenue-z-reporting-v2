import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getAccessToken = vi.fn(async () => 'token')
vi.mock('google-auth-library', () => ({ GoogleAuth: vi.fn(function () { return { getAccessToken } }) }))
vi.mock('@/lib/cache', () => ({ cached: (...a: unknown[]) => a[2] }))

// Made-up sheet and comments: the repo is public.
const SHEET = 'SECRETsheetIdSECRETsheetId0123'
const HEAD = ['What they said', 'comment_at', 'is_ad_comment', 'interaction_id']
const urls: string[] = []

function sheetFetch(tabs: Record<string, unknown[][]>, titles = Object.keys(tabs)) {
  return vi.fn(async (url: string) => {
    urls.push(url)
    if (url.includes('fields=sheets.properties(title)')) return new Response(JSON.stringify({ sheets: titles.map((title) => ({ properties: { title } })) }), { status: 200 })
    const tab = decodeURIComponent(url.split('/values/')[1].split('?')[0]).replace(/^'|'!A1:AI$/g, '')
    if (!(tab in tabs)) return new Response('nope', { status: 400 })
    return new Response(JSON.stringify({ values: tabs[tab] }), { status: 200 })
  })
}

beforeEach(() => {
  urls.length = 0
  process.env.GOOGLE_SERVICE_ACCOUNT_KEY = Buffer.from(JSON.stringify({ client_email: 'x@y.z', private_key: 'k' })).toString('base64')
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('readPaidMonth', () => {
  it('reads only the month and its neighbours, with every column and unformatted values', async () => {
    vi.stubGlobal('fetch', sheetFetch({
      '2026-10': [HEAD, ['October tail', '2026-11-01T12:00:00Z', 'Yes', 'i1']],
      '2026-11': [HEAD, ['November', '2026-11-05T12:00:00Z', 'Yes', 'i2'], ['Repeat of i1', '2026-11-06T12:00:00Z', 'Yes', 'i1']],
      'Config': [['setting', 'value']],
      '_Enriched': [['x']],
      '2026-09': [HEAD],
    }))
    const { readPaidMonth } = await import('./sheet')
    const out = await readPaidMonth(SHEET, '2026-11', 'America/New_York')
    expect(out.tabsRead).toEqual(['2026-10', '2026-11'])
    expect(out.comments.map((c) => c.text)).toEqual(['October tail', 'November'])
    expect(urls.some((u) => /Config|_Enriched|2026-09/.test(decodeURIComponent(u)))).toBe(false)
    const valueUrls = urls.filter((u) => u.includes('/values/'))
    expect(valueUrls.every((u) => u.includes('A1%3AAI') || u.includes('A1:AI'))).toBe(true)
    expect(valueUrls.every((u) => u.includes('valueRenderOption=UNFORMATTED_VALUE'))).toBe(true)
  })

  it('none of the three tabs is no-tabs', async () => {
    vi.stubGlobal('fetch', sheetFetch({ 'Config': [] }))
    const { readPaidMonth, PaidSheetError } = await import('./sheet')
    await expect(readPaidMonth(SHEET, '2026-11', 'America/New_York')).rejects.toEqual(new PaidSheetError('no-tabs'))
  })

  it('a tab missing a header names the header, never a value or the sheet id', async () => {
    vi.stubGlobal('fetch', sheetFetch({ '2026-11': [['What they said', 'is_ad_comment', 'interaction_id'], ['SECRET text', 'Yes', 'i1']] }))
    const { readPaidMonth } = await import('./sheet')
    const err: unknown = await readPaidMonth(SHEET, '2026-11', 'America/New_York').catch((e: unknown) => e)
    expect((err as { status: string }).status).toBe('header:comment_at')
    expect(String((err as Error).message)).not.toMatch(/SECRET/)
  })

  it('a missing service account key is no-key', async () => {
    vi.resetModules()
    delete process.env.GOOGLE_SERVICE_ACCOUNT_KEY
    vi.stubGlobal('fetch', vi.fn())
    const { readPaidMonth } = await import('./sheet')
    await expect(readPaidMonth(SHEET, '2026-11', 'America/New_York')).rejects.toMatchObject({ status: 'no-key' })
    vi.resetModules()
  })

  it('an HTTP failure is its status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 403 })))
    const { readPaidMonth } = await import('./sheet')
    await expect(readPaidMonth(SHEET, '2026-11', 'America/New_York')).rejects.toMatchObject({ status: '403' })
  })

  it('the whole read past its deadline is timeout', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, init: { signal: AbortSignal }) => new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')))
    })))
    const { readPaidMonth } = await import('./sheet')
    await expect(readPaidMonth(SHEET, '2026-11', 'America/New_York', 50)).rejects.toMatchObject({ status: 'timeout' })
  })
})

describe('readPaidMonth, monthly-list layout (spec D23)', () => {
  function listFetch(tabs: Record<string, unknown[][]>) {
    return vi.fn(async (url: string) => {
      urls.push(url)
      if (url.includes('fields=sheets.properties(title)')) return new Response(JSON.stringify({ sheets: Object.keys(tabs).map((title) => ({ properties: { title } })) }), { status: 200 })
      const tab = decodeURIComponent(url.split('/values/')[1].split('?')[0]).replace(/^'|'!A1:A$/g, '')
      if (!(tab in tabs)) return new Response('nope', { status: 400 })
      return new Response(JSON.stringify({ values: tabs[tab] }), { status: 200 })
    })
  }

  it('passes the tab\'s error cells through as bad rows (#618 item 5)', async () => {
    vi.stubGlobal('fetch', listFetch({ 'November': [['COMMENT'], ['a'], ['#ERROR!'], ['#NAME?']] }))
    const { readPaidMonth } = await import('./sheet')
    const out = await readPaidMonth(SHEET, '2026-11', 'America/New_York', undefined, 'monthly-list')
    expect([out.comments.map((c) => c.text), out.bad]).toEqual([['a'], 2])
  })

  it('reads column A of the month tab only, "<Month> <YYYY>" before "<Month>"', async () => {
    vi.stubGlobal('fetch', listFetch({ 'November': [['COMMENT'], ['old']], 'November 2026': [['COMMENT'], ['a'], ['b']], 'October': [['COMMENT'], ['o']] }))
    const { readPaidMonth } = await import('./sheet')
    const out = await readPaidMonth(SHEET, '2026-11', 'America/New_York', undefined, 'monthly-list')
    expect(out.tabsRead).toEqual(['November 2026'])
    expect(out.comments.map((c) => c.text)).toEqual(['a', 'b'])
    expect([out.firstAt, out.lastAt, out.bad]).toEqual(['2026-11-01T12:00:00Z', '2026-11-30T12:00:00Z', 0])
    const valueUrls = urls.filter((u) => u.includes('/values/'))
    expect(valueUrls).toHaveLength(1)
    expect(valueUrls.every((u) => decodeURIComponent(u).includes("'November 2026'!A1:A?"))).toBe(true)
  })

  it('no month tab is no-tabs; no COMMENT row is header:COMMENT, never a value', async () => {
    vi.stubGlobal('fetch', listFetch({ 'FAQ': [['x']] }))
    const { readPaidMonth, PaidSheetError } = await import('./sheet')
    await expect(readPaidMonth(SHEET, '2026-11', 'America/New_York', undefined, 'monthly-list')).rejects.toEqual(new PaidSheetError('no-tabs'))
    vi.stubGlobal('fetch', listFetch({ 'November': [['SECRET text']] }))
    const err: unknown = await readPaidMonth(SHEET, '2026-11', 'America/New_York', undefined, 'monthly-list').catch((e: unknown) => e)
    expect((err as { status: string }).status).toBe('header:COMMENT')
    expect(String((err as Error).message)).not.toMatch(/SECRET/)
  })
})

describe('readPaidCoverage', () => {
  it('gives the count, the first and last comment and the tabs read only', async () => {
    vi.stubGlobal('fetch', sheetFetch({ '2026-11': [HEAD, ['a', '2026-11-05T12:00:00Z', 'Yes', 'i1'], ['b', '2026-11-17T12:00:00Z', 'Yes', 'i2']] }))
    const { readPaidCoverage } = await import('./sheet')
    expect(await readPaidCoverage(SHEET, '2026-11', 'America/New_York')).toEqual({ count: 2, firstAt: '2026-11-05T12:00:00Z', lastAt: '2026-11-17T12:00:00Z', tabs: ['2026-11'] })
  })
})
