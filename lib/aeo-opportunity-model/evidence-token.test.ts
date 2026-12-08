import { describe, expect, it } from 'vitest'
import { evidenceSchema, type Evidence } from './evidence'
import { canonicalJson, EvidenceSigningError, signEvidence, verifyEvidence } from './evidence-token'

const SECRET = 'test-secret-not-real'

const evidence: Evidence = evidenceSchema.parse({
  version: 2,
  pitch: { id: 'pitch-1', name: 'Pitch One' },
  brandName: 'Brand',
  setupRevision: 3,
  loadedAt: '2026-12-08T10:00:00.000Z',
  peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['ChatGPT', 'Gemini'] },
  profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
  ahrefs: { retrievedAt: '2026-12-08T09:00:00.000Z', units: 10, requests: [{ units: 10, cache: null }] },
  observed: { promptCount: 2, zeroCount: 1, meanVisibility: 0.25, visibleChats: 1, totalChats: 4 },
  competitors: { count: 0, topMeanVisibility: null },
  rows: [
    { promptId: 'p1', topic: 'Care', visibility: 0.5, profoundTerm: 'senior care', profoundVolume: 1200, ahrefsKeyword: 'senior care', ahrefsVolume: 900, ahrefsQueried: true, matchStatus: 'checked' },
    { promptId: 'p2', topic: null, visibility: 0, profoundTerm: null, profoundVolume: null, ahrefsKeyword: null, ahrefsVolume: null, ahrefsQueried: false, matchStatus: null },
  ],
})

describe('evidence token', () => {
  it('signs to 64 lowercase hex characters and a round trip verifies', async () => {
    const token = await signEvidence(evidence, SECRET)
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(await verifyEvidence(evidence, token, SECRET)).toBe(true)
  })

  it('fails when one volume changes', async () => {
    const token = await signEvidence(evidence, SECRET)
    const changed = structuredClone(evidence)
    changed.rows[0].profoundVolume = 1201
    expect(await verifyEvidence(changed, token, SECRET)).toBe(false)
  })

  it('fails under a different secret', async () => {
    const token = await signEvidence(evidence, SECRET)
    expect(await verifyEvidence(evidence, token, 'other-secret')).toBe(false)
  })

  it('verifies the same object with its keys reordered', async () => {
    const token = await signEvidence(evidence, SECRET)
    const reordered = JSON.parse(JSON.stringify(evidence, (_k, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).reverse())
        : v)) as Evidence
    expect(Object.keys(reordered)[0]).not.toBe(Object.keys(evidence)[0])
    expect(await verifyEvidence(reordered, token, SECRET)).toBe(true)
  })

  it('still verifies after a JSON round trip and evidenceSchema.parse', async () => {
    const token = await signEvidence(evidence, SECRET)
    const back = evidenceSchema.parse(JSON.parse(JSON.stringify(evidence)))
    expect(await verifyEvidence(back, token, SECRET)).toBe(true)
  })

  it('throws EvidenceSigningError when the secret is missing or empty', async () => {
    const token = await signEvidence(evidence, SECRET)
    await expect(signEvidence(evidence, '')).rejects.toBeInstanceOf(EvidenceSigningError)
    await expect(verifyEvidence(evidence, token, '')).rejects.toBeInstanceOf(EvidenceSigningError)
    const saved = process.env.AUTH_SECRET
    delete process.env.AUTH_SECRET
    try {
      await expect(signEvidence(evidence)).rejects.toBeInstanceOf(EvidenceSigningError)
      await expect(verifyEvidence(evidence, token)).rejects.toBeInstanceOf(EvidenceSigningError)
    } finally {
      if (saved !== undefined) process.env.AUTH_SECRET = saved
    }
  })

  it('returns false, never throws, for a token of the wrong shape', async () => {
    const token = await signEvidence(evidence, SECRET)
    for (const bad of ['', 'abc', token.slice(1), token + '0', token.toUpperCase(), 'z'.repeat(64)]) {
      expect(await verifyEvidence(evidence, bad, SECRET)).toBe(false)
    }
  })

  it('canonicalJson sorts keys at every level and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1], c: null } })).toBe('{"a":{"c":null,"d":[3,1]},"b":1}')
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}')
    expect(canonicalJson([undefined])).toBe('[null]')
  })
})
