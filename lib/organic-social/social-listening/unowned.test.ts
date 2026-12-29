import { describe, expect, test } from 'vitest'
import { brandSwitch, mayReadUnowned, ownedGap, slBrandForExport, type BrandSwitchInput } from './unowned'

const HIDDEN = { filter: 'Made Up Owned', clientsSee: false }
const RELEASED = { filter: 'Made Up Owned', clientsSee: true }
const OFF = { offered: false, view: 'all', unreleased: false }
const staff: BrandSwitchInput = { setting: HIDDEN, finished: true, staffViewer: true, exporting: false, clientView: false, requested: 'unowned', hasNormal: true, hasUnowned: true }
const client: BrandSwitchInput = { ...staff, setting: RELEASED, staffViewer: false, clientView: true }

describe('who sees the switch (spec section 3)', () => {
  test('no setting, or a month that has not finished: nobody', () => {
    for (const v of [staff, client]) {
      expect(brandSwitch({ ...v, setting: undefined })).toEqual(OFF)
      expect(brandSwitch({ ...v, finished: false })).toEqual(OFF)
    }
  })
  test('staff always, even with neither upload, in the view the link asks for, told when clients cannot see it yet', () => {
    expect(brandSwitch({ ...staff, hasNormal: false, hasUnowned: false })).toEqual({ offered: true, view: 'unowned', unreleased: true })
    expect(brandSwitch({ ...staff, setting: RELEASED })).toEqual({ offered: true, view: 'unowned', unreleased: false })
    expect(brandSwitch({ ...staff, requested: 'all' })).toEqual({ offered: true, view: 'all', unreleased: false })
  })
  test('a client only once released and with both uploads; otherwise a link serves All results', () => {
    expect(brandSwitch(client)).toEqual({ offered: true, view: 'unowned', unreleased: false })
    expect(brandSwitch({ ...client, setting: HIDDEN })).toEqual(OFF)
    expect(brandSwitch({ ...client, hasNormal: false })).toEqual(OFF)
    expect(brandSwitch({ ...client, hasUnowned: false })).toEqual(OFF)
  })
  test('Preview as client: as a client once released; before release it still previews and says so', () => {
    const preview = { ...staff, clientView: true }
    expect(brandSwitch({ ...preview, setting: RELEASED })).toEqual({ offered: true, view: 'unowned', unreleased: false })
    expect(brandSwitch(preview)).toEqual({ offered: true, view: 'unowned', unreleased: true })
    expect(brandSwitch({ ...preview, requested: 'all' })).toEqual({ offered: true, view: 'all', unreleased: false })
    expect(brandSwitch({ ...preview, hasUnowned: false })).toEqual(OFF)
  })
  test('the PDF never has a switch, and before release prints All results whoever exports', () => {
    const pdf = { ...staff, exporting: true, clientView: true }
    expect(brandSwitch(pdf)).toEqual(OFF)
    expect(brandSwitch({ ...pdf, setting: RELEASED })).toEqual({ offered: false, view: 'unowned', unreleased: false })
  })
})

test('the new tables are read only when the answer could be shown', () => {
  expect(mayReadUnowned(staff)).toBe(true)
  expect(mayReadUnowned({ ...staff, exporting: true })).toBe(false)
  expect(mayReadUnowned({ ...client, setting: HIDDEN })).toBe(false)
  expect(mayReadUnowned(client)).toBe(true)
  expect(mayReadUnowned({ ...staff, setting: undefined })).toBe(false)
})

test('the export button sends the view only for that link, that tab and a client with the setting', () => {
  const cfg = { enabled: true, brandTopic: 'Made Up Brand', unowned: { filter: 'Made Up Owned' } }
  const row = { dashSocialConfig: { socialListening: cfg } }
  expect(slBrandForExport({ requested: 'unowned', view: 'social-listening', client: row })).toBe('unowned')
  expect(slBrandForExport({ requested: 'all', view: 'social-listening', client: row })).toBeNull()
  expect(slBrandForExport({ requested: 'unowned', view: 'aeo-informed', client: row })).toBeNull()
  expect(slBrandForExport({ requested: 'unowned', view: null, client: row })).toBeNull()
  expect(slBrandForExport({ requested: 'unowned', view: 'social-listening', client: { dashSocialConfig: { socialListening: { enabled: true, brandTopic: 'Made Up Brand' } } } })).toBeNull()
  expect(slBrandForExport({ requested: 'unowned', view: 'social-listening', client: { dashSocialConfig: null } })).toBeNull()
})

test('the staff line shows past 10% of the donut, not at it, and never without a donut', () => {
  expect(ownedGap(110, { pos: 50, neu: 40, neg: 10 })).toBeNull()
  expect(ownedGap(90, { pos: 50, neu: 40, neg: 10 })).toBeNull()
  expect(ownedGap(111, { pos: 50, neu: 40, neg: 10 })).toBe("The current page counts 100 results without brand-owned channels and this export counts 111. Check the export's filter.")
  expect(ownedGap(1889, { pos: 1000, neu: 1000, neg: 100 })).toContain('2,100')
  expect(ownedGap(500, undefined)).toBeNull()
})
