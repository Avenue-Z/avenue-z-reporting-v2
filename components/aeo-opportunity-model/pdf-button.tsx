'use client'
// Download PDF on a saved version (spec docs/superpowers/specs/2026-12-16-aeo-opportunity-pdf-design.md). It asks the server for
// the file and downloads it. Nothing is sent to anyone. The request, the time limit and the download follow the client report's
// button (components/export-pdf-button.tsx), which is on every client's page and is not edited.
import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PDF_ROUTE } from '@/lib/aeo-opportunity-model/pdf'
import { DOWNLOAD_PDF, PDF_ERRORS, PDF_FAILED, PREPARING_PDF } from './messages'

/** Just past the route's own 60 s ceiling: a slow render still wins, a connection that died silently gives up. */
const REQUEST_TIMEOUT_MS = 70_000

/** The name the server gave the file: the exact UTF-8 one, else the ASCII one. */
function filenameFrom(disposition: string | null): string {
  const exact = disposition?.match(/filename\*=UTF-8''([^;]+)/i)
  // A malformed escape must not turn a finished PDF into a reported failure: fall back to the ASCII name.
  if (exact) { try { return decodeURIComponent(exact[1]) } catch { /* the ASCII name below */ } }
  return disposition?.match(/filename="([^"]+)"/i)?.[1] ?? 'AEO Opportunity.pdf'
}

function save(pdf: ArrayBuffer, filename: string) {
  const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  // Attached for the click: some browsers do not download from a detached link.
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Revoked later, not at once: some browsers start the download after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export function PdfButton({ versionId }: { versionId: string }) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  async function download() {
    setWorking(true)
    setError('')
    const abort = new AbortController()
    const giveUp = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS)
    try {
      const res = await fetch(PDF_ROUTE, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ versionId }), signal: abort.signal,
      })
      if (res.ok) save(await res.arrayBuffer(), filenameFrom(res.headers.get('content-disposition')))
      else {
        const body = await res.json().catch(() => null) as { error?: string } | null
        setError(PDF_ERRORS[body?.error ?? ''] ?? PDF_FAILED)
      }
    } catch {
      setError(PDF_FAILED)
    } finally {
      clearTimeout(giveUp)
      setWorking(false)
    }
  }

  return (
    <div data-pdf-button="" className="flex flex-wrap items-center gap-3">
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <Button variant="outline" onClick={download} disabled={working}>
        <Download aria-hidden="true" className="size-4" />
        {working ? PREPARING_PDF : DOWNLOAD_PDF}
      </Button>
    </div>
  )
}
