'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { pullNewNumbers } from '@/app/actions/creative-funnel'
import { failureLine, failureTime, HOUR, isOpen, refreshLine, SPENDING_LIMIT, type RefreshRow } from '@/lib/creative-funnel/refresh'

const unavailable = "Can't check that right now. Try again."
const refused = "You can't do this here. Sign in again, or ask Thomas."
const restartFailed = failureLine('start_failed')
const paused = 'This client is paused, so nothing was pulled.'
const gone = "This client isn't here anymore."
// After one of these a poll has nothing to add, and its answer would wipe the message.
const final = [refused, paused, gone, SPENDING_LIMIT]

async function check(client: string, signal?: AbortSignal): Promise<RefreshRow | null | string> {
  try {
    const response = await fetch(`/api/creative-funnel/refreshes?${new URLSearchParams({ client })}`, {
      cache: 'no-store', signal,
    })
    if (response.status === 403) return refused
    if (response.status === 404) return gone
    if (!response.ok) return unavailable
    return (await response.json()).row
  } catch {
    return unavailable
  }
}

type Props = {
  client: string
  range: string
  shownLoadId: string
  initial: RefreshRow | null
  initialNow: number
  /** Why the numbers are late, as the page knew it when it opened. It goes once anything about the newest request changes. */
  missing?: string
}

export function Refresh({ client, range, shownLoadId, initial, initialNow, missing }: Props) {
  const router = useRouter()
  const [row, setRow] = useState(initial)
  const [opened] = useState({ row: initial, missing })
  const [now, setNow] = useState(initialNow)
  const [lastStart, setLastStart] = useState(0)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const watching = isOpen(row) && !busy && !final.includes(notice)

  useEffect(() => {
    if (!watching) return
    const controller = new AbortController()
    let pending = false
    async function poll() {
      if (document.hidden || pending) return
      pending = true
      const next = await check(client, controller.signal)
      pending = false
      if (controller.signal.aborted) return
      if (typeof next === 'string') {
        setNotice(next)
        return
      }
      const time = Date.now()
      if (row?.behind && !next?.behind) setLastStart(time)
      setNow(time)
      setRow(next)
      setNotice((previous) => previous === restartFailed && next?.status === 'waiting' && next.id === row?.id ? previous : '')
    }
    const timer = window.setInterval(poll, 15_000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [client, watching, row?.behind, row?.id])

  // Expire the local copy without continuing to poll a finished job.
  useEffect(() => {
    const expiry = row?.status === 'failed' ? failureTime(row) + 24 * HOUR : 0
    const next = Math.min(...[expiry, row?.limit?.until ?? 0].filter((time) => time > now))
    if (!Number.isFinite(next) || isOpen(row)) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()))
    return () => window.clearTimeout(timer)
  }, [row, now])

  // A failed initial POST returns a reason without a row. A failed restart still follows its open row.
  useEffect(() => {
    if (busy || notice !== restartFailed || isOpen(row)) return
    const timer = window.setTimeout(() => setNotice(''), 24 * HOUR)
    return () => window.clearTimeout(timer)
  }, [busy, notice, row])

  async function pull() {
    setBusy(true)
    try {
      const result = await pullNewNumbers(client)
      const time = Date.now()
      setNow(time)
      if (result.ok) {
        setRow(result.row)
        setNotice('')
        // A browser clock that runs fast shows Try again early. That press started nothing, so the button stays.
        if (!result.joined) setLastStart(time)
      } else if (result.reason === 'limit') {
        // Someone else may have pulled since the page opened. Read which limit applies.
        const latest = await check(client)
        if (typeof latest === 'string') setNotice(latest)
        else {
          setRow(latest)
          setNotice('')
        }
      } else if (result.reason === 'start_failed') {
        setNotice(restartFailed)
      } else {
        setNotice({ unavailable, paused, unknown_client: gone, refused, spending_limit: SPENDING_LIMIT }[result.reason])
      }
    } catch {
      setNotice(unavailable)
    } finally {
      setBusy(false)
    }
  }

  function show() {
    // Pin even an implicit first selection before fetching the new list. Viewer keeps its tab.
    router.replace(`?${new URLSearchParams({ client, range })}`, { scroll: false })
    router.refresh()
  }

  const line = refreshLine(row, shownLoadId, now, lastStart)
  const button = notice && notice !== restartFailed ? undefined : line.button
  return (
    <div className="mt-1 flex h-32 flex-wrap content-center-safe items-center gap-x-2 gap-y-1 overflow-y-auto p-1 text-white @min-[25rem]:h-28 @min-[36rem]:h-20 @min-[54rem]:h-28 @min-[80rem]:h-20">
      <span role="status" aria-atomic="true" className="min-w-0 empty:sr-only">{notice || (row === opened.row && opened.missing) || line.text}</span>
      {button && (
        <button
          type="button"
          className="rounded-md border border-white/30 bg-white/10 px-3 py-2 font-medium hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
          disabled={busy}
          onClick={button === 'Show them' ? show : pull}
        >
          {button}
        </button>
      )}
    </div>
  )
}
