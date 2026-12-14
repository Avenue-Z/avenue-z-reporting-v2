// Client-safe (type import only). The AEO Outbound Snapshot tool as TEAMS lists it, defined once: the tool picker,
// the sidebar, every link back to the hub and the label on those links all read it, so a rename or a move is one edit.
// /tools/new-business itself is the New Business tool picker (app/tools/[teamSlug]/page.tsx); a snapshot is
// /tools/new-business/<uuid>.
import type { ToolDef } from '@/lib/constants'

export const OUTBOUND_TOOL = {
  slug: 'aeo-outbound-snapshot',
  name: 'AEO Outbound Snapshot',
  url: '/tools/new-business/aeo-outbound-snapshot',
  description: 'One-page AI visibility snapshots for prospects.',
} as const satisfies ToolDef

export const OUTBOUND_HUB_PATH = OUTBOUND_TOOL.url
