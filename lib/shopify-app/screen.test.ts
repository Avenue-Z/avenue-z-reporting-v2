import { describe, expect, test, vi } from 'vitest'
import { screenResponse } from './screen'

const SHOP = 'test-store.myshopify.com'
const CLIENT_ID = 'made-up-client-id'

const ok = () => screenResponse(SHOP, CLIENT_ID)

function dom(html: string) {
  return new DOMParser().parseFromString(html, 'text/html')
}

describe('a valid shop', () => {
  test('frame header names this store and the Shopify admin only', () => {
    const r = ok()
    expect(r.status).toBe(200)
    expect(r.headers['content-security-policy']).toBe(
      'frame-ancestors https://test-store.myshopify.com https://admin.shopify.com;',
    )
  })

  test('cache-control is no-store, and the page is HTML that is not sniffed and sends no referrer', () => {
    const { headers } = ok()
    expect(headers['cache-control']).toBe('no-store')
    expect(headers['content-type']).toBe('text/html; charset=utf-8')
    expect(headers['x-content-type-options']).toBe('nosniff')
    // The first load carries Shopify's id_token in the URL; none of it may leave in a Referer.
    expect(headers['referrer-policy']).toBe('no-referrer')
  })

  test('App Bridge is the first script, then Polaris 2, then Analytics UI 1, and the key meta comes before them', () => {
    const d = dom(ok().html)
    const srcs = [...d.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'))
    expect(srcs).toEqual([
      'https://cdn.shopify.com/shopifycloud/app-bridge.js',
      'https://cdn.shopify.com/shopifycloud/polaris-2.js',
      'https://cdn.shopify.com/shopifycloud/analytics-ui-1.js',
    ])
    const all = [...d.head.querySelectorAll('meta[name="shopify-api-key"], script')]
    expect(all[0].getAttribute('name')).toBe('shopify-api-key')
    expect(all[0].getAttribute('content')).toBe(CLIENT_ID)
    expect(all[1].getAttribute('src')).toContain('app-bridge.js')
    expect(d.querySelectorAll('script').length).toBe(4) // three CDN scripts and the one inline script, nothing else
  })

  test('the client id is HTML-escaped in the meta tag', () => {
    const d = dom(screenResponse(SHOP, 'a"><script>x</script>').html)
    expect(d.querySelector('meta[name="shopify-api-key"]')?.getAttribute('content')).toBe('a"><script>x</script>')
    expect(d.querySelectorAll('script').length).toBe(4)
  })

  test('four metric cards: total sales, orders, new customers, returning customers, last 30 days', () => {
    const d = dom(ok().html)
    const cards = [...d.querySelectorAll('s-shopifyql-metric-card')]
    expect(cards.map((c) => [c.getAttribute('heading'), c.getAttribute('query')?.replace(/\s+/g, ' ').trim()])).toEqual(
      ['total_sales', 'orders', 'new_customers', 'returning_customers'].map((m, i) => [
        ['Total sales', 'Orders', 'New customers', 'Returning customers'][i],
        `FROM sales SHOW ${m} TIMESERIES day SINCE -30d UNTIL today`,
      ]),
    )
    expect(d.querySelector('s-section[heading="Last 30 days"]')?.querySelectorAll('s-shopifyql-metric-card').length).toBe(4)
  })

  test('the page is headed Avenue Z Reporting, with the status line starting as Checking, announced politely', () => {
    const d = dom(ok().html)
    expect(d.querySelector('s-page')?.getAttribute('heading')).toBe('Avenue Z Reporting')
    const status = d.getElementById('status')
    expect(status?.getAttribute('role')).toBe('status')
    expect(status?.textContent).toBe('Checking the connection…')
  })

  test('what is shared says Shopify requires the customer fields but the app doesn\'t read them, never can\'t see, and links to the privacy policy in a new tab', () => {
    const d = dom(ok().html)
    const text = d.body.textContent ?? ''
    expect(text).toContain(
      "Daily totals only: total sales, orders, new customers and returning customers, and your store's currency. Shopify requires this app to have permission to customer names, emails, phone numbers and addresses to show these totals, but it doesn't read or store them or individual orders, and it can't change anything in your store.",
    )
    expect(text).not.toMatch(/can't see/i)
    const a = d.querySelector('a[href="/shopify-app/privacy"]')
    expect(a?.getAttribute('target')).toBe('_blank')
    expect(a?.getAttribute('rel')).toBe('noopener noreferrer')
  })

  test('the visible text has none of: $, fee, retainer, agency, pricing', () => {
    const d = dom(ok().html)
    d.querySelectorAll('script, style').forEach((n) => n.remove())
    const headings = [...d.querySelectorAll('[heading]')].map((n) => n.getAttribute('heading'))
    const visible = [d.title, d.body.textContent, ...headings].join(' ')
    expect(visible).not.toMatch(/\$|\b(fee|fees|retainer|retainers|agency|pricing)\b/i)
  })

  test('the markup holds no tracking and no other outside host', () => {
    const hosts = [...ok().html.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1])
    expect(new Set(hosts)).toEqual(new Set(['cdn.shopify.com']))
  })
})

describe.each([null, '', 'evil.com', 'a.myshopify.com.evil.com', '"><script>', 'A.myshopify.com', 'a.myshopify.com\r\nSet-Cookie: x=1', `${'a'.repeat(250)}.myshopify.com`])(
  'shop %j',
  (shop) => {
    test('400, frame-ancestors none, the value is nowhere in the response', () => {
      const r = screenResponse(shop, CLIENT_ID)
      expect(r.status).toBe(400)
      expect(r.headers['content-security-policy']).toBe("frame-ancestors 'none';")
      expect(r.headers['cache-control']).toBe('no-store')
      expect(r.html).toContain('Open this app from your Shopify admin')
      expect(r.html).not.toContain('<script')
      if (shop) {
        expect(r.html).not.toContain(shop)
        expect(JSON.stringify(r.headers)).not.toContain(shop.slice(0, 20))
      }
    })
  },
)

// The inline script, run with a fake window, document, `fetch` and timers.
function runScript(opts: {
  shopify?: unknown
  fetch?: (...a: unknown[]) => Promise<unknown>
  setTimeout?: (fn: () => void, ms: number) => number
}) {
  const code = [...dom(ok().html).querySelectorAll('script:not([src])')].map((s) => s.textContent).join('\n')
  const el = { textContent: 'Checking the connection…' }
  const win: Record<string, unknown> = {}
  if ('shopify' in opts) win.shopify = opts.shopify
  new Function('window', 'document', 'fetch', 'setTimeout', 'clearTimeout', code)(
    win,
    { getElementById: (id: string) => (id === 'status' ? el : null) },
    opts.fetch ?? (() => Promise.reject(new Error('no fetch'))),
    opts.setTimeout ?? (() => 1),
    () => {},
  )
  return { status: () => el.textContent }
}
const flush = () => new Promise((r) => setTimeout(r, 0))
const answer = (status: number, body: unknown) => async () => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
})
const LINKED = 'Connected. Your daily totals are shared with Avenue Z for your reports.'
const NOT_LINKED = 'Installed. Your Avenue Z team will finish connecting this store.'
const FAILED = "We couldn't confirm the connection. Reload this page to try again."

