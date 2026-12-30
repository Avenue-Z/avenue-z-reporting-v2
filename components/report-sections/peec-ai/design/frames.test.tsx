// The new Overview's page frame: the Organic Social kit's root and glow around the report, 40px between its blocks, the
// section headers in the kit's heading type and the provider tabs as the kit's pills. The old (v1) view gets none of it.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Fragment, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resolveSection } from '@/lib/report-sections/resolve'
import { FIXTURE_PEEC_CTX } from '../parts/__fixtures__/peec-ctx'

let designFrom: string | undefined
let pinned = false
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/dashboard/acme/reports',
  useSearchParams: () => new URLSearchParams('section=peec-ai'),
}))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: vi.fn(async () => ({
    slug: 'acme', peecCustomerProjectId: 'p', profoundCategoryId: 'c', ga4PropertyId: null, ga4Config: null,
    reportSectionConfig: { 'peec-ai': designFrom ? { designFrom } : {} },
  })),
  getSectionTemplate: vi.fn(async () => (pinned ? AEO_OVERVIEW_V2_TEMPLATE : null)),
}))
const pending = vi.hoisted(() => () => new Promise<never>(() => {}))
vi.mock('@/lib/peec/client', async (orig) => ({ ...(await orig<object>()), getPeecOverview: vi.fn(async () => FIXTURE_PEEC_CTX.data) }))
vi.mock('@/lib/profound/client', () => ({ getProfoundOverview: vi.fn(async () => FIXTURE_PEEC_CTX.data) }))
vi.mock('@/lib/profound/sentiment-kpi', () => ({ getProfoundSentimentKpi: vi.fn(async () => null) }))
vi.mock('@/lib/aeo/v2/visibility', () => ({ getVisibilityV2: vi.fn(pending) }))
vi.mock('@/lib/aeo/v2/models', () => ({ getModelsV2: vi.fn(pending) }))
vi.mock('@/lib/aeo/v2/topics-prompts', () => ({ getTopicsPromptsV2: vi.fn(pending) }))
vi.mock('@/lib/peec/cited-urls', () => ({ getPeecCitedUrls: vi.fn(pending) }))
vi.mock('@/lib/profound/cited-urls', () => ({ getProfoundCitedUrls: vi.fn(pending) }))
vi.mock('@/app/actions/aeo-kpis', () => ({ setAeoKpis: vi.fn() }))
vi.mock('@/components/report-sections/shared/shared-parts-header', () => ({ SharedPartsHeader: () => <section data-commentary="shared" /> }))
vi.mock('../commentary/boxes', () => ({
  AeoTabBox: ({ kind }: { kind: string }) => <section data-commentary={kind} />,
  AeoSectionBox: ({ section }: { section: string }) => <section data-commentary={section} />,
}))

import { PeecAIReport } from '../index'
import { ProviderTabs } from '../provider-tabs'
import { AEO_OVERVIEW_V2_TEMPLATE } from '../template'
import { OverviewBody } from '../v2/overview-body'
import { OverviewSectionNav } from '../v2/section-nav'
import { OVERVIEW_SECTIONS, groupParts, sectionsPresent, type OverviewSectionId } from '../v2/sections'
import kit from '../../organic-social/design/kit.module.css'
import f from './frames.module.css'
import { AeoPage, AeoSectionHead } from './frames'

