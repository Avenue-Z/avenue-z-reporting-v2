import { REPORT_CSP } from '@/lib/aeo-outbound/sandbox'

/** A report or a preview page, or the line shown in its place. Always with the headers that keep it locked in its frame. */
export function reply(status: number, body: string) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': status === 200 ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': REPORT_CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
}
