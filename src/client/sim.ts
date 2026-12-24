// The match simulation loop: a fixed 10 Hz engine tick driven by an accumulator, decoupled from rendering.
// The player is side A; the AI drives side B through aiCommands on its own RNG state. Pure TypeScript, no DOM.
import { eventTap } from './eventTap'
import { advance, aiCommands, checkCommand, createMatch, tn, view, seedRng } from '../engine'
import type { Command, Difficulty, GameEvent, InputCommand, Setup, Side, State } from '../engine'
import type { DriverSnapshot, MatchDriver } from './driver'
import { emptyStats, foldStats, type MatchStats } from './stats'

export type TickListener = (state: State, events: GameEvent[], prev: State) => void

export class MatchSim implements MatchDriver {
  readonly side: Side = 'A'
  readonly canHold = true
  state: State
  aiRng: number[]
  stats: MatchStats
  /** debug fast-forward (?speed=N); the game itself always runs at 1 */
  speed = 1
  /** true while the client holds the field (pause menu, Strike wind-up) */
  frozen = false
  /** debug autopilot: side A is played by the normal AI */
  autopilot = false
  onTick: TickListener | null = null
  /** when set, side B is played by this instead of the AI (the guided first match's scripted opponent) */
  opponent: ((prev: State) => Command[]) | null = null
  /** when set and true, the clock waits for the player: only a tick that carries a player command runs */
  gate: (() => boolean) | null = null
  private autoRng: number[]
  protected pending: Command[] = []
  private acc = 0

  constructor(state: State, public level: Difficulty, aiRng: number[], stats: MatchStats = emptyStats()) {
    this.state = state; this.aiRng = aiRng.slice(); this.stats = stats
    this.autoRng = seedRng((aiRng[0] ?? 1) ^ 0x5bd1e995)
  }
  static start(setup: Setup, level: Difficulty, aiSeed: number): MatchSim {
    return new MatchSim(createMatch(setup), level, seedRng(aiSeed))
  }

  get hz(): number { return tn(this.state, 'tick.hz') }
  get ended(): boolean { return this.state.ended !== null }

  /** The engine's verdict on a player command right now: null when it would be accepted. */
  check(c: Command): string | null { return checkCommand(this.state, 'A', c) }
  /** Queues a player command for the next tick when the engine would accept it; otherwise returns the reason. */
  submit(c: Command): string | null {
    const why = this.check(c)
    if (why === null) this.pending.push(c)
    return why
  }

  /** Exactly one engine tick. Returns the events of that tick (none once the match is over). */
  tick(): GameEvent[] {
    if (this.state.ended) { this.pending = []; return [] }
    const prev = this.state
    const cmds: InputCommand[] = this.pending.map((c) => ({ ...c, side: 'A' as const }))
    this.pending = []
    if (this.autopilot) {
      const a = aiCommands(view(prev, 'A'), 'A', 'normal', this.autoRng)
      this.autoRng = a.rngState
      for (const c of a.commands) cmds.push({ ...c, side: 'A' })
    }
    if (this.opponent) for (const c of this.opponent(prev)) cmds.push({ ...c, side: 'B' })
    else {
      const b = aiCommands(view(prev, 'B'), 'B', this.level, this.aiRng)
      this.aiRng = b.rngState
      for (const c of b.commands) cmds.push({ ...c, side: 'B' })
    }
    const res = advance(prev, cmds)
    this.state = res.state
    foldStats(this.stats, res.events)
    this.onTick?.(res.state, res.events, prev)
    eventTap.fn?.(res.state, res.events, prev)
    return res.events
  }

  /** Feeds real time into the accumulator and runs the whole ticks it holds. Returns how many ran. */
  run(dtSeconds: number): number {
    if (this.frozen || this.state.ended || !(dtSeconds > 0)) return 0
    if (this.gate?.()) { this.acc = 0; if (!this.pending.length) return 0; this.tick(); return 1 }
    const hz = this.hz
    this.acc += Math.min(dtSeconds, 0.5) * this.speed
    let n = Math.floor(this.acc * hz + 1e-9)
    if (n <= 0) return 0
    this.acc -= n / hz
    if (this.acc < 0) this.acc = 0
    let ran = 0
    while (n-- > 0 && !this.state.ended && !this.frozen && !this.gate?.()) { this.tick(); ran++ }
    if (this.state.ended || this.frozen || this.gate?.()) this.acc = 0
    return ran
  }

  snapshot(): DriverSnapshot { return { state: this.state, aiRng: this.aiRng.slice(), stats: this.stats } }
  dispose(): void { this.onTick = null; this.frozen = true }

  /** Debug and tests: run `seconds` of match time at once, ignoring pause and speed. */
  advanceSeconds(seconds: number): number {
    let n = Math.round(seconds * this.hz), ran = 0
    while (n-- > 0 && !this.state.ended && !(this.gate?.() && !this.pending.length)) { this.tick(); ran++ }
    return ran
  }
}
