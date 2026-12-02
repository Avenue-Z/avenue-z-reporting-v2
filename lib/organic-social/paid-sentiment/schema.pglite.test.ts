// @vitest-environment node
// Migration 0034 (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 8.1, 8.2, 8.5, 8.6) against a real
// Postgres engine (PGlite, in memory): the constraints the job relies on hold in the database, not only in code.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { PGlite } from '@electric-sql/pglite'

let pg: PGlite
const CLIENT = '11111111-1111-4111-8111-111111111111'

async function constraintOf(sql: string): Promise<string | null> {
  try { await pg.exec(sql); return null } catch (e) {
    const err = e as { constraint?: string; message?: string }
    return err.constraint ?? /constraint "([^"]+)"/.exec(err.message ?? '')?.[1] ?? String(err.message)
  }
}

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(`CREATE TYPE "commentary_status" AS ENUM ('draft', 'approved');
    CREATE TABLE "clients" ("id" uuid PRIMARY KEY, "slug" text NOT NULL DEFAULT 'a-client', "dash_social_config" jsonb, "hidden_reports" text[] NOT NULL DEFAULT '{}', "enabled_reports" text[] NOT NULL DEFAULT '{organic-social}');
    CREATE TABLE "report_commentary" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid());`)
  const dir = join(process.cwd(), 'drizzle')
  // 0033 is the Technical Audit's (#534) and none of these tables need it.
  for (const prefix of ['0030_', '0031_', '0032_', '0034_']) {
    const sql = readFileSync(join(dir, readdirSync(dir).find((f) => f.startsWith(prefix))!), 'utf8')
    for (const s of sql.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)) await pg.exec(s)
  }
})

beforeEach(async () => {
  await pg.exec(`TRUNCATE "social_listening_paid_runs", "social_listening_paid_labels", "social_listening_paid_tags", "social_listening_history", "clients" CASCADE;
    INSERT INTO "clients" ("id") VALUES ('${CLIENT}');`)
})

const run = (status: string, approved = false, month = '2026-11-01') => `INSERT INTO "social_listening_paid_runs"
  ("client_id","month","status","approved","created_by","model","prompt_version","sheet_read_at","tabs_read")
  VALUES ('${CLIENT}','${month}','${status}',${approved},'staff@avenuez.com','gpt-6.2-sol',1,now(),'{2026-11}')`

describe('migration 0034', () => {
  test('one running run per client and month', async () => {
    expect(await constraintOf(run('running'))).toBeNull()
    expect(await constraintOf(run('running'))).toBe('sl_paid_runs_one_running')
    expect(await constraintOf(run('running', false, '2026-10-01'))).toBeNull()
    expect(await constraintOf(run('failed'))).toBeNull()
  })

  test('one approved run per client and month', async () => {
    expect(await constraintOf(run('ready', true))).toBeNull()
    expect(await constraintOf(run('ready', true))).toBe('sl_paid_runs_one_approved')
  })

  test('counts must add up, and the month is a 1st', async () => {
    expect(await constraintOf(`${run('ready').replace('"tabs_read")', '"tabs_read","n","pos","neu","neg")').replace("'{2026-11}')", "'{2026-11}',10,3,3,3)")}`)).toBe('sl_paid_runs_counts')
    expect(await constraintOf(run('ready', false, '2026-11-02'))).toBe('sl_paid_runs_month_first')
  })

  test('a label key is stored once', async () => {
    const label = `INSERT INTO "social_listening_paid_labels" ("client_id","interaction_id","text_hash","model","prompt_version","sentiment","ambiguous")
      VALUES ('${CLIENT}','i1','h1','gpt-6.2-sol',1,'positive',false)`
    expect(await constraintOf(label)).toBeNull()
    expect(await constraintOf(label)).toBe('sl_paid_labels_key')
    expect(await constraintOf(label.replace("'positive'", "'happy'").replace("'h1'", "'h2'"))).toBe('sl_paid_labels_sentiment')
  })

  test('a tag key is stored once per model, prompt, sentiment and list', async () => {
    const tag = (sentiment: string) => `INSERT INTO "social_listening_paid_tags" ("client_id","interaction_id","text_hash","model","prompt_version","sentiment","theme_list_hash","theme")
      VALUES ('${CLIENT}','i1','h1','gpt-6.2-sol',1,'${sentiment}','L1','t1')`
    expect(await constraintOf(tag('positive'))).toBeNull()
    expect(await constraintOf(tag('positive'))).toBe('sl_paid_tags_key')
    expect(await constraintOf(tag('negative'))).toBeNull()
  })

  test('a history row may now have topic paid', async () => {
    expect(await constraintOf(`INSERT INTO "social_listening_history" ("client_id","month","topic","pos","neu","neg","source")
      VALUES ('${CLIENT}','2026-10-01','paid',18,35,47,'delivered-deck 2026-10')`)).toBeNull()
    expect(await constraintOf(`INSERT INTO "social_listening_history" ("client_id","month","topic","pos","neu","neg","source")
      VALUES ('${CLIENT}','2026-09-01','organic',1,1,1,'x')`)).toBe('social_listening_history_topic')
  })
})