describe('the inline script', () => {
  test('linked: sends the ID token as a Bearer header and shows the connected copy', async () => {
    const fetch = vi.fn(answer(200, { linked: true }))
    const { status } = runScript({ shopify: { idToken: async () => 'tok-1' }, fetch })
    expect(status()).toBe('Checking the connection…')
    await flush()
    expect(status()).toBe(LINKED)
    const [url, init] = fetch.mock.calls[0] as unknown as [string, { method: string; headers: Record<string, string> }]
    expect(url).toBe('/api/shopify-app/session')
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBe('Bearer tok-1')
  })

  test('not linked: shows the installed copy', async () => {
    const { status } = runScript({ shopify: { idToken: async () => 't' }, fetch: answer(200, { linked: false }) })
    await flush()
    expect(status()).toBe(NOT_LINKED)
  })

  test.each([
    ['a 500', { shopify: { idToken: async () => 't' }, fetch: answer(500, { error: 'x' }) }],
    ['a 401', { shopify: { idToken: async () => 't' }, fetch: answer(401, {}) }],
    ['a 200 with no linked field', { shopify: { idToken: async () => 't' }, fetch: answer(200, {}) }],
    ['a 200 that is not JSON', { shopify: { idToken: async () => 't' }, fetch: async () => ({ ok: true, status: 200, json: async () => { throw new Error('bad') } }) }],
    ['idToken rejecting', { shopify: { idToken: () => Promise.reject(new Error('no')) }, fetch: answer(200, { linked: true }) }],
    ['idToken throwing', { shopify: { idToken: () => { throw new Error('no') } }, fetch: answer(200, { linked: true }) }],
    ['a network failure', { shopify: { idToken: async () => 't' }, fetch: () => Promise.reject(new Error('offline')) }],
    ['window.shopify missing', {}],
  ])('%s shows the request failed copy', async (_n, opts) => {
    const { status } = runScript(opts)
    await flush()
    expect(status()).toBe(FAILED)
  })

  test('a call that never answers ends on the request failed copy instead of Checking forever', async () => {
    let fire: () => void = () => {}
    const { status } = runScript({
      shopify: { idToken: () => new Promise(() => {}) },
      setTimeout: (fn) => {
        fire = fn
        return 1
      },
    })
    await flush()
    expect(status()).toBe('Checking the connection…')
    fire()
    expect(status()).toBe(FAILED)
  })

  test('sets text only: no innerHTML, no eval in the script', () => {
    const code = [...dom(ok().html).querySelectorAll('script:not([src])')].map((s) => s.textContent).join('')
    expect(code).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/)
    expect(code).toContain('textContent')
  })
})
