// Draws async server components with React's own streaming renderer, for tests that must see the page as a browser does:
// section by section while requests are pending, and settled once they have all answered.
//
// A pending Suspense boundary is written as <!--$?--><template id="B:0"></template>FALLBACK<!--/$-->. Its content comes
// later as <div hidden id="S:0">...</div> with a script that swaps it in. This does the same swap by hand, then drops
// everything React adds, so the settled page is the same DOM whether it was awaited whole or streamed in pieces.
import { PassThrough } from 'node:stream'
import type { ReactNode } from 'react'
import { renderToPipeableStream } from 'react-dom/server'

export function streamPage(page: ReactNode): {
  /** The page as drawn so far: pending sections show their fallback. Empty until the first flush. */
  drawn: () => HTMLElement
  /** The page once everything has streamed in. Rejects if any component threw. */
  settled: () => Promise<HTMLElement>
} {
  let html = ''
  const ended = new Promise<void>((resolve, reject) => {
    const out = new PassThrough()
    out.setEncoding('utf8')
    out.on('data', (chunk: string) => { html += chunk })
    out.on('end', resolve)
    renderToPipeableStream(page, { onError: (error) => reject(error) }).pipe(out)
  })
  return {
    drawn: () => {
      const root = parse(html)
      clean(root)
      return root
    },
    settled: async () => {
      await ended
      const root = parse(html)
      const left = root.querySelector('template, [hidden][id^="S:"]')
      if (left) throw new Error(`streamPage: ${left.id} never arrived, or was never swapped in`)
      clean(root)
      return root
    },
  }
}

/** The streamed HTML with every swap React's scripts ask for done, in order. */
function parse(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  const byId = (id: string) => {
    const el = root.querySelector(`[id="${id}"]`)
    if (!el) throw new Error(`streamPage: no ${id} in the stream`)
    return el
  }
  for (const script of root.querySelectorAll('script')) {
    for (const [, kind, first, second] of (script.textContent ?? '').matchAll(/\$R([CS])\("([^"]+)","([^"]+)"/g)) {
      // $RC(boundary, content) fills a Suspense boundary; $RS(content, placeholder) fills a gap in a piece already sent.
      const [target, content] = kind === 'C' ? [byId(first), byId(second)] : [byId(second), byId(first)]
      if (kind === 'C') removeFallback(target)
      target.replaceWith(...content.childNodes)
      content.remove()
    }
  }
  return root
}

/** Removes what follows a pending boundary's template, up to that boundary's own closing comment. */
function removeFallback(template: Element) {
  let depth = 0
  for (let next = template.nextSibling; next; next = template.nextSibling) {
    if (next.nodeType === Node.COMMENT_NODE) {
      const mark = next.nodeValue ?? ''
      if (mark === '/$' && depth === 0) return
      if (mark === '/$') depth--
      else if (mark.startsWith('$')) depth++
    }
    next.remove()
  }
}

/** Drops React's markers and gives its useId values stable names. */
function clean(root: HTMLElement) {
  for (const el of root.querySelectorAll('script, template, [hidden][id^="S:"]')) el.remove()
  const comments: Node[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT)
  while (walker.nextNode()) comments.push(walker.currentNode)
  for (const comment of comments) comment.parentNode?.removeChild(comment)
  root.normalize()

  // useId values (and the Radix ids built from them) depend on the tree's shape, so number them in order of appearance.
  const ids = new Map<string, string>()
  for (const el of root.querySelectorAll('*')) {
    for (const attr of el.attributes) {
      attr.value = attr.value.replace(/_R_[0-9a-v]*(?:H[0-9a-v]+)?_/g, (id) => {
        if (!ids.has(id)) ids.set(id, `id-${ids.size + 1}`)
        return ids.get(id)!
      })
    }
  }
}
