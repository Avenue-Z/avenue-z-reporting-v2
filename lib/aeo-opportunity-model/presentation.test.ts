import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { buildReport, makePresentation, presentationFingerprint, type Assumptions, type Prospect } from './presentation'
import { MODEL_RATES } from './model'
import { SAMPLE_SOURCE } from './preview-example'

const prospect: Prospect = { project: 'Pilot', brand: 'Acme', domain: 'acme.com', market: 'US' }
const inputs: Assumptions = { scenario: 'High', lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: 250, costPerClick: 1.5 }
const { scenario: _scenario, ...reportInputs } = inputs

it('keeps the sample presentation byte-identical', async () => {
  const fingerprint = await presentationFingerprint(makePresentation(prospect, inputs, buildReport(SAMPLE_SOURCE, reportInputs, MODEL_RATES)))
  expect(fingerprint).toBe('3156d13765ba2ce5776f4e49452cd231207eccca4646e3075b05e435b61d2e2b')
  const reportOnly = createHash('sha256').update(JSON.stringify(buildReport(SAMPLE_SOURCE, null, MODEL_RATES))).digest('hex')
  expect(reportOnly).toBe('1e57aa299fc89dc10ed1f8b64db8f5c94d52b76c74407ca6a2ad8e8c7fd1bcc2')
})
