/**
 * The shared Shopify app's screen inside a store's admin, as an HTML string. It is a route handler's body, not a page,
 * because App Bridge has to be the document's first script and the frame header differs per store, and the root layout
 * allows neither. Nothing here calls Shopify's Admin API or reads the client secret: the metric cards run their queries
 * inside Shopify's own frame, and the one inline script only posts Shopify's ID token to our session route.
 */
import { isValidShop } from '@/lib/shopify/oauth'

export interface ScreenResponse {
  status: number
  html: string
  headers: Record<string, string>
}

const COPY = {
  checking: 'Checking the connection…',
  linked: 'Connected. Your daily totals are shared with Avenue Z for your reports.',
  notLinked: 'Installed. Your Avenue Z team will finish connecting this store.',
  failed: "We couldn't confirm the connection. Reload this page to try again.",
  shared:
    "Daily totals only: total sales, orders, new customers and returning customers, and your store's currency. Shopify requires this app to have permission to customer names, emails, phone numbers and addresses to show these totals, but it doesn't read or store them or individual orders, and it can't change anything in your store.",
}

const CARDS: Array<[heading: string, metric: string]> = [
  ['Total sales', 'total_sales'],
  ['Orders', 'orders'],
  ['New customers', 'new_customers'],
  ['Returning customers', 'returning_customers'],
]

// A request that never answers ends on the failed copy instead of leaving "Checking" up for good.
const GIVE_UP_MS = 20_000

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** A JSON string safe inside a <script>: "<" is escaped so nothing can close the element. */
const js = (s: string) => JSON.stringify(s).replace(/</g, '\\u003c')

const SCRIPT = `(function () {
  var el = document.getElementById('status');
  var done = false;
  var timer = setTimeout(function () { finish(${js(COPY.failed)}); }, ${GIVE_UP_MS});
  function finish(text) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    el.textContent = text;
  }
  try {
    if (!window.shopify || typeof window.shopify.idToken !== 'function') throw new Error('no app bridge');
    Promise.resolve(window.shopify.idToken())
      .then(function (token) {
        return fetch('/api/shopify-app/session', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
      })
      .then(function (res) {
        if (!res.ok) throw new Error('status ' + res.status);
        return res.json();
      })
      .then(function (body) {
        if (body && body.linked === true) finish(${js(COPY.linked)});
        else if (body && body.linked === false) finish(${js(COPY.notLinked)});
        else finish(${js(COPY.failed)});
      })
      .catch(function () { finish(${js(COPY.failed)}); });
  } catch (e) {
    finish(${js(COPY.failed)});
  }
})();`

function headers(frameAncestors: string): Record<string, string> {
  return {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': `frame-ancestors ${frameAncestors};`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    // The first load carries Shopify's id_token in its URL; nothing from it may travel in a Referer.
    'referrer-policy': 'no-referrer',
  }
}

/** A plain page that is never framed. The text is fixed: nothing the caller sent is written into it. */
export function plainPage(status: number, message: string): ScreenResponse {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Avenue Z Reporting</title></head><body><p>${escapeHtml(message)}</p></body></html>`
  return { status, html, headers: headers("'none'") }
}

/** The shop is untrusted (it comes from the URL): it is checked with isValidShop and used only in the frame header. */
export function screenResponse(shop: string | null, clientId: string): ScreenResponse {
  if (!shop || shop.length > 255 || !isValidShop(shop)) {
    return plainPage(400, 'Open this app from your Shopify admin.')
  }
  const cards = CARDS.map(
    ([heading, metric]) =>
      `<s-shopifyql-metric-card heading="${escapeHtml(heading)}" query="FROM sales SHOW ${metric} TIMESERIES day SINCE -30d UNTIL today"></s-shopifyql-metric-card>`,
  ).join('\n        ')
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="shopify-api-key" content="${escapeHtml(clientId)}">
<script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>
<script src="https://cdn.shopify.com/shopifycloud/polaris-2.js"></script>
<script src="https://cdn.shopify.com/shopifycloud/analytics-ui-1.js"></script>
<title>Avenue Z Reporting</title>
</head>
<body>
    <s-page heading="Avenue Z Reporting">
      <s-section>
        <p id="status" role="status">${escapeHtml(COPY.checking)}</p>
      </s-section>
      <s-section heading="Last 30 days">
        ${cards}
      </s-section>
      <s-section heading="What is shared">
        <s-paragraph>${escapeHtml(COPY.shared)}</s-paragraph>
        <s-paragraph><a href="/shopify-app/privacy" target="_blank" rel="noopener noreferrer">Privacy policy</a></s-paragraph>
      </s-section>
    </s-page>
<script>${SCRIPT}</script>
</body>
</html>`
  return { status: 200, html, headers: headers(`https://${shop} https://admin.shopify.com`) }
}
