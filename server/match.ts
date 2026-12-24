// One authoritative match. The server owns the engine state, advances it at the engine's tick rate, applies each
// player's commands for that player's side only, and sends each player `view(state, side)` as deltas plus that
// side's events. Clients never send state and never receive the command log, the RNG or the opponent's pending inputs.
//
// Strike timing over the network uses the engine's two-phase Strike (STRIKE-10); the server never stops the clock
// for the attacker:
//   1. `strikeIntent { slot }` is checked with `checkCommand` and fed to the engine as `strike { slot }` (no timing).
//      The engine opens its hold (the match clock stands still inside the engine for `strike.windup`).
//   2. On the `hold` event the server sends a timing prompt to the attacker and a brace prompt to the defender.
//      Each `promptAnswer` carries no timing: the press is judged on the server clock (arrival time minus the
//      prompt's send time minus the measured round trip, capped) and fed in as `strikeTiming` / `brace`.
//   3. The engine resolves the Strike when both inputs are in, or when its window runs out; a missing timing is a
//      miss and a missing brace is unbraced. The hold's last tick waits for a ring that is still open (at most the
//      ring's grace), so a press near the end of the window still lands.
import { advance, aiCommands, checkCommand, createMatch, hashState, other, query, seedRng, tn, view } from '../src/engine'
import type { Command, Difficulty, GameEvent, InputCommand, LoggedCommand, Setup, Side, State, Timing } from '../src/engine'
import { emptyStats, foldStats, type MatchStats } from '../src/client/stats'
import { diff } from '../src/net/delta'
import { judgeTiming } from '../src/net/protocol'
import type { ClientMsg, FilmInfo, MatchMode, MatchResult, NetView, Prompt, PublicPlayer, ServerMsg } from '../src/net/protocol'
import type { Config } from './config'

/** What a match needs from a connection. */
/** `films`: this client plays Strike films and reports when it is done (`hello { films: true }`). */
export interface Link { send(m: ServerMsg): void; rttMs: number; films?: boolean }
interface Film { id: number; side: Side; slot: number; partner?: number; startedAt: number; done: { A: boolean; B: boolean }; skipBy: Side | null; deferred: GameEvent[] }
export interface SeatInit { accountId: string | null; pub: PublicPlayer; link: Link | null; ai: { difficulty: Difficulty; seed: number } | null }
interface OpenPrompt { id: number; kind: 'strike' | 'brace'; slot: number; /** the second Sortie of a joint Strike */ partner?: number; holdId: number; sentAt: number; durationMs: number }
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

/** What a side is sent: the engine's own `view` (VIEW-1: no command log, no RNG, no pending input of the opponent). */
export function netView(s: State, side: Side): NetView { return view(s, side) }
/** This side's events: everything public, minus the other side's rejected commands and the other side's pending
 * Strike inputs (`brace`, `strikeTiming`: hidden until the Strike lands, when the `strike` event carries both). */
export function eventsFor(events: GameEvent[], side: Side): GameEvent[] {
  return events.filter((e) => !((e.type === 'rejected' || e.type === 'brace' || e.type === 'strikeTiming') && e.side !== side))
}

