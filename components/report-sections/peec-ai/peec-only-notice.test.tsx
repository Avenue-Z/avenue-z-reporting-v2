import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// A direct URL to a Peec tab for a client with no Peec project fetches nothing from Peec, PR Proof or GA4. PR Influence
// still shows its Profound Sentiment Insights card for a client with a Profound category; otherwise both tabs show a notice.
const getClientBySlug = vi.fn()
const peecCalls = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (s: string) => getClientBySlug(s) }))
vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: (...a: unknown[]) => { peecCalls(...a); throw new Error('must not fetch') } }))
vi.mock('@/lib/pr-proof/client', () => ({ getPRProofData: (...a: unknown[]) => { peecCalls(...a); throw new Error('must not fetch') } }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: (...a: unknown[]) => { peecCalls(...a); throw new Error('must not fetch') } }))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({ SharedPartsHeader: () => null }))
vi.mock('./sentiment-insights-section', () => ({
  SentimentInsightsSection: ({ clientSlug }: { clientSlug: string }) => <div>sentiment card for {clientSlug}</div>,
  SentimentSkeleton: () => null,
}))

import { PRInfluenceReport } from './pr-influence'
import { ContentImpactReport } from './content-impact'

const NOTICE = /uses Peec AI data, which isn.t set up for this client/

beforeEach(() => { getClientBySlug.mockReset(); peecCalls.mockReset() })

describe('Peec AEO tabs for a client with no Peec project', () => {
  it('PR Influence shows only the Profound sentiment card for a client with a Profound category', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'moved', peecCustomerProjectId: null, profoundCategoryId: 'cat1' })
    render(await PRInfluenceReport({ clientSlug: 'moved' }))
    expect(screen.getByText('sentiment card for moved')).toBeTruthy()
    expect(screen.getByText('How is AI-driven PR coverage performing?')).toBeTruthy()
    // The subtitle describes only the sentiment card, not the Peec tables this client doesn't get.
    expect(screen.getByText(/How AI answers talk about your brand/)).toBeTruthy()
    expect(screen.queryByText(/publications carry the most AI authority/)).toBeNull()
    expect(screen.queryByText(NOTICE)).toBeNull()
    expect(peecCalls).not.toHaveBeenCalled()
  })

  it('PR Influence shows the notice for a client with neither Peec nor Profound', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'neither', peecCustomerProjectId: null, profoundCategoryId: null })
    render(await PRInfluenceReport({ clientSlug: 'neither' }))
    expect(screen.getByText(NOTICE)).toBeTruthy()
    expect(peecCalls).not.toHaveBeenCalled()
  })

  it('Content Impact shows the notice and fetches nothing, Profound or not', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'moved', peecCustomerProjectId: null, profoundCategoryId: 'cat1' })
    render(await ContentImpactReport({ clientSlug: 'moved', audience: 'client' }))
    expect(screen.getByText(NOTICE)).toBeTruthy()
    expect(peecCalls).not.toHaveBeenCalled()
  })
})
