// lib/organic-social/aeo-tab/action-key.ts
// Server only (node:crypto): the key a gap's recommended action is saved under. The link itself is never in the key.
import { createHash } from 'node:crypto'
import { AEO_GAP_ACTION_PREFIX, type AeoGapActionViewKey } from './actions'

/** Changing this orphans every saved action; actions.test.ts pins it. */
export function aeoGapActionViewKey(url: string): AeoGapActionViewKey {
  return `${AEO_GAP_ACTION_PREFIX}${createHash('sha256').update(url, 'utf8').digest('hex').slice(0, 32)}`
}
