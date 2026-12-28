// @vitest-environment node
// Every API route in the app, listed by hand. Adding a route means adding it here on purpose, and removing one means
// taking it off. This reads the source tree, so a route is covered the day it lands, wherever it is under app/.
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix, sep } from 'node:path'
import { expect, test } from 'vitest'

const ROOT = process.cwd()
const ROUTE_FILE = /^route\.(ts|tsx|js|jsx|mjs)$/

/** Every route handler under app/, named by its folder relative to app/ (for example 'api/cache-warm'). A colocated
 *  test such as route.test.ts is not a route. */
function routesUnderApp(): string[] {
  return readdirSync(join(ROOT, 'app'), { recursive: true, encoding: 'utf8' })
    .map((f) => f.split(sep).join('/'))
    .filter((f) => ROUTE_FILE.test(posix.basename(f)))
    .map((f) => posix.dirname(f))
    .sort()
}

const ROUTES = [
  // AEO Opportunity Model sheet check cron: authed by Authorization: Bearer CRON_SECRET, same as api/tech-audit/sweep.
  'api/aeo-opportunity-model/sheet-check',
  // AEO Outbound (Tools > New Business): each checks the session itself, outside the proxy matcher; snapshot/[token] is
  // the public, no-login link a prospect opens.
  'api/aeo-outbound/generate',
  'api/aeo-outbound/progress',
  'api/aeo-outbound/projects',
  'api/aeo-outbound/reports',
  'api/aeo-outbound/reports/[id]/slots',
  'api/aeo-outbound/reports/[id]/view',
  'snapshot/[token]',
  'api/auth/[...nextauth]',
  'api/auth/supermetrics-callback',
  'api/cache-warm',
  // Creative Funnel (Tools > Paid Media): the route checks for staff before serving a sandboxed report.
  'api/creative-funnel/pages/[id]',
  'api/creative-funnel/refreshes',
  // Its client setup: only owners and the people they list, checked by each route (lib/creative-funnel/access.ts).
  'api/creative-funnel/previews/[id]',
  'api/creative-funnel/setup',
  'api/discovery/sm-dimension-values',
  // The AEO Opportunity Model's branded PDF: staff only (opportunityAccess), checked by the route and again by its page.
  'api/export/aeo-opportunity-model/pdf',
  'api/export/pdf',
  'api/health/sweep',
  'api/lock-sweep',
  'api/perf/boundary',
  'api/shopify/callback',
  'api/shopify/install',
  // The shared Shopify app's screen inside the store's admin (a GET returning HTML): no login, only the frame header and the
  // ID-token call below. Nothing on it is per-user.
  'shopify-app',
  // The shared Shopify app's embedded screen: no session, the credential is Shopify's signed ID token, checked by the route
  // (lib/shopify-app/id-token.ts); 401 for anything else.
  'api/shopify-app/session',
  // Shopify webhooks: authed by the HMAC signature over the raw body (lib/shopify-app/webhook.ts); 401 otherwise.
  'api/shopify-app/webhooks',
  // Shopify deletion cron: authed by Authorization: Bearer CRON_SECRET, same as api/tech-audit/sweep.
  'api/shopify-app/purge',
  // Technical Audit snapshot cron: authed by Authorization: Bearer CRON_SECRET, same as api/health/sweep.
  'api/tech-audit/sweep',
  // Social Listening screenshots (Organic Social): checks the session, the client and the post itself, outside the proxy
  // matcher; 404 for anything the viewer may not see (lib/organic-social/social-listening/image-access.ts).
  'api/social-listening/image/[id]',
  // Paid Ads Sentiment (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 4, 8.3): draft and work check for
  // a staff session with edit rights (403 otherwise); labels is 404 to anyone but staff; work-cron needs CRON_SECRET
  // (cronAuthError). All outside the proxy matcher.
  'api/social-listening/paid/draft',
  'api/social-listening/paid/labels',
  'api/social-listening/paid/work',
  'api/social-listening/paid/work-cron',
]

test('every API route is listed here, so adding one is deliberate', () => {
  expect(routesUnderApp()).toEqual([...ROUTES].sort())
})

// A scheduled job calls its route every hour or so. Removing that route while the job stays in vercel.json would leave
// the job failing on every run, so each cron path has to be on the list above.
test('every cron in vercel.json calls a route on this list', () => {
  const crons = (JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')).crons ?? []) as { path: string }[]
  // vercel.json has crons today; if they are ever all removed, delete this line.
  expect(crons.length).toBeGreaterThan(0)
  const paths = crons.map((c) => c.path.replace(/^\//, '').split('?')[0])
  expect(paths.filter((p) => !ROUTES.includes(p))).toEqual([])
})
