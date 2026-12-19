// The seam for the reward milestone (D6): called once when a match ends. For now it only writes the match
// history; reward picking (a card every match, a win picks 1 of 3) plugs in here.
import type { Ended } from '../engine'
import type { HistoryEntry, MatchMeta } from './save'
import type { MatchStats } from './stats'

export interface MatchResult { ended: Ended; meta: MatchMeta; stats: MatchStats; seconds: number; conceded: boolean }
export const outcome = (r: MatchResult): 'win' | 'loss' | 'draw' => (r.ended.winner === 'draw' ? 'draw' : r.ended.winner === 'A' ? 'win' : 'loss')

export function historyEntry(r: MatchResult, now: number): HistoryEntry {
  return { at: now, result: outcome(r), reason: r.conceded ? 'conceded' : r.ended.reason, env: r.meta.env, level: r.meta.level, deck: r.meta.deckName, seconds: r.seconds }
}
/** Later milestone: return the reward offer for this result. */
export function onMatchEnd(_result: MatchResult): void { /* rewards arrive in M3 */ }
