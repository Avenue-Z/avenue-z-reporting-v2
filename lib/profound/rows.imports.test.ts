import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

// Thomas, PR #587 (comment 4787154287): rows.ts must import nothing, so client.ts and report-rows.ts can both use it without
// importing each other (an import cycle made tests that mock './client' stop reaching report-rows).
test('lib/profound/rows.ts imports nothing', () => {
  const source = readFileSync(join(process.cwd(), 'lib/profound/rows.ts'), 'utf8')
  const specifiers = [...source.matchAll(/^\s*(?:import|export)\b[^'"\n]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1])
  const sideEffect = [...source.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)].map((m) => m[1])
  const dynamic = [...source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1])
  expect([...specifiers, ...sideEffect, ...dynamic]).toEqual([])
})
