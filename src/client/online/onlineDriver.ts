// The network match as the match screen wants it: a MatchDriver over the server's `NetMatch` that always presents
// the local player as side A (mirroring the view, the events and the commands when the server seated them on B),
// and exposes the server's timing rings, concede and opponent status through `remote`. `NetMatchLike` is the part
// of `NetMatch` used here, so tests can drive this with a fake.
import { eventTap } from '../eventTap'
import { aiCommands, seedRng } from '../../engine'
import type { Command, GameEvent, Side, State, Timing } from '../../engine'
import type { DriverEnd, DriverPrompt, MatchDriver, RemoteHooks, TickListener } from '../driver'
import type { MatchStats } from '../stats'
import { mirrorCommand, mirrorEvents, mirrorState } from './mirror'

export interface NetPrompt { id: number; kind: 'strike' | 'brace'; slot: number; name: string; partner?: number; durationMs: number; ring: { sweet: number; perfect: number; good: number } }
export interface NetEnd { outcome: 'win' | 'loss' | 'draw'; result: { reason: string } }
export interface NetMatchLike {
  state: State
  readonly side: Side
  readonly hz: number
  stats: MatchStats
  held: boolean
  readonly ended: boolean
  end: NetEnd | null
  opponentConnected: boolean
  opponentGraceMs: number
  onTick: ((state: State, events: GameEvent[], prev: State) => void) | null
  onPrompt: ((p: NetPrompt) => void) | null
  onPromptResult: ((r: { id: number; kind: 'strike' | 'brace'; timing: Timing; late: boolean }) => void) | null
  onReject: ((r: { seq: number; reason: string; command: Command | null }) => void) | null
  onOpponent: ((connected: boolean, graceMs: number) => void) | null
  onEnd: ((m: never) => void) | null
  /** D31 Strike films (a net client made with `films: true`); absent on a match that does not hold for films */
  onFilm?: ((f: never) => void) | null
  onFilmEnd?: ((e: never) => void) | null
  filmDone?(skip?: boolean): boolean
  check(c: Command): string | null
  submit(c: Command): string | null
  strike(slot: number, partner?: number): string | null
  press(kind?: 'strike' | 'brace'): boolean
  concede(): void
  dispose(): void
}

export class OnlineDriver implements MatchDriver {
  /** the local player is always presented as side A */
  readonly side: Side = 'A'
  /** the seat the server gave this player */
  readonly seat: Side
  readonly canHold = false
  frozen = false
  speed = 1
  /** debug (?autoplay=1) and tests: the engine's AI plays this seat through the same commands a person would send */
  autopilot = false
  onTick: TickListener | null = null
  readonly remote: RemoteHooks
  private shown: State
  private shownOf: State
  private autoRng = seedRng(0x51ed270b)
  private timers = new Set<ReturnType<typeof setTimeout>>()

  constructor(readonly net: NetMatchLike) {
    this.seat = net.side
    this.shownOf = net.state
    this.shown = this.present(net.state)
    const remote: RemoteHooks = {
      strike: (slot, partner) => (partner === undefined ? net.strike(slot) : net.strike(slot, partner)),
      press: (kind) => net.press(kind),
      concede: () => net.concede(),
      onPrompt: null, onPromptResult: null, onReject: null, onOpponent: null, onEnd: null,
    }
    if (typeof net.filmDone === 'function') {
      const films: NonNullable<RemoteHooks['films']> = { onFilm: null, onFilmEnd: null, done: (skip) => { net.filmDone?.(skip) } }
      remote.films = films
      // nobody showing films on this screen: say so at once, or the other player waits for the server's cap
      net.onFilm = () => { if (films.onFilm) films.onFilm(); else net.filmDone?.() }
      net.onFilmEnd = () => films.onFilmEnd?.()
    }
    this.remote = remote
    net.onTick = (state, events, prev) => {
      const before = this.shownOf === prev ? this.shown : this.present(prev)
      this.shownOf = state
      this.shown = this.present(state)
      const ev = this.seat === 'B' ? mirrorEvents(events, this.length) : events
      this.onTick?.(this.shown, ev, before)
      eventTap.fn?.(this.shown, ev, before)
      if (this.autopilot) this.autoplay()
    }
    net.onPrompt = (p) => {
      const d: DriverPrompt = { id: p.id, kind: p.kind, slot: p.slot, name: p.name, ...(p.partner !== undefined ? { partner: p.partner } : {}), durationMs: p.durationMs }
      remote.onPrompt?.(d)
      // the autopilot presses on the mark
      if (this.autopilot) { const t = setTimeout(() => { this.timers.delete(t); net.press(p.kind) }, Math.max(0, p.durationMs * p.ring.sweet)); this.timers.add(t) }
    }
    net.onPromptResult = (r) => remote.onPromptResult?.(r)
    net.onReject = (r) => remote.onReject?.(r.reason)
    net.onOpponent = (c, g) => remote.onOpponent?.(c, g)
    net.onEnd = ((m: NetEnd) => remote.onEnd?.(toEnd(m))) as NetMatchLike['onEnd']
  }
  private get length(): number { return this.net.state.tuning['field.length'] ?? 100 }
  private present(s: State): State { return this.seat === 'B' ? mirrorState(s) : s }
  private out(c: Command): Command { return this.seat === 'B' ? mirrorCommand(c, this.length) : c }

  get state(): State { if (this.shownOf !== this.net.state) { this.shownOf = this.net.state; this.shown = this.present(this.net.state) } return this.shown }
  get stats(): MatchStats { return this.net.stats }
  get hz(): number { return this.net.hz }
  get ended(): boolean { return this.net.ended }
  /** the server holds the clock while a Strike's timing is taken */
  get held(): boolean { return this.net.held }
  get end(): DriverEnd | null { return this.net.end ? toEnd(this.net.end) : null }

  check(c: Command): string | null { return this.net.check(this.out(c)) }
  submit(c: Command): string | null { return this.net.submit(this.out(c)) }
  run(): number { return 0 }
  advanceSeconds(): number { return 0 }
  snapshot(): null { return null }
  dispose(): void { for (const t of this.timers) clearTimeout(t); this.timers.clear(); this.onTick = null; this.net.dispose() }

  /** commands the autopilot sent a moment ago: the state it reads is a tick or two behind the server, so the same
   *  suggestion comes back until the answer arrives, and every repeat was a rejection (and a toast) */
  private sent = new Map<string, number>()
  private autoplay(): void {
    if (this.net.ended || this.net.held) return
    const tick = this.net.state.tick, wait = this.net.hz // one second of ticks
    for (const [k, at] of this.sent) if (tick - at >= wait || tick < at) this.sent.delete(k)
    const a = aiCommands(this.shown, 'A', 'normal', this.autoRng)
    this.autoRng = a.rngState
    for (const c of a.commands) {
      const key = c.type + ':' + ('slot' in c ? c.slot : 'a' in c ? `${c.a}-${c.b}` : '')
      if (this.sent.has(key)) continue
      this.sent.set(key, tick)
      if (c.type === 'strike') this.net.strike(c.slot)
      else if (c.type === 'jointStrike') this.net.strike(c.a, c.b)
      else if (c.type === 'launch' || c.type === 'ability' || c.type === 'tactic' || c.type === 'relocate' || c.type === 'overdrive') this.submit(c)
    }
  }
}
const toEnd = (m: NetEnd): DriverEnd => ({ outcome: m.outcome, reason: m.result.reason })