export class Match {
  state: State
  readonly seats: { A: Seat; B: Seat }
  readonly startedAt: number
  readonly tickMs: number
  /** statistics and the timeline of key moments, folded from every event of the match (the result screen's data) */
  readonly stats: MatchStats = emptyStats()
  result: MatchResult | null = null
  /** ms spent in the last step (for the soak report) */
  lastStepMs = 0
  maxStepMs = 0
  steps = 0
  totalStepMs = 0
  private nextTickAt: number
  private nextPrompt = 1
  /** how the timing rings of this match went (for the server's log line and for reading a playtest): `lateMs` is how
   * long after its ring closed each late press arrived */
  readonly rings = { sent: 0, judged: 0, notPressed: 0, lateMs: [] as number[] }
  private expired = new Map<number, number>()
  private urgent = false
  /** a Strike film is playing for the players: the server does not call `advance` until it ends (D31). The pause is
   * outside the engine (`state.tick` counts `advance` calls), so the stored log and `replay()` are untouched by it. */
  private film: Film | null = null
  readonly films = { played: 0, skipped: 0, capped: 0 }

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
    // a ring that is still open is sent again with the time it has left
    const open = seat.strike ?? seat.brace
    const prompt = resumed && open ? this.promptMsg(side, open, Math.max(1, open.durationMs - (this.now() - open.sentAt)), open.durationMs) : null
    this.send(side, { t: 'matchStart', matchId: this.id, mode: this.mode, side, env: this.setup.env, hz: this.hz, tick: this.state.tick, state: nv, you: seat.pub, opponent: this.seats[other(side)].pub, resumed, frozen: this.film !== null, prompt, film: this.film ? this.filmMsg(this.film) : null })
  }

  // ---- connection changes ----
  attach(side: Side, link: Link): void {
    const seat = this.seats[side]
    seat.link = link
    seat.droppedAt = null
    // a player who comes back during a film does not hold it: they see the field paused until it ends
    if (this.film) this.film.done[side] = true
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
        const why = seat.pending.length >= 16 ? 'too many commands' : checkCommand(this.state, side, m.c)
        if (why !== null) this.send(side, { t: 'reject', seq: m.seq, reason: why })
        else seat.pending.push(m.c)
        return
      }
      case 'strikeIntent': {
        // a Strike, or with `partner` a joint Strike (JOINT-1); either way the timing comes later, from the server's ring
        const c: Command = m.partner === undefined ? { type: 'strike', slot: m.slot } : { type: 'jointStrike', a: m.slot, b: m.partner }
        const uses = (p: Command, slot: number): boolean => (p.type === 'strike' && p.slot === slot) || (p.type === 'jointStrike' && (p.a === slot || p.b === slot))
        const why = seat.pending.some((p) => uses(p, m.slot) || (m.partner !== undefined && uses(p, m.partner))) ? 'strike already pending' : seat.pending.length >= 16 ? 'too many commands' : checkCommand(this.state, side, c)
        if (why !== null) this.send(side, { t: 'reject', seq: m.seq, reason: why })
        else seat.pending.push(c)
        return
      }
      case 'promptAnswer': {
        const p = seat.strike?.id === m.id ? seat.strike : seat.brace?.id === m.id ? seat.brace : null
        if (!p) {
          // a press for a ring that already ran out: it was counted as not pressed; record how late it came instead
          const closedAt = this.expired.get(m.id)
          if (closedAt !== undefined) { this.expired.delete(m.id); this.rings.notPressed--; this.rings.lateMs.push(Math.round(this.now() - this.comp(seat) - closedAt)) }
          return
        }
        // judged on the server clock: the press happened about one round trip before its message arrived here.
        // The allowance is the round trip this server measured itself, never a number the client names, and is capped.
        const elapsed = Math.max(0, this.now() - p.sentAt - this.comp(seat))
        if (elapsed > p.durationMs) this.rings.lateMs.push(Math.round(elapsed - p.durationMs)); else this.rings.judged++
        this.resolvePrompt(side, p, judgeTiming(elapsed, p.durationMs, this.cfg.ring), elapsed > p.durationMs)
        return
      }
      case 'filmDone': {
        const f = this.film
        if (!f || f.id !== m.id) return
        f.done[side] = true
        if (m.skip && f.skipBy === null) f.skipBy = side
        return
      }
      case 'concede': seat.pending = [{ type: 'concede' }]; this.urgent = true; return
      case 'resync': { const nv = netView(this.state, side); seat.last = nv; this.send(side, { t: 'snap', tick: this.state.tick, state: nv }); return }
      default: return
    }
  }
  private comp(seat: Seat): number { return Math.min(Math.max(0, seat.link?.rttMs ?? 0), this.cfg.maxLatencyCompMs) }

  private promptMsg(side: Side, p: OpenPrompt, durationMs = p.durationMs, fullMs = p.durationMs): Prompt {
    const owner = p.kind === 'strike' ? side : other(side)
    const name = this.state.sides[owner].sorties[p.slot]?.def.strike.name ?? 'Strike'
    // a ring re-sent after a reconnect keeps its mark where it was: the bands are restated for the time that is left
    const k = fullMs / durationMs
    const ring = durationMs === fullMs ? this.cfg.ring : { sweet: 1 - (1 - this.cfg.ring.sweet) * k, perfect: this.cfg.ring.perfect * k, good: this.cfg.ring.good * k }
    return { id: p.id, kind: p.kind, slot: p.slot, name, ...(p.partner !== undefined ? { partner: p.partner } : {}), durationMs, ring }
  }
  private resolvePrompt(side: Side, p: OpenPrompt, timing: Timing, late: boolean): void {
    const seat = this.seats[side]
    if (p.kind === 'strike') seat.strike = null; else seat.brace = null
    // a late press is no input: the engine resolves a missing timing as a miss and a missing brace as unbraced
    if (!late && this.state.hold?.id === p.holdId) seat.pending.push(p.kind === 'strike' ? { type: 'strikeTiming', timing } : { type: 'brace', timing })
    this.send(side, { t: 'promptResult', id: p.id, kind: p.kind, timing: late ? 'miss' : timing, late })
  }

  // ---- the clock ----
  /** Called often by the server loop; runs the tick that is due, expires prompts and reconnect windows. */
  pump(now: number): void {
    if (this.result) return
    for (const side of ['A', 'B'] as Side[]) {
      const seat = this.seats[side]
      for (const p of [seat.strike, seat.brace]) if (p && now > p.sentAt + p.durationMs + this.cfg.promptGraceMs + this.comp(seat)) { this.noPress(p); this.resolvePrompt(side, p, 'miss', true) }
    }
    const goneA = this.gone('A', now), goneB = this.gone('B', now)
    if (goneA && goneB) { this.finish('draw', 'abandoned'); return }
    // a forfeit is the absent side's concession, made in the engine, so the stored log replays to an ended state
    if (goneA || goneB) { this.endFilm('ended', now, false); const side: Side = goneA ? 'A' : 'B'; this.seats[side].pending = [{ type: 'concede' }]; this.step('forfeit'); return }
    if (this.urgent) { this.urgent = false; this.endFilm('ended', now, false); this.step(); this.nextTickAt = now + this.tickMs; return }
    if (this.film) { this.filmTick(now); return }
    // real time runs one tick per call and never bursts to catch up (a stall is paid once); `maxCatchUp` above 1 is for
    // tests and the soak, which run faster than the timer's resolution
    for (let n = 0; n < this.cfg.maxCatchUp && !this.result && !this.film && now >= this.nextTickAt; n++) {
      if (this.ringWaits()) { this.nextTickAt = now; break }
      this.step()
      this.nextTickAt += this.tickMs
    }
    if (this.nextTickAt < now - this.tickMs * 2) this.nextTickAt = now + this.tickMs
  }
  // ---- Strike films (D31) ----
  private filmMsg(f: Film): FilmInfo {
    const gone = this.now() - f.startedAt
    return { id: f.id, side: f.side, slot: f.slot, ...(f.partner !== undefined ? { partner: f.partner } : {}), maxMs: Math.max(0, this.cfg.filmMaxMs - gone), skipAfterMs: Math.max(0, this.cfg.filmSkipAfterMs - gone) }
  }
  /** The film ends when every player still here has reported its end, when either skipped (not before
   * `filmSkipAfterMs`), or at the hard cap: a client that stalls or lies can hold the match for `filmMaxMs` at most.
   * A seat that is the AI, has dropped, or never said it plays films is not waited for. */
  private filmTick(now: number): void {
    const f = this.film!
    const gone = now - f.startedAt
    for (const side of ['A', 'B'] as Side[]) { const seat = this.seats[side]; if (seat.ai || !seat.link || !seat.link.films) f.done[side] = true }
    if (f.skipBy !== null && gone >= this.cfg.filmSkipAfterMs) { this.films.skipped++; this.endFilm('skip', now); return }
    if (f.done.A && f.done.B) { this.endFilm('done', now); return }
    if (gone >= this.cfg.filmMaxMs) { this.films.capped++; this.endFilm('cap', now) }
  }
  private endFilm(why: 'done' | 'skip' | 'cap' | 'ended', now: number, openRings = true): void {
    const f = this.film
    if (!f) return
    this.film = null
    for (const side of ['A', 'B'] as Side[]) this.send(side, { t: 'filmEnd', id: f.id, why, ...(why === 'skip' && f.skipBy ? { by: f.skipBy } : {}) })
    // a Strike that was queued behind this one opened its hold in the same tick: its rings start now
    if (openRings) for (const e of f.deferred) this.openRings(e, now)
    this.nextTickAt = now + this.tickMs
  }
  private openRings(e: GameEvent, sentAt: number): void {
    if ((e.side !== 'A' && e.side !== 'B') || typeof e.id !== 'number') return
    const holdId = e.id, slot = typeof e.slot === 'number' ? e.slot : 0
    const windowMs = (typeof e.ticks === 'number' ? e.ticks : 0) * this.tickMs
    // a joint Strike (JOINT-1) names its second Sortie, so both rings can say what is coming
    const partner = e.joint === true && typeof e.partner === 'number' ? e.partner : undefined
    const open = (side: Side, kind: 'strike' | 'brace', durationMs: number): void => {
      const seat = this.seats[side]
      if (seat.ai) return
      const p: OpenPrompt = { id: this.nextPrompt++, kind, slot, ...(partner !== undefined ? { partner } : {}), holdId, sentAt, durationMs: Math.max(1, durationMs) }
      if (kind === 'strike') seat.strike = p; else seat.brace = p
      this.rings.sent++
      this.send(side, { t: 'prompt', prompt: this.promptMsg(side, p) })
    }
    // the attacker's ring keeps the local game's length when the window allows it; the defender's runs the whole window
    if (e.twoPhase === true) open(e.side, 'strike', Math.min(windowMs, this.cfg.strikeMs))
    open(other(e.side), 'brace', windowMs)
  }

  /** The last tick of a hold waits for a ring that is still open: it ends by its own deadline (`pump`) at the latest. */
  private ringWaits(): boolean {
    const h = this.state.hold
    if (!h || h.ticksLeft > 1) return false
    for (const side of ['A', 'B'] as Side[]) for (const p of [this.seats[side].strike, this.seats[side].brace]) if (p && p.holdId === h.id) return true
    return false
  }
  private gone(side: Side, now: number): boolean {
    const seat = this.seats[side]
    return !seat.ai && seat.droppedAt !== null && now - seat.droppedAt >= this.cfg.reconnectMs
  }

  private step(endAs?: MatchResult['reason']): void {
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
    foldStats(this.stats, res.events)
    const sentAt = this.now()
    // a landed Strike plays its film for the players who show films: the clock stops after this tick's messages
    let landed: GameEvent | null = null
    const holds: GameEvent[] = []
    for (const e of res.events) {
      if (e.type === 'strike' || e.type === 'strikeWasted') this.closePrompts(typeof e.id === 'number' ? e.id : -1)
      if (e.type === 'strike' && (e.side === 'A' || e.side === 'B')) landed = e
      if (e.type === 'hold') holds.push(e)
    }
    const watchers = (['A', 'B'] as Side[]).some((side) => { const seat = this.seats[side]; return !seat.ai && !!seat.link && seat.link.films === true })
    const film: Film | null = landed && watchers && !this.state.ended && this.cfg.filmMaxMs > 0
      ? { id: typeof landed.id === 'number' ? landed.id : this.state.tick, side: landed.side as Side, slot: typeof landed.slot === 'number' ? landed.slot : 0, ...(typeof landed.partner === 'number' ? { partner: landed.partner } : {}), startedAt: sentAt, done: { A: false, B: false }, skipBy: null, deferred: holds }
      : null
    if (!film) for (const e of holds) this.openRings(e, sentAt)
    const withHash = this.state.tick % this.cfg.hashEveryTicks === 0 || this.state.ended !== null
    for (const side of ['A', 'B'] as Side[]) {
      const seat = this.seats[side]
      if (!seat.link) continue
      const nv = netView(this.state, side)
      const d = seat.last ? diff(seat.last, nv) : { r: nv }
      seat.last = nv
      this.send(side, { t: 'tick', tick: this.state.tick, d, ev: eventsFor(res.events, side), ...(withHash ? { h: hashState(nv) } : {}) })
    }
    if (film) { this.film = film; this.films.played++; for (const side of ['A', 'B'] as Side[]) this.send(side, { t: 'film', ...this.filmMsg(film) }) }
    const ms = performance.now() - t0
    this.lastStepMs = ms; this.totalStepMs += ms; this.steps++
    if (ms > this.maxStepMs) this.maxStepMs = ms
    if (this.state.ended) this.finish(this.state.ended.winner, endAs ?? this.state.ended.reason)
  }
  private noPress(p: OpenPrompt): void {
    this.rings.notPressed++
    this.expired.set(p.id, p.sentAt + p.durationMs)
    if (this.expired.size > 32) this.expired.delete(this.expired.keys().next().value!)
  }
  private closePrompts(holdId: number): void {
    for (const side of ['A', 'B'] as Side[]) {
      const seat = this.seats[side]
      for (const p of [seat.strike, seat.brace]) if (p && p.holdId === holdId) { this.noPress(p); if (p.kind === 'strike') seat.strike = null; else seat.brace = null; this.send(side, { t: 'promptResult', id: p.id, kind: p.kind, timing: 'miss', late: true }) }
    }
  }

  private finish(winner: MatchResult['winner'], reason: MatchResult['reason']): void {
    if (this.result) return
    const s = this.state
    const gauges = s.ended?.gauges ?? { A: query.gauge(s, 'A'), B: query.gauge(s, 'B') }
    this.result = { winner, reason, gauges, ticks: s.tick, seconds: Math.round(this.seconds * 10) / 10 }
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
