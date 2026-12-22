'use server'

// The Technical Audit snapshot page's staff actions: upload a Google Search Console export, publish or unpublish a
// month, hide or annotate an issue row. Every action re-checks the session and looks the client up by slug on the
// server; every snapshot is read through its client, so an id from another client is "not found". Logs name the slug,
// snapshot and slot only: never a file name, a value from the file, or a database message.
import { auth } from '@/auth'
import { revalidatePath } from 'next/cache'
import { getClientBySlug } from '@/lib/db/queries'
import { isTechAuditStaff } from '@/lib/technical-audit/staff'
import { MAX_GSC_BYTES, parseGscCwv, parseGscPageIndexing } from '@/lib/technical-audit/gsc-export'
import { fetchAhrefsIssueUrls } from '@/lib/technical-audit/ahrefs'
import { findSfIssueUrls } from '@/lib/technical-audit/sf'
import { buildUrlCsv, collectIssueUrls } from '@/lib/technical-audit/url-export'
import { completeRun, getRunRaw, getSnapshotBundle, setHidden, setOverride, setSnapshotStatus } from '@/lib/technical-audit/store'
import { rowExportContext, rowOverrideKeys } from '@/lib/technical-audit/view'
import type { RowOverrideKeys } from '@/lib/technical-audit/view'
import type { TechAuditMetricsInsert } from '@/lib/technical-audit/store'
import type { Parsed, SourceIssue, TaSource } from '@/lib/technical-audit/types'

type Failure = { ok: false; error: string }
type Result = { ok: true } | Failure

const fail = (error: string): Failure => ({ ok: false, error })
const FORBIDDEN = fail('forbidden')
const SAVE_FAILED = fail('Could not save. Try again.')
/** The row the page named is not in that snapshot now: usually the issue map changed (an hourly refresh after a Sheet
 *  edit, or a fallback to the built-in list) since the page loaded. Also returned for another client's snapshot. */
const ROW_CHANGED = fail('This row has changed. Reload the page and try again.')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NOTE_MAX = 280
const SLOTS = ['gsc_indexing', 'gsc_cwv_mobile', 'gsc_cwv_desktop'] as const
type Slot = (typeof SLOTS)[number]

/** The staff member's email, or null for no session or a non-staff one. */
async function staffEmail(): Promise<string | null> {
  const session = await auth()
  const email = session?.user?.email
  return isTechAuditStaff(session) && typeof email === 'string' ? email : null
}

/** A form field as a string, or null when absent or not text (a File in a text field). */
function field(form: FormData, name: string): string | null {
  const v = form.get(name)
  return typeof v === 'string' ? v : null
}

const asSlug = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const asSnapshotId = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null)
// No length cap: an unmapped row's key is `source:<native name>`, which is unbounded text. The key is only compared
// against the rows the server builds, and Next's server-action body limit bounds its size.
const asIssueKey = (v: unknown) => (typeof v === 'string' && v ? v : null)

function revalidateReports() {
  revalidatePath('/dashboard/[clientSlug]/reports', 'page')
  revalidatePath('/portal/[clientSlug]/reports', 'page')
}

/** What one parsed slot writes: only that slot's metrics columns, its issues, and the export date. */
function slotWrite(slot: Slot, bytes: Uint8Array): Parsed<{ metrics: Partial<TechAuditMetricsInsert>; issues: SourceIssue[]; exportDate: string | null }> {
  if (slot === 'gsc_indexing') {
    const r = parseGscPageIndexing(bytes)
    if (!r.ok) return r
    const { indexed, notIndexed, issues, exportDate } = r.value
    return { ok: true, value: { metrics: { gscIndexed: indexed, gscNotIndexed: notIndexed }, issues, exportDate } }
  }
  const device = slot === 'gsc_cwv_mobile' ? 'mobile' : 'desktop'
  const r = parseGscCwv(bytes, device)
  if (!r.ok) return r
  const { poor, ni, good, issues, exportDate } = r.value
  const metrics: Partial<TechAuditMetricsInsert> = device === 'mobile'
    ? { cwvMobilePoor: poor, cwvMobileNi: ni, cwvMobileGood: good }
    : { cwvDesktopPoor: poor, cwvDesktopNi: ni, cwvDesktopGood: good }
  return { ok: true, value: { metrics, issues, exportDate } }
}

/**
 * Upload one GSC export into one slot of one snapshot. Form fields: `clientSlug`, `snapshotId`, `slot`
 * (gsc_indexing | gsc_cwv_mobile | gsc_cwv_desktop) and `file`. Nothing is stored unless the file parses as the
 * report that slot expects.
 */
