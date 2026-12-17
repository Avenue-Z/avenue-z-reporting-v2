// @vitest-environment jsdom
// One switch, two lists: Prompt gaps is closed to clients until opened, the crawler section open until hidden.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ refresh: vi.fn(), setClientVisible: vi.fn(), setClientHidden: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: h.refresh }) }))
vi.mock('@/app/actions/report-sections', () => ({ setClientVisible: h.setClientVisible, setClientHidden: h.setClientHidden }))

import { ClientVisibleSwitch } from './client-visible-switch'

const VK = 'peec-ai:content-impact'
beforeEach(() => {
  vi.clearAllMocks()
  h.setClientVisible.mockResolvedValue({ ok: true })
  h.setClientHidden.mockResolvedValue({ ok: true })
})
afterEach(cleanup)

describe.each(['classic', 'kit'] as const)('the %s look', (look) => {
  test.each([[true, true], [false, false]])('hideable, showing %s: a click saves hidden %s, then the page is read again', async (checked, hidden) => {
    render(<ClientVisibleSwitch clientSlug="acme" viewKey={VK} blockId="crawlers" checked={checked} hideable look={look} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Visible to client' }))
    await waitFor(() => expect(h.refresh).toHaveBeenCalledTimes(1))
    expect(h.setClientHidden.mock.calls).toEqual([['acme', VK, 'crawlers', hidden]])
    expect(h.setClientVisible).not.toHaveBeenCalled()
  })

  test('not hideable: a click still opens the block, as before', async () => {
    render(<ClientVisibleSwitch clientSlug="acme" viewKey={VK} blockId="prompt-gaps" checked={false} look={look} />)
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(h.refresh).toHaveBeenCalledTimes(1))
    expect(h.setClientVisible.mock.calls).toEqual([['acme', VK, 'prompt-gaps', true]])
    expect(h.setClientHidden).not.toHaveBeenCalled()
  })

  test('a refused save says so and reads nothing again', async () => {
    h.setClientHidden.mockResolvedValue({ ok: false, error: 'forbidden' })
    render(<ClientVisibleSwitch clientSlug="acme" viewKey={VK} blockId="crawlers" checked hideable look={look} />)
    fireEvent.click(screen.getByRole('switch'))
    expect(await screen.findByText('forbidden')).toBeTruthy()
    expect(h.refresh).not.toHaveBeenCalled()
  })

  test('a save that throws says so beside the switch, which stays', async () => {
    h.setClientHidden.mockRejectedValue(new Error('connection refused'))
    render(<ClientVisibleSwitch clientSlug="acme" viewKey={VK} blockId="crawlers" checked hideable look={look} />)
    fireEvent.click(screen.getByRole('switch'))
    expect(await screen.findByText('Save failed')).toBeTruthy()
    expect(screen.getByRole('switch')).toBeTruthy()
    expect(h.refresh).not.toHaveBeenCalled()
  })

  test('a second click while the first save runs is dropped', async () => {
    let finish!: (result: { ok: boolean }) => void
    h.setClientHidden.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    render(<ClientVisibleSwitch clientSlug="acme" viewKey={VK} blockId="crawlers" checked hideable look={look} />)
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByRole('switch'))
    finish({ ok: true })
    await waitFor(() => expect(h.refresh).toHaveBeenCalledTimes(1))
    expect(h.setClientHidden).toHaveBeenCalledTimes(1)
  })

  test('its name says which section it is for, the words on screen first', () => {
    render(<ClientVisibleSwitch clientSlug="acme" viewKey={VK} blockId="crawlers" section="AI crawler visits" checked hideable look={look} />)
    expect(screen.getByRole('switch', { name: 'Visible to client: AI crawler visits' })).toBeTruthy()
    expect(screen.getByText('Visible to client')).toBeTruthy()
    expect(screen.queryByText(/AI crawler visits/)).toBeNull()
  })
})
