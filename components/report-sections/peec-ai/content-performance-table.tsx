'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'
import type { ContentPerformanceRow } from '@/lib/peec/content-performance-rows'
import type { AzBadge } from '@/lib/content-calendar/pages'
import { SortableTable, type SortableColumn } from './sortable-table'
import { renderDelta } from './content-impact-tables'
import { GA4 } from '@/lib/peec/metric-definitions'
import { useExportMode } from '@/components/export/export-mode'
import kit from '@/components/report-sections/organic-social/design/kit.module.css'
import { SectionCard } from './content-impact-sections/cards'
import { CONTENT } from './content-impact-sections/heads'
import { lookProp, type AeoLook } from './content-impact-sections/look'

type Scope = 'az' | 'all'

const SCOPES = [['az', 'Avenue Z content'], ['all', 'All cited pages']] as const

const BADGE_LABEL: Record<AzBadge, string> = {
  new: 'New',
  optimized: 'Optimized',
  'new-optimized': 'New · Optimized',
  other: 'Avenue Z',
}
const BADGE_COLOR: Record<AzBadge, string> = {
  new: 'bg-[#60FF80]/10 text-[#60FF80]',
  optimized: 'bg-[#39A0FF]/10 text-[#39A0FF]',
  'new-optimized': 'bg-[#60FDFF]/10 text-[#60FDFF]',
  other: 'bg-white/[0.06] text-white/40',
}

const TT = {
  page: 'Calendar topic, else the Peec page title, else the path. The slug links to the live page. (Avenue Z internal — content calendar + Peec AI.)',
  badge: 'Whether the content calendar lists this page as new, optimized, or both. Blank when the page is not in the calendar. (Avenue Z internal — content calendar.)',
  published: 'Earliest Publish Date among the page\'s New (or unclassified) calendar rows. A page appears in Avenue Z content only when a calendar row\'s Status is exactly "Published". "--" for a page only ever optimized. (Avenue Z internal — content calendar.)',
  lastOptimized: 'Latest Publish Date among the page\'s Optimized calendar rows. "--" when never optimized. (Avenue Z internal — content calendar.)',
  promptCoverage: 'Percentage of tracked prompts citing this specific URL. (Avenue Z internal - derived from Peec per-URL prompt_id dimension.)',
  citationShare: "This URL's share of all AI citations across every site in the last 30 days. (Peec AI citation_count weighted by URL.)",
  aiReferred: 'GA4 sessions whose source matches the AI referrer domain list (chat.openai.com, perplexity.ai, gemini.google.com, etc.). (GA4 filtered by Avenue Z internal referrer list.)',
  organic: 'GA4 sessions whose default channel group is Organic Search. (GA4 sessionDefaultChannelGroup dimension.)',
  engagementRate: GA4.engagementRate.text,
}

const dash = <span className="text-white/20">--</span>
const date = (v: string | null) => <span className="text-[10px] text-white/40">{v ?? '--'}</span>
const num = (v: number | null, fmt: (n: number) => string) =>
  v == null ? dash : <span className="tabular-nums text-white">{fmt(v)}</span>

function metricCols(
  key: keyof ContentPerformanceRow,
  deltaKey: keyof ContentPerformanceRow,
  label: string,
  tooltip: string,
  fmt: (n: number) => string,
  mode: 'pp' | 'pct',
  deltaClassName?: string,
): SortableColumn<ContentPerformanceRow>[] {
  return [
    {
      key, label, tooltip, align: 'right',
      accessor: (r) => r[key] as number | null,
      render: (r) => num(r[key] as number | null, fmt),
    },
    {
      key: deltaKey, label: 'Δ', align: 'right',
      accessor: (r) => r[deltaKey] as number | null,
      render: (r) => renderDelta(r[deltaKey] as number | null, mode) ?? dash,
      ...(deltaClassName ? { cellClassName: deltaClassName } : {}),
    },
  ]
}

