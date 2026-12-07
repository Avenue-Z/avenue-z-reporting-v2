import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// A direct URL to a Peec-only tab for a client with no Peec project shows a notice and calls nothing that fetches.
const getClientBySlug = vi.fn()
const peecCalls = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (s: string) => getClientBySlug(s) }))
vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: (...a: unknown[]) => { peecCalls(...a); throw new Error('must not fetch') } }))
vi.mock('@/lib/pr-proof/client', () => ({ getPRProofData: (...a: unknown[]) => { peecCalls(...a); throw new Error('must not fetch') } }))
vi.mock('@/lib/ga4/client', async (orig) => ({ ...(await orig<object>()), ga4Query: (...a: unknown[]) => { peecCalls(...a); throw new Error('must not fetch') } }))

import { PRInfluenceReport } from './pr-influence'
import { ContentImpactReport } from './content-impact'

beforeEach(() => {
  getClientBySlug.mockReset(); peecCalls.mockReset()
  getClientBySlug.mockResolvedValue({ slug: 'profound-only', peecCustomerProjectId: null, profoundCategoryId: 'cat1' })
})

describe('Peec-only AEO tabs for a client with no Peec project', () => {
  it('PR Influence shows the notice and fetches nothing', async () => {
    render(await PRInfluenceReport({ clientSlug: 'profound-only' }))
    expect(screen.getByText(/uses Peec AI data, which isn.t set up for this client/)).toBeTruthy()
    expect(peecCalls).not.toHaveBeenCalled()
  })

  it('Content Impact shows the notice and fetches nothing', async () => {
    render(await ContentImpactReport({ clientSlug: 'profound-only', audience: 'client' }))
    expect(screen.getByText(/uses Peec AI data, which isn.t set up for this client/)).toBeTruthy()
    expect(peecCalls).not.toHaveBeenCalled()
  })
})
