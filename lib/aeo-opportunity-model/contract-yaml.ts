// lib/aeo-opportunity-model/contract-yaml.ts
// Renders the contract-core YAML design copy from contract.ts, the same way lib/organic-social/aeo-informed/contract-yaml.ts does.
// contract-yaml.test.ts fails if the committed files in docs/contracts/aeo-opportunity-model/ drift from this output.
// contract-core is Python and cannot run in this app, so the runtime enforcement is gate.ts; this copy lets a Python run lint the same shapes.
import { CONTRACT_VERSION, GROUPS, type ContractField, type GroupName } from './contract'

export const CONTRACT_DIR = 'docs/contracts/aeo-opportunity-model'
const GENERATED = '# Generated from lib/aeo-opportunity-model/contract.ts by renderContractFiles() in contract-yaml.ts. Do not edit by hand. contract-yaml.test.ts fails if this file drifts.'

function unsupported(s: ContractField, what: string): never {
  throw new Error(`contract-yaml: unsupported attribute for ${s.name} (${s.kind}): ${what}`)
}

const flow = (v: unknown): string => JSON.stringify(v)

/** One field line of a tabular schema, with its brief line and workbook cell as a comment. */
function fieldLine(s: ContractField): string {
  if (!['string', 'int', 'float', 'bool'].includes(s.kind)) unsupported(s, `kind ${s.kind}`)
  if (s.prefix !== undefined || s.optional) unsupported(s, 'prefix or optional')
  const parts = [`name: ${s.name}`, `type: ${s.kind}`]
  if (s.nullable) parts.push('nullable: true')
  if (s.min !== undefined) parts.push(`minimum: ${s.min}`)
  if (s.max !== undefined) parts.push(`maximum: ${s.max}`)
  if (s.minLength !== undefined) parts.push(`min_length: ${s.minLength}`)
  if (s.oneOf) parts.push(`enum: [${s.oneOf.map(flow).join(', ')}]`)
  return `  - {${parts.join(', ')}}  # brief ${s.brief}, workbook ${s.workbook}`
}
/** Exposed for the generator's own test. */
export const tabularForTest = fieldLine

const INPUT_GROUPS: GroupName[] = ['project_details', 'evidence', 'demand_rows', 'match_rows', 'competitors', 'user_inputs', 'fixed_rates']
const OUTPUT_GROUPS: GroupName[] = ['outputs', 'ramp_points', 'topics', 'panel_entries', 'presentation']

export function renderContractFiles(): Record<string, string> {
  const files: Record<string, string> = {}
  for (const name of Object.keys(GROUPS) as GroupName[]) {
    const g = GROUPS[name]
    files[`schemas/aeo_opportunity/${name}/${CONTRACT_VERSION}.yaml`] = [
      `# ${name}: ${g.note}`,
      `# Brief ${g.brief}. Workbook ${g.workbook}.`,
      GENERATED,
      `schema: aeo_opportunity.${name}`,
      `version: ${CONTRACT_VERSION}`,
      'kind: tabular',
      'fields:',
      ...g.fields.map(fieldLine),
      '',
    ].join('\n')
  }
  const boundary = (name: GroupName, end: 'source' | 'sink') =>
    `  - {name: ${name}, schema: aeo_opportunity.${name}@1, ${end}: {kind: ${end === 'source' ? 'api' : 'file'}, format: json}, mode: observe}`
  files['contract.yaml'] = [
    '# AEO Opportunity Model: what a result carries, from the inputs it was built on to what Results shows. Every boundary is in observe mode.',
    GENERATED,
    '# The runtime enforcement is lib/aeo-opportunity-model/gate.ts (runGate). See README.md in this folder.',
    'system: aeo-opportunity-model',
    `version: ${CONTRACT_VERSION}`,
    'inputs:',
    ...INPUT_GROUPS.map((n) => boundary(n, 'source')),
    'outputs:',
    ...OUTPUT_GROUPS.map((n) => boundary(n, 'sink')),
    '',
  ].join('\n')
  return files
}
