import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'

const sql = readFileSync(join(process.cwd(), 'drizzle', '0035_paid_media.sql'), 'utf8')
const statements = sql.split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)

describe('0035_paid_media migration', () => {
  it('adds paid_media_config to clients as nullable jsonb', () => {
    expect(sql).toMatch(/ALTER TABLE "clients" ADD COLUMN "paid_media_config" jsonb;/)
    expect(sql).not.toMatch(/paid_media_config" jsonb NOT NULL/)
  })

  it('creates paid_media_goals with the client foreign key (cascade)', () => {
    expect(sql).toMatch(/CREATE TABLE "paid_media_goals"/)
    expect(sql).toMatch(/FOREIGN KEY \("client_id"\) REFERENCES "public"\."clients"\("id"\) ON DELETE cascade/)
  })

  it('makes (client, month, channel, metric, kind) unique with NULLS NOT DISTINCT', () => {
    expect(sql).toMatch(
      /UNIQUE NULLS NOT DISTINCT\("client_id","month","channel","metric","kind"\)/,
    )
  })

  it('touches no other table', () => {
    const tables = new Set<string>()
    for (const m of sql.matchAll(/(?:ALTER TABLE|CREATE TABLE|CREATE (?:UNIQUE )?INDEX [^\n]* ON|DROP TABLE)\s+"([a-z_]+)"/g)) {
      tables.add(m[1])
    }
    expect([...tables].sort()).toEqual(['clients', 'paid_media_goals'])
    expect(statements.every((s) => !/DROP|RENAME/i.test(s))).toBe(true)
  })
})
