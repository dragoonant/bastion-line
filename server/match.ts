// One authoritative match. The server owns the engine state, advances it at the engine's tick rate, applies each
// player's commands for that player's side only, and sends each player `view(state, side)` as deltas plus that
// side's events. Clients never send state and never receive the command log, the RNG or the opponent's brace.
//
// Strike timing over the network (the engine takes `strike { slot, timing }` in one command, STRIKE-3/5):
//   1. `strikeIntent { slot }` is checked with `checkCommand`. If legal, the attacker gets a timing prompt and the
//      server STOPS CALLING `advance` (a freeze). `state.tick` counts advance calls, so a freeze is invisible to the
//      log and to `replay()`.
//   2. The attacker's `promptAnswer` is judged on the server clock (arrival time minus the measured round trip);
//      a late or missing answer is a miss. The server then feeds `strike { slot, timing }` to the engine: the hold begins.
//   3. The `hold` event opens a brace prompt for the defender whose ring runs exactly as long as the engine's own
//      hold (2 s); its answer is judged the same way and fed in as `brace { timing }`. The hold's last tick waits
//      for an open brace ring (at most the ring's grace), so a press near the end still lands. Late or missing: unbraced.
import { advance, aiCommands, checkCommand, createMatch, hashState, other, query, seedRng, tn, view } from '../src/engine'
import type { Command, Difficulty, GameEvent, InputCommand, LoggedCommand, Setup, Side, State, Timing } from '../src/engine'
import { diff } from '../src/net/delta'
import { judgeTiming } from '../src/net/protocol'
import type { ClientMsg, MatchMode, MatchResult, NetView, Prompt, PublicPlayer, ServerMsg } from '../src/net/protocol'
import type { Config } from './config'

/** What a match needs from a connection. */
export interface Link { send(m: ServerMsg): void; rttMs: number }
export interface SeatInit { accountId: string | null; pub: PublicPlayer; link: Link | null; ai: { difficulty: Difficulty; seed: number } | null }
interface OpenPrompt { id: number; kind: 'strike' | 'brace'; slot: number; sentAt: number; durationMs: number }
interface Seat {
  accountId: string | null
  pub: PublicPlayer
  link: Link | null
  ai: { difficulty: Difficulty; rng: number[] } | null
  last: NetView | null
  droppedAt: number | null
  pending: Command[]
  strike: OpenPrompt | null
  brace: OpenPrompt | null
}
/** What is stored of a finished match: enough to re-run it with `replay(setup, log, finalTick)` to `hash`. */
export interface MatchRecord {
  id: string
  mode: MatchMode
  startedAt: number
  endedAt: number
  players: { A: { accountId: string | null; name: string; ai: boolean }; B: { accountId: string | null; name: string; ai: boolean } }
  seed: number
  env: Setup['env']
  decks: Setup['decks']
  tuning: NonNullable<Setup['tuning']>
  /** the card files the match was played with, stored once under `cards/<hash>.json` */
  cardsHash: string
  engine: string
  log: LoggedCommand[]
  finalTick: number
  hash: string
  result: MatchResult
}

const EMPTY_LOG: LoggedCommand[] = []
const ZERO_RNG: number[] = [0, 0, 0, 0]
/** `view(state, side)` without the command log (it would show a pending brace) and without the RNG state. */
export function netView(s: State, side: Side): NetView {
  return { ...view(s, side), log: EMPTY_LOG, rng: ZERO_RNG }
}
/** This side's events: everything public, minus the other side's rejected commands and the other side's brace
 * (hidden until the Strike lands, ARCH-5; the `strike` event then carries it). */
export function eventsFor(events: GameEvent[], side: Side): GameEvent[] {
  return events.filter((e) => !((e.type === 'rejected' || e.type === 'brace') && e.side !== side))
}