const KIT_SHEET = 'components/report-sections/organic-social/design/kit.module.css'
const OWN_SHEET = 'components/report-sections/peec-ai/design/frames.module.css'
const PDF_SHEET = 'app/export/export-theme.css'
type Rule = { selector: string; body: string }
const rulesOf = (path: string): Rule[] =>
  [...readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .map(([, selector, body]) => ({ selector: selector.trim(), body: body.replace(/\s+/g, ' ').trim() }))

const groups = groupParts(resolveSection(AEO_OVERVIEW_V2_TEMPLATE, undefined))
const ids = Object.keys(OVERVIEW_SECTIONS) as OverviewSectionId[]
const body = () => render(<OverviewBody groups={groups} renderPart={(r) => <i>{r.id}</i>} />).container

beforeEach(() => {
  designFrom = undefined
  pinned = false
  // The tabs remember the last pick in localStorage, which newer Node versions hide from jsdom.
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
})
afterEach(() => vi.unstubAllGlobals())

describe('AeoSectionHead', () => {
  test('a kicker line, the title and the description, kept with what follows in the PDF', () => {
    const head = render(<AeoSectionHead kicker="02 · KICKER" title="The title?" description="What it shows." />).container.firstElementChild!
    expect(head.tagName).toBe('HEADER')
    expect(head.hasAttribute('data-export-keep-with-next')).toBe(true)
    expect([...head.children].map((el) => [el.tagName, el.textContent])).toEqual([['P', '02 · KICKER'], ['H2', 'The title?'], ['P', 'What it shows.']])
    expect(head.children[0].className).toBe(f.kicker)
    expect(head.children[1].className).toBe(f.title)
  })

  test('a title alone draws no empty lines', () => {
    const head = render(<AeoSectionHead title="Only a title" />).container.firstElementChild!
    expect([...head.children].map((el) => el.tagName)).toEqual(['H2'])
  })

  test('the kicker has the kit section heading\'s type and the title the kit card title\'s size', () => {
    const css = (path: string, selector: string) => Object.fromEntries(
      rulesOf(path).find((r) => r.selector === selector)!.body.split(';').filter(Boolean).map((d) => d.split(':').map((x) => x.trim())))
    const kicker = css(OWN_SHEET, '.kicker')
    const heading = css(KIT_SHEET, '.section > h2, .secHead h2')
    for (const p of ['font-size', 'font-weight', 'text-transform', 'letter-spacing', 'color']) expect(kicker[p], p).toBe(heading[p])
    expect(kicker).toMatchObject({ 'font-size': '14px', 'font-weight': '800', color: 'var(--muted)' })
    expect(css(OWN_SHEET, '.title')).toMatchObject({ 'font-size': '18px', 'font-weight': '700' })
  })
})

describe('the Overview body and nav', () => {
  // Section 02's headline depends on the date: early in a year its chart may show last year (issue 882).
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-24T12:00:00Z') }) })
  afterEach(() => { vi.useRealTimers() })

  test('every section keeps its number, title and description, and the anchor the nav links to', () => {
    const c = body()
    for (const id of ids) {
      const { label, headline, description } = OVERVIEW_SECTIONS[id]
      const header = c.querySelector(`#aeo-section-${id} > header`)!
      expect([...header.children].map((el) => el.textContent)).toEqual([`${id} · ${label}`, headline, description])
    }
    expect(c.querySelector('#aeo-section-02 header p')!.textContent).toBe('02 · VISIBILITY VS COMPETITORS')
    const nav = render(<OverviewSectionNav sections={sectionsPresent(groups)} />).container
    expect([...nav.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(ids.map((id) => `#aeo-section-${id}`))
  })

  test('no monospace and no line between sections: 40px, in a column a wide table cannot push out', () => {
    const c = body()
    const classes = [...c.querySelectorAll('*')].flatMap((el) => [...el.classList])
    expect(classes).not.toContain('font-mono')
    expect(classes.filter((x) => /^border/.test(x))).toEqual([])
    expect([...c.firstElementChild!.classList].sort()).toEqual(['min-w-0', 'space-y-10'])
  })

  test('the nav is in the kit\'s type: 12px, 800, uppercase, 0.1em, grey', () => {
    const a = render(<OverviewSectionNav sections={ids} />).container.querySelector('a')!
    for (const x of ['text-xs', 'font-extrabold', 'uppercase', 'tracking-widest', 'text-text-muted']) expect(a.classList.contains(x), x).toBe(true)
    expect(a.classList.contains('font-semibold')).toBe(false)
  })
})

describe('AeoPage', () => {
  test('the kit root with its line height, the glow marker and the children straight inside it', () => {
    const page = render(<AeoPage><p>one</p><p>two</p></AeoPage>).container.firstElementChild!
    expect([...page.classList].sort()).toEqual([kit.root, kit.tight, f.page].sort())
    expect([...page.children].map((el) => el.tagName)).toEqual(['SPAN', 'P', 'P'])
    expect(page.querySelectorAll(`.${kit.glowMark}`)).toHaveLength(1)
  })

  // Which children the 40px rule reaches, by the stylesheet's own selector.
  const spaced = (children: ReactNode) => {
    const rule = rulesOf(OWN_SHEET).find((r) => r.body.includes('margin-top: 40px'))!
    const page = render(<AeoPage>{children}</AeoPage>).container.firstElementChild!
    return [...page.children].filter((el) => el.matches(rule.selector.replaceAll('.page', `.${f.page}`))).map((el) => el.textContent)
  }
  test('40px between the blocks, none above the first: the hidden glow marker makes no gap', () => {
    expect(spaced(<><p>one</p><p>two</p><p>three</p></>)).toEqual(['two', 'three'])
    expect(spaced(<p>one</p>)).toEqual([])
    // A box still loading is a hidden span (commentary/boxes.tsx, shared-parts-header.tsx), with a template before it while
    // the page streams in.
    expect(spaced(<><span data-export-pending="" hidden /><p>one</p></>)).toEqual([])
    expect(spaced(<><template id="B:0" /><span data-export-pending="" hidden /><p>one</p><p>two</p></>)).toEqual(['two'])
  })

  test('the page is block flow, so a box\'s own bottom margin and the 40px collapse into one', () => {
    const onPage = [...rulesOf(KIT_SHEET), ...rulesOf(OWN_SHEET)].filter((r) => ['.root', '.tight', '.page'].includes(r.selector))
    expect(onPage.map((r) => r.selector)).toEqual(['.root', '.tight'])
    expect(onPage.map((r) => r.body).join(' ')).not.toMatch(/\b(display|gap|float|overflow)\s*:/)
  })

  test('a section\'s box sits 12px under the part above it, as under an Organic Social chart, and nothing is added without one', () => {
    const rule = rulesOf(OWN_SHEET).find((r) => r.selector.startsWith('.overBox'))!
    const organic = rulesOf('components/report-sections/organic-social/design/frames.module.css').find((r) => r.selector === '.item')!
    expect(rule.body).toBe('margin-bottom: 12px;')
    expect(organic.body).toContain('gap: 12px;')
    const part = (under: ReactNode) => render(<div><div className={f.overBox} />{under}</div>).container.querySelector(`.${f.overBox}`)!
    const selector = rule.selector.replaceAll('.overBox', `.${f.overBox}`)
    expect(part(<aside />).matches(selector)).toBe(true)
    expect(part(null).matches(selector)).toBe(false)
  })

  // kit.module.css sizes every svg under its root, outside any cascade layer, so it beats Tailwind's h-3 w-3 and would
  // stretch the sort icons and the trend chart. jsdom has no layers, so this reads the two stylesheets.
  test('an svg gets its Tailwind size back: the rule outranks every svg rule of the kit by specificity', () => {
    const classesIn = (selector: string) => (selector.replace(/:where\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, '').match(/\.[\w-]+/g) ?? []).length
    const own = rulesOf(OWN_SHEET).find((r) => /\ssvg$/.test(r.selector))!
    expect(own.body).toBe('display: revert-layer; width: revert-layer; height: revert-layer;')
    const kitSvg = rulesOf(KIT_SHEET).flatMap((r) => r.selector.split(',').map((x) => ({ selector: x.trim(), body: r.body })))
      .filter((r) => /\ssvg(:where\(.*\))?$/.test(r.selector) && /(^|[ ;])(display|width|height):/.test(r.body))
    expect(kitSvg.map((r) => r.selector)).toContain('.root svg:where(:not(:global(.recharts-surface)))')
    for (const r of kitSvg) expect(classesIn(own.selector), r.selector).toBeGreaterThan(classesIn(r.selector))
    // In a layer it would lose to the kit whatever its specificity.
    expect(readFileSync(OWN_SHEET, 'utf8')).not.toContain('@layer')
  })
})

// What the AEO needs differently on a kit element. The kit sits in no cascade layer, so these win by specificity alone; jsdom
// applies neither stylesheet, so this reads both.
describe('the AEO\'s own rules on kit elements', () => {
  /** [ids, classes and attributes and pseudo-classes, elements] flattened: none of these selectors has an id. `:has()` counts
   *  as what is inside it, `:where()` as nothing. */
  const weight = (written: string) => {
    const selector = written.replace(/:where\([^)]*\)/g, '').replace(/:has\(/g, ' ')
    const strong = (selector.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length
    const elements = (selector.match(/(^|[\s>+~])[a-z][\w-]*/g) ?? []).length
    return strong * 100 + elements
  }
  const own = (selector: string) => rulesOf(OWN_SHEET).find((r) => r.selector === selector)!
  const kitRules = (re: RegExp) => rulesOf(KIT_SHEET).flatMap((r) => r.selector.split(',').map((x) => x.trim())).filter((x) => re.test(x))

  test('a tile\'s label row: the badge goes to the right, or under a label that would be squeezed', () => {
    expect(own('.page .tile .tileHead').body).toBe('flex-wrap: wrap; justify-content: space-between; gap: 4px 8px;')
    expect(own('.page .tile .tileHead > :first-child').body).toBe('flex: 1 1 82px;')
    for (const k of kitRules(/\.th$/)) expect(weight('.page .tile .tileHead'), k).toBeGreaterThan(weight(k))
  })

  test('the switch pill: as tall as its neighbours, and not a pointer while disabled', () => {
    expect(own('.page .switch').body).toBe('padding: 4px 14px 4px 6px;')
    expect(own('.page .switch[aria-disabled="true"]').body).toBe('color: var(--muted); cursor: not-allowed;')
    expect(weight('.page .switch')).toBeGreaterThan(weight('.pill'))
    expect(weight('.page .switch[aria-disabled="true"]')).toBeGreaterThan(weight('.pill:hover'))
  })

  test('a radio pill: the on look the kit gives only to aria-pressed', () => {
    const on = '.page .radio[aria-checked="true"]'
    expect(own(on).body).toBe(rulesOf(KIT_SHEET).find((r) => r.selector === '.pill[aria-pressed="true"]')!.body)
    expect(weight(on)).toBeGreaterThan(weight('.pill:hover'))
  })

  describe('the table', () => {
    test('a header wraps at the bottom of its row and takes its column\'s alignment; 12px at the sides', () => {
      expect(own('table.table th, table.table td').body).toBe('padding-left: 12px; padding-right: 12px;')
      // `revert-layer` gives way to the column's Tailwind classes (text-right, whitespace-nowrap), and without one a header wraps.
      expect(own('table.table th').body).toBe('text-align: revert-layer; white-space: revert-layer; color: revert-layer; vertical-align: bottom;')
      // A browser centers a button's text and drops its capitals, so a wrapped label would not follow its header.
      expect(own('table.table th button').body).toBe('text-align: inherit; text-transform: inherit;')
      for (const cell of ['th', 'td']) for (const k of kitRules(new RegExp(`^\\.table ${cell}$`))) expect(weight(`table.table ${cell}`), k).toBeGreaterThan(weight(k))
    })

    test('the message of an empty table keeps the room the plain look gives it', () => {
      const message = 'table.table td:where([colspan])'
      expect(own(message).body).toBe('padding: 32px 16px;')
      // As heavy as the cells' side padding, so it has to come after it.
      const order = rulesOf(OWN_SHEET).map((r) => r.selector)
      expect(order.indexOf(message)).toBeGreaterThan(order.indexOf('table.table th, table.table td'))
    })

    test('no solid line over the pinned row, so its dashed one shows', () => {
      const above = 'table.table tr:has(+ tr[data-pinned]) td'
      expect(own(above).body).toBe('border-bottom: 0;')
      expect(weight(above)).toBeGreaterThan(weight('.table td'))
    })

    // The PDF page's own table rules fit a wide table to the page.
    test('the PDF\'s table rules outrank every one of these they share a property with', () => {
      const props = (r: Rule) => r.body.split(';').map((d) => d.split(':')[0].trim()).filter(Boolean).map((p) => p.replace(/-(left|right)$/, ''))
      const pdf = rulesOf(PDF_SHEET).filter((r) => /\[data-export-table\] t[hd]$/.test(r.selector))
      const ours = rulesOf(OWN_SHEET).filter((r) => r.selector.startsWith('table.table') && !r.selector.endsWith('button'))
      const pairs = ours.flatMap((o) => pdf.filter((p) => props(p).some((x) => props(o).includes(x))).map((p) => [o, p] as const))
      expect(new Set(pairs.flatMap(([o, p]) => props(p).filter((x) => props(o).includes(x))))).toEqual(new Set(['padding', 'white-space']))
      const each = (r: Rule) => r.selector.split(',').map((x) => weight(x.trim()))
      for (const [o, p] of pairs) expect(Math.max(...each(o)), `${o.selector} / ${p.selector}`).toBeLessThan(Math.min(...each(p)))
      // And every one of the kit's own.
      const kitCells = kitRules(/^\.table /)
      for (const p of pdf) for (const k of kitCells.filter((x) => /^\.table t[hd]$/.test(x))) expect(Math.min(...each(p)), k).toBeGreaterThan(weight(k))
    })
  })
})

describe('ProviderTabs', () => {
  const tabs = (look?: 'kit') => (
    <ProviderTabs availableProviders={['peec', 'profound']} clientSlug={`tabs-${look}`} sections={{ peec: <p>PEEC</p>, profound: <p>PROFOUND</p> }} {...(look ? { look } : {})} />
  )
  test('without look the tab row is exactly as it was', () => {
    expect(render(tabs()).container.innerHTML).toBe(
      '<div class="space-y-8"><div class="flex w-fit gap-1 rounded-lg bg-white/[0.04] p-1">' +
      '<button class="rounded-md px-4 py-1.5 text-sm font-semibold transition-all bg-white text-black shadow-sm">Peec AI</button>' +
      '<button class="rounded-md px-4 py-1.5 text-sm font-semibold transition-all text-text-muted hover:text-white">Profound</button>' +
      '</div><p>PEEC</p></div>')
  })

  test('look="kit" draws the same two tabs as the kit\'s pills, and they still switch', () => {
    const { container } = render(tabs('kit'))
    const [peec, profound] = screen.getAllByRole('button')
    expect(peec.parentElement!.className).toBe(kit.topics)
    expect([peec, profound].map((b) => [b.textContent, b.className, b.getAttribute('aria-pressed')]))
      .toEqual([['Peec AI', kit.pill, 'true'], ['Profound', kit.pill, 'false']])
    fireEvent.click(profound)
    expect([peec, profound].map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
    expect(container.textContent).toBe('Peec AIProfoundPROFOUND')
  })
})

describe('PeecAIReport', () => {
  const report = async () => (await PeecAIReport({ audience: 'client', clientSlug: 'acme', dateRange: 'custom:2026-12-01,2026-12-10' })) as ReactElement<{ children: ReactNode }>
  /** The ProviderTabs element's props. */
  const tabsOf = (tree: ReactElement<{ children: ReactNode }>) =>
    (tree.props.children as ReactElement<Record<string, unknown>>[]).find((c) => c && c.type === ProviderTabs)!.props

  test('the new view: the frame around the whole report, kit tabs, and one glow mark with two providers', async () => {
    designFrom = '2026-12'
    const tree = await report()
    expect(tree.type).toBe(AeoPage)
    expect(tabsOf(tree)).toMatchObject({ look: 'kit', availableProviders: ['peec', 'profound'] })
    const el = document.createElement('div')
    el.innerHTML = renderToStaticMarkup(<TooltipProvider>{tree}</TooltipProvider>)
    expect(el.querySelectorAll(`.${kit.glowMark}`)).toHaveLength(1)
    expect(el.querySelectorAll(`.${kit.root}`)).toHaveLength(1)
    expect(el.querySelector(`.${f.page} #aeo-section-02`)).not.toBeNull()
    // Both tab boxes are blocks of the page, so the 40px rule above reaches them: Insights first, Recommendations last.
    const blocks = [...el.querySelector(`.${f.page}`)!.children].filter((x) => !x.matches(`.${kit.glowMark}`))
    expect(blocks.map((x) => x.getAttribute('data-commentary'))).toEqual(['insights', null, 'recommendations'])
  })

  test('v2 pinned the old way: the same frame, with the shared Insights box in it and no new box', async () => {
    pinned = true
    const el = document.createElement('div')
    el.innerHTML = renderToStaticMarkup(<TooltipProvider>{await report()}</TooltipProvider>)
    expect([...el.querySelectorAll('[data-commentary]')].map((x) => x.getAttribute('data-commentary'))).toEqual(['shared'])
    expect(el.querySelector(`.${f.page} > [data-commentary]`)).not.toBeNull()
  })

  test('the old view: no frame, and the tabs are told nothing new', async () => {
    const tree = await report()
    expect(tree.type).toBe(Fragment)
    expect('look' in tabsOf(tree)).toBe(false)
  })
})

// A class the stylesheet does not define is the word "undefined" in a production build, and Vitest answers a name for any
// key, so this reads the source. The kit's own classes are covered by organic-social/design/kit-class-names.test.ts.
test('every class used from this folder\'s stylesheet is defined in it', () => {
  const sources = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? sources(p) : /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : []
  })
  const defined = new Set(rulesOf(OWN_SHEET).flatMap((r) => [...r.selector.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1])))
  const used = sources('components/report-sections/peec-ai').flatMap((path) => {
    const src = readFileSync(path, 'utf8')
    const alias = /import\s+(\w+)\s+from\s+['"](?:\.\/|\.{1,2}\/design\/)frames\.module\.css['"]/.exec(src)?.[1]
    return alias ? [...src.matchAll(new RegExp(`\\b${alias}\\.(\\w+)`, 'g'))].map((m) => m[1]) : []
  })
  expect(new Set(used)).toEqual(new Set(['page', 'overBox', 'kicker', 'title', 'tile', 'tileHead', 'switch', 'radio', 'table']))
  expect(used.filter((name) => !defined.has(name))).toEqual([])
})
