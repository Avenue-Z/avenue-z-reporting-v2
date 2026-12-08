import { describe, expect, test } from 'vitest'
import type { ResolvedPart } from '@/lib/report-sections/types'
import { groupParts, isV2Layout, sectionsPresent, V2_PART_SECTIONS } from './sections'

const p = (id: string, version: number): ResolvedPart => ({ id, version, label: id })
const map = { 'a@2': '01', 'b@2': '02', 'c@2': '02' } as const
const parts = [p('syn', 1), p('a', 2), p('b', 2), p('bespoke', 1), p('c', 2), p('footer', 1)]

describe('isV2Layout', () => {
  test('false for a v1 part, true for a mapped v2 part', () => {
    expect(isV2Layout([p('a', 1)], map)).toBe(false)
    expect(isV2Layout([p('a', 2)], map)).toBe(true)
  })
  test('an explicit empty map is always false', () => {
    expect(isV2Layout([p('a', 2)], {})).toBe(false)
  })
  test('the real map marks the slice 2 parts v2 and leaves v1 alone', () => {
    expect(isV2Layout([{ id: 'brand-rankings', version: 2, label: '' }])).toBe(true)
    expect(isV2Layout([{ id: 'brand-rankings', version: 1, label: '' }])).toBe(false)
    expect(V2_PART_SECTIONS['visibility-chart@2']).toBe('02')
    expect(V2_PART_SECTIONS['brand-rankings@2']).toBe('02')
  })
  test('default map holds only registered v2 parts; an unmapped part is not v2', () => {
    expect(V2_PART_SECTIONS).toEqual({
      'kpi-cards@2': '01',
      'visibility-chart@2': '02',
      'brand-rankings@2': '02',
      'llm-breakdown@2': '03',
      'topic-matrix@1': '04',
      'prompt-performance@1': '04',
      'cited-sources@1': '05',
    })
    expect(isV2Layout([p('a', 2)])).toBe(false)
    expect(isV2Layout([p('kpi-cards', 1)])).toBe(false)
    expect(isV2Layout([p('kpi-cards', 2)])).toBe(true)
  })
  test('cited-sources@1 makes a layout v2 with the real map', () => {
    expect(isV2Layout([p('cited-sources', 1)])).toBe(true)
  })
})

describe('groupParts', () => {
  test('consecutive runs, header only on the first group of a section', () => {
    const g = groupParts(parts, map)
    expect(g.map((x) => x.section)).toEqual([null, '01', '02', null, '02', null])
    expect(g.map((x) => x.showHeader)).toEqual([false, true, true, false, false, false])
  })
  test('sectionsPresent is unique and in page order', () => {
    expect(sectionsPresent(groupParts(parts, map))).toEqual(['01', '02'])
  })
  test('the real map puts the slice 3 parts in section 04 under one header', () => {
    const g = groupParts([p('visibility-chart', 2), p('brand-rankings', 2), p('topic-matrix', 1), p('prompt-performance', 1)])
    expect(g.map((x) => x.section)).toEqual(['02', '04'])
    expect(g.filter((x) => x.showHeader)).toHaveLength(2)
    expect(sectionsPresent(g)).toEqual(['02', '04'])
  })
  test('the real map puts llm-breakdown@2 in section 03 between 02 and 04', () => {
    const g = groupParts([p('visibility-chart', 2), p('brand-rankings', 2), p('llm-breakdown', 2), p('topic-matrix', 1), p('prompt-performance', 1)])
    expect(g.map((x) => x.section)).toEqual(['02', '03', '04'])
    expect(sectionsPresent(g)).toEqual(['02', '03', '04'])
  })
})
