/**
 * Put migration 0045 (the three Social Listening tables without brand-owned results) on one database, alone, and record it.
 * The rules, and why it goes in alone, are in lib/organic-social/social-listening/unowned-migration.ts.
 *
 *   npx tsx --env-file=<env file> scripts/sl-apply-0045.ts --host <direct db host> [--apply]
 *
 * Run it from the repo root. Without --apply it only prints what is pending and what it would do. It refuses any host but the one
 * you name, a database that already has it, and any statement that touches something other than those three tables.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { neon } from '@neondatabase/serverless'
import { applyUnownedMigration } from '@/lib/organic-social/social-listening/unowned-migration'

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL
  if (!url) throw new Error('neither DATABASE_URL_UNPOOLED nor DATABASE_URL is set (pass --env-file)')
  const i = process.argv.indexOf('--host')
  const host = i >= 0 ? process.argv[i + 1] : undefined
  if (!host || host.startsWith('--')) throw new Error('needs --host')
  const sql = neon(url)
  await applyUnownedMigration({ host, apply: process.argv.includes('--apply') }, {
    host: new URL(url).hostname,
    readFile: (name) => readFileSync(join(process.cwd(), 'drizzle', name), 'utf8'),
    query: (text) => sql.query(text),
    transaction: async (stmts) => { await sql.transaction(stmts.map((s) => sql.query(s.text, s.params))) },
    log: (l) => console.log(l),
  })
}

main().catch((e) => { console.error(`REFUSED: ${e instanceof Error ? e.message : String(e)}`); process.exit(1) })
