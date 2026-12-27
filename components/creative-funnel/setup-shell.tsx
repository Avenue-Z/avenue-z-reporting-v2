import Link from 'next/link'
import { cardCls } from '@/components/aeo-outbound/ui'
import { UNAVAILABLE } from '@/lib/creative-funnel/setup'
import type { SetupAccess } from '@/lib/creative-funnel/access'

export function Back({ href, children }: { href: string; children: string }) {
  return <Link href={href} className="mb-4 inline-block text-sm text-text-muted underline-offset-4 hover:text-white hover:underline">Back to {children}</Link>
}

/** For staff who can't set up clients: who to ask, or to try again when the list couldn't be read. */
export function NoSetup({ access }: { access: Extract<SetupAccess, { ok: false }> }) {
  return (
    <div className={cardCls}>
      <p className="text-sm text-white [overflow-wrap:anywhere]">
        {access.reason === 'unavailable' ? UNAVAILABLE : `Only a few people can add clients. Ask one of them${access.ask.length ? `: ${access.ask.join(', ')}` : ''}.`}
      </p>
    </div>
  )
}
