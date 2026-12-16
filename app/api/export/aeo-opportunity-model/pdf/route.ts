// POST /api/export/aeo-opportunity-model/pdf: a saved opportunity as a branded PDF (spec
// docs/superpowers/specs/2026-12-16-aeo-opportunity-pdf-design.md, 3 and 4). It checks the person, finds the version, refuses one
// whose matches are unchecked or that nobody reviewed, then has the server's browser open the export page with the requester's own
// session and print it. It writes nothing and sends nothing.
// The session cookie rule, the base URL rule, the 4 MB limit and the 60 s ceiling repeat the client report export's
// (app/api/export/pdf/route.ts), which is on every client's live path and is not edited. Change them together.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { opportunityAccess } from '@/lib/aeo-opportunity-model/access'
import { opportunityExportPath, opportunityPdfName, pdfBlock } from '@/lib/aeo-opportunity-model/pdf'
import { versionIdSchema } from '@/lib/aeo-opportunity-model/presentation'
import { getSavedVersion } from '@/lib/aeo-opportunity-model/store'
import { errorLabel } from '@/lib/aeo-outbound/log'
import { contentDisposition } from '@/lib/export/filename'
import { ExportNotReadyError, ExportRenderError, renderPdf } from '@/lib/export/render-pdf'

export const runtime = 'nodejs'
export const maxDuration = 60

/** Vercel rejects a function response over 4.5 MB itself, after the route has run (and logged). Refuse well below it. */
const MAX_PDF_BYTES = 4_000_000

/** Auth.js's session cookie, plain or __Secure-, whole or chunked (.0, .1, …). Nothing else is forwarded. */
const SESSION_COOKIE = /^(__Secure-)?authjs\.session-token(\.\d+)?$/

const bodySchema = z.object({ versionId: versionIdSchema })

/** This deployment, so the page printed is the one this code ships with. In production it never comes from the request's own
 *  Host header. null: not configured. */
function baseUrl(req: NextRequest): string | null {
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  if (process.env.APP_URL) return process.env.APP_URL
  return process.env.NODE_ENV === 'production' ? null : req.nextUrl.origin
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now()
  let version = '-'
  // One line per request: the version, the outcome and the step. Never the brand, the URL or the cookie.
  const log = (outcome: string, detail = '') =>
    console.info(`[aeo-opportunity-model] pdf version=${version} outcome=${outcome}${detail && ` ${detail}`} ms=${Date.now() - startedAt}`)
  const refuse = (status: number, error: string, detail?: string) => {
    log(error, detail)
    return NextResponse.json({ error }, { status })
  }

  const session = await auth()
  const access = await opportunityAccess(session?.user)
  if (!access.ok) return refuse(403, 'forbidden')

  const body = bodySchema.safeParse(await req.json().catch(() => null))
  if (!body.success) return refuse(400, 'bad-request')
  version = body.data.versionId

  let saved: Awaited<ReturnType<typeof getSavedVersion>>
  try {
    saved = await getSavedVersion(version)
  } catch (error) {
    return refuse(500, 'render-failed', `step=read reason=${errorLabel(error)}`)
  }
  if (!saved) return refuse(404, 'not-found')
  const blocked = pdfBlock(saved)
  if (blocked) return refuse(409, blocked)

  const base = baseUrl(req)
  if (!base) return refuse(500, 'render-failed', 'step=config')
  const cookies = req.cookies.getAll().filter((c) => SESSION_COOKIE.test(c.name)).map(({ name, value }) => ({ name, value }))

  try {
    const pdf = await renderPdf({ url: new URL(opportunityExportPath(version), base).toString(), cookies, startedAt })
    if (pdf.byteLength > MAX_PDF_BYTES) return refuse(413, 'too-large')
    const { presentation, savedAt } = saved
    const name = opportunityPdfName(presentation.prospect.brand, savedAt, presentation.version === 1)
    const file = new NextResponse(Buffer.from(pdf), {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': contentDisposition(name),
        'cache-control': 'no-store',
      },
    })
    log('ok')
    return file
  } catch (error) {
    if (error instanceof ExportNotReadyError) return refuse(504, 'still-loading', `step=${error.step}`)
    return refuse(500, 'render-failed', `step=${error instanceof ExportRenderError ? error.step : 'unknown'}`)
  }
}
