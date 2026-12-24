// A second listener on whatever runs the match (local sim or network driver), beside the match screen's own onTick.
// Used by layers that only listen, such as the bridge announcer. Null when nobody listens (tests, tools, the server).
import type { GameEvent, State } from '../engine'

export const eventTap: { fn: ((state: State, events: readonly GameEvent[], prev: State) => void) | null } = { fn: null }
