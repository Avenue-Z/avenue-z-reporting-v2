import { Suspense, useId, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { streamPage } from './stream'

// The Content Impact golden compares the settled page, so the helper must give the same DOM for the same content however
// it arrived: drawn whole, or streamed through nested boundaries.

function Field({ label }: { label: string }) {
  const id = useId()
  return <p><label htmlFor={id}>{label}</label><input id={id} aria-describedby={`radix-${id}`} /></p>
}

async function After({ wait, children }: { wait: Promise<unknown>; children: ReactNode }) {
  await wait
  return <>{children}</>
}

function gate() {
  let open = () => {}
  const wait = new Promise<void>((resolve) => { open = resolve })
  return { wait, open }
}

const now = Promise.resolve()
function page(outer: Promise<unknown>, inner: Promise<unknown>, split: boolean) {
  const rows = <table><tbody><tr><td>{4} pages</td></tr></tbody></table>
  const last = <After wait={inner}><Field label="inner" />{rows}</After>
  const middle = (
    <After wait={outer}>
      <Field label="outer" />
      {split ? <Suspense fallback={<i>inner <Suspense fallback="x">loading</Suspense></i>}>{last}</Suspense> : last}
    </After>
  )
  return (
    <main>
      <Field label="top" />
      {split ? <Suspense fallback={<b>outer loading</b>}>{middle}</Suspense> : middle}
      <footer>end</footer>
    </main>
  )
}

describe('streamPage', () => {
  it('settles to the same DOM drawn whole or behind two nested boundaries', async () => {
    const whole = await streamPage(page(now, now, false)).settled()
    expect(whole.innerHTML).toBe(
      '<main><p><label for="id-1">top</label><input id="id-1" aria-describedby="radix-id-1"></p>' +
      '<p><label for="id-2">outer</label><input id="id-2" aria-describedby="radix-id-2"></p>' +
      '<p><label for="id-3">inner</label><input id="id-3" aria-describedby="radix-id-3"></p>' +
      '<table><tbody><tr><td>4 pages</td></tr></tbody></table><footer>end</footer></main>',
    )

    // Outer first, then inner; and inner first, so it is already there when the outer one arrives.
    for (const order of [['outer', 'inner'], ['inner', 'outer']] as const) {
      const gates = { outer: gate(), inner: gate() }
      const stream = streamPage(page(gates.outer.wait, gates.inner.wait, true))
      await vi.waitFor(() => expect(stream.drawn().textContent).toBe('topouter loadingend'))
      gates[order[0]].open()
      if (order[0] === 'outer') await vi.waitFor(() => expect(stream.drawn().textContent).toBe('topouterinner loadingend'))
      gates[order[1]].open()
      expect((await stream.settled()).innerHTML).toBe(whole.innerHTML)
    }
  })

  it('puts pieces of one boundary back in page order, and never shows them early', async () => {
    const [first, second] = [gate(), gate()]
    const stream = streamPage(
      <main>
        <Suspense fallback="loading"><After wait={first.wait}><p>one</p></After><After wait={second.wait}><p>two</p></After></Suspense>
      </main>,
    )
    await vi.waitFor(() => expect(stream.drawn().innerHTML).toBe('<main>loading</main>'))
    second.open()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(stream.drawn().innerHTML).toBe('<main>loading</main>')
    first.open()
    expect((await stream.settled()).innerHTML).toBe('<main><p>one</p><p>two</p></main>')
  })

  it('rejects when a component throws, rather than settling on its fallback', async () => {
    const stream = streamPage(<Suspense fallback="loading"><After wait={Promise.reject(new Error('broken'))}>x</After></Suspense>)
    await expect(stream.settled()).rejects.toThrow('broken')
  })
})
