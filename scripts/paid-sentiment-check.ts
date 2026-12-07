/**
 * Paid Ads Sentiment parity check (spec docs/superpowers/specs/2026-12-02-paid-ads-sentiment-design.md, 7.8). Read-only and
 * free: it makes the same preflight call `draft` makes (GET /v1/models/<PAID_MODEL>) with the key in the env file you name,
 * and prints the status, the model and the key's prefix and length. It never asks the model anything.
 *
 *   npx tsx --env-file=<env file> scripts/paid-sentiment-check.ts
 */
import { checkModelAccess } from '@/lib/openai/chat'
import { PAID_MODEL } from '@/lib/organic-social/paid-sentiment/model'

async function main() {
  const key = process.env.OPENAI_API_KEY ?? ''
  if (!key) {
    console.error('OPENAI_API_KEY is not set in the env file given; nothing was called.')
    process.exit(1)
  }
  const r = await checkModelAccess(PAID_MODEL)
  console.log(`key ${key.slice(0, 7)}... (${key.length} chars), model ${PAID_MODEL}: ${r.ok ? 'ok' : r.code}`)
  process.exit(r.ok ? 0 : 2)
}

main()
