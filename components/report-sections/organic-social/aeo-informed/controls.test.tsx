import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const { push, params } = vi.hoisted(() => ({ push: vi.fn(), params: { value: 'section=organic-social&subsection=organic-aeo-informed&dateRange=last_30_days' } }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/dashboard/a-client/reports',
  useSearchParams: () => new URLSearchParams(params.value),
}))

import { ExportModeProvider } from '@/components/export/export-mode'
import { AeoJumpLinks, AeoRangeControl } from './controls'

beforeEach(() => push.mockReset())

describe('the range control (aeo=)', () => {
  it('shows MoM, YTD and All time (the outline\'s words) with the current one pressed, and choosing one sets aeo and keeps every other param', () => {
    render(<AeoRangeControl value="month" />)
    expect(screen.getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['MoM', 'true'], ['YTD', 'false'], ['All time', 'false']])
    fireEvent.click(screen.getByRole('button', { name: 'YTD' }))
    expect(push).toHaveBeenCalledWith('/dashboard/a-client/reports?section=organic-social&subsection=organic-aeo-informed&dateRange=last_30_days&aeo=ytd')
  })
  it('choosing MoM removes aeo, so the default URL stays clean', () => {
    params.value = 'section=organic-social&aeo=all'
    render(<AeoRangeControl value="all" />)
    fireEvent.click(screen.getByRole('button', { name: 'MoM' }))
    expect(push).toHaveBeenCalledWith('/dashboard/a-client/reports?section=organic-social')
  })
  it('in the PDF export it is the chosen range as text, not buttons', () => {
    render(<ExportModeProvider><AeoRangeControl value="ytd" /></ExportModeProvider>)
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(screen.getByText('YTD')).toBeTruthy()
  })
})

describe('the jump links', () => {
  it('go to the two sections on the page, and stay out of the PDF', () => {
    const { container } = render(<AeoJumpLinks />)
    expect(screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Visibility', '#aeo-visibility'], ['Opportunities', '#aeo-opportunities']])
    expect(container.firstElementChild!.hasAttribute('data-export-hide')).toBe(true)
  })
})
