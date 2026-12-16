import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildEvidence, liveReportSource } from './evidence'
import { signEvidence, verifyEvidence } from './evidence-token'
import { MODEL_RATES } from './model'
import { oldWords } from './old-words.test-support'
import { buildReport, makePresentation, presentationFingerprint, savedSource, type Assumptions } from './presentation'
import { SAMPLE_SOURCE } from './preview-example'

// A U.S. result must not move when a country is added: the same evidence, signature and fingerprint, so every draft and
// version saved before countries existed still opens, verifies and replays. The literals were taken from the code as it was
// just before countries (80bf1cd9). If one changes, saved U.S. work is affected: find out why, never just update it.
// The two version hashes are checked with the words of then put back (old-words.test-support.ts), since "Incremental
// modeled value" (2026-12-16) is in every newly built version. The evidence and its signature did not move.
const pitch = { id: 'pitch-1', name: 'Pitch One', market: 'US', ownBrand: { id: 'b', name: 'Brand', domains: [] }, channels: [{ id: 'c1', description: 'ChatGPT' }] }
const row = (promptId: string, topic: string | null, visibility: number | null) =>
  ({ promptId, text: 'Synthetic', topic, archived: false, visibility, visibleChats: visibility === null ? null : 1, totalChats: visibility === null ? null : 2 })
const built = () => buildEvidence({
  pitch,
  visibility: {
    source: 'Peec', projectId: 'pitch-1', brand: pitch.ownBrand,
    scope: { country: 'US', startDate: '2026-11-01', endDate: '2026-11-30', channels: pitch.channels }, retrievedAt: 'x',
    rows: [row('p1', 'Topic A', 0.5), row('p2', 'Topic B', 0), row('p3', null, null)],
    observedCount: 2, zeroCount: 1, meanVisibility: 0.25, competitors: { status: 'observed', brands: [{ meanVisibility: 0.4 }] },
  },
  demand: {
    profound: [], profoundStats: { kept: 0, asked: 1 },
    ahrefs: { country: 'us', retrievedAt: '2026-12-08T00:00:00.000Z', rows: [], usage: { units: 50, requests: [{ units: 50, cache: 'no_cache' }] } },
    rows: [
      { promptId: 'p1', profoundTerm: 'protein powder', ahrefsKeyword: null, profoundVolume: 1200, ahrefsVolume: null, ahrefsQueried: false },
      { promptId: 'p2', profoundTerm: 'whey', ahrefsKeyword: 'whey protein', profoundVolume: null, ahrefsVolume: 900, ahrefsQueried: true },
    ],
  },
  matches: [
    { promptId: 'p1', profoundTerm: 'protein powder', ahrefsKeyword: null, status: 'checked', checkedBy: null },
    { promptId: 'p2', profoundTerm: 'whey', ahrefsKeyword: 'whey protein', status: 'suggested', checkedBy: null },
  ],
  setupRevision: 3, loadedAt: '2026-12-08T00:00:00.000Z', profoundMonth: '2025-11',
} as never).evidence
const prospect = { project: 'Project', brand: 'Brand', domain: 'brand.test', market: 'US' as const }
const inputs: Assumptions = { scenario: 'Base', lifts: { Low: 5, Base: 10, High: 15 }, lifetimeRevenue: 250, costPerClick: 1.5 }
const sha = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('')

afterEach(() => { vi.unstubAllEnvs() })

describe('a U.S. result is byte for byte what it was before countries', () => {
  it('evidence and its signature', async () => {
    vi.stubEnv('AUTH_SECRET', 'fixed-test-value')
    const evidence = built()
    expect(await sha(JSON.stringify(evidence))).toBe('07dbeca9d4a182328526ee00b40f81eb02146d0f42d8ea974bf63100cf4ba95c')
    expect(await signEvidence(evidence)).toBe('eefc12718591cabad79d270a031dd1c670566b218077c511509f1f2945ef5225')
    expect(await verifyEvidence(evidence, 'eefc12718591cabad79d270a031dd1c670566b218077c511509f1f2945ef5225')).toBe(true)
  })

  // November 2025: before Profound's first UK and Canada month, so the U.S. stays free of that limit too.
  it('a live version and a sample version', async () => {
    const evidence = built()
    const live = makePresentation(prospect, inputs, buildReport(liveReportSource(evidence), inputs, MODEL_RATES), savedSource(evidence, MODEL_RATES))
    const sample = makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, inputs, MODEL_RATES))
    expect(await presentationFingerprint(oldWords(live))).toBe('d1ad767a34c27e358b38eda76a4629a89ba0f5165330c70d5d8f5bafc03e9c53')
    expect(await presentationFingerprint(oldWords(sample))).toBe('101d26973d52f294a2963841241db1fcc1a740473cc8c6f4149939c72b493698')
    expect(await presentationFingerprint(live)).toBe('8836bff35d3e4ea224c80334b3df3c029a2a846f09582159f40be240b989bd13')
    expect(await presentationFingerprint(sample)).toBe('506f6cb2c3ef2629596424bb3951df5fabbff8bf81b5a2c8690f5f41d2c00a51')
  })
})
