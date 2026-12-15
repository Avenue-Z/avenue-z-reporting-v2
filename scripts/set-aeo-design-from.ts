// scripts/set-aeo-design-from.ts
//
// Turns on the new AEO Overview and Content Impact view for one client from a start month on, by setting
// clients.report_section_config['peec-ai'].designFrom. This is the only thing that writes that key (the settings save
// refuses it). Without --apply it writes nothing.
//
// Run from the repo root (no CACHE_DISABLE=1 needed: it imports only lib/db/client, the schema, lib/date-range and
// types, so it reaches no cached() path):
//   npx tsx --env-file=.env.local scripts/set-aeo-design-from.ts <slug> <YYYY-MM> [--apply]
//
// Refuses (exit 1) when the month is not YYYY-MM, the client already has a designFrom, or an approved, undeleted
// Overview or Content Impact entry ends in the start month or later. The write re-checks the last two in its own WHERE,
// so an entry approved after the fresh read still blocks it. It sets that one jsonb path and touches no other key. It
// prints the database host name and current_database(), never the connection string. Check both before --apply: a Neon
// endpoint host does not name its branch (dev, staging, production), and branches can share a database name, so compare
// them with the branch you meant in the Neon console.
import { and, eq, gte, inArray, isNull, notExists, sql } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { clients, reportCommentary } from '@/lib/db/schema'
import { aeoDesignFromWriteProblem } from '@/lib/report-sections/aeo-design-from'

const VIEW_KEYS = ['peec-ai', 'peec-ai:content-impact']

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function dbHost(): string {
  try {
    return new URL(process.env.DATABASE_URL ?? '').hostname || 'unknown'
  } catch {
    return 'unknown'
  }
}

const isApproved = and(inArray(reportCommentary.viewKey, VIEW_KEYS), eq(reportCommentary.status, 'approved'), isNull(reportCommentary.deletedAt))

async function read(slug: string) {
  const row = await db.query.clients.findFirst({ where: eq(clients.slug, slug) })
  if (!row) return null
  const approved = await db
    .select({ viewKey: reportCommentary.viewKey, periodEnd: reportCommentary.periodEnd })
    .from(reportCommentary)
    .where(and(eq(reportCommentary.clientId, row.id), isApproved))
  return { row, approved }
}

function problemFor(read1: NonNullable<Awaited<ReturnType<typeof read>>>, month: string): string | null {
  const cfg = read1.row.reportSectionConfig
  const peec = isPlainObject(cfg) ? cfg['peec-ai'] : undefined
  if (peec !== undefined && !isPlainObject(peec)) return "report_section_config['peec-ai'] is not an object"
  return aeoDesignFromWriteProblem(cfg, month, read1.approved)
}

async function main(): Promise<number> {
  const args = process.argv.slice(2)
  const apply = args.includes('--apply')
  const [slug, month, ...rest] = args.filter((a) => a !== '--apply')
  if (!slug || !month || rest.length > 0) {
    console.error('Usage: npx tsx --env-file=.env.local scripts/set-aeo-design-from.ts <slug> <YYYY-MM> [--apply]')
    return 1
  }
  console.log(`Database host: ${dbHost()}`)
  const dbName = ((await db.execute(sql`select current_database() as name`)).rows[0] as { name?: unknown } | undefined)?.name
  console.log(`Database: ${String(dbName ?? 'unknown')}`)

  const first = await read(slug)
  if (!first) {
    console.error(`client "${slug}" not found`)
    return 1
  }
  const oldValue = (first.row.reportSectionConfig as Record<string, Record<string, unknown> | undefined> | null)?.['peec-ai']?.designFrom
  const problem = problemFor(first, month)
  if (problem) {
    console.error(`Refused for ${slug}: ${problem}`)
    return 1
  }
  console.log(`${slug}: designFrom ${oldValue === undefined ? '(not set)' : JSON.stringify(oldValue)} -> ${JSON.stringify(month)}`)
  if (!apply) {
    console.log('Dry run: nothing written. Pass --apply to write.')
    return 0
  }

  // A fresh read right before the write, so an entry approved since the first read still blocks it.
  const fresh = await read(slug)
  const freshProblem = fresh ? problemFor(fresh, month) : 'client disappeared'
  if (freshProblem) {
    console.error(`Refused for ${slug} on the fresh read: ${freshProblem}`)
    return 1
  }
  // One jsonb path: creates 'peec-ai' if missing, leaves every other key as it is. The WHERE re-checks "no designFrom"
  // and "no approved entry the old view would hide", because either can be committed after the fresh read.
  const updated = await db
    .update(clients)
    .set({
      reportSectionConfig: sql`jsonb_set(
        jsonb_set(coalesce(${clients.reportSectionConfig}, '{}'::jsonb), '{peec-ai}', coalesce(${clients.reportSectionConfig}->'peec-ai', '{}'::jsonb)),
        '{peec-ai,designFrom}', to_jsonb(${month}::text))`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(clients.slug, slug),
        sql`NOT (coalesce(${clients.reportSectionConfig}->'peec-ai', '{}'::jsonb) ? 'designFrom')`,
        notExists(
          db
            .select({ one: sql`1` })
            .from(reportCommentary)
            .where(and(eq(reportCommentary.clientId, clients.id), isApproved, gte(reportCommentary.periodEnd, `${month}-01`))),
        ),
      ),
    )
    .returning({ id: clients.id })
  if (updated.length === 0) {
    const now = await read(slug)
    const why = now ? problemFor(now, month) : 'client disappeared'
    console.error(`Nothing written for ${slug}: ${why ?? 'the client or its commentary changed between the read and the write; run it again'}`)
    return 1
  }
  console.log(`Written. The page can take up to five minutes to change (the db cache).`)
  return 0
}

main().then((c) => process.exit(c)).catch((e) => { console.error(e instanceof Error ? e.message : 'failed'); process.exit(1) })
