import { expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SidebarToolLink } from './sidebar'

// sidebar.tsx imports the sign-out server action, which pulls next-auth into the test graph and
// fails to resolve under vitest. The tool link does not use it, so stub the module.
vi.mock('@/app/actions/auth', () => ({ signOutAction: vi.fn() }))

// Internal routes (leading '/') open in the same tab, as app/tools/[teamSlug]/page.tsx does.
test('an internal tool opens in the same tab', () => {
  render(
    <SidebarToolLink
      tool={{ slug: 'aeo-opportunity-model', name: 'AEO Opportunity Model', url: '/tools/new-business/aeo-opportunity-model' }}
    />,
  )
  const link = screen.getByRole('link', { name: 'AEO Opportunity Model' })
  expect(link.getAttribute('href')).toBe('/tools/new-business/aeo-opportunity-model')
  expect(link.hasAttribute('target')).toBe(false)
})

// External tools keep opening in a new tab, with the same rel as before.
test('an external tool opens in a new tab', () => {
  render(<SidebarToolLink tool={{ slug: 'example', name: 'Example', url: 'https://example.com' }} />)
  const link = screen.getByRole('link', { name: 'Example' })
  expect(link.getAttribute('href')).toBe('https://example.com')
  expect(link.getAttribute('target')).toBe('_blank')
  expect(link.getAttribute('rel')).toBe('noopener noreferrer')
})