export async function uploadGscExport(form: FormData): Promise<Result> {
  const email = await staffEmail()
  if (!email) return FORBIDDEN

  const slug = asSlug(field(form, 'clientSlug'))
  const snapshotId = asSnapshotId(field(form, 'snapshotId'))
  const slotField = field(form, 'slot')
  const slot = SLOTS.find((s) => s === slotField)
  const file = form.get('file')
  if (!slug) return fail('invalid client')
  if (!snapshotId) return fail('invalid snapshot')
  if (!slot) return fail('invalid slot')
  if (!(file instanceof File) || file.size === 0) return fail('Choose the Search Console .xlsx export to upload.')
  if (file.size > MAX_GSC_BYTES) return fail('The file is larger than 2 MB.')

  const client = await getClientBySlug(slug)
  if (!client) return fail('client not found')
  const bundle = await getSnapshotBundle(client.id, snapshotId)
  if (!bundle) return fail('snapshot not found')
  const where = `[tech-audit] ${client.slug} ${bundle.snapshot.snapshotDate}`

  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.byteLength > MAX_GSC_BYTES) return fail('The file is larger than 2 MB.')
  let parsed: ReturnType<typeof slotWrite>
  try {
    parsed = slotWrite(slot, bytes)
  } catch {
    // The parser can quote the file in its error: not logged.
    console.error(`${where} ${slot} parse threw`)
    return fail("This isn't a Search Console export the page can read.")
  }
  if (!parsed.ok) {
    console.warn(`${where} ${slot} refused`)
    return fail(parsed.reason)
  }

  const { metrics, issues, exportDate } = parsed.value
  try {
    // No requireDraft: a staff re-upload to a published month goes live immediately.
    await completeRun(client.id, snapshotId, slot satisfies TaSource, bytes, {
      metrics, issues, snapshot: { gscExportDate: exportDate ?? new Date().toISOString().slice(0, 10) },
    }, { uploadedBy: email })
  } catch {
    console.error(`${where} ${slot} store failed`)
    return fail('Could not save the upload. Try again.')
  }
  revalidateReports()
  console.info(`${where} ${slot} stored`)
  return { ok: true }
}

async function setStatus(
  input: { clientSlug: string; snapshotId: string },
  status: 'draft' | 'published',
): Promise<Result> {
  const email = await staffEmail()
  if (!email) return FORBIDDEN
  if (typeof input !== 'object' || input === null) return fail('invalid request')
  const slug = asSlug(input.clientSlug)
  const snapshotId = asSnapshotId(input.snapshotId)
  if (!slug) return fail('invalid client')
  if (!snapshotId) return fail('invalid snapshot')
  const client = await getClientBySlug(slug)
  if (!client) return fail('client not found')
  try {
    await setSnapshotStatus(client.id, snapshotId, status, email)
  } catch (e) {
    if (e instanceof Error && e.message === 'Snapshot not found') return fail('snapshot not found')
    console.error(`[tech-audit] ${client.slug} ${snapshotId} ${status} failed`)
    return SAVE_FAILED
  }
  revalidateReports()
  console.info(`[tech-audit] ${client.slug} ${snapshotId} ${status}`)
  return { ok: true }
}

export async function publishSnapshot(input: { clientSlug: string; snapshotId: string }): Promise<Result> {
  return setStatus(input, 'published')
}

export async function unpublishSnapshot(input: { clientSlug: string; snapshotId: string }): Promise<Result> {
  return setStatus(input, 'draft')
}

/** The client and the server-built override keys of one issue row (the row whose canonical key is `issueKey` in
 *  that client's snapshot), or the refusal. The browser names the row; it never sends the keys to write. */
async function findRow(slug: string, snapshotId: string, issueKey: string): Promise<{ slug: string; clientId: string; keys: RowOverrideKeys } | Failure> {
  const client = await getClientBySlug(slug)
  if (!client) return fail('client not found')
  let keys: RowOverrideKeys | null
  try {
    keys = await rowOverrideKeys(client.id, snapshotId, issueKey)
  } catch {
    console.error(`[tech-audit] ${client.slug} ${snapshotId} issue lookup failed`)
    return SAVE_FAILED
  }
  if (!keys) return ROW_CHANGED
  return { slug: client.slug, clientId: client.id, keys }
}

/** Annotate one issue row for a brand. `issueKey` is the row's canonical key in snapshot `snapshotId`. `note`: trimmed,
 *  at most 280 characters, empty clears it. It is written to the row's `overrideKey` (the override row whose note is in
 *  effect), and the notes under the row's other keys are cleared in the same write, so clearing the note in effect never
 *  brings another one back. Notes only: hiding goes through setIssueHidden, which writes every key the row may be
 *  stored under; a `hidden` field sent here is ignored. */
