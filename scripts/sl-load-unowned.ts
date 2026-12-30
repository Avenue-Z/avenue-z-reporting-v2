/**
 * Load one Talkwalker export without brand-owned results for a month the page can't upload to (spec docs/superpowers/specs/
 * 2026-12-29-social-listening-without-brand-owned-design.md, section 7). The rules are in lib/organic-social/social-listening/
 * unowned-load.ts. This script holds no client data.
 *
 *   npx tsx --env-file=<env file> scripts/sl-load-unowned.ts --client <slug> --month YYYY-MM --file <export.xls> --host <db host> --by <email> [--apply]
 *
 * Without --apply it only prints what it would write. It adds a row and never updates or deletes one. The page reads through a
 * 5-minute cache, so the month shows within 5 minutes.
 */
import { readFileSync } from 'node:fs'
import { neon } from '@neondatabase/serverless'
import { byteaToDriver } from '@/lib/db/schema'
import { loadUnowned } from '@/lib/organic-social/social-listening/unowned-load'

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`)
  const v = i >= 0 ? process.argv[i + 1] : undefined
  if (!v || v.startsWith('--')) throw new Error(`needs --${name}`)
  return v
}

async function main() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not set (pass --env-file)')
  const sql = neon(url)
  await loadUnowned(
    { client: arg('client'), month: arg('month'), host: arg('host'), by: arg('by'), apply: process.argv.includes('--apply') },
    {
      host: new URL(url).hostname,
      bytes: new Uint8Array(readFileSync(arg('file'))),
      findClient: async (slug) => {
        const [c] = await sql`SELECT id, dash_social_config FROM clients WHERE slug = ${slug}`
        return c ? { id: c.id as string, dashSocialConfig: c.dash_social_config } : null
      },
      newestSha: async (clientId, month) => {
        const [u] = await sql`SELECT sha256 FROM social_listening_unowned_uploads WHERE client_id = ${clientId} AND month = ${`${month}-01`} ORDER BY uploaded_at DESC LIMIT 1`
        return (u?.sha256 as string | undefined) ?? null
      },
      insert: async (r) => {
        await sql`INSERT INTO social_listening_unowned_uploads (client_id, month, data, raw, sha256, byte_size, before_open, uploaded_by)
          VALUES (${r.clientId}, ${`${r.month}-01`}, ${JSON.stringify(r.data)}::jsonb, ${byteaToDriver(r.raw)}::bytea, ${r.sha256}, ${r.byteSize}, ${r.beforeOpen}, ${r.by})`
      },
      log: (l) => console.log(l),
    },
  )
}

main().catch((e) => { console.error(`REFUSED: ${e instanceof Error ? e.message : String(e)}`); process.exit(1) })