export class Match {
  state: State
  readonly seats: { A: Seat; B: Seat }
  readonly startedAt: number
  readonly tickMs: number
  result: MatchResult | null = null
  /** ms spent in the last step (for the soak report) */
  lastStepMs = 0
  maxStepMs = 0
  steps = 0
  totalStepMs = 0
  private nextTickAt: number
  private nextPrompt = 1
  private frozen = false

  constructor(
    readonly id: string, readonly mode: MatchMode, readonly setup: Setup, seats: { A: SeatInit; B: SeatInit },
    private cfg: Config, private now: () => number, private onEnd: (m: Match) => void,
  ) {
    this.state = createMatch(setup)
    const seat = (s: SeatInit): Seat => ({ accountId: s.accountId, pub: s.pub, link: s.link, ai: s.ai ? { difficulty: s.ai.difficulty, rng: seedRng(s.ai.seed) } : null, last: null, droppedAt: null, pending: [], strike: null, brace: null })
    this.seats = { A: seat(seats.A), B: seat(seats.B) }
    this.startedAt = now()
    this.tickMs = cfg.tickMs ?? 1000 / tn(this.state, 'tick.hz')
    this.nextTickAt = this.startedAt + this.tickMs
    for (const side of ['A', 'B'] as Side[]) this.sendStart(side, false)
  }

  get hz(): number { return tn(this.state, 'tick.hz') }
  get seconds(): number { return this.state.clock / this.hz }
  sideOf(accountId: string): Side | null { return this.seats.A.accountId === accountId ? 'A' : this.seats.B.accountId === accountId ? 'B' : null }

  private send(side: Side, m: ServerMsg): void { this.seats[side].link?.send(m) }
  private sendStart(side: Side, resumed: boolean): void {
    const seat = this.seats[side]
    if (!seat.link) return
    const nv = netView(this.state, side)
    seat.last = nv
    this.send(side, { t: 'matchStart', matchId: this.id, mode: this.mode, side, env: this.setup.env, hz: this.hz, tick: this.state.tick, state: nv, you: seat.pub, opponent: this.seats[other(side)].pub, resumed, frozen: this.frozen, prompt: null })
  }

  // ---- connection changes ----
  attach(side: Side, link: Link): void {
    const seat = this.seats[side]
    seat.link = link
    seat.droppedAt = null
    this.sendStart(side, true)
    this.send(other(side), { t: 'opp', connected: true, graceMs: 0 })
    if (this.seats[other(side)].droppedAt !== null) this.send(side, { t: 'opp', connected: false, graceMs: Math.max(0, this.cfg.reconnectMs - (this.now() - this.seats[other(side)].droppedAt!)) })
  }
  detach(side: Side): void {
    const seat = this.seats[side]
    if (!seat.link || this.result) { seat.link = null; return }
    seat.link = null
    seat.last = null
    seat.droppedAt = this.now()
    this.send(other(side), { t: 'opp', connected: false, graceMs: this.cfg.reconnectMs })
  }

