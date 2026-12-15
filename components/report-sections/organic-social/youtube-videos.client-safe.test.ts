// youtube-videos.tsx is a client component: everything it imports ships to the browser. This walks its real import graph
// (value imports only; `import type` is erased; a 'use server' action file is a boundary) and fails if it reaches the database, the server cache or a Node built-in,
// which vitest and tsc never notice but which break `next build` or the browser chunk (final review, 2026-12-14).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { expect, test } from 'vitest'

const ROOT = resolve(__dirname, '../../..')
const SERVER_ONLY = [/^lib\/db\//, /^lib\/cache\.ts$/, /^lib\/organic-social\/base\.ts$/]
const SERVER_SPECIFIERS = [/^node:/, /^next\/cache$/, /^server-only$/]

function resolveLocal(from: string, spec: string): string | null {
  const base = spec.startsWith('@/') ? join(ROOT, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null
  if (!base) return null
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) if (existsSync(c) && c.match(/\.tsx?$/)) return c
  return null
}

function valueImports(file: string): string[] {
  const src = readFileSync(file, 'utf8')
  const out: string[] = []
  for (const m of src.matchAll(/^\s*(import|export)\s+(type\s+)?([^'"]*?)\s*from\s*['"]([^'"]+)['"]/gm)) if (!m[2]) out.push(m[4])
  for (const m of src.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) out.push(m[1])
  return out
}

function serverReach(entry: string): string[] {
  const seen = new Set<string>(), bad: string[] = []
  const walk = (file: string, path: string[]) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const spec of valueImports(file)) {
      if (SERVER_SPECIFIERS.some((r) => r.test(spec))) { bad.push([...path, spec].join(' -> ')); continue }
      const next = resolveLocal(file, spec)
      if (!next) continue
      const rel = next.slice(ROOT.length + 1)
      if (SERVER_ONLY.some((r) => r.test(rel))) { bad.push([...path, rel].join(' -> ')); continue }
      // A 'use server' file is a server action: Next sends the browser a reference to it, never its imports.
      if (/^\s*['"]use server['"]/.test(readFileSync(next, 'utf8'))) continue
      walk(next, [...path, rel])
    }
  }
  walk(entry, [entry.slice(ROOT.length + 1)])
  return bad
}

test('the YouTube video lists import nothing server-only', () => {
  expect(serverReach(join(ROOT, 'components/report-sections/organic-social/youtube-videos.tsx'))).toEqual([])
})

test('the walker catches a server import (it would have caught the getter module)', () => {
  expect(serverReach(join(ROOT, 'lib/organic-social/youtube/videos.ts')).length).toBeGreaterThan(0)
})
