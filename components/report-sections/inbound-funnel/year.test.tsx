import { expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { ContactSourceChart } from './contact-source-chart'
import { SourceQualityTable } from './source-quality-table'

it('the source tooltips name no fixed year', () => {
  const data = [{ source: 'ORGANIC_SEARCH', icp: 1, mcp: 1, unidentified: 1 }]
  const text = render(<><ContactSourceChart data={data} /><SourceQualityTable data={data} /></>).container.textContent ?? ''
  expect(text).toContain('this year')
  expect(text).not.toMatch(/20\d\d/)
})
