// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ExportModeProvider } from '@/components/export/export-mode'
import { buildChecklist } from '@/lib/technical-audit/checklist'
import kit from '../../organic-social/design/kit.module.css'
import { PublishChecklist } from './publish-checklist'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const publishSnapshot = vi.fn()
const unpublishSnapshot = vi.fn()
const uploadGscExport = vi.fn()
vi.mock('@/app/actions/tech-audit', () => ({
  publishSnapshot: (...a: unknown[]) => publishSnapshot(...a),
  unpublishSnapshot: (...a: unknown[]) => unpublishSnapshot(...a),
  uploadGscExport: (...a: unknown[]) => uploadGscExport(...a),
}))

afterEach(() => { cleanup(); vi.clearAllMocks() })

const allGsc = (['gsc_indexing', 'gsc_cwv_mobile', 'gsc_cwv_desktop'] as const).map((source) => ({ source, status: 'complete' as const }))
const dates = { snapshotDate: '2026-11-01', gscExportDate: '2026-11-03' }
const complete = buildChecklist({ runs: allGsc, commentary: { insights: 'approved', waitingDrafts: 0 }, status: 'draft', ...dates })
const missing = buildChecklist({ runs: [], commentary: { insights: 'none', waitingDrafts: 0 }, status: 'draft', ...dates })
const props = { clientSlug: 'acme', snapshotId: 'snap-1' }

describe('PublishChecklist', () => {
  it('shows Unpublish when published', async () => {
    unpublishSnapshot.mockResolvedValue({ ok: true })
    render(<PublishChecklist {...props} items={complete} status="published" />)
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }))
    await waitFor(() => expect(unpublishSnapshot).toHaveBeenCalledWith({ clientSlug: 'acme', snapshotId: 'snap-1' }))
  })

  it('renders nothing in export mode', () => {
    const { container } = render(<ExportModeProvider><PublishChecklist {...props} items={missing} status="draft" /></ExportModeProvider>)
    expect(container.innerHTML).toBe('')
  })

  it('publishes straight away when nothing is missing', async () => {
    publishSnapshot.mockResolvedValue({ ok: true })
    render(<PublishChecklist {...props} items={complete} status="draft" />)
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(publishSnapshot).toHaveBeenCalledOnce())
  })

  it('shows the warnings and needs a second click when GSC data is missing', async () => {
    publishSnapshot.mockResolvedValue({ ok: true })
    render(<PublishChecklist {...props} items={missing} status="draft" />)
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(publishSnapshot).not.toHaveBeenCalled()
    expect(screen.getByText('GSC Page indexing is missing')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Publish anyway' }))
    await waitFor(() => expect(publishSnapshot).toHaveBeenCalledOnce())
  })

  it('shows a far-off GSC export date in the checklist and the publish confirm, and still publishes', async () => {
    publishSnapshot.mockResolvedValue({ ok: true })
    const stale = buildChecklist({ runs: allGsc, commentary: { insights: 'approved', waitingDrafts: 0 }, status: 'draft', snapshotDate: '2026-11-01', gscExportDate: '2026-10-01' })
    render(<PublishChecklist {...props} items={stale} status="draft" />)
    const line = 'Exported Oct 1, 2026, 31 days before the crawl (Nov 1, 2026). Check it is this month\'s export.'
    expect(screen.getByText('GSC export date')).toBeTruthy()
    expect(screen.getAllByLabelText(/Upload GSC/)).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(publishSnapshot).not.toHaveBeenCalled()
    expect(screen.getAllByText(line)).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Publish anyway' }))
    await waitFor(() => expect(publishSnapshot).toHaveBeenCalledOnce())
  })

  it('shows the how-to line and sends an uploaded file to its slot', async () => {
    uploadGscExport.mockResolvedValue({ ok: true })
    render(<PublishChecklist {...props} items={missing} status="draft" />)
    expect(screen.getByText(/All known pages → Export/)).toBeTruthy()
    const input = screen.getByLabelText('Upload GSC Page indexing') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.xlsx')] } })
    await waitFor(() => expect(uploadGscExport).toHaveBeenCalledOnce())
    const form = uploadGscExport.mock.calls[0][0] as FormData
    expect(form.get('slot')).toBe('gsc_indexing')
    expect(form.get('clientSlug')).toBe('acme')
    expect(form.get('snapshotId')).toBe('snap-1')
    expect((form.get('file') as File).name).toBe('a.xlsx')
  })

  it('shows an upload error', async () => {
    uploadGscExport.mockResolvedValue({ ok: false, error: "This isn't a Search Console export the page can read." })
    render(<PublishChecklist {...props} items={missing} status="draft" />)
    fireEvent.change(screen.getByLabelText('Upload GSC Page indexing'), { target: { files: [new File(['x'], 'a.xlsx')] } })
    expect((await screen.findByRole('alert')).textContent).toContain("isn't a Search Console export")
  })

  it('is a kit card with kit buttons, dimmed and disabled while an action runs', async () => {
    publishSnapshot.mockReturnValue(new Promise(() => {}))
    const { container } = render(<PublishChecklist {...props} items={missing} status="draft" />)
    expect(container.firstElementChild!.className).toBe(kit.card)
    expect(screen.getByRole('heading', { name: 'Before you publish' }).className).toBe('')
    const look = (name: string) => [...screen.getByRole('button', { name }).classList]
    expect(look('Publish')).toEqual([kit.btn, kit.primary, 'disabled:opacity-50'])
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(look('Publish anyway')).toEqual([kit.btn, kit.primary, 'disabled:opacity-50'])
    expect(look('Cancel')).toEqual([kit.btn, 'disabled:opacity-50'])
    fireEvent.click(screen.getByRole('button', { name: 'Publish anyway' }))
    for (const name of ['Publish anyway', 'Cancel']) expect(screen.getByRole('button', { name })).toBeDisabled()
    cleanup()
    render(<PublishChecklist {...props} items={complete} status="published" />)
    expect(look('Unpublish')).toEqual([kit.btn, 'disabled:opacity-50'])
  })
})
