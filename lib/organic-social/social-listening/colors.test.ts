// The industry keyword cloud's colour when the export's colours are not sentiment colours (Savannah's walkthrough,
// 2026-12-02, second pass): the kit's own text colour, the same for every theme.
import { describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { CLOUD_PLAIN_COLOR } from './colors'

describe('CLOUD_PLAIN_COLOR', () => {
  test("is the kit's text colour (--fg), the colour every other word on the card is in", () => {
    const css = readFileSync('components/report-sections/organic-social/design/kit.module.css', 'utf8')
    expect(css).toMatch(new RegExp(`--fg:\\s*${CLOUD_PLAIN_COLOR};`))
  })
})
