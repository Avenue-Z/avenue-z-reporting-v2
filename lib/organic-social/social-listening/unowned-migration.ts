// The rules of scripts/sl-apply-0045.ts: put migration 0045 on one database, alone, and record it as Drizzle would.
// Alone because a database may still be missing older migrations that belong to other tools, and scripts/migrate-http.ts would
// apply those too (MIGRATIONS-PENDING.md, issue 891). Everything goes in one transaction, so it is all there or not at all.
import { createHash } from 'node:crypto'

export const UNOWNED_MIGRATION = '0045_social_listening_unowned'

export interface MigrationDeps {
  /** The host of the database that `query` and `transaction` talk to. */
  host: string
  /** A file of the repo's `drizzle` folder. */
  readFile: (name: string) => string
  query: (text: string) => Promise<Record<string, unknown>[]>
  transaction: (stmts: { text: string; params?: unknown[] }[]) => Promise<void>
  log: (line: string) => void
}

/** Only new tables of this view, their own keys and their own indexes. */
const OURS = /^(CREATE TABLE "social_listening_unowned_\w+" \(|ALTER TABLE "social_listening_unowned_\w+" ADD CONSTRAINT |CREATE INDEX "\w+" ON "social_listening_unowned_\w+" )/
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

export async function applyUnownedMigration(opts: { host: string; apply: boolean }, deps: MigrationDeps): Promise<void> {
  if (deps.host !== opts.host) throw new Error(`the database host is ${deps.host}, not the host you named`)

  const { entries } = JSON.parse(deps.readFile('meta/_journal.json')) as { entries: { tag: string; when: number }[] }
  const mine = entries.find((e) => e.tag === UNOWNED_MIGRATION)
  if (!mine) throw new Error(`${UNOWNED_MIGRATION} is not in this checkout's journal`)
  const sql = deps.readFile(`${UNOWNED_MIGRATION}.sql`)
  const stmts = sql.split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)
  // One statement each: a second one after a semicolon would slip past the pattern.
  if (!stmts.every((s) => OURS.test(s) && !/;\s*\S/.test(s))) throw new Error('this migration may create only the three tables, with their keys and indexes')

  const state = async () => {
    const have = new Set((await deps.query('SELECT hash FROM drizzle.__drizzle_migrations')).map((r) => r.hash))
    const tables = await deps.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'social\\_listening\\_unowned\\_%'")
    return { recorded: have.has(sha(sql)), pending: entries.filter((e) => !have.has(sha(deps.readFile(`${e.tag}.sql`)))).map((e) => e.tag), tables: tables.length }
  }

  const before = await state()
  deps.log(`${deps.host}, pending: ${before.pending.join(', ') || 'nothing'}`)
  if (before.recorded) throw new Error(`${UNOWNED_MIGRATION} is already recorded here, nothing to do`)
  if (before.tables > 0) throw new Error(`${before.tables} of its tables are already there but it isn't recorded: stop and look`)
  if (!opts.apply) return deps.log(`DRY RUN: ${stmts.length} statements, only ${UNOWNED_MIGRATION}. Nothing written.`)

  await deps.transaction([
    ...stmts.map((text) => ({ text })),
    { text: 'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)', params: [sha(sql), mine.when] },
  ])

  const after = await state()
  if (!after.recorded || after.tables !== 3) throw new Error(`written, but the read-back found ${after.tables} of 3 tables${after.recorded ? '' : ' and no ledger row'}: stop and look`)
  deps.log(after.pending.length === 0
    ? 'WRITTEN and read back. Nothing else is pending here.'
    : `WRITTEN and read back. Still pending here: ${after.pending.join(', ')}. Apply those with scripts/migrate-http.ts, never npm run db:migrate, which skips them.`)
}
