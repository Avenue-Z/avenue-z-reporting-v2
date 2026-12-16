import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { errorLabel } from '@/lib/aeo-outbound/log'
import type { NewPage, Report } from './store'

export class Refused extends Error {}

export function failLine(e: unknown): string {
  return e instanceof Refused ? `REFUSED: ${e.message}` : `FAILED: ${errorLabel(e)}`
}

const clientSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/)
const displayText = z.string().min(1).max(60).refine((s) => !s.includes('\0'))
const day = z.iso.date().refine((s) => !s.startsWith('0000-'))
const rangeSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9_]{1,20}$/),
  label: displayText,
  start: day,
  end: day,
  pulled_at: z.iso.datetime({ precision: 0 }).refine((s) => !s.startsWith('0000-')),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.int().min(1).max(4_000_000),
}).refine((r) => r.start <= r.end, { path: ['start'] })

const clientSchema = z.strictObject({
  slug: clientSlug,
  name: displayText,
  ranges: z.array(rangeSchema).min(1).max(12).refine(
    (ranges) => new Set(ranges.map((r) => r.id)).size === ranges.length, { path: ['id'] },
  ),
})

const manifestSchema = z.strictObject({
  schema_version: z.literal('1.0.0'),
  source_commit: z.string().regex(/^[0-9a-f]{40}$/),
  clients: z.array(clientSchema).min(1).max(50).refine(
    (clients) => new Set(clients.map((c) => c.slug)).size === clients.length, { path: ['slug'] },
  ),
})

export function checkArgs(a: { dir?: string; client?: string; by?: string }) {
  if (!a.dir?.trim()) throw new Refused('Give a folder with --dir.')
  if (!a.client || !clientSlug.safeParse(a.client).success) throw new Refused('Give a valid slug with --client.')
  if (!a.by || !z.email().safeParse(a.by).success) throw new Refused('Give an email address with --by.')
  return { dir: a.dir, client: a.client, by: a.by }
}

export function checkHost(url: string | undefined, host: string | undefined): string {
  if (!url) throw new Refused('DATABASE_URL is missing.')
  let target: URL
  try {
    target = new URL(url)
  } catch {
    throw new Refused('DATABASE_URL is invalid.')
  }
  if (!target.hostname || !['postgresql:', 'postgres:'].includes(target.protocol)) {
    throw new Refused('DATABASE_URL is invalid.')
  }
  if (!host) throw new Refused('Give the database host with --host.')
  if (host !== target.hostname) throw new Refused('The database does not match --host.')
  return host
}

function readManifest(dir: string) {
  let input: unknown
  try {
    const bytes = readFileSync(join(dir, 'manifest.json'))
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new Refused('Cannot read manifest.json as UTF-8 JSON.')
  }

  const parsed = manifestSchema.safeParse(input)
  if (!parsed.success) {
    // Report only schema field names and indices. Zod details may contain untrusted input.
    const path = parsed.error.issues[0].path.join('.')
    throw new Refused(path ? `Invalid manifest.json field: ${path}.` : 'Invalid manifest.json.')
  }
  return parsed.data
}

const digest = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')

function readPage(dir: string, slug: string, range: z.infer<typeof rangeSchema>): string {
  const path = join(dir, 'pages', slug, range.id, `${range.sha256}.html`)
  let bytes: Buffer
  try {
    const info = statSync(path)
    if (!info.isFile() || info.size !== range.bytes) throw new Refused(`Wrong byte count for ${range.id}.`)
    bytes = readFileSync(path)
  } catch (e) {
    if (e instanceof Refused) throw e
    throw new Refused(`Cannot read the page for ${range.id}.`)
  }
  if (bytes.length !== range.bytes || digest(bytes) !== range.sha256) {
    throw new Refused(`Page does not match the manifest for ${range.id}.`)
  }
  if (bytes.includes(0)) throw new Refused(`Zero byte in ${range.id}.`)
  try {
    // Keep a leading byte order mark in the text so re-encoding preserves the original hash.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new Refused(`Invalid UTF-8 in ${range.id}.`)
  }
}

export function readBundle(dir: string, slug: string, savedBy: string): NewPage[] {
  const manifest = readManifest(dir)
  const client = manifest.clients.find((c) => c.slug === slug)
  if (!client) throw new Refused('The requested client is missing from manifest.json.')
  const loadId = randomUUID()
  return client.ranges.map((range, position) => ({
    clientSlug: client.slug,
    clientName: client.name,
    loadId,
    position,
    rangeKey: range.id,
    label: range.label,
    since: range.start,
    until: range.end,
    pulledAt: new Date(range.pulled_at),
    html: readPage(dir, client.slug, range),
    sha256: range.sha256,
    savedBy,
  }))
}

type StoredRange = Pick<NewPage, 'rangeKey' | 'sha256' | 'pulledAt'>

export function describeLoad(next: NewPage[], now: StoredRange[]): { lines: string[]; same: boolean } {
  let same = next.length === now.length
  const lines = next.map(({ rangeKey, sha256, pulledAt }, position) => {
    const previous = now.find((r) => r.rangeKey === rangeKey)
    const date = pulledAt.toISOString()
    if (!previous) {
      same = false
      return `${rangeKey}: new (${date})`
    }
    if (previous === now[position] && previous.sha256 === sha256 && previous.pulledAt.getTime() === pulledAt.getTime()) {
      return `${rangeKey}: same (${date})`
    }
    same = false
    return `${rangeKey}: changed (${previous.pulledAt.toISOString()} to ${date})`
  })
  for (const { rangeKey, pulledAt } of now) {
    if (!next.some((r) => r.rangeKey === rangeKey)) {
      lines.push(`${rangeKey}: will disappear (${pulledAt.toISOString()})`)
    }
  }
  return { lines, same }
}

/** Return the first range that failed verification, reading one page at a time. */
export async function verifyLoad(
  next: NewPage[],
  reports: Report[],
  getPage: (id: string) => Promise<string | null>,
): Promise<string | null> {
  let failed: string | null = null
  for (const { clientSlug, rangeKey, sha256 } of next) {
    const report = reports.find((r) => r.clientSlug === clientSlug && r.rangeKey === rangeKey)
    const page = report ? await getPage(report.id) : null
    if (page === null || digest(page) !== sha256) failed ??= rangeKey
  }
  return failed
}
