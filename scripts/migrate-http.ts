/**
 * Applies every pending migration in drizzle/ to one database, over Neon's HTTP driver (drizzle-kit's WebSocket hangs on Neon).
 * The rules are in lib/db/migrate-by-hash.ts. `npm run db:migrate`, `npm run db:migrate:staging` and the manual production
 * workflow all run this.
 *
 * Usage:
 *   DATABASE_URL_UNPOOLED='<target-direct-url>' npx tsx --env-file=.env.local scripts/migrate-http.ts
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { neon } from '@neondatabase/serverless'
import { migrateByHash } from '@/lib/db/migrate-by-hash'

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL
  if (!url) throw new Error('Set DATABASE_URL_UNPOOLED (direct, non-pooler) for the target DB')
  console.log('target host:', url.replace(/^.*@/, '').replace(/\/.*$/, ''))
  const sql = neon(url)
  const count = await migrateByHash({
    readFile: (name) => readFileSync(join(process.cwd(), 'drizzle', name), 'utf8'),
    query: (text, params) => sql.query(text, params),
    transaction: async (stmts) => { await sql.transaction(stmts.map((s) => sql.query(s.text, s.params))) },
    log: (l) => console.log(l),
  })
  console.log(count === 0 ? 'already up to date' : `applied ${count} migration(s)`)
}

main().then(() => process.exit(0)).catch((e) => { console.error('MIGRATE ERROR:', e.message); process.exit(1) })
