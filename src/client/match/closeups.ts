// The ration for automatic close-ups (the scene's kill-cam and the shot of a falling Bastion). The scene asks before
// each one; this is the whole rule, kept apart from the controller so it can be tested on its own.

/** the least wait between two kill-cams, from the moment the last shot, cut-in or Strike film gave the camera back */
export const CLOSEUP_GAP_MS = 20000

export interface CloseUpAsk {
  kind: 'kill' | 'bastion'
  /** the player's setting (Settings: Automatic close-ups) */
  enabled: boolean
  /** a network match: the clock runs on the server and cannot wait for a shot */
  remote: boolean
  /** the match is over */
  finished: boolean
  /** a timing ring is open or waiting, a Strike holds, or another shot, cut-in or film has the camera */
  busy: boolean
  /** the player is placing a card or pointing an order */
  aiming: boolean
  /** ms since the camera last came back from a shot */
  sinceLastMs: number
}

/**
 * - never with the setting off, after the end, or while a ring, a Strike or another shot has the screen;
 * - a Bastion's fall is rare and does not stop the clock: it needs nothing more;
 * - a kill-cam hides the field while it plays, so there is none in a network match (the field stays live there),
 *   none while the player aims, and after any shot the next one waits `CLOSEUP_GAP_MS`.
 */
export function closeUpAllowed(a: CloseUpAsk): boolean {
  if (!a.enabled || a.finished || a.busy) return false
  if (a.kind === 'bastion') return true
  if (a.remote || a.aiming) return false
  return a.sinceLastMs >= CLOSEUP_GAP_MS
}
