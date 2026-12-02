// The YTD alignment stylesheet in the PDF (#539, final review): the export never lines two cards up (each card is its own
// block), so every subgrid goes back to a plain stack there, and a box hidden in the PDF takes no space, not even its row's
// gutter. jsdom does no layout, so the rules themselves are pinned.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const css = readFileSync(join(__dirname, 'chart-box.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')
const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`)
  return at === -1 ? null : css.slice(at + selector.length + 2, css.indexOf('}', at)).trim()
}

describe('chart-box.module.css in the PDF', () => {
  test('the column, the blocks and the item are plain stacks, out of the row\'s grid', () => {
    expect(rule(':global(.export-theme) .ytdCol')).toBe('display: flex; flex-direction: column; gap: 8px; grid-row: auto;')
    expect(rule(':global(.export-theme) .ytdBlock, :global(.export-theme) .ytdBlockAlone')).toBe('display: block; grid-row: auto;')
    expect(rule(':global(.export-theme) .ytdBlock > div')).toBe('display: flex; flex-direction: column; gap: 12px; grid-row: auto;')
  })
  test('a hidden box drops SlCard\'s own cell around it, and only that cell (the item\'s direct child)', () => {
    expect(rule(':global(.export-theme) .ytdBlock > div > div:has(> [data-export-hide])')).toBe('display: none;')
    expect(css).not.toContain('.ytdBlock div:has(')
  })
})
