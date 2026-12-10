import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({ access: vi.fn(), log: vi.fn() }))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: vi.fn(async () => ({ user: { role: 'INTERNAL_ANALYST', email: 'ana@avenuez.com' } })) }))
vi.mock('@/lib/aeo-outbound/access', () => ({ outboundAccess: m.access }))
vi.mock('@/lib/aeo-outbound/settings-store', () => ({ recentSettingsLogQuery: m.log }))
import SettingsPage, { metadata } from './page'

afterEach(() => { cleanup(); vi.clearAllMocks() })
const page = async () => render(await SettingsPage())

// Paul's review of #388 (C1): Settings is one of the views that must say try again when settings can't be read.
test('settings that could not be read say try again on the Settings page, not that the user has no access', async () => {
  m.access.mockResolvedValue({ ok: false, admins: [], reason: 'unavailable' })
  await page()
  expect(screen.getByText("Couldn't check access just now. Reload in a moment.")).toBeInTheDocument()
  expect(screen.queryByText(/limited to the New Business team/)).toBeNull()
  expect(m.log).not.toHaveBeenCalled()
})

test('a real refusal still shows no access on the Settings page', async () => {
  m.access.mockResolvedValue({ ok: false, admins: ['ryan@avenuez.com'], reason: 'forbidden' })
  await page()
  expect(screen.getByText(/limited to the New Business team/)).toBeInTheDocument()
})

// Task 8: the Model sheet section (admins only) with the stored problem messages and never a detail.
const sheet = vi.hoisted(() => ({ state: vi.fn() }))
vi.mock('@/lib/aeo-opportunity-model/sheet/state-store', () => ({ readSheetState: sheet.state }))
vi.mock('@/app/actions/aeo-opportunity-model', () => ({ checkModelSheetNowAction: vi.fn() }))
vi.mock('@/components/aeo-outbound/settings-form', () => ({ SettingsForm: () => <div>settings form</div> }))

const admin = { ok: true, admin: true, admins: [], settings: {}, settingsUpdatedAt: null, settingsInvalid: false, settingsReadFailed: false }

test('an admin sees the Model sheet section with stored problem messages and no detail', async () => {
  m.access.mockResolvedValue(admin)
  m.log.mockResolvedValue([])
  sheet.state.mockResolvedValue({
    checkedAt: new Date('2026-12-08T15:00:00Z'),
    problems: [{ kind: 'value', key: 'k', message: 'Growth is out of range.', detail: 'DEV-ONLY-DETAIL' }],
  })
  await page()
  expect(screen.getByRole('heading', { name: 'Model sheet' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Check the sheet now' })).toBeInTheDocument()
  expect(screen.getByText('Growth is out of range.')).toBeInTheDocument()
  expect(document.body.textContent).not.toContain('DEV-ONLY-DETAIL')
})

test('a non-admin sees no Model sheet section and no state read happens', async () => {
  m.access.mockResolvedValue({ ...admin, admin: false })
  await page()
  expect(screen.queryByRole('button', { name: 'Check the sheet now' })).toBeNull()
  expect(sheet.state).not.toHaveBeenCalled()
})

test('a state read that throws shows the fallback line and the button still shows', async () => {
  m.access.mockResolvedValue(admin)
  m.log.mockResolvedValue([])
  sheet.state.mockRejectedValue(new Error('relation missing'))
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  await page()
  expect(screen.getByText("Couldn't read the sheet check status.")).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Check the sheet now' })).toBeInTheDocument()
  spy.mockRestore()
})

test('an unreadable problem is listed only from the third failed check in a row', async () => {
  m.access.mockResolvedValue(admin)
  m.log.mockResolvedValue([])
  const problems = [{ kind: 'unreadable', key: 'read', message: "the tool couldn't read the sheet in the last 3 checks (Google error)." }]
  sheet.state.mockResolvedValue({ checkedAt: new Date('2026-12-08T15:00:00Z'), consecutiveFailures: 1, problems })
  await page()
  expect(screen.queryByText(/couldn't read the sheet in the last 3 checks/)).toBeNull()
  cleanup()
  sheet.state.mockResolvedValue({ checkedAt: new Date('2026-12-08T15:00:00Z'), consecutiveFailures: 3, problems })
  await page()
  // The first letter is capitalised on display only.
  expect(screen.getByText("The tool couldn't read the sheet in the last 3 checks (Google error).")).toBeInTheDocument()
})

test('the settings tab has its own title (click-through 2026-12-10)', () => {
  expect(metadata.title).toBe('New Business Settings')
})
