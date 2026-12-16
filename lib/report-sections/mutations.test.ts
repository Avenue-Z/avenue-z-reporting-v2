import { describe, expect, test } from 'vitest'
import { applyClientHidden, applyClientVisible, applyFreeze, applyPinVersion, applyUnfreeze, isClientHidden, isClientVisible, mergePreservingSharedParts, INTERNAL_ONLY_BLOCKS } from './mutations'
import type { ReportSectionConfig, SectionOverride } from './types'

const VK = 'peec-ai:content-impact'

describe('client visibility', () => {
  test('merge keeps clientVisible from prev', () => {
    const merged = mergePreservingSharedParts({ clientVisible: ['prompt-gaps'] }, { hidden: ['x'] })
    expect(merged.clientVisible).toEqual(['prompt-gaps'])
  })
  test('merge never lets the incoming body set clientVisible', () => {
    expect(mergePreservingSharedParts(undefined, { clientVisible: ['prompt-gaps'] }).clientVisible).toBeUndefined()
    expect(mergePreservingSharedParts({}, { clientVisible: ['prompt-gaps'] }).clientVisible).toBeUndefined()
  })
  test('applyClientVisible adds then removes, other fields untouched', () => {
    const base = { other: { hidden: ['z'] }, [VK]: { hidden: ['a'] } }
    const on = applyClientVisible(base, VK, 'prompt-gaps', true)
    expect(on[VK]).toEqual({ hidden: ['a'], clientVisible: ['prompt-gaps'] })
    expect(on.other).toEqual({ hidden: ['z'] })
    const twice = applyClientVisible(on, VK, 'prompt-gaps', true)
    expect(twice[VK].clientVisible).toEqual(['prompt-gaps'])
    const off = applyClientVisible(on, VK, 'prompt-gaps', false)
    expect(off[VK].clientVisible).toEqual([])
    expect(off[VK].hidden).toEqual(['a'])
  })
  test('isClientVisible false when absent', () => {
    expect(isClientVisible(undefined, VK, 'prompt-gaps')).toBe(false)
    expect(isClientVisible(null, VK, 'prompt-gaps')).toBe(false)
    expect(isClientVisible({}, VK, 'prompt-gaps')).toBe(false)
    expect(isClientVisible({ [VK]: { clientVisible: ['prompt-gaps'] } }, VK, 'prompt-gaps')).toBe(true)
  })
  test('prompt-gaps is internal-only', () => {
    expect(INTERNAL_ONLY_BLOCKS).toContain('prompt-gaps')
  })
})

describe('designFrom is carried, never taken', () => {
  test('merge carries prev.designFrom and ignores next.designFrom', () => {
    expect(mergePreservingSharedParts({ designFrom: '2026-12' }, { hidden: ['footer'] })).toEqual({ hidden: ['footer'], designFrom: '2026-12' })
    expect(mergePreservingSharedParts(undefined, { designFrom: '2020-01' } as SectionOverride)).toEqual({})
    expect(mergePreservingSharedParts({ designFrom: '2026-12' }, { designFrom: '2020-01' } as SectionOverride).designFrom).toBe('2026-12')
  })
  test('pin, freeze, unfreeze and client visibility keep designFrom', () => {
    const cfg = { 'peec-ai': { designFrom: '2026-12' } }
    const snap = { order: [], labels: {}, thresholds: {} }
    expect(applyPinVersion(cfg, 'peec-ai', 'p', 1)['peec-ai'].designFrom).toBe('2026-12')
    expect(applyFreeze(cfg, 'peec-ai', snap)['peec-ai'].designFrom).toBe('2026-12')
    expect(applyUnfreeze(applyFreeze(cfg, 'peec-ai', snap), 'peec-ai')['peec-ai'].designFrom).toBe('2026-12')
    expect(applyClientVisible(cfg, 'peec-ai', 'prompt-gaps', true)['peec-ai'].designFrom).toBe('2026-12')
  })
})

describe('clientHidden', () => {
  const VK = 'peec-ai:content-impact'

  test('absent means shown to the client', () => {
    const absent: (ReportSectionConfig | null | undefined)[] = [undefined, null, {}, { [VK]: {} }, { [VK]: { clientHidden: [] } }]
    for (const cfg of absent) {
      expect(isClientHidden(cfg, VK, 'crawlers')).toBe(false)
    }
    expect(isClientHidden({ [VK]: { clientHidden: ['crawlers'] } }, VK, 'crawlers')).toBe(true)
  })

  test('hiding then showing again leaves every other setting as it was', () => {
    const base = { 'peec-ai': { designFrom: '2026-12' }, [VK]: { clientVisible: ['prompt-gaps'], thresholds: { x: 1 } } }
    const hidden = applyClientHidden(base, VK, 'crawlers', true)
    expect(hidden).toEqual({ ...base, [VK]: { ...base[VK], clientHidden: ['crawlers'] } })
    expect(applyClientHidden(hidden, VK, 'crawlers', true)).toEqual(hidden)
    expect(applyClientHidden(hidden, VK, 'crawlers', false)).toEqual({ ...base, [VK]: { ...base[VK], clientHidden: [] } })
  })

  test('a settings save keeps what is stored, and can never set it', () => {
    expect(mergePreservingSharedParts({ clientHidden: ['crawlers'] }, { hidden: ['x'] }).clientHidden).toEqual(['crawlers'])
    expect(mergePreservingSharedParts({ clientHidden: ['crawlers'] }, { clientHidden: [] }).clientHidden).toEqual(['crawlers'])
    expect(mergePreservingSharedParts({}, { clientHidden: ['crawlers'] }).clientHidden).toBeUndefined()
  })
})