export async function setIssueOverride(
  input: { clientSlug: string; snapshotId: string; issueKey: string; note?: string | null },
): Promise<Result> {
  const email = await staffEmail()
  if (!email) return FORBIDDEN
  if (typeof input !== 'object' || input === null) return fail('invalid request')
  const slug = asSlug(input.clientSlug)
  const snapshotId = asSnapshotId(input.snapshotId)
  const issueKey = asIssueKey(input.issueKey)
  if (!slug) return fail('invalid client')
  if (!snapshotId) return fail('invalid snapshot')
  if (!issueKey) return fail('invalid issue')
  const { note } = input
  if (note != null && typeof note !== 'string') return fail('invalid note')
  if (note === undefined) return fail('nothing to change')
  const trimmed = note === null ? '' : note.trim()
  if (trimmed.length > NOTE_MAX) return fail(`The note is longer than ${NOTE_MAX} characters.`)
  const patch = { note: trimmed === '' ? null : trimmed }

  const row = await findRow(slug, snapshotId, issueKey)
  if ('ok' in row) return row
  const { overrideKey, hideKeys } = row.keys
  try {
    await setOverride(row.clientId, overrideKey, patch, email, hideKeys.filter((k) => k !== overrideKey))
  } catch {
    console.error(`[tech-audit] ${row.slug} override failed`)
    return SAVE_FAILED
  }
  revalidateReports()
  return { ok: true }
}

/** Hide or unhide one issue row (canonical key `issueKey` in snapshot `snapshotId`) under every key it may be stored
 *  under (the row's server-built `hideKeys`: its canonical key, every `source:native` name the map sends to it, and
 *  every stored key that resolves to it), so a later issue-map change or a change of reporting tool cannot bring a
 *  hidden row back. One atomic write; notes untouched. */
export async function setIssueHidden(
  input: { clientSlug: string; snapshotId: string; issueKey: string; hidden: boolean },
): Promise<Result> {
  const email = await staffEmail()
  if (!email) return FORBIDDEN
  if (typeof input !== 'object' || input === null) return fail('invalid request')
  const slug = asSlug(input.clientSlug)
  const snapshotId = asSnapshotId(input.snapshotId)
  const issueKey = asIssueKey(input.issueKey)
  if (!slug) return fail('invalid client')
  if (!snapshotId) return fail('invalid snapshot')
  if (!issueKey) return fail('invalid issue')
  const { hidden } = input
  if (typeof hidden !== 'boolean') return fail('invalid hidden value')

  const row = await findRow(slug, snapshotId, issueKey)
  if ('ok' in row) return row
  try {
    await setHidden(row.clientId, row.keys.hideKeys, hidden, email)
  } catch {
    console.error(`[tech-audit] ${row.slug} hide failed`)
    return SAVE_FAILED
  }
  revalidateReports()
  return { ok: true }
}

/** The whole export may take this long before Ahrefs requests stop (collectIssueUrls adds a line saying so). */
const EXPORT_BUDGET_MS = 45_000

/** A file-name part: lower-case letters and digits joined by single dashes, at most 60 characters. */
const fileSlug = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'issue'

/** The affected URLs of one issue row as CSV text (staff only). Same guards and row lookup as setIssueHidden, so a
 *  non-staff caller or a key that is not in that client's snapshot is refused before anything is fetched. Reads only;
 *  Ahrefs and Drive are asked for this one row's lists. */
export async function exportIssueUrls(
  input: { clientSlug: string; snapshotId: string; issueKey: string },
): Promise<{ ok: true; csv: string; filename: string } | { ok: false; error: string }> {
  const email = await staffEmail()
  if (!email) return FORBIDDEN
  if (typeof input !== 'object' || input === null) return fail('invalid request')
  const slug = asSlug(input.clientSlug)
  const snapshotId = asSnapshotId(input.snapshotId)
  const issueKey = asIssueKey(input.issueKey)
  if (!slug) return fail('invalid client')
  if (!snapshotId) return fail('invalid snapshot')
  if (!issueKey) return fail('invalid issue')

  const row = await findRow(slug, snapshotId, issueKey)
  if ('ok' in row) return row
  const failed = fail('Could not export. Try again.')
  try {
    const [client, ctx] = await Promise.all([getClientBySlug(row.slug), rowExportContext(row.clientId, snapshotId, issueKey)])
    if (!client || !ctx) return ROW_CHANGED
    const lines = await collectIssueUrls(
      { getRunRaw, fetchAhrefsIssueUrls, findSfIssueUrls },
      {
        slug: row.slug, clientId: row.clientId, snapshot: ctx.snapshot, ahrefsProjectId: client.ahrefsProjectId ?? null,
        detail: ctx.detail, deadlineMs: Date.now() + EXPORT_BUDGET_MS,
      },
    )
    return {
      ok: true,
      csv: buildUrlCsv(lines),
      filename: `affected-urls-${row.slug}-${ctx.snapshot.snapshotDate}-${fileSlug(issueKey)}.csv`,
    }
  } catch {
    console.error(`[tech-audit] ${row.slug} ${snapshotId} export failed`)
    return failed
  }
}
