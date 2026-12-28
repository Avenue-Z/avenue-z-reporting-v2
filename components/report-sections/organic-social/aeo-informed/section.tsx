// The AEO Informed Social tab's body, under the shared Insights header the Organic Social report renders for this view (index.tsx). Spec
// docs/superpowers/specs/2026-11-12-aeo-informed-social-tab-design.md, sections 2 and 3. Server only.
//
// The flow: the client's setting (lib/organic-social/aeo-tab/setting.ts) -> the window for the served month and the chosen range (params.ts,
// aeoWindow) -> the one read (data.ts, getAeoTabData: the lock for a locked month, else the cached live read) -> the blocks below.
import { getClientBySlug } from '@/lib/db/queries'
import { requestClock } from '@/lib/organic-social/locked-range'
import { aeoSettingProblem, logMalformedAeoSetting, parseAeoInformedSetting } from '@/lib/organic-social/aeo-tab/setting'
import { aeoWindow, type AeoRange, type AeoWindow } from '@/lib/organic-social/aeo-tab/params'
import { getAeoTabData } from '@/lib/organic-social/aeo-tab/data'
import { SORT_KEYS, capRows } from '@/lib/organic-social/aeo-tab/top-rows'
import { kitActive } from '@/lib/organic-social/design-from'
import { NoData } from '../no-data'
import { Fallback } from '../parts/shared'
import { AeoRangeControl, AeoMinControl } from './controls'
import { AeoGraphs } from './graphs'
import { drawnGraphIds } from '@/lib/organic-social/aeo-tab/graph-titles'
import { AeoTiles } from './tiles'
import { AeoTable } from './aeo-table'
import kit from '../design/kit.module.css'
import { GlowMark } from '../design/frames'
import { ChartBoxCell } from '../design/chart-box'
import { aeoGraphBoxes } from './graph-boxes'
import { SlNotesPanel } from '../social-listening/notes-panel'
import { AEO_NOTES_CHANNEL, aeoNoteChart, buildAeoChartNotes, type AeoMark } from '@/lib/organic-social/aeo-tab/notes'
import { GRAPH_TITLE } from '@/lib/organic-social/aeo-tab/graph-titles'
import { getChartNotes } from '@/lib/organic-social/chart-notes/select'
import { noteCapabilities } from '@/lib/organic-social/chart-notes/permissions'
import { todayUtc } from '@/lib/organic-social/chart-notes/validate'
import { notesOn } from '@/lib/organic-social/chart-notes/enabled'
import { viewerForRole } from '@/lib/organic-social/reporting-months'
import type { ChartNote } from '@/lib/db/schema'
import type { DashChannel } from '@/lib/organic-social/metrics'
import type { GraphId } from '@/lib/organic-social/aeo-informed/graphs'
import type { ReactNode } from 'react'
import {
  COMPETITOR_LINE, COMPETITOR_TABLE_TITLE, NO_DATA_FOR_WINDOW, TIMEOUT_TEXT, URL_GAPS_LINE, URL_GAPS_TITLE, notStartedText, ownTableTitle, periodLine,
} from './copy'

export type AeoViewer = { role: string | undefined; email: string | null; preview: boolean; exporting: boolean }

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

function Heading({ title, line, right }: { title: string; line?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-lg font-extrabold text-white">{title}</h2>
        {line && <p className="text-xs text-text-muted">{line}</p>}
      </div>
      {right}
    </div>
  )
}

/**
 * `servedRange` is the range the page serves (a locked month's for a client on locked months); `aeo` and `aeoMin` come from the URL, already
 * parsed. A client without the setting or a Peec project renders nothing (the tab rule hides the tab, so only a hand-typed URL gets here).
 * `monthKey` is the served reporting month (null for a client without reporting months); it decides the design kit's look (option B).
 */
