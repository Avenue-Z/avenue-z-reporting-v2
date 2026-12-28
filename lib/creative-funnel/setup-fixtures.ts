// In-memory fixtures for the setup tests. Made-up clients only.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { entries } from '@/drizzle/meta/_journal.json'
import type { ClientState } from './setup'
import { GOALS, startView } from './view'

export const job = 'projects/p/locations/r/jobs/setup'
export const account = '1000000000000001'
const user = (email: string, role = 'INTERNAL_ANALYST') => ({ user: { email, role } })
export const owner = user('owner@avenuez.com'), adder = user('adder@avenuez.com'), viewer = user('viewer@avenuez.com')
export const clientLogin = user('owner@avenuez.com', 'CLIENT_ADMIN')
export const view = { ...startView(GOALS[0]), revision: 1 }
export const loadId = '00000000-0000-4000-8000-000000000001'

export function testSetup() {
  const pg = new PGlite()
  const queries: string[] = []
  const db = drizzle(pg, { logger: { logQuery: (query) => queries.push(query) } })

  async function setup() {
    for (const { tag } of entries.filter(({ tag }) => /_creative_funnel_(pages|setup)$/.test(tag))) {
      await pg.exec(readFileSync(`drizzle/${tag}.sql`, 'utf8'))
    }
  }
  async function reset() {
    await pg.exec('truncate creative_funnel_clients, creative_funnel_setup, creative_funnel_previews, creative_funnel_pages, creative_funnel_people, creative_funnel_people_log')
    await pg.exec(`insert into creative_funnel_people values (true, '["adder@avenuez.com"]', now(), 'owner@avenuez.com')`)
    queries.length = 0
  }
  /** `record` can be an object, or text to store as it is. */
  async function client(state: ClientState, record: object | string = {}, over: { account?: string; slug?: string; name?: string; revision?: number } = {}) {
    await pg.query(`insert into creative_funnel_clients (account_id, client_slug, display_name, state, revision, record, signature)
      values ($1, $2, $3, $4, $5, $6, 'SECRET-SIGNATURE')`, [over.account ?? account, over.slug ?? 'a', over.name ?? 'Client A', state,
      over.revision ?? 1, typeof record === 'string' ? record : JSON.stringify(record)])
  }
  async function request(kind: string, status: string, age = '0 minutes', over: { payload?: object; result?: object; code?: string; beat?: string; account?: string } = {}) {
    const { rows } = await pg.query<{ id: string }>(`insert into creative_funnel_setup (kind, account_id, revision, payload, requested_by, requested_at, status, result, code, beat_at)
      values ($1, $2, case when $1 = 'add' then null else 1 end, $3, 'adder@avenuez.com', now() - $4::interval, $5, $6, $7, now() - $8::interval) returning id`,
    [kind, over.account ?? account, JSON.stringify(over.payload ?? {}), age, status, over.result ? JSON.stringify(over.result) : null, over.code ?? null, over.beat ?? null])
    return rows[0].id
  }
  async function pages(table: 'creative_funnel_pages' | 'creative_funnel_previews', slug = 'a', revision = 1, load = loadId) {
    const extra = table === 'creative_funnel_previews'
    const ids: string[] = []
    for (const [i, key] of ['last_7', 'last_week'].entries()) {
      const html = `<p>${table} ${slug} ${key}</p>`
      const { rows } = await pg.query<{ id: string }>(`insert into ${table}
        (client_slug, client_name, load_id, position, range_key, label, since, until, pulled_at, html, sha256, saved_by${extra ? ', view_revision, totals' : ''})
        values ($1, 'Old name', $2, $3, $4, $4, '2026-12-14', '2026-12-20', now(), $5, $6, 'refresh'${extra ? `, ${revision}, '{"spend": 777123.45}'` : ''}) returning id`,
      [slug, load, i, key, html, createHash('sha256').update(html).digest('hex')])
      ids.push(rows[0].id)
    }
    return ids
  }
  const rows = async () => (await pg.query<Record<string, unknown>>('select kind, account_id, revision, payload, requested_by, status, code from creative_funnel_setup order by requested_at')).rows
  return { pg, db, queries, setup, reset, client, request, pages, rows }
}
