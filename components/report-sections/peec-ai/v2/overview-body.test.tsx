'use client'
import type { ReactNode } from 'react'
import { expect, test } from 'vitest'
import { render } from '@testing-library/react'
import type { ResolvedPart } from '@/lib/report-sections/types'
import { groupParts } from './sections'
import { OverviewBody } from './overview-body'

const p = (id: string, version: number): ResolvedPart => ({ id, version, label: id })
const map = { 'a@2': '01', 'b@2': '02', 'c@2': '02' } as const
const parts = [p('syn', 1), p('a', 2), p('b', 2), p('bespoke', 1), p('c', 2), p('footer', 1)]

test('renders one header per section and parts in order', () => {
  const { container } = render(
    <OverviewBody groups={groupParts(parts, map)} renderPart={(r) => <p>{r.id}</p>} />,
  )
  expect(container.querySelectorAll('#aeo-section-02')).toHaveLength(1)
  expect(container.querySelectorAll('#aeo-section-01')).toHaveLength(1)
  expect(container.textContent?.match(/02 · VISIBILITY VS COMPETITORS/g)).toHaveLength(1)
  const order = Array.from(container.querySelectorAll('p'))
    .map((n) => n.textContent)
    .filter((t) => ['syn', 'a', 'b', 'bespoke', 'c', 'footer'].includes(t ?? ''))
  expect(order).toEqual(['syn', 'a', 'b', 'bespoke', 'c', 'footer'])
})

const draw = (parts: ResolvedPart[], boxFor?: (id: string) => ReactNode) =>
  render(<OverviewBody groups={groupParts(parts, map)} renderPart={(r) => <p>{r.id}</p>} boxFor={boxFor} />).container
const box = (id: string) => <p data-box={id}>{`box ${id}`}</p>

test("a section's box follows its last part, also when a reorder split the section in two", () => {
  // 02, null, 02: one box for 02, in the second group, after its last part.
  const container = draw([p('b', 2), p('bespoke', 1), p('c', 2), p('footer', 1)], box)
  expect(Array.from(container.querySelectorAll('p')).map((n) => n.textContent).filter((t) => /^(b|bespoke|c|footer|box .*)$/.test(t ?? '')))
    .toEqual(['b', 'bespoke', 'c', 'box 02', 'footer'])
  expect(container.querySelector('#aeo-section-02 [data-box]')).toBeNull()
})

test('one box per section, inside it, and none for parts outside a section or a section that is not there', () => {
  const container = draw([p('syn', 1), p('a', 2), p('b', 2), p('c', 2), p('footer', 1)], box)
  expect(Array.from(container.querySelectorAll('[data-box]')).map((n) => n.getAttribute('data-box'))).toEqual(['01', '02'])
  for (const id of ['01', '02']) expect(container.querySelector(`#aeo-section-${id}`)!.lastElementChild!.getAttribute('data-box')).toBe(id)
  expect(draw([p('syn', 1), p('b', 2)], box).querySelectorAll('[data-box]')).toHaveLength(1)
})

// The markup as it was before the boxes, written out: `boxFor` absent must add nothing, not even a wrapper.
test('without boxFor the markup is what it was', () => {
  const header = '<header data-export-keep-with-next=""><p class="font-mono text-xs uppercase tracking-widest text-text-muted">02 · VISIBILITY VS COMPETITORS</p><h2 class="mt-1 text-lg font-bold text-white">How has AI visibility grown this year?</h2><p class="mt-0.5 text-sm text-text-muted">Turn competitors on or off to compare trajectories, then see how every tracked brand ranks.</p></header>'
  expect(draw([p('b', 2), p('bespoke', 1), p('c', 2)]).innerHTML).toBe(
    `<div class="space-y-8"><section id="aeo-section-02" class="scroll-mt-24 space-y-6 ">${header}<div><p>b</p></div></section>` +
    '<div class="space-y-6"><div><p>bespoke</p></div></div><div class="space-y-6"><div><p>c</p></div></div></div>',
  )
})
