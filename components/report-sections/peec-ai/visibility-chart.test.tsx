import { expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { VisibilityChart } from './visibility-chart'

const data = [{ date: '2026-12-30', visibility: 30 }, { date: '2026-12-31', visibility: 31 }]

test('asks about this year, and about last year by name while it shows last year (issue 882)', () => {
  const text = (lastYear?: number | null) => render(
    <TooltipProvider><VisibilityChart data={data} competitorData={[]} brandName="Brand" lastYear={lastYear} /></TooltipProvider>,
  ).container.textContent
  expect(text()).toContain('How has AI visibility grown this year?')
  expect(text(null)).toContain('How has AI visibility grown this year?')
  expect(text(2026)).toContain('How did AI visibility grow in 2026?')
  expect(text(2026)).not.toContain('this year')
})
