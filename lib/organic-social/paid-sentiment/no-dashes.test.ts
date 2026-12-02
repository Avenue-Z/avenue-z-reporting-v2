import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// No em or en dash in any Paid Ads Sentiment file, its docs or its prompts (spec Global Constraints).
const DASH = /[\u2013\u2014]/
const FILES = [
  ...readdirSync(join(process.cwd(), 'lib/organic-social/paid-sentiment')).filter((f) => /\.(ts|tsx|md|snap)$/.test(f) || f === '__snapshots__')
    .flatMap((f) => f === '__snapshots__'
      ? readdirSync(join(process.cwd(), 'lib/organic-social/paid-sentiment', f)).map((g) => `lib/organic-social/paid-sentiment/${f}/${g}`)
      : [`lib/organic-social/paid-sentiment/${f}`]),
  'lib/openai/chat.ts',
  'components/report-sections/organic-social/social-listening/paid.tsx',
  'components/report-sections/organic-social/social-listening/paid-status.tsx',
  'components/report-sections/organic-social/social-listening/paid-actions.tsx',
  'docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md',
  'docs/superpowers/plans/2026-12-02-paid-ads-sentiment-plan.md',
  'docs/findings/2026-12-02-paid-ads-sentiment-trial.md',
  'docs/findings/2026-12-02-paid-ads-model-choice.md',
]

it('has no em or en dash in any paid file', () => {
  for (const f of FILES) expect(DASH.test(readFileSync(join(process.cwd(), f), 'utf8')), f).toBe(false)
})
