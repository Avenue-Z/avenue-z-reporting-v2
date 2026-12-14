import { MODEL_ACCESS_MESSAGE } from './messages'

/** Shown by every page of the tool when opportunityAccess refuses: a staff role without an @avenuez.com email. */
export function ModelNoAccess() {
  return (
    <div className="rounded-lg border border-white/[0.06] bg-bg-surface p-5">
      <p className="text-sm text-white">{MODEL_ACCESS_MESSAGE}</p>
    </div>
  )
}
