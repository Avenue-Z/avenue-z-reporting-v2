// lib/organic-social/youtube/contract-yaml.test.ts
// Strictness test 5 (spec 4.8): the YAML in docs/contracts/youtube-tab/ is generated from contract.ts. A hand edit to either fails here.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { renderContractFiles, CONTRACT_DIR } from './contract-yaml'
import { CONTRACT_VERSION, OUTLINE, RAW, validateRaw } from './contract'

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
    expect(o).toContain('{id: P7, outline: "Dislikes", label: "Dislikes", report: TOTAL_GROUPED_METRIC, source: TOTAL_DISLIKES, format: number, lower_is_better: true, removed: "Jasmine, 2026-12-16"}')
    expect(o.match(/removed: "/g)).toHaveLength(5)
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
  // Issue 796 (PR 794 review): the copy took a brand whose metrics were all {}, and the no-account shape without Dash's mark.
  // An entry is one of the two shapes the gate takes, and each case below is refused by the gate.
  it('a tiles entry is a brand with a value on every metric, or a marked brand with none', () => {
    const entry = JSON.parse(files[`schemas/dash/youtube_tiles/${CONTRACT_VERSION}.yaml`].split('json_schema:\n')[1]).properties.data.additionalProperties
    const names = RAW.tiles.fields.map((f) => f.name)
    const [connected, none] = entry.anyOf
    expect(entry.anyOf).toHaveLength(2)
    expect(connected.required).toEqual(['data_type'])
    expect(connected.properties.data_type).toEqual({ const: 'BRAND' })
    expect(connected.properties.metrics.required).toEqual(names)
    expect(Object.keys(connected.properties.metrics.properties)).toEqual(names)
    for (const m of Object.values(connected.properties.metrics.properties) as { required: string[] }[]) expect(m.required).toEqual(['value'])
    expect(none.required).toEqual(['disconnected_channels'])
    expect(none.properties.disconnected_channels).toEqual({ type: 'array', contains: { const: 'YOUTUBE' } })
    expect(none.properties.metrics.required).toEqual(names)
    expect(Object.keys(none.properties.metrics.properties)).toEqual(names)
    for (const m of Object.values(none.properties.metrics.properties)) {
      expect(m).toEqual({ type: 'object', required: ['YOUTUBE'], not: { required: ['value'] }, properties: { YOUTUBE: { type: 'object', required: ['value'], properties: { value: { type: 'null' } } } } })
    }
    const req = { brandId: 7, startDate: '2026-11-01', endDate: '2026-11-30' }
    const gate = (brand: Record<string, unknown>, metric: unknown) => validateRaw('tiles', { data: { 7: { ...brand, metrics: Object.fromEntries(names.map((n) => [n, metric])) } } }, req).ok
    const mark = { disconnected_channels: ['YOUTUBE'] }, blank = { YOUTUBE: { value: null } }
    expect(gate({ data_type: 'BRAND' }, { value: 1 })).toBe(true)
    expect(gate(mark, blank)).toBe(true)
    expect(gate({ data_type: 'BRAND' }, {})).toBe(false)
    expect(gate({ data_type: 'BRAND' }, blank)).toBe(false)
    expect(gate(mark, {})).toBe(false)
    expect(gate(mark, { YOUTUBE: { value: 5 } })).toBe(false)
    expect(gate({}, { value: 1 })).toBe(false)
  })
  // The gate reads an optional field under a parent that is null or missing as absent, so a video with no image passes.
  it('a video whose image is null passes the copy, as it passes the gate, and one whose youtube is null does not', () => {
    const post = JSON.parse(files[`schemas/dash/youtube_content/${CONTRACT_VERSION}.yaml`].split('json_schema:\n')[1]).properties.data.properties.content.items.properties
    expect(post.image).toEqual({ properties: { sizes: { type: ['object', 'null'] } } })
    expect(post.youtube.type).toBe('object')
    const youtube = Object.fromEntries(RAW.content.post.filter((f) => f.name.startsWith('youtube.')).map((f) => [f.name.slice('youtube.'.length), null]))
    const gate = (over: Record<string, unknown>) => validateRaw('content', { data: { content: [{ id: 1, source_created_at: '2026-11-03T14:05:00Z', youtube, ...over }], 7: { name: 'B', avatar: null } } }, { brandId: 7, startDate: '2026-11-01', endDate: '2026-11-30' }).ok
    expect(gate({ image: null })).toBe(true)
    expect(gate({ youtube: null })).toBe(false)
  })
  it('an output schema is closed', () => {
    expect(files[`schemas/youtube/videos/${CONTRACT_VERSION}.yaml`]).toContain('"additionalProperties": false')
  })
  it('the generated files say they are generated, and hold no number from a client', () => {
    for (const [p, t] of Object.entries(files)) expect(t, p).toContain('contract.ts')
  })
})
