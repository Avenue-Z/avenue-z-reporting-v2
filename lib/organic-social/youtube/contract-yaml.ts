// lib/organic-social/youtube/contract-yaml.ts
// Renders the contract-core YAML copy of the YouTube tab's contract from contract.ts. `npx tsx scripts/gen-youtube-contract.ts`
// writes it, contract-yaml.test.ts fails on drift. contract-core is Python and cannot run in the app, so the runtime
// enforcement is gate.ts. This copy lets a Python run lint the same shapes. Same pattern as aeo-informed/contract-yaml.ts.
import { CONTRACT_VERSION, OUTLINE, OUTPUTS, RAW, type FieldSpec } from './contract'

export const CONTRACT_DIR = 'docs/contracts/youtube-tab'
const GENERATED = '# Generated from lib/organic-social/youtube/contract.ts by scripts/gen-youtube-contract.ts. Do not edit by hand, contract-yaml.test.ts fails if this file drifts.'

function jsonType(s: FieldSpec): Record<string, unknown> {
  const t = (name: string) => (s.nullable ? [name, 'null'] : name)
  const bounds = { ...(s.min !== undefined ? { minimum: s.min } : {}), ...(s.max !== undefined ? { maximum: s.max } : {}) }
  switch (s.kind) {
    case 'string': return { type: t('string'), ...(s.minLength ? { minLength: s.minLength } : {}), ...(s.oneOf ? { enum: s.oneOf } : {}) }
    case 'int': return { type: t('integer'), ...bounds }
    case 'number': return { type: t('number'), ...bounds }
    case 'bool': return { type: t('boolean') }
    case 'date': return { type: t('string'), format: 'date' }
    case 'datePrefix': return { type: t('string'), pattern: '^\\d{4}-\\d{2}-\\d{2}' }
    case 'object': return s.fields ? { ...closed(s.fields), ...(s.nullable ? { type: ['object', 'null'] } : {}) } : { type: t('object') }
  }
}

function closed(fields: readonly FieldSpec[]): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: fields.filter((f) => !f.optional).map((f) => f.name),
    properties: Object.fromEntries(fields.map((f) => [f.name, jsonType(f)])),
  }
}

/** Raw objects are open. A dotted RAW name (youtube.views) nests. A parent RAW does not list itself (image) may be anything:
 *  the gate reads an optional field under a null or missing parent as absent (at, contract.ts), and so does this copy. */
function open(fields: readonly FieldSpec[]): Record<string, unknown> {
  const props: Record<string, Record<string, unknown>> = {}
  const required: string[] = []
  const nested = new Map<string, FieldSpec[]>()
  for (const f of fields) {
    const [head, ...rest] = f.name.split('.')
    if (rest.length) {
      nested.set(head, [...(nested.get(head) ?? []), { ...f, name: rest.join('.') }])
      continue
    }
    props[head] = f.kind === 'object' ? { type: f.nullable ? ['object', 'null'] : 'object' } : jsonType(f)
    if (!f.optional) required.push(head)
  }
  for (const [head, inner] of nested) {
    const body = open(inner)
    props[head] = props[head] || inner.some((f) => !f.optional) ? { ...(props[head] ?? {}), ...body } : { properties: body.properties }
  }
  return { type: 'object', required, properties: props }
}

const indent = (text: string, n: number) => text.split('\n').map((l) => ' '.repeat(n) + l).join('\n')
const payload = (schema: string, header: string, body: Record<string, unknown>) =>
  `${header}\n${GENERATED}\nschema: ${schema}\nversion: ${CONTRACT_VERSION}\nkind: payload\njson_schema:\n${indent(JSON.stringify(body, null, 2), 2)}\n`

/** Dash's mark that the brand has no YouTube account. */
const MARK = { disconnected_channels: { type: 'array', contains: { const: 'YOUTUBE' } } }
/** A brand with no YouTube account (youtubeNotConnected, contract.ts): no metrics, and its entry lists YOUTUBE.
 *  minProperties because additionalProperties has nothing to check on an empty object (issue 791). */
const NOT_CONNECTED = { minProperties: 1, additionalProperties: { type: 'object', required: ['disconnected_channels'], properties: MARK } }

const OUTPUT_HEADERS: Record<keyof typeof OUTPUTS, string> = {
  tiles: '# One tile of the Data or Posts row (HeadlineKpi). A null value is a blank tile. value is a percent already times 100 for a percent tile, seconds for a duration tile.',
  graphs: '# One day of a YouTube graph. An unreported day is no point at all (a gap), never a 0.',
  videos: '# One video of the Top or Lowest Performing list (YoutubeVideo). more is keyed by the More stats element id, M1 to M17.',
}

