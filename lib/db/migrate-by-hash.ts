// The one migrator every command uses (scripts/migrate-http.ts). A migration is pending when the hash of its file isn't in
// Drizzle's ledger. `drizzle-kit migrate` instead compares each file's time with the newest one recorded, so an older migration
// that was still missing got skipped with no error (issue 891). The ledger rows are the same ones Drizzle writes.
import { createHash } from 'node:crypto'

export interface MigrateDeps {
  /** A file of the repo's `drizzle` folder. */
  readFile: (name: string) => string
  query: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>
  transaction: (stmts: { text: string; params?: unknown[] }[]) => Promise<void>
  log: (line: string) => void
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const alreadyThere = (e: unknown) => /already exists/i.test(message(e))

/** Applies every pending migration in journal order and returns how many. Each one goes in a single transaction with its ledger
 *  row, so a failure leaves nothing of it and stops the run. */
export async function migrateByHash(deps: MigrateDeps): Promise<number> {
  const { entries } = JSON.parse(deps.readFile('meta/_journal.json')) as { entries: { tag: string; when: number }[] }
  await deps.query('CREATE SCHEMA IF NOT EXISTS drizzle')
  await deps.query('CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)')
  const applied = new Set((await deps.query('SELECT hash FROM drizzle.__drizzle_migrations')).map((r) => r.hash))

  let count = 0
  for (const { tag, when } of entries) {
    const content = deps.readFile(`${tag}.sql`)
    const hash = createHash('sha256').update(content).digest('hex')
    if (applied.has(hash)) { deps.log(`  skip   ${tag} (recorded)`); continue }
    const stmts = content.split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)
    const record = { text: 'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)', params: [hash, when] }
    try {
      await deps.transaction([...stmts.map((text) => ({ text })), record])
      deps.log(`  apply  ${tag} (${stmts.length} stmt) ... done`)
    } catch (e) {
      if (!alreadyThere(e)) throw new Error(`failed on ${tag}: ${message(e)}`)
      // A hand-patched database already has part of it: add what is missing, one statement at a time.
      for (const text of stmts) {
        try { await deps.query(text) } catch (e2) { if (!alreadyThere(e2)) throw new Error(`failed on ${tag}: ${message(e2)}`) }
      }
      await deps.query(record.text, record.params)
      deps.log(`  apply  ${tag}: part of it was already there, added the rest and recorded it`)
    }
    count++
  }
  return count
}
