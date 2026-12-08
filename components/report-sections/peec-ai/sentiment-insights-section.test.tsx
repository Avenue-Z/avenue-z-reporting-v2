import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

// #697: a client missing its Profound setup (category or brand name) must not call the cached sentiment fetcher. That
// fetcher records any throw as a failed source in the health beacon before this section can catch it, which marks PR
// Influence down and pages Slack. The card says the setup is missing instead of "try a wider date range".
const getClientBySlug = vi.fn()
const getProfoundSentiment = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (s: string) => getClientBySlug(s) }))
vi.mock('@/lib/profound/sentiment', () => ({ getProfoundSentiment: (...a: unknown[]) => getProfoundSentiment(...a) }))

import { TooltipProvider } from '@/components/ui/tooltip'
import { SentimentInsightsSection } from './sentiment-insights-section'

const show = async (clientSlug: string) =>
  render(<TooltipProvider>{await SentimentInsightsSection({ clientSlug, dateRange: 'last_30_days', models: null })}</TooltipProvider>)

const NOT_SET_UP = /Profound sentiment isn.t set up for this client yet/
const TRY_WIDER = /Try a wider date range/

beforeEach(() => { getClientBySlug.mockReset(); getProfoundSentiment.mockReset() })

describe('SentimentInsightsSection when the client is missing its Profound setup (#697)', () => {
  it('a category with no brand name: no fetch, and the card says the setup is missing', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'moved', profoundCategoryId: 'cat1', peecYourBrand: null })
    await show('moved')
    expect(getProfoundSentiment).not.toHaveBeenCalled()
    expect(screen.getByText(NOT_SET_UP)).toBeTruthy()
    expect(screen.queryByText(TRY_WIDER)).toBeNull()
  })

  it('a blank brand name counts as missing', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'moved', profoundCategoryId: 'cat1', peecYourBrand: '  ' })
    await show('moved')
    expect(getProfoundSentiment).not.toHaveBeenCalled()
    expect(screen.getByText(NOT_SET_UP)).toBeTruthy()
  })

  it('no Profound category: no fetch, and the card says the setup is missing', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'x', profoundCategoryId: null, peecYourBrand: 'Mine' })
    await show('x')
    expect(getProfoundSentiment).not.toHaveBeenCalled()
    expect(screen.getByText(NOT_SET_UP)).toBeTruthy()
  })

  it('both set: fetches as before, and an empty result keeps the date-range copy', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'avenue-z', profoundCategoryId: 'cat1', peecYourBrand: 'Avenue Z' })
    getProfoundSentiment.mockResolvedValue(null)
    await show('avenue-z')
    expect(getProfoundSentiment).toHaveBeenCalledWith('avenue-z', 'last_30_days', null, null)
    expect(screen.getByText(TRY_WIDER)).toBeTruthy()
    expect(screen.queryByText(NOT_SET_UP)).toBeNull()
  })
})
