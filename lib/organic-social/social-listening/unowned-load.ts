// lib/organic-social/social-listening/unowned-load.ts
// Loads one export without brand-owned results for a month the page can't upload to (spec 2026-12-29, section 7): the months
// before the tab's first one, plus that first one until clients can see the view. Every rule of the page's own upload holds.
// The database and the file are passed in, so the rules are tested without either (scripts/sl-load-unowned.ts wires them).
import { createHash } from 'node:crypto'
import { parseReportingMonths } from '../reporting-months'
import { parseTalkwalkerExport } from './export-parse'
import { parseSocialListeningSetting } from './setting'
import type { SlExport, SlMonth } from './types'

export type LoadArgs = { client: string; month: SlMonth; host: string; by: string; apply: boolean }
export type LoadRow = { clientId: string; month: SlMonth; data: SlExport; raw: Uint8Array; sha256: string; byteSize: number; beforeOpen: true; by: string }
export type LoadIo = {
  /** The host the connection really goes to. */
  host: string
  bytes: Uint8Array
  findClient(slug: string): Promise<{ id: string; dashSocialConfig: unknown } | null>
  newestSha(clientId: string, month: SlMonth): Promise<string | null>
  insert(row: LoadRow): Promise<void>
  log(line: string): void
}
export class LoadRefused extends Error {}
const refuse = (message: string): never => { throw new LoadRefused(message) }

export async function loadUnowned(a: LoadArgs, io: LoadIo): Promise<'written' | 'dry-run' | 'unchanged'> {
  if (io.host !== a.host) refuse(`the database host is ${io.host}, not the --host given`)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(a.month)) refuse('--month must be YYYY-MM')
  if (!/^[^\s@]+@avenuez\.com$/i.test(a.by)) refuse('--by must be an @avenuez.com email')
  const client = (await io.findClient(a.client)) ?? refuse(`no client ${a.client}`)
  const cfg = (client.dashSocialConfig ?? {}) as { socialListening?: unknown; reportingMonths?: unknown }
  const parsed = parseSocialListeningSetting(cfg.socialListening)
  const setting = parsed.kind === 'ok' ? parsed.setting : refuse(`${a.client} has no usable socialListening setting`)
  const unowned = setting.unowned ?? refuse(`${a.client} has no socialListening.unowned setting`)
  const months = parseReportingMonths(cfg.reportingMonths)
  const own = months.ok ? months.cfg.firstMonth : refuse(`${a.client} has no usable reportingMonths`)
  // The tab's first month, as socialListeningRangeFor works it out: the later of the two.
  const first = setting.firstMonth && setting.firstMonth > own ? setting.firstMonth : own
  if (a.month > first) refuse(`upload ${a.month} from the page`)
  if (a.month === first && unowned.clientsSee) refuse(`clients can already see ${a.month}, so upload it from the page`)

  const r = parseTalkwalkerExport(io.bytes, { topic: 'brand', topicName: setting.brandTopic, month: a.month, owned: { filter: unowned.filter, view: 'unowned' } })
  const data = r.ok ? r.data : refuse(`the file did not pass:\n  ${r.failed.map((f) => `${f.rule}: ${f.message}`).join('\n  ')}`)
  const sha256 = createHash('sha256').update(io.bytes).digest('hex')
  io.log(`target: ${io.host}, client ${a.client}, ${a.month}: ${data.results} results, ${data.themes.length} themes, ${data.influencers?.length ?? 0} authors, ${io.bytes.length} bytes`)
  if ((await io.newestSha(client.id, a.month)) === sha256) { io.log('UNCHANGED: this file is already the newest for the month.'); return 'unchanged' }
  if (!a.apply) { io.log('DRY RUN: nothing written. Add --apply to write.'); return 'dry-run' }
  // Always "before clients could see it": these months have no page of their own, so a corrected file replaces the earlier one
  // in year to date and in the changes.
  await io.insert({ clientId: client.id, month: a.month, data, raw: io.bytes, sha256, byteSize: io.bytes.length, beforeOpen: true, by: a.by })
  io.log('WRITTEN: 1 row.')
  return 'written'
}
