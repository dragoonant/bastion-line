// The match screen always shows the local player as side A (own Carrier on the left). When the server seats the
// player on side B, the view, the events and the outgoing commands are mirrored here: the two sides swap and every
// field position x becomes length - x. Lanes and the sideways offset stay as they are. Nothing else in the client
// needs to know which seat it has. Pure, no engine calls.
import type { Command, GameEvent, Side, State } from '../../engine'

const other = (s: unknown): unknown => (s === 'A' ? 'B' : s === 'B' ? 'A' : s)
/** Keys whose value is a side, and keys whose value is a field position (absolute x). Launch `pos` is measured from the owner's own Carrier line, so it is not mirrored. */
const SIDE_KEYS = new Set(['side', 'winner'])
const X_KEYS = new Set(['x', 'point'])
/** Static subtrees that carry no side or position: shared by reference. */
const SKIP = new Set(['cards', 'tuning', 'def', 'effects'])

function flip(v: unknown, len: number): unknown {
  if (Array.isArray(v)) return v.map((x) => flip(x, len))
  if (v === null || typeof v !== 'object') return v
  const o = v as Record<string, unknown>
  const out: Record<string, unknown> = {}
  const swap = 'A' in o && 'B' in o
  for (const k of Object.keys(o)) {
    const x = o[k]
    const key = swap && (k === 'A' || k === 'B') ? (k === 'A' ? 'B' : 'A') : k
    if (SKIP.has(k)) out[key] = x
    else if (SIDE_KEYS.has(k)) out[key] = other(x)
    else if (X_KEYS.has(k) && typeof x === 'number') out[key] = len - x
    else out[key] = flip(x, len)
  }
  // keep A before B so serialised state reads the same way round
  if (swap) { const { A, B, ...rest } = out; return { A, B, ...rest } }
  return out
}

const fieldLength = (s: State): number => s.tuning['field.length'] ?? 100
/** The view as the other seat would lay it out. Applying it twice gives the original back. */
export const mirrorState = (s: State): State => flip(s, fieldLength(s)) as State
export const mirrorEvents = (ev: readonly GameEvent[], len: number): GameEvent[] => ev.map((e) => flip(e, len) as GameEvent)
/** A command given on the mirrored view, as the server's seat needs it (and back: the mapping is its own inverse). */
export function mirrorCommand(c: Command, len: number): Command {
  if ((c.type === 'ability' || c.type === 'tactic') && typeof c.point === 'number') return { ...c, point: len - c.point }
  return c
}
/** Match statistics folded in seat terms, as the local player (always shown as side A) reads them. */
export const mirrorStats = <T,>(stats: T): T => flip(stats, 0) as T
export const mirrorSide = (s: Side): Side => (s === 'A' ? 'B' : 'A')
