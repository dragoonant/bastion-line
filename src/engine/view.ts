// ARCH-5: all match information is open except the opponent's pending inputs. The view also drops what a client never needs
// and a side must not get: the full command log, the RNG state, the opponent's pending brace and Strike timing (VIEW-1).
import type { Side, State } from './types'

export function view(s: State, side: Side): State {
  const hold = s.hold && s.hold.side !== side && s.hold.twoPhase ? { ...s.hold, timing: s.hold.timing === null ? null : ('miss' as const) } : s.hold
  const hidden = hold && (hold.side === side ? hold.brace !== null : false) ? { ...hold, brace: null } : hold
  return { ...s, log: [], rng: [], hold: hidden, queue: s.queue.map((q) => (q.side === side ? q : { ...q, timing: q.timing === null ? null : ('miss' as const) })) }
}
