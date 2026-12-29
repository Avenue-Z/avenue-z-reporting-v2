// In-memory fixtures for the action, route and page tests.
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { readFileSync } from 'node:fs'
import { entries } from '@/drizzle/meta/_journal.json'
import type { ClientState } from './setup'

export const job = 'projects/p/locations/r/jobs/j'
export const staff = { user: { email: 'me@example.com', role: 'INTERNAL_ANALYST' } }

export function testQueue() {
  const pg = new PGlite()
  const queries: string[] = []
  const db = drizzle(pg, { logger: { logQuery: (query) => queries.push(query) } })

  async function setup() {
    for (const { tag } of entries.filter(({ tag }) => /_creative_funnel_(pages|refreshes|setup)$/.test(tag))) {
      await pg.exec(readFileSync(`drizzle/${tag}.sql`, 'utf8'))
    }
    await pg.exec(`insert into creative_funnel_pages
      (client_slug, client_name, load_id, position, range_key, label, since, until, pulled_at, html, sha256, saved_by, saved_at)
      values ('a', 'Client A', gen_random_uuid(), 0, 'week', 'Week', current_date, current_date, now(),
        '<p>Example</p>', repeat('a',64), 'me@example.com', now() - interval '1 day')`)
  }

  async function reset() {
    await pg.exec('truncate creative_funnel_refreshes, creative_funnel_clients')
    queries.length = 0
  }

  async function add(status: string, age = '0 minutes', who = 'me@example.com', error: string | null = null, slug = 'a') {
    await pg.query(`insert into creative_funnel_refreshes
      (client_slug, status, requested_at, requested_by, kind, finished_at, error)
      values ($1, $2, now() - $3::interval, $4, 'numbers',
        case when $2 in ('done', 'failed') then now() - $3::interval end, $5)`, [slug, status, age, who, error])
  }

  /** The client's setup record, for tests with client setup on. */
  async function client(state: ClientState) {
    await pg.query(`insert into creative_funnel_clients (account_id, client_slug, display_name, state, revision, record, signature)
      values ('1', 'a', 'Client A', $1, 1, '{}', 'x') on conflict (account_id) do update set state = excluded.state`, [state])
  }

  async function rows() {
    return (await pg.query(`select client_slug, status, kind, error, requested_by, finished_at from creative_funnel_refreshes
      order by requested_at, client_slug`)).rows
  }
  return { db, pg, setup, reset, add, client, rows, queries }
}