  // ---- player input ----
  handle(side: Side, m: ClientMsg): void {
    if (this.result) return
    const seat = this.seats[side]
    switch (m.t) {
      case 'cmd': {
        // the side is the seat's; nothing in the message can name another
        const why = this.frozen ? 'match held' : seat.pending.length >= 16 ? 'too many commands' : checkCommand(this.state, side, m.c)
        if (why !== null) this.send(side, { t: 'reject', seq: m.seq, reason: why })
        else seat.pending.push(m.c)
        return
      }
      case 'strikeIntent': {
        const pendingStrike = seat.strike !== null || seat.pending.some((c) => c.type === 'strike' && c.slot === m.slot)
        const why = pendingStrike ? 'strike already pending' : checkCommand(this.state, side, { type: 'strike', slot: m.slot, timing: 'good' })
        if (why !== null) { this.send(side, { t: 'reject', seq: m.seq, reason: why }); return }
        const p: OpenPrompt = { id: this.nextPrompt++, kind: 'strike', slot: m.slot, sentAt: this.now(), durationMs: this.cfg.strikeMs }
        seat.strike = p
        this.setFrozen(true, side, m.slot)
        this.send(side, { t: 'prompt', prompt: this.promptMsg(side, p) })
        return
      }
      case 'promptAnswer': {
        const p = seat.strike?.id === m.id ? seat.strike : seat.brace?.id === m.id ? seat.brace : null
        if (!p) return
        // judged on the server clock: the press happened one round trip before its message arrived
        const elapsed = Math.max(0, this.now() - p.sentAt - Math.min(Math.max(0, seat.link?.rttMs ?? 0), this.cfg.maxLatencyCompMs))
        this.resolvePrompt(side, p, judgeTiming(elapsed, p.durationMs, this.cfg.ring), elapsed > p.durationMs)
        return
      }
      case 'concede': this.finish({ winner: other(side), reason: 'concede' }); return
      case 'resync': { const nv = netView(this.state, side); seat.last = nv; this.send(side, { t: 'snap', tick: this.state.tick, state: nv }); return }
      default: return
    }
  }

  private promptMsg(side: Side, p: OpenPrompt): Prompt {
    const owner = p.kind === 'strike' ? side : other(side)
    const name = this.state.sides[owner].sorties[p.slot]?.def.strike.name ?? 'Strike'
    return { id: p.id, kind: p.kind, slot: p.slot, name, durationMs: p.durationMs, ring: this.cfg.ring }
  }
  private resolvePrompt(side: Side, p: OpenPrompt, timing: Timing, late: boolean): void {
    const seat = this.seats[side]
    if (p.kind === 'strike') {
      seat.strike = null
      seat.pending.push({ type: 'strike', slot: p.slot, timing })
      if (!this.seats.A.strike && !this.seats.B.strike) this.setFrozen(false, side, p.slot)
    } else {
      seat.brace = null
      // a late brace is no brace: the engine would refuse it once the hold is over anyway
      if (!late) seat.pending.push({ type: 'brace', timing })
    }
    this.send(side, { t: 'promptResult', id: p.id, kind: p.kind, timing: late ? 'miss' : timing, late })
  }
  private setFrozen(on: boolean, side: Side, slot: number): void {
    if (this.frozen === on) return
    this.frozen = on
    // after a freeze the next tick runs at once, so the Strike command lands without a further wait
    if (!on) this.nextTickAt = this.now()
    for (const s of ['A', 'B'] as Side[]) this.send(s, { t: 'freeze', on, side, slot, ms: on ? this.cfg.strikeMs : 0 })
  }

  // ---- the clock ----
  /** Called often by the server loop; runs the tick that is due, expires prompts and reconnect windows. */
  pump(now: number): void {
    if (this.result) return
    for (const side of ['A', 'B'] as Side[]) {
      const seat = this.seats[side]
      const comp = Math.min(Math.max(0, seat.link?.rttMs ?? 0), this.cfg.maxLatencyCompMs)
      for (const p of [seat.strike, seat.brace]) if (p && now > p.sentAt + p.durationMs + this.cfg.promptGraceMs + comp) this.resolvePrompt(side, p, 'miss', true)
    }
    const goneA = this.gone('A', now), goneB = this.gone('B', now)
    if (goneA && goneB) { this.finish({ winner: 'draw', reason: 'abandoned' }); return }
    if (goneA || goneB) { this.finish({ winner: goneA ? 'B' : 'A', reason: 'forfeit' }); return }
    // real time runs one tick per call and never bursts to catch up (a stall is paid once); `maxCatchUp` above 1 is for
    // tests and the soak, which run faster than the timer's resolution
    for (let n = 0; n < this.cfg.maxCatchUp && !this.frozen && !this.result && now >= this.nextTickAt; n++) {
      // the last tick of a hold waits for an open brace ring (it ends by its own deadline at the latest), so the ring
      // can run the whole hold and a press near its end still counts
      if (this.braceWaits()) { this.nextTickAt = now; break }
      this.step()
      this.nextTickAt += this.tickMs
    }
    if (this.nextTickAt < now - this.tickMs * 2) this.nextTickAt = now + this.tickMs
  }
  private braceWaits(): boolean {
    const h = this.state.hold
    return !!h && h.ticksLeft <= 1 + this.cfg.braceMarginTicks && (this.seats.A.brace !== null || this.seats.B.brace !== null)
  }
  private gone(side: Side, now: number): boolean {
    const seat = this.seats[side]
    return !seat.ai && seat.droppedAt !== null && now - seat.droppedAt >= this.cfg.reconnectMs
  }

