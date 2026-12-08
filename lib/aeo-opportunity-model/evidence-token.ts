import type { Evidence } from './evidence'

/** The server cannot sign or verify: no signing secret is set. A setup problem, not a bad token. */
export class EvidenceSigningError extends Error {
  constructor(message = 'Evidence signing secret is not set.') {
    super(message)
    this.name = 'EvidenceSigningError'
  }
}

const TOKEN_SHAPE = /^[0-9a-f]{64}$/

/**
 * JSON with object keys sorted at every level and array order kept. Follows JSON.stringify for values JSON cannot
 * carry: an undefined, function or symbol property is dropped, and the same inside an array becomes null. The evidence
 * schema yields only JSON-safe values, so this only matters for callers that pass something else.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value))
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort()) out[key] = sortKeys(source[key])
    return out
  }
  return value
}

const payload = (evidence: Evidence) =>
  new TextEncoder().encode(canonicalJson({ purpose: 'aeo-opportunity-evidence', version: 1, evidence }))

async function hmacKey(secret: string | undefined, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  if (!secret) throw new EvidenceSigningError()
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage])
}

/** HMAC-SHA-256 of the canonical evidence, as 64 lowercase hex characters. */
export async function signEvidence(evidence: Evidence, secret: string | undefined = process.env.AUTH_SECRET): Promise<string> {
  const key = await hmacKey(secret, 'sign')
  const mac = await crypto.subtle.sign('HMAC', key, payload(evidence))
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** True only for a token this server signed over exactly this evidence. A malformed token is false, never a throw. */
export async function verifyEvidence(evidence: Evidence, token: string, secret: string | undefined = process.env.AUTH_SECRET): Promise<boolean> {
  const key = await hmacKey(secret, 'verify')
  if (typeof token !== 'string' || !TOKEN_SHAPE.test(token)) return false
  const signature = Uint8Array.from(token.match(/../g)!, (pair) => parseInt(pair, 16))
  return crypto.subtle.verify('HMAC', key, signature, payload(evidence))
}
