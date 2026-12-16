import { expect, test } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { CRAWLERS } from './crawlers-head'
import { GAPS } from './gaps-head'

// A client viewer with Prompt gaps switched off, or the crawler section hidden, must not be sent its words. Whatever a 'use client' file imports, directly
// or through another file, can end up in the browser's JavaScript, whether or not the block is drawn.

const ROOT = process.cwd()
const PEEC = join(ROOT, 'components/report-sections/peec-ai')
const opensWith = (directive: string, src: string) => new RegExp(`^(?:\\s|//.*\\n|/\\*[\\s\\S]*?\\*/)*['"]${directive}['"]`).test(src)

/** The file an import names, or null for a package. */
function resolve(from: string, name: string): string | null {
  if (!/^(\.|@\/)/.test(name)) return null
  const base = name.startsWith('@/') ? join(ROOT, name.slice(2)) : join(dirname(from), name)
  return [base, ...['.ts', '.tsx', '/index.ts', '/index.tsx'].map((end) => base + end)].find((p) => existsSync(p) && statSync(p).isFile()) ?? null
}

/** Every file the 'use client' files under peec-ai can bring to the browser, themselves included. */
function reachedByTheBrowser(): Set<string> {
  const found = new Set<string>()
  const queue = readdirSync(PEEC, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$|__fixtures__/.test(name))
    .map((name) => join(PEEC, name))
    .filter((file) => opensWith('use client', readFileSync(file, 'utf8')))
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (found.has(file)) continue
    const src = readFileSync(file, 'utf8')
    if (opensWith('use server', src)) continue // the browser gets a reference to a server action, not its file
    found.add(file)
    for (const [, name] of src.matchAll(/^(?:import|export)(?! type)[^'"]*['"]([^'"]+)['"]/gm)) {
      const next = resolve(file, name)
      if (next) queue.push(next)
    }
  }
  return found
}

test.each([['Prompt gaps', GAPS], ['AI crawler', CRAWLERS]])("no 'use client' file brings the %s title or description to the browser", (_block, head) => {
  const reached = [...reachedByTheBrowser()]
  expect(reached).toContain(join(PEEC, 'content-impact-sections/heads.ts')) // through the content table: the walk works
  const telling = reached.filter((file) => {
    const src = readFileSync(file, 'utf8')
    return src.includes(head.title) || src.includes(head.description!)
  })
  expect(telling.map((file) => file.slice(PEEC.length + 1))).toEqual([])
})
