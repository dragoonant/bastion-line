// The seam between the match screen and whatever runs the match. The match screen, HUD and controller talk only
// to a MatchDriver: player inputs go in as engine commands (launch, ability, Tactic, relocate, the Strike with
// its timing, the brace with its timing), and engine state plus the events of each tick come out through onTick.
// The local match against the AI (MatchSim in sim.ts) is one implementation; a network driver can be another
// without touching the match screen: it would forward submit() to a server and call onTick with each
// authoritative tick it receives.
import type { Command, Difficulty, GameEvent, Setup, Side, State, Timing } from '../engine'
import { MatchSim } from './sim'
import type { MatchStats } from './stats'

export type TickListener = (state: State, events: GameEvent[], prev: State) => void

/** What a local driver needs to be rebuilt after a reload. */
export interface DriverSnapshot { state: State; aiRng: number[]; stats: MatchStats }

/** One timing ring opened by whoever runs the clock (a server): the press is judged there, not here. */
export interface DriverPrompt { id: number; kind: 'strike' | 'brace'; slot: number; name: string; /** the second Sortie when the Strike is a Joint Strike */ partner?: number; durationMs: number }
/** How a network match ended, in the local player's terms. */
export interface DriverEnd { outcome: 'win' | 'loss' | 'draw'; reason: string }
/** What a driver adds when the clock runs somewhere else (network play). The match screen uses these when present:
 *  the Strike and the brace go through the remote timing rings, there is no pause, and the match ends when the
 *  remote side says so. */
export interface RemoteHooks {
  /** ask to Strike with the Sortie in `slot`; a `strike` prompt follows. Returns the reason when it cannot. */
  /** with `partner` it is a Joint Strike (JOINT-1): `slot` leads */
  strike(slot: number, partner?: number): string | null
  /** press the open ring now */
  press(kind?: 'strike' | 'brace'): boolean
  concede(): void
  onPrompt: ((p: DriverPrompt) => void) | null
  onPromptResult: ((r: { id: number; kind: 'strike' | 'brace'; timing: Timing; late: boolean }) => void) | null
  onReject: ((reason: string) => void) | null
  /** the opponent dropped (`connected` false, with the ms they have left to return) or came back */
  onOpponent: ((connected: boolean, graceMs: number) => void) | null
  onEnd: ((end: DriverEnd) => void) | null
  /** D31: present when this client plays Strike films. The remote clock is held for both players from `onFilm` until
   *  every screen has called `done()` (`done(true)`: the player skipped after the hit), or the remote side ends the
   *  film first (`onFilmEnd`: the other player skipped, or the cap passed). */
  films?: { onFilm: (() => void) | null; onFilmEnd: (() => void) | null; done(skip?: boolean): void }
}

export interface MatchDriver {
  /** the side this client plays */
  readonly side: Side
  /** latest known engine state (authoritative for a local driver, last received for a network one) */
  readonly state: State
  /** running match statistics folded from the event log */
  readonly stats: MatchStats
  readonly hz: number
  readonly ended: boolean
  /** called once per engine tick with the new state, that tick's events and the state before it */
  onTick: TickListener | null
  /** the engine's verdict on a command right now (null = would be accepted); never changes anything */
  check(c: Command): string | null
  /** send a player command: returns the rejection reason, or null when it was queued for the next tick.
   *  The Strike hold and the brace are ordinary commands: { type: 'strike', slot, timing } and { type: 'brace', timing }. */
  submit(c: Command): string | null
  /** feed real elapsed seconds (render loop); returns the ticks that ran */
  run(dtSeconds: number): number
  /** true when this driver may stop the clock (pause menu, the local Strike wind-up); a network driver says false and ignores `frozen` */
  readonly canHold: boolean
  frozen: boolean
  /** debug only; drivers that cannot honour these keep 1 / false / 0 */
  speed: number
  autopilot: boolean
  advanceSeconds(seconds: number): number
  /** state to resume from after a reload, or null when the driver cannot resume (a network match rejoins instead) */
  snapshot(): DriverSnapshot | null
  dispose(): void
  /** present only when the clock runs elsewhere (network play) */
  readonly remote?: RemoteHooks
}

/** The local match against the AI: the player is side A, the AI plays side B on its own RNG state. */
export const localDriver = (setup: Setup, level: Difficulty, aiSeed: number): MatchDriver => MatchSim.start(setup, level, aiSeed)
export const resumeLocalDriver = (snap: DriverSnapshot, level: Difficulty): MatchDriver => new MatchSim(snap.state, level, snap.aiRng, snap.stats)
