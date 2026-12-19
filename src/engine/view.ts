// ARCH-5: all match information is open except the opponent's pending brace input.
import type { Side, State } from './types'

export function view(s: State, side: Side): State {
  if (!s.hold || s.hold.brace === null || s.hold.side !== side) return s
  return { ...s, hold: { ...s.hold, brace: null } }
}
