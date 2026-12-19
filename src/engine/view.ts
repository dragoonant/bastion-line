// ARCH-5: all match information is open except the opponent's pending brace input.
import type { Side, State } from './types'

export function view(s: State, side: Side): State {
  if (!s.strikes.some((k) => k.target.side !== side && k.brace !== null)) return s
  return { ...s, strikes: s.strikes.map((k) => (k.target.side !== side ? { ...k, brace: null } : k)) }
}
