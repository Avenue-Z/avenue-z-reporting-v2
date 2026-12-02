/**
 * Enter a delivered deck's Paid Ads Sentiment split as a history row (spec
 * docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 8.4), so the first month the tab runs compares with what
 * the client was shown. The numbers are read off the deck and kept in a private file outside the repo; this script holds
 * no client data.
 *
 *   npx tsx --env-file=<env file> scripts/sl-enter-paid-history.ts --client <slug> --month YYYY-MM --file <private.json> --host <db host> [--apply]
 *
 * The file: { "pos": <whole %>, "neu": <whole %>, "neg": <whole %>, "results": <comment count or null> }
 *
 * - Runs only against the database whose host is exactly --host, so the target is always stated, never assumed.
 * - Checks the file (checkPaidHistory) and lists every problem; writes nothing then.
 * - Without --apply it only prints what it would write. With --apply it inserts one row with topic 'paid', only when the
 *   month has none; it never overwrites, deletes or touches any other row.
 * - Brand and Industry never read a paid row (store.ts getSlMonth reads their topics only). Enter a paid row on a database
 *   only once that filter is deployed against it.
 */
import { readFileSync } from 'node:fs'
import { neon } from '@neondatabase/serverless'
import { checkPaidHistory } from '@/lib/organic-social/paid-sentiment/history-entry'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
function fail(message: string): never {
  console.error(`REFUSED: ${message}`)
  process.exit(1)
}

async function main() {
  const slug = arg('client'), month = arg('month'), file = arg('file'), host = arg('host')
  const apply = process.argv.includes('--apply')
  if (!slug || !month || !file || !host) fail('needs --client, --month, --file and --host')
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail('--month must be YYYY-MM')
  const url = process.env.DATABASE_URL
  if (!url) fail('DATABASE_URL is not set (pass --env-file)')
  const actual = new URL(url).hostname
  if (actual !== host) fail(`the database host is ${actual}, not the --host given`)

  const checked = checkPaidHistory(JSON.parse(readFileSync(file, 'utf8')))
  if (!checked.ok) fail(`the file is not usable:\n  ${checked.errors.join('\n  ')}`)
  const sql = neon(url)
  const monthDate = `${month}-01`
  const [client] = await sql`SELECT id FROM clients WHERE slug = ${slug}`
  if (!client) fail(`no client ${slug}`)
  const [existing] = await sql`SELECT id FROM social_listening_history WHERE client_id = ${client.id} AND month = ${monthDate} AND topic = 'paid'`
  if (existing) fail(`${month} already has a paid history row; this script never overwrites`)

  const r = checked.row
  console.log(`target: ${actual}, client ${slug}, ${month}, paid`)
  console.log(`pos ${r.pos}%, neu ${r.neu}%, neg ${r.neg}%, comments ${r.results ?? 'unknown'}`)
  if (!apply) { console.log('DRY RUN: nothing written. Add --apply to write.'); return }

  const inserted = await sql`INSERT INTO social_listening_history (client_id, month, topic, results, pos, neu, neg, source)
    VALUES (${client.id}, ${monthDate}, 'paid', ${r.results}, ${r.pos}, ${r.neu}, ${r.neg}, ${`delivered-deck ${month}`})
    ON CONFLICT (client_id, month, topic) DO NOTHING RETURNING id`
  console.log(inserted.length ? `wrote 1 row (${inserted[0].id})` : 'wrote nothing: a row appeared meanwhile')
}

main().catch((e) => { console.error(`FAILED: ${e instanceof Error ? e.name : 'unknown'}`); process.exit(1) })