const columns = (deltaClassName?: string): SortableColumn<ContentPerformanceRow>[] => [
  {
    key: 'title', label: 'Page', tooltip: TT.page,
    accessor: (r) => r.title.toLowerCase(),
    render: (r) => (
      <div className="max-w-[260px]">
        <span className="block truncate font-medium text-white" title={r.title}>{r.title}</span>
        {r.url ? (
          <a
            href={r.url}
            target="_blank"
            rel="noopener noreferrer"
            className="block truncate text-[10px] text-white/40 underline-offset-2 hover:text-white/70 hover:underline"
            title={r.url}
          >
            {r.slug}
          </a>
        ) : (
          // No owned domain to resolve a bare calendar path against (M4): the slug, unlinked.
          <span className="block truncate text-[10px] text-white/40" title={r.slug}>{r.slug}</span>
        )}
      </div>
    ),
  },
  {
    key: 'badge', label: 'Avenue Z', tooltip: TT.badge,
    accessor: (r) => (r.badge ? BADGE_LABEL[r.badge] : ''),
    render: (r) => r.badge
      ? <span className={cn('inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold', BADGE_COLOR[r.badge])}>{BADGE_LABEL[r.badge]}</span>
      : null,
  },
  { key: 'publishDate', label: 'Published', tooltip: TT.published, accessor: (r) => r.publishDate, render: (r) => date(r.publishDate) },
  { key: 'lastOptimizedDate', label: 'Last optimized', tooltip: TT.lastOptimized, accessor: (r) => r.lastOptimizedDate, render: (r) => date(r.lastOptimizedDate) },
  ...metricCols('promptCoverage', 'promptCoverageDelta', 'Prompt coverage', TT.promptCoverage, (n) => `${n.toFixed(1)}%`, 'pp', deltaClassName),
  ...metricCols('citationShare', 'citationShareDelta', 'Citation share', TT.citationShare, (n) => `${n.toFixed(1)}%`, 'pp', deltaClassName),
  ...metricCols('aiReferred', 'aiReferredDelta', 'AI-referred sessions', TT.aiReferred, (n) => n.toLocaleString(), 'pct', deltaClassName),
  ...metricCols('organic', 'organicDelta', 'Organic sessions', TT.organic, (n) => n.toLocaleString(), 'pct', deltaClassName),
  ...metricCols('engagementRate', 'engagementRateDelta', 'Engagement rate', TT.engagementRate, (n) => `${(n * 100).toFixed(1)}%`, 'pp', deltaClassName),
]
// In the kit look a change and its unit stay on one line, as in the Overview's tables.
const COLUMNS: Record<AeoLook, SortableColumn<ContentPerformanceRow>[]> = { classic: columns(), kit: columns('whitespace-nowrap') }

export function ContentPerformanceTable({
  rows,
  ga4Connected,
  calendarConnected,
  look = 'classic',
}: {
  rows: ContentPerformanceRow[]
  ga4Connected: boolean
  calendarConnected: boolean
  look?: AeoLook
}) {
  const [scope, setScope] = useState<Scope>('az')
  // The PDF export prints the active scope as a label rather than two buttons (as slope-chart does).
  const exportMode = useExportMode()
  const visible = rows.filter((r) => r.scopes.includes(scope))

  const emptyMessage = scope === 'az'
    ? (calendarConnected
        ? 'No published content yet. A calendar row appears here once its Status is set to Published.'
        : 'Connect content calendar (Google Sheet) to populate')
    : 'No cited owned-domain pages available from Peec AI'

  return (
    <SectionCard {...CONTENT} look={look}>
      {exportMode ? (
        <p data-export-toggle-label="" {...(look === 'kit' ? { 'data-export-keep-with-next': '' } : {})} className="text-xs font-semibold text-white">{SCOPES.find(([v]) => v === scope)![1]}</p>
      ) : (
      <div role="group" aria-label="Content scope" className={look === 'kit' ? kit.topics : 'inline-flex w-fit gap-1 rounded-lg border border-white/[0.06] p-0.5'}>
        {SCOPES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={scope === value}
            onClick={() => setScope(value)}
            className={look === 'kit' ? kit.pill : cn(
              'rounded-md px-3 py-1 text-xs font-semibold transition-colors',
              scope === value ? 'bg-white/10 text-white' : 'text-text-muted hover:text-white',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      )}
      <SortableTable
        {...lookProp(look)}
        columns={COLUMNS[look]}
        rows={visible}
        rowKey={(r) => r.key}
        initialPageSize={10}
        defaultSortKey="citationShare"
        defaultSortDir="desc"
        emptyMessage={emptyMessage}
        // Under a commentary box, a table kept whole would leave its title alone on an almost empty page of the PDF.
        exportBreakable={look === 'kit'}
      />
      {!ga4Connected && (
        <p className="text-[10px] text-text-muted">Connect GA4 page-level data to populate session and engagement columns.</p>
      )}
    </SectionCard>
  )
}
