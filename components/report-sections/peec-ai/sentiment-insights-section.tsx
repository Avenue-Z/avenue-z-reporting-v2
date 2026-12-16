import { Sparkles } from 'lucide-react'
import { getProfoundSentiment } from '@/lib/profound/sentiment'
import { getClientBySlug } from '@/lib/db/queries'
import type { AEOModel } from '@/lib/peec/models'
import { SentimentInsights } from './sentiment-insights'

/**
 * Loading placeholder mirroring the Sentiment Insights card shell so the
 * PR Influence body can paint while this section streams in behind its own
 * Suspense boundary (the claims call can page by cursor) -- no layout
 * shift.
 */
export function SentimentSkeleton() {
  return (
    // "Still loading" to the PDF export's readiness check (lib/export/readiness.ts).
    <section className="rounded-xl border border-white/[0.08] bg-bg-surface p-6" data-export-pending="">
      <header className="mb-4 flex items-center gap-3">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#60FF80]/10">
          <Sparkles className="h-4 w-4 text-[#60FF80]" />
        </span>
        <h3 className="text-sm font-bold uppercase tracking-widest text-text-muted">Sentiment Insights</h3>
        <div className="ml-auto h-6 w-28 animate-pulse rounded-full bg-white/[0.06]" />
      </header>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="h-28 animate-pulse rounded-md border border-white/[0.06] bg-white/[0.02]" />
        <div className="h-28 animate-pulse rounded-md border border-white/[0.06] bg-white/[0.02]" />
      </div>
    </section>
  )
}

/**
 * Server wrapper that fetches Profound sentiment and renders the client card.
 * Rendered inside its own <Suspense> by PR Influence so the v2 sentiment calls
 * (the pill, and the claims paged by cursor) stream independently. Gated to Profound-configured clients by the caller
 * (PR Influence renders this only when the client row has a profoundCategoryId,
 * #138 P6); clientSlug is threaded through so brand/category resolve per
 * client and the sentiment cache key carries a client dimension (#138 P7).
 */
export async function SentimentInsightsSection({
  clientSlug,
  dateRange,
  models,
}: {
  clientSlug: string
  dateRange: string
  models: AEOModel[] | null
}) {
  // #697: a client missing its Profound setup gets a "not set up" card, not the "try a wider date range" copy, and the
  // fetcher is not called. The checks follow resolveProfoundConfig (lib/profound/sentiment.ts); a blank brand also counts
  // as missing. This tab is not health checked: the sweep only renders each report's landing tab.
  const client = await getClientBySlug(clientSlug)
  if (!client?.profoundCategoryId || !client.peecYourBrand?.trim()) {
    console.warn(`[pr-influence] Profound sentiment not set up slug=${clientSlug} category=${client?.profoundCategoryId ? 'set' : 'missing'} brand=${client?.peecYourBrand?.trim() ? 'set' : 'missing'}`)
    return <SentimentInsights data={null} notConfigured />
  }
  let data: Awaited<ReturnType<typeof getProfoundSentiment>> | null = null
  try {
    data = await getProfoundSentiment(clientSlug, dateRange, null, models)
  } catch (e) {
    console.error('[pr-influence] Profound sentiment fetch failed:', e)
  }
  return <SentimentInsights data={data} />
}