export async function AeoInformedSection({ clientSlug, servedRange, aeo, aeoMin, deadlineMs, monthKey, viewer }: {
  clientSlug: string; servedRange: string; aeo: AeoRange; aeoMin: number; role: string | undefined; deadlineMs: number; monthKey: string | null
  /** Who is looking, for the graph boxes and notes (feedback 2026-12-01): the real role, the email (null under preview and in the PDF),
   *  Preview as client, and the PDF export. Absent: no boxes and no notes. */
  viewer?: AeoViewer
}) {
  const client = await getClientBySlug(clientSlug)
  if (!client) return null
  const problem = aeoSettingProblem(client)
  if (problem) { logMalformedAeoSetting(clientSlug, problem); return null }
  const parsed = parseAeoInformedSetting(client.dashSocialConfig?.aeoInformedSocial)
  if (parsed.kind !== 'ok' || !client.peecCustomerProjectId) return null
  const setting = parsed.setting
  // The design kit (plan docs/superpowers/plans/2026-11-23-os-design-phase1.md, Task 10): only when the client's setting asks
  // for it (`design: "kit"`, setting.ts), the tiles and the graphs take the kit's look inside the kit's colours. Without it,
  // the tab is exactly as before (kit.test.tsx's snapshots, recorded before this change). Option B: and only on a served month on or
  // after the client's designFrom, the same rule as the rest of the report (design-from.ts); the body logs a malformed one.
  // Worked out here, before any early return, so every state of a kit month carries the glow's marker (the last look fixes, L1).
  const kitLook = setting.design === 'kit' && kitActive(client, monthKey)
  const glow = kitLook ? <GlowMark /> : null

  // One clock per request (requestClock): its New York date decides the lock, as for Dash; the UTC date the window and the as-of.
  const clock = requestClock()
  let w: AeoWindow
  try {
    w = aeoWindow({ servedRange, range: aeo, allTimeFrom: setting.allTimeFrom, today: addDays(clock.lastCompleteUtcDay, 1) })
  } catch (e) {
    console.error(`[aeo-informed] window failed slug=${clientSlug} range=${aeo} error=${e instanceof Error ? e.name : 'Error'}`)
    return glow ? <>{glow}<Fallback kind="error" /></> : <Fallback kind="error" />
  }

  const controls = (
    <div data-aeo-block="controls" className="flex flex-wrap items-center justify-between gap-3">
      <AeoRangeControl value={aeo} />
      {w.kind === 'ok' && <p className="text-xs text-text-muted">{periodLine(w.window, w.previousDays)}</p>}
    </div>
  )
  if (w.kind === 'not-started') return <div className="space-y-6">{glow}{controls}<NoData message={notStartedText(w.monthLabel)} /></div>
  if (w.kind === 'before-data') return <div className="space-y-6">{glow}{controls}<NoData message={NO_DATA_FOR_WINDOW} /></div>

  const data = await getAeoTabData({
    client: { id: client.id, slug: client.slug, dashSocialConfig: client.dashSocialConfig }, projectId: client.peecCustomerProjectId, setting: { ...setting, minCompetitors: aeoMin },
    window: w.window, asOf: w.asOf, range: aeo, deadlineMs, today: clock.today,
  })
  if (data.kind === 'no-chats') return <div className="space-y-6">{glow}{controls}<NoData message={NO_DATA_FOR_WINDOW} /></div>
  if (data.kind === 'error') return <div className="space-y-6">{glow}{controls}<Fallback kind={data.reason} timeoutText={TIMEOUT_TEXT} /></div>

  // A locked and a live result render the same way, as the Dash tabs do. Each table gets only the rows some top 50 needs, cut here on the
  // server so the browser never receives the rest (feedback 2026-12-01, top-rows.ts); the tiles and Citation share were computed over the
  // whole pull by the adapter, so the cut never changes them.
  const r = data.result
  const showChange = w.previousDays !== null
  const brands = r.meta.brands
  // hideFourthGraph (feedback 2026-12-01): the fourth graph is not drawn and its points never reach the browser. The adapter still pulled
  // it, so the lock key and every stored month are unchanged.
  const hideFourth = setting.hideFourthGraph === true
  const drawn = new Set(drawnGraphIds(setting.fourthGraph, hideFourth))
  const graphPoints = r.graphs.filter((p) => drawn.has(p.graphId))
  // The analysis box under each drawn graph (feedback 2026-12-01, spec section 4.5): kit months only, the rule every Organic Social box
  // follows (November forward), and only with a viewer. Keyed by the range on screen.
  // Under each graph, its notes list then its box (spec section 4.3): notes on the same kit months, and only for a client with notes on.
  // A client, Preview as client and the PDF get approved notes only, as on Social Listening (social-listening/section.tsx).
  const below: Partial<Record<GraphId, ReactNode>> = {}
  const marks: Partial<Record<GraphId, AeoMark[]>> = {}
  if (kitLook && viewer) {
    let noteRows: ChartNote[] | null = null
    if (notesOn(client)) {
      try {
        // The table's channel column is text; getChartNotes names the Dash channels only.
        noteRows = await getChartNotes(client.id, AEO_NOTES_CHANNEL as string as DashChannel)
      } catch {
        console.error(`[aeo-informed] notes read failed slug=${clientSlug}; showing none`)
      }
    }
    const clientView = viewerForRole(viewer.role) !== 'team' || viewer.preview || viewer.exporting
    const caps = clientView ? { canEdit: false, canApprove: false } : noteCapabilities(viewer.role, viewer.email)
    const today = todayUtc()
    const boxes = await aeoGraphBoxes({ client, slug: clientSlug, viewer, servedRange, range: aeo, graphs: [...drawn] })
    for (const id of drawn) {
      let notesNode: ReactNode = null
      if (noteRows) {
        const weeks = [...new Map(graphPoints.filter((p) => p.graphId === id).map((p) => [p.weekStart, { start: p.weekStart, end: p.weekEnd }])).values()]
        const n = buildAeoChartNotes(noteRows, { chart: aeoNoteChart(id), weeks, caps, clientSlug, today, allTimeFrom: setting.allTimeFrom })
        if (n.graphMarks.length) marks[id] = n.graphMarks
        notesNode = <SlNotesPanel notes={{ marks: n.marks, panel: n.panel, ...(n.controls ? { controls: n.controls } : {}) }} title={GRAPH_TITLE[id]} />
      }
      const box = boxes[id]
      if (notesNode || box) below[id] = <>{notesNode}{box && <ChartBoxCell box={box} />}</>
    }
  }
  // The PDF (issue #576): stacked graphs, or graphs with notes and boxes under them, are taller than a page (739 px; three kit cards alone
  // are about 920 px), so each graph is its own unbreakable block and the export breaks between them. Four graphs two across with nothing
  // under them still fit a page and stay one block, exactly as before.
  const perGraphBlocks = hideFourth || Object.keys(below).length > 0
  return (
    <div className={kitLook ? `${kit.root} space-y-10` : 'space-y-8'}>
      {glow}
      {controls}
      <section data-aeo-block="graphs" {...(perGraphBlocks ? {} : { 'data-export-block': '' })}>
        <AeoGraphs graphs={graphPoints} fourthGraph={setting.fourthGraph} {...(hideFourth ? { hideFourth } : {})} {...(kitLook ? { look: 'kit' as const } : {})}
          {...(Object.keys(below).length ? { below } : {})} {...(Object.keys(marks).length ? { marks } : {})} {...(perGraphBlocks ? { blocks: true } : {})} />
      </section>
      <section data-aeo-block="tiles" data-export-block="">
        <AeoTiles totals={r.totals} previousDays={w.previousDays} {...(kitLook ? { kit: true } : {})} />
      </section>
      <section data-aeo-block="own" data-export-block="">
        <Heading title={ownTableTitle(r.meta.ownBrandName)} />
        <AeoTable kind="socials" rows={capRows(r.socialsOwn, SORT_KEYS.socials)} total={r.socialsOwn.length} brands={brands} showChange={showChange} />
      </section>
      <section data-aeo-block="competitor" data-export-block="">
        <Heading title={COMPETITOR_TABLE_TITLE} line={COMPETITOR_LINE} />
        <AeoTable kind="socials" rows={capRows(r.socialsCompetitor, SORT_KEYS.socials)} total={r.socialsCompetitor.length} brands={brands} showChange={showChange} />
      </section>
      <section data-aeo-block="gaps" data-export-block="">
        <Heading title={URL_GAPS_TITLE} line={URL_GAPS_LINE} right={<AeoMinControl value={aeoMin} />} />
        <AeoTable kind="gaps" rows={capRows(r.urlGaps, SORT_KEYS.gaps)} total={r.urlGaps.length} brands={brands} showChange={showChange} />
      </section>
    </div>
  )
}
