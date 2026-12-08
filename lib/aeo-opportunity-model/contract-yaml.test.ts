// lib/aeo-opportunity-model/contract-yaml.test.ts
// The YAML files in docs/contracts/aeo-opportunity-model/ are generated from contract.ts. If someone edits either by hand, this fails.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { renderContractFiles, CONTRACT_DIR, tabularForTest } from './contract-yaml'
import { CONTRACT_VERSION, GROUPS } from './contract'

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
    const onDisk = walk(root).filter((p) => p !== 'README.md').sort()
    expect(onDisk).toEqual(Object.keys(expected).sort())
  })
})

describe('what is generated', () => {
  const files = renderContractFiles()
  it('one schema per group, and the contract lists every group once in observe mode', () => {
    const c = files['contract.yaml']
    for (const name of Object.keys(GROUPS)) {
      expect(files[`schemas/aeo_opportunity/${name}/${CONTRACT_VERSION}.yaml`], name).toBeDefined()
      expect(c, name).toContain(`schema: aeo_opportunity.${name}@1`)
    }
    expect(c).toContain('system: aeo-opportunity-model')
    expect(c).not.toMatch(/mode: (warn|enforce)/)
  })
  it('each field line carries its type, its range and a comment with its brief line and workbook cell', () => {
    const s = files[`schemas/aeo_opportunity/outputs/${CONTRACT_VERSION}.yaml`]
    expect(s).toContain('  - {name: visits, type: float, nullable: true, minimum: 0}  # brief p.4 step 4, workbook Summary!B11, Summary!C20:C22, Monthly Model!F4/M4/T4')
    expect(files[`schemas/aeo_opportunity/fixed_rates/${CONTRACT_VERSION}.yaml`]).toContain('workbook Inputs!B16')
    expect(files[`schemas/aeo_opportunity/panel_entries/${CONTRACT_VERSION}.yaml`]).toContain('enum: ["observed", "entered", "fixed"]')
  })
  it('the generated files say they are generated and carry no em or en dash', () => {
    for (const [p, t] of Object.entries(files)) {
      expect(t, p).toContain('lib/aeo-opportunity-model/contract.ts')
      expect(t, p).not.toMatch(/[\u2013\u2014]/)
    }
  })
  it('refuses a kind it cannot render faithfully', () => {
    expect(() => tabularForTest({ name: 'a', kind: 'idList', brief: 'x', workbook: 'y' })).toThrow(/unsupported/)
    expect(() => tabularForTest({ name: 'a', kind: 'string', prefix: 'p', brief: 'x', workbook: 'y' })).toThrow(/unsupported/)
  })
})
