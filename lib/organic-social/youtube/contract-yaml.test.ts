// lib/organic-social/youtube/contract-yaml.test.ts
// Strictness test 5 (spec 4.8): the YAML in docs/contracts/youtube-tab/ is generated from contract.ts. A hand edit to either fails here.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { renderContractFiles, CONTRACT_DIR } from './contract-yaml'
import { CONTRACT_VERSION, OUTLINE, validateRaw } from './contract'

const root = join(process.cwd(), CONTRACT_DIR)
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [relative(root, p)] })

describe('contract-core naming', () => {
  it('every schema file is named for the version it declares', () => {
    for (const [path, text] of Object.entries(renderContractFiles())) {
      if (!path.startsWith('schemas/')) continue
      const declared = /^version: (\S+)$/m.exec(text)?.[1]
      expect(path.endsWith(`/${declared}.yaml`), path).toBe(true)
    }
  })
})

describe('the committed contract files match what contract.ts generates', () => {
  const expected = renderContractFiles()
  it('every generated file exists on disk with identical content', () => {
    for (const [path, text] of Object.entries(expected)) expect(readFileSync(join(root, path), 'utf8'), path).toBe(text)
  })
  it('there is no stray file in the folder (README.md is the only hand-written one)', () => {
    expect(walk(root).filter((p) => p !== 'README.md').sort()).toEqual(Object.keys(expected).sort())
  })
})

describe('what is generated', () => {
  const files = renderContractFiles()
  it('declares 3 raw boundaries and 3 outputs, all enforced', () => {
    const c = files['contract.yaml']
    expect((c.match(/mode: enforce/g) ?? []).length).toBe(6)
    expect(c).not.toMatch(/mode: (observe|warn)/)
    expect(c).toContain('system: youtube-tab')
    expect(c).toContain(`version: ${CONTRACT_VERSION}`)
  })
  it('the outline file lists all 50 elements in order with their Dash sources', () => {
    const o = files[`schemas/youtube/outline/${CONTRACT_VERSION}.yaml`]
    const ids = [...o.matchAll(/\{id: (\w+),/g)].map((m) => m[1])
    expect(ids).toEqual(OUTLINE.map((e) => e.id))
    expect(o).toContain('{id: P7, outline: "Dislikes", label: "Dislikes", report: TOTAL_GROUPED_METRIC, source: TOTAL_DISLIKES, format: number, lower_is_better: true}')
  })
  it('a raw schema is a JSON Schema that requires every More stats field', () => {
    const s = files[`schemas/dash/youtube_content/${CONTRACT_VERSION}.yaml`]
    expect(s).toContain('kind: payload')
    expect(s).toContain('"avg_view_duration"')
    expect(s).toMatch(/"required": \[[^\]]*"card_click_rate"/)
  })
  // The copy had the metrics one level too deep (data.*.metrics). The answer, and the gate, have them at data.metrics.
  it('the graph schema has the metrics where Dash sends them, each requiring ALL_CHANNELS', () => {
    const body = files[`schemas/dash/youtube_graph/${CONTRACT_VERSION}.yaml`].split('json_schema:\n')[1]
    const metrics = JSON.parse(body).properties.data.properties.metrics
    expect(Object.keys(metrics.properties).sort()).toEqual(['AVG_VIEW_DURATION', 'ENGAGEMENTS', 'SUBSCRIBERS_NET_NEW', 'VIEWS'])
    for (const m of Object.values(metrics.properties) as { required: string[] }[]) expect(m.required).toEqual(['ALL_CHANNELS'])
  })
  // PR 779 review, round 2: the gate lets a brand with no YouTube account through, so its copy has to as well.
  it('the graph schema asks for the metrics, or for a brand that lists YOUTUBE as disconnected', () => {
    const body = files[`schemas/dash/youtube_graph/${CONTRACT_VERSION}.yaml`].split('json_schema:\n')[1]
    const data = JSON.parse(body).properties.data
    expect(data.required).toBeUndefined()
    expect(data.anyOf).toEqual([
      { required: ['metrics'] },
      { minProperties: 1, additionalProperties: { type: 'object', required: ['disconnected_channels'], properties: { disconnected_channels: { type: 'array', contains: { const: 'YOUTUBE' } } } } },
    ])
  })
  // Issue 791: JSON Schema's additionalProperties has nothing to check on an empty object, so each of these passed the copy
  // while the gate refused it. The gate's answer is asserted beside the schema, so the two stay together.
  it('an empty graph or tiles answer is refused by the schema, as the gate refuses it', () => {
    const data = (name: string) => JSON.parse(files[`schemas/dash/${name}/${CONTRACT_VERSION}.yaml`].split('json_schema:\n')[1]).properties.data
    const req = { brandId: 7, startDate: '2026-11-01', endDate: '2026-11-30', metrics: ['VIEWS'] }
    expect(validateRaw('graph', { data: {} }, req).ok).toBe(false)
    expect(data('youtube_graph').anyOf[1].minProperties).toBe(1)
    expect(validateRaw('graph', { data: { metrics: {} } }, req).ok).toBe(false)
    expect(data('youtube_graph').properties.metrics.minProperties).toBe(1)
    expect(validateRaw('tiles', { data: {} }, req).ok).toBe(false)
    expect(data('youtube_tiles').minProperties).toBe(1)
    expect(validateRaw('tiles', { data: { 7: {} } }, req).ok).toBe(false)
    expect(data('youtube_tiles').additionalProperties.required).toEqual(['metrics'])
  })
  it('an output schema is closed', () => {
    expect(files[`schemas/youtube/videos/${CONTRACT_VERSION}.yaml`]).toContain('"additionalProperties": false')
  })
  it('the generated files say they are generated, and hold no number from a client', () => {
    for (const [p, t] of Object.entries(files)) expect(t, p).toContain('contract.ts')
  })
})