  private step(): void {
    const t0 = performance.now()
    const prev = this.state
    const cmds: InputCommand[] = []
    for (const side of ['A', 'B'] as Side[]) {
      const seat = this.seats[side]
      for (const c of seat.pending) cmds.push({ ...c, side })
      seat.pending = []
      if (seat.ai) {
        const r = aiCommands(view(prev, side), side, seat.ai.difficulty, seat.ai.rng)
        seat.ai.rng = r.rngState
        for (const c of r.commands) cmds.push({ ...c, side })
      }
    }
    const res = advance(prev, cmds)
    this.state = res.state
    for (const e of res.events) {
      if (e.type !== 'hold' || (e.side !== 'A' && e.side !== 'B')) continue
      const def = other(e.side)
      const seat = this.seats[def]
      if (seat.ai) continue
      const ticks = typeof e.ticks === 'number' ? e.ticks : 0
      const p: OpenPrompt = { id: this.nextPrompt++, kind: 'brace', slot: typeof e.slot === 'number' ? e.slot : 0, sentAt: this.now(), durationMs: Math.max(1, ticks * this.tickMs) }
      seat.brace = p
      this.send(def, { t: 'prompt', prompt: this.promptMsg(def, p) })
    }
    const withHash = this.state.tick % this.cfg.hashEveryTicks === 0 || this.state.ended !== null
    for (const side of ['A', 'B'] as Side[]) {
      const seat = this.seats[side]
      if (!seat.link) continue
      const nv = netView(this.state, side)
      const d = seat.last ? diff(seat.last, nv) : { r: nv }
      seat.last = nv
      this.send(side, { t: 'tick', tick: this.state.tick, d, ev: eventsFor(res.events, side), ...(withHash ? { h: hashState(nv) } : {}) })
    }
    const ms = performance.now() - t0
    this.lastStepMs = ms; this.totalStepMs += ms; this.steps++
    if (ms > this.maxStepMs) this.maxStepMs = ms
    if (this.state.ended) this.finish({ winner: this.state.ended.winner, reason: this.state.ended.reason })
  }

  private finish(r: Pick<MatchResult, 'winner' | 'reason'>): void {
    if (this.result) return
    const s = this.state
    const gauges = s.ended?.gauges ?? { A: query.gauge(s, 'A'), B: query.gauge(s, 'B') }
    this.result = { winner: r.winner, reason: r.reason, gauges, ticks: s.tick, seconds: Math.round(this.seconds * 10) / 10 }
    this.onEnd(this)
  }

  /** The stored form (without the card files, which the caller stores by hash). */
  record(cardsHash: string, engine: string): MatchRecord {
    const who = (side: Side): MatchRecord['players']['A'] => ({ accountId: this.seats[side].accountId, name: this.seats[side].pub.name, ai: this.seats[side].ai !== null })
    return {
      id: this.id, mode: this.mode, startedAt: this.startedAt, endedAt: this.now(), players: { A: who('A'), B: who('B') },
      seed: this.setup.seed, env: this.setup.env, decks: this.setup.decks, tuning: this.setup.tuning ?? {}, cardsHash, engine,
      log: this.state.log, finalTick: this.state.tick, hash: hashState(this.state), result: this.result!,
    }
  }
}