export function renderContractFiles(): Record<string, string> {
  const files: Record<string, string> = {}
  const v = CONTRACT_VERSION
  const metricMap = (metric: (f: FieldSpec) => Record<string, unknown>) => ({
    type: 'object',
    required: RAW.tiles.fields.map((f) => f.name),
    properties: Object.fromEntries(RAW.tiles.fields.map((f) => [f.name, metric(f)])),
  })
  // The two entries the gate takes (checkTiles and youtubeNotConnected, contract.ts): a brand with a value on every metric, or
  // a brand Dash marks as having no YouTube account, with the blank shape on every metric (issue 796).
  const tilesEntry = {
    type: 'object',
    required: ['metrics'],
    anyOf: [
      { required: ['data_type'], properties: { data_type: { const: 'BRAND' }, metrics: metricMap((f) => ({ type: 'object', required: ['value'], properties: { value: jsonType(f), context: jsonType(f) } })) } },
      { required: ['disconnected_channels'], properties: { ...MARK, metrics: metricMap(() => ({ type: 'object', required: ['YOUTUBE'], not: { required: ['value'] }, properties: { YOUTUBE: { type: 'object', required: ['value'], properties: { value: { type: 'null' } } } } })) } },
    ],
  }
  files[`schemas/dash/youtube_tiles/${v}.yaml`] = payload('dash.youtube_tiles', `# Raw ${RAW.tiles.path}. Open on extra keys. ${RAW.tiles.note}`,
    { type: 'object', required: ['data'], properties: { data: { type: 'object', minProperties: 1, additionalProperties: tilesEntry } } })
  files[`schemas/dash/youtube_graph/${v}.yaml`] = payload('dash.youtube_graph', `# Raw ${RAW.graph.path}. Open on extra keys. ${RAW.graph.note}`,
    {
      type: 'object', required: ['data'], properties: { data: { type: 'object', anyOf: [{ required: ['metrics'] }, NOT_CONNECTED], properties: { metrics: {
        type: 'object', minProperties: 1,
        properties: Object.fromEntries(RAW.graph.series.map((f) => [f.name, { type: 'object', required: ['ALL_CHANNELS'], additionalProperties: { type: 'object', propertyNames: { pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, additionalProperties: jsonType(f) } }])),
      } } } },
    })
  files[`schemas/dash/youtube_content/${v}.yaml`] = payload('dash.youtube_content', `# Raw ${RAW.content.path}. Open on extra keys. ${RAW.content.note}`,
    { type: 'object', required: ['data'], properties: { data: { type: 'object', required: ['content'], properties: { content: { type: 'array', items: open(RAW.content.post) } }, additionalProperties: open(RAW.content.brand) } } })
  for (const name of Object.keys(OUTPUTS) as (keyof typeof OUTPUTS)[]) {
    files[`schemas/youtube/${name}/${v}.yaml`] = payload(`youtube.${name}`, OUTPUT_HEADERS[name], closed(OUTPUTS[name]))
  }
  const q = (s: string) => JSON.stringify(s)
  files[`schemas/youtube/outline/${v}.yaml`] = [
    '# The 50 elements of the outline dashboard, in its order. Every YouTube tile, graph, card field and More stats row is built from this list. An element with `removed` is not drawn.',
    GENERATED,
    'schema: youtube.outline',
    `version: ${v}`,
    'kind: reference',
    'elements:',
    ...OUTLINE.map((e) => `  - {id: ${e.id}, outline: ${q(e.outline)}, label: ${q(e.label)}, report: ${e.source.report}, source: ${e.source.metric ?? e.source.field}, format: ${e.format}${e.lowerIsBetter ? ', lower_is_better: true' : ''}${e.removed ? `, removed: ${q(e.removed)}` : ''}}`),
    '',
  ].join('\n')
  files['contract.yaml'] = [
    '# YouTube tab: the Dash boundaries behind lib/organic-social/youtube. Every boundary is enforced by gate.ts.',
    GENERATED,
    'system: youtube-tab',
    `version: ${v}`,
    'raw:',
    '  - {name: dash_youtube_tiles_raw, schema: dash.youtube_tiles@1, source: {kind: api, format: json}, mode: enforce}',
    '  - {name: dash_youtube_graph_raw, schema: dash.youtube_graph@1, source: {kind: api, format: json}, mode: enforce}',
    '  - {name: dash_youtube_content_raw, schema: dash.youtube_content@1, source: {kind: api, format: json}, mode: enforce}',
    'outputs:',
    '  - {name: tiles, schema: youtube.tiles@1, sink: {kind: file, format: json}, mode: enforce}',
    '  - {name: graphs, schema: youtube.graphs@1, sink: {kind: file, format: json}, mode: enforce}',
    '  - {name: videos, schema: youtube.videos@1, sink: {kind: file, format: json}, mode: enforce}',
    '',
  ].join('\n')
  return files
}
