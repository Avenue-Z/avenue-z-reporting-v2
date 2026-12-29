'use client'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { ResolvedPart } from '@/lib/report-sections/types'
import { groupParts } from './sections'
import { OverviewBody } from './overview-body'
import f from '../design/frames.module.css'

// Section 02's headline depends on the date: early in a year its chart shows last year (issue 882).
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-24T12:00:00Z') }) })
afterEach(() => { vi.useRealTimers() })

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

// Written out, so `boxFor` absent adds nothing to the page: no wrapper, no class.
test('without boxFor the markup has nothing of the boxes', () => {
  const header = `<header data-export-keep-with-next=""><p class="${f.kicker}">02 · VISIBILITY VS COMPETITORS</p><h2 class="${f.title}">How has AI visibility grown this year?</h2><p class="mt-0.5 text-sm text-text-muted">Turn competitors on or off to compare trajectories, then see how every tracked brand ranks.</p></header>`
  expect(draw([p('b', 2), p('bespoke', 1), p('c', 2)]).innerHTML).toBe(
    `<div class="min-w-0 space-y-10"><section id="aeo-section-02" class="scroll-mt-24 space-y-6">${header}<div><p>b</p></div></section>` +
    '<div class="space-y-6"><div><p>bespoke</p></div></div><div class="space-y-6"><div><p>c</p></div></div></div>',
  )
})

test('only the part straight above a box is marked for the 12px, once per section', () => {
  const marked = (parts: ResolvedPart[], boxFor?: (id: string) => ReactNode) =>
    [...draw(parts, boxFor).querySelectorAll(`.${f.overBox}`)].map((el) => [el.textContent, el.nextElementSibling?.textContent])
  expect(marked([p('syn', 1), p('a', 2), p('b', 2), p('c', 2), p('footer', 1)], box)).toEqual([['a', 'box 01'], ['c', 'box 02']])
  // Split by a reorder: the second half holds the box, so nothing in the first half is marked.
  expect(marked([p('b', 2), p('bespoke', 1), p('c', 2)], box)).toEqual([['c', 'box 02']])
  expect(marked([p('a', 2), p('b', 2)])).toEqual([])
})

test('section 02 does not say "this year" while its chart may show last year', () => {
  vi.setSystemTime(new Date('2027-01-06T17:00:00Z'))
  const c = draw([p('a', 2), p('b', 2)])
  expect(c.querySelector('#aeo-section-02 h2')!.textContent).toBe('How has AI visibility grown?')
  expect(c.querySelector('#aeo-section-01 h2')!.textContent).toBe('How visible is the brand across AI answer engines?')
  vi.setSystemTime(new Date('2027-02-01T17:00:00Z'))
  expect(draw([p('b', 2)]).querySelector('h2')!.textContent).toBe('How has AI visibility grown this year?')
})
