'use client'
import { describe, expect, test, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const save = vi.hoisted(() => vi.fn(async () => ({ ok: true })))
vi.mock('@/app/actions/commentary', () => ({ saveCommentary: save }))

import { CommentaryEditor } from './commentary-editor'

describe('CommentaryEditor with periodLabel', () => {
  test('has no date inputs and saves the snapshot date', async () => {
    const { container } = render(
      <CommentaryEditor clientSlug="acme" viewKey="peec-ai:technical-audit" onDone={() => {}} outline={null}
        defaultPeriod={{ start: '2026-11-01', end: '2026-11-01' }} periodLabel="Snapshot: Nov 1, 2026" />,
    )
    expect(await screen.findByText('Snapshot: Nov 1, 2026')).toBeTruthy()
    expect(container.querySelectorAll('input[type="date"]')).toHaveLength(0)
    fireEvent.click(screen.getByText('Save draft'))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ periodStart: '2026-11-01', periodEnd: '2026-11-01', viewKey: 'peec-ai:technical-audit' }))
  })
})
