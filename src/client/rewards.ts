// The match-end seam (D6): the result of a finished match. The store's `finishMatch` turns it into XP, a card
// (a win picks 1 of 3, a loss or a draw gets one) and ladder progress, using the pure functions in `progress.ts`.
import type { Ended } from '../engine'
import type { HistoryEntry, MatchMeta } from './save'
import type { MatchStats } from './stats'

export interface MatchResult { ended: Ended; meta: MatchMeta; stats: MatchStats; seconds: number; conceded: boolean; /** engine ticks per second, for the timeline */ hz: number }
export const outcome = (r: MatchResult): 'win' | 'loss' | 'draw' => (r.ended.winner === 'draw' ? 'draw' : r.ended.winner === 'A' ? 'win' : 'loss')

export function historyEntry(r: MatchResult, now: number): HistoryEntry {
  return { at: now, result: outcome(r), reason: r.conceded ? 'conceded' : r.ended.reason, env: r.meta.env, level: r.meta.level, deck: r.meta.deckName, seconds: r.seconds, enemy: r.meta.enemyName, ...(r.meta.rung ? { rung: r.meta.rung } : {}) }
}
/** Hook for anything else that wants to hear about a finished match (analytics stay out: nothing leaves the browser). */
export function onMatchEnd(_result: MatchResult): void { /* nothing yet */ }
