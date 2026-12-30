import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// The serverless Chromium package unpacks its binary into /tmp on an instance's first export. It takes the file existing
// as "ready", so a second call during the unpacking gets a half-written binary (measured with 153.0.0: handed out at 76 ms
// with 8 MB of 209 MB written, complete at 1.3 s). `disk` stands in for /tmp and behaves the same way.
const disk = vi.hoisted(() => ({ exists: false, complete: false, unpacks: 0, finish: () => {}, fail: (() => {}) as (e: Error) => void }))

vi.mock('@sparticuz/chromium', () => ({
  default: {
    args: [],
    executablePath: async () => {
      if (disk.exists) return '/tmp/chromium'
      disk.exists = true
      disk.unpacks++
      await new Promise<void>((resolve, reject) => { disk.finish = resolve; disk.fail = reject })
      disk.complete = true
      return '/tmp/chromium'
    },
  },
}))
vi.mock('puppeteer-core', () => ({
  default: {
    defaultArgs: async () => [],
    launch: async () => {
      if (!disk.complete) throw new Error('half-written binary')
      return { browser: true }
    },
  },
}))

const load = async () => (await import('./render-pdf')).launchChromium
const tick = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  Object.assign(disk, { exists: false, complete: false, unpacks: 0 })
  vi.stubEnv('VERCEL', '1')
  vi.resetModules()
})
afterEach(() => vi.unstubAllEnvs())

test('an export that starts while Chromium is still unpacking waits for it instead of launching half a binary', async () => {
  const launch = await load()
  const first = launch()
  await vi.waitFor(() => expect(disk.exists).toBe(true))
  const second = launch()
  second.catch(() => {}) // asserted below
  await tick()
  disk.finish()
  await expect(first).resolves.toEqual({ browser: true })
  await expect(second).resolves.toEqual({ browser: true })
  expect(disk.unpacks).toBe(1)
})

test('the two export routes wait for each other: each can have its own copy of this module', async () => {
  const first = (await load())()
  await vi.waitFor(() => expect(disk.exists).toBe(true))
  vi.resetModules()
  const second = (await load())()
  second.catch(() => {})
  await tick()
  disk.finish()
  await first
  await expect(second).resolves.toEqual({ browser: true })
})

test('a failed unpack fails the exports waiting on it, and the next export unpacks again', async () => {
  const launch = await load()
  const first = launch().catch((e: Error) => e.message)
  await vi.waitFor(() => expect(disk.exists).toBe(true))
  const second = launch().catch((e: Error) => e.message)
  await tick()
  disk.exists = false // nothing left on disk
  disk.fail(new Error('no space left'))
  expect(await Promise.all([first, second])).toEqual(['no space left', 'no space left'])

  const third = launch()
  await vi.waitFor(() => expect(disk.exists).toBe(true))
  disk.finish()
  await expect(third).resolves.toEqual({ browser: true })
})
