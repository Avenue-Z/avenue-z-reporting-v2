// The only reader and writer of creative_funnel_people and its log. A save is one statement: the list and its log row
// together, guarded by the updated_at the page loaded, so the second of two saves at once is told to reload.
import { desc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { creativeFunnelPeople as people, creativeFunnelPeopleLog as log } from '@/lib/db/schema'

export type People = { adders: string[]; updatedAt: string | null }

/** The adders, or an empty list when none was ever saved. Throws on a row that isn't a list of text, so a broken list reads as "can't check", never as "nobody". */
export async function readPeople(): Promise<People> {
  const [row] = await db.select({ adders: people.adders, updatedAt: people.updatedAt }).from(people).where(eq(people.id, true)).limit(1)
  if (!row) return { adders: [], updatedAt: null }
  const adders: unknown = row.adders
  if (!Array.isArray(adders) || !adders.every((a) => typeof a === 'string')) throw new Error('people list is not a list')
  return { adders, updatedAt: row.updatedAt.toISOString() }
}

/** False when another save got there first. */
export async function savePeople(adders: string[], before: string[], by: string, now: Date, expected: string | null): Promise<boolean> {
  const at = now.toISOString(), list = JSON.stringify(adders), old = JSON.stringify(before)
  const write = expected === null
    ? sql`insert into ${people} (id, adders, updated_at, updated_by) values (true, ${list}::jsonb, ${at}::timestamptz, ${by}) on conflict (id) do nothing returning id`
    : sql`update ${people} set adders = ${list}::jsonb, updated_at = ${at}::timestamptz, updated_by = ${by}
        where id and date_trunc('milliseconds', updated_at) = ${expected}::timestamptz returning id`
  const saved = await db.execute(sql`with saved as (${write})
    insert into ${log} (changed_at, changed_by, field, old_value, new_value)
    select ${at}::timestamptz, ${by}, 'adders', ${old}::jsonb, ${list}::jsonb from saved returning id`)
  return saved.rows.length > 0
}

export async function recentPeopleChanges() {
  const rows = await db.select({ at: log.changedAt, by: log.changedBy, before: log.oldValue, after: log.newValue }).from(log)
    .orderBy(desc(log.changedAt), desc(log.id)).limit(20)
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])
  return rows.map((r) => {
    const before = list(r.before), after = list(r.after)
    return { at: r.at.toISOString(), by: r.by, added: after.filter((a) => !before.includes(a)), removed: before.filter((b) => !after.includes(b)) }
  })
}
