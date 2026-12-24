// The browser side of the match server: connect, sign in, collection calls, queues and rooms, the live match stream,
// reconnect with backoff and latency measurement. No React and no DOM beyond WebSocket (which can be injected, so the
// headless bot and the tests run this same code under Node). `NetMatch` satisfies the client's `MatchDriver`
// (`src/client/driver.ts`: `side`, `state`, `stats`, `hz`, `ended`, `check`, `submit`, `onTick`, `run`, `canHold` ...),
// so the match screen can run on it as it runs on the local sim. The only import from `src/client` is the pure
// statistics fold (`stats.ts`), read-only.
// The client predicts nothing: `state` is always the last view the server sent.
import { checkCommand, hashState } from '../engine'
import type { Command, Deck, GameEvent, Side, State, Timing } from '../engine'
import { patch, type Patch } from './delta'
import { emptyStats, foldStats, type MatchStats } from '../client/stats'
import { pressAtFor, PROTOCOL_VERSION } from './protocol'
import type { ClientMsg, DeckEntry, ErrorCode, FilmInfo, LeaderRow, MissionPaid, MatchMode, Profile, Prompt, PublicPlayer, QueueMode, ServerInfo, ServerMsg, ServerMsgOf } from './protocol'

export interface SocketLike {
  readyState: number
  send(data: string): void
  close(code?: number, reason?: string): void
  onopen: ((ev: unknown) => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onclose: ((ev: unknown) => void) | null
  onerror: ((ev: unknown) => void) | null
}
export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export interface NetOptions {
  /** ws://host:port/ws */
  url: string
  /** defaults to the global WebSocket */
  socket?: new (url: string) => SocketLike
  /** this client plays Strike films: the server then holds the clock for each one until `NetMatch.filmDone()` (or its cap) */
  films?: boolean
  /** where the session token is kept (`bl-net`); null keeps it in memory only */
  storage?: StorageLike | null
  /** reconnect after a dropped connection (default true) */
  reconnect?: boolean
  pingMs?: number
  now?: () => number
}
export type NetStatus = 'idle' | 'connecting' | 'online' | 'offline'
export const TOKEN_KEY = 'bl-net'

export class NetError extends Error {
  constructor(readonly code: ErrorCode | 'offline', message: string) { super(message) }
}

/** The WebSocket address for a page: the page's own host when the server serves it, the default server port when the page comes from a dev server. */
export function defaultServerUrl(loc: { protocol: string; hostname: string; port: string }, serverPort = 5295, devPorts: readonly string[] = ['5290', '5173', '4173']): string {
  const ws = loc.protocol === 'https:' ? 'wss:' : 'ws:'
  // a page on a dev server talks to the match server's own port; a page the match server serves talks to where it came
  // from, which behind a host's HTTPS front is the default port (no port in the address)
  if (loc.port === '') return `${ws}//${loc.hostname}/ws`
  const port = devPorts.includes(loc.port) ? String(serverPort) : loc.port
  return `${ws}//${loc.hostname}:${port}/ws`
}

type Handler<T> = (m: T) => void
type Waiter = { expect: ServerMsg['t'][]; tag: ClientMsg['t']; resolve: (m: ServerMsg) => void; reject: (e: Error) => void }

/** A live match as the server shows it to this player. */
export class NetMatch {
  state: State
  readonly matchId: string
  readonly mode: MatchMode
  readonly side: Side
  readonly hz: number
  readonly you: PublicPlayer
  readonly opponent: PublicPlayer
  /** the engine tick of `state` and when it arrived (`now()` of the client), for interpolation between ticks */
  tick: number
  tickAt: number
  /** a Strike holds the match clock (the engine's hold, STRIKE-5): only its timing rings run */
  get held(): boolean { return this.state.hold !== null }
  /** running match statistics folded from the events received (MatchDriver) */
  stats: MatchStats = emptyStats()
  /** MatchDriver: a network match cannot be paused by a client; these are accepted and ignored */
  readonly canHold = false
  frozen = false
  speed = 1
  autopilot = false
  /** a Strike film is playing and the server holds the clock for both players (D31): play the film of `side`'s
   * Sortie `slot`, then call `filmDone()`; `filmDone(true)` when the player skips after the hit. `at` is the local
   * time it began, `maxMs` the server's cap, `skipAfterMs` the earliest a skip takes effect. Null when none. */
  film: (FilmInfo & { at: number }) | null = null
  onFilm: ((f: FilmInfo) => void) | null = null
  onFilmEnd: ((e: { id: number; why: 'done' | 'skip' | 'cap' | 'ended'; by?: Side }) => void) | null = null
  /** the open timing rings, with the local time each arrived */
  prompts: (Prompt & { at: number })[] = []
  opponentConnected = true
  /** ms the opponent has left to come back, when they dropped */
  opponentGraceMs = 0
  /** set when the server has closed the match */
  end: ServerMsgOf<'matchEnd'> | null = null
  /** view hashes that did not match (each triggers a resync) */
  desyncs = 0
  onTick: ((state: State, events: GameEvent[], prev: State) => void) | null = null
  onPrompt: ((p: Prompt) => void) | null = null
  onPromptResult: ((r: { id: number; kind: 'strike' | 'brace'; timing: Timing; late: boolean }) => void) | null = null
  onFreeze: ((f: { on: boolean; side: Side; slot: number; ms: number }) => void) | null = null
  onReject: ((r: { seq: number; reason: string; command: Command | null }) => void) | null = null
  onOpponent: ((connected: boolean, graceMs: number) => void) | null = null
  onEnd: ((m: ServerMsgOf<'matchEnd'>) => void) | null = null
  private seq = 1
  private auto: Timing | null = null
  private timers = new Set<ReturnType<typeof setTimeout>>()
  private sent = new Map<number, Command | null>()

  constructor(private net: NetClient, m: ServerMsgOf<'matchStart'>, private now: () => number) {
    this.state = m.state; this.matchId = m.matchId; this.mode = m.mode; this.side = m.side; this.hz = m.hz
    this.you = m.you; this.opponent = m.opponent; this.tick = m.tick; this.tickAt = now()
  }
  /** MatchDriver: the server runs the clock, so these do nothing. */
  run(_dtSeconds: number): number { return 0 }
  advanceSeconds(_seconds: number): number { return 0 }
  /** MatchDriver: a network match is rejoined from the server, never resumed from a local snapshot. */
  snapshot(): null { return null }
  dispose(): void { for (const t of this.timers) clearTimeout(t); this.timers.clear(); this.onTick = null }

  get ended(): boolean { return this.end !== null || this.state.ended !== null }
  get tickMs(): number { return 1000 / this.hz }
  /** How far the present is between the last tick and the next, 0..1 (hold at 0 while frozen). */
  alpha(now = this.now()): number { return this.held || this.film ? 0 : Math.max(0, Math.min(1, (now - this.tickAt) / this.tickMs)) }

  /** The engine's verdict on a command against the last view: null when the server would accept it now. */
  check(c: Command): string | null {
    if (this.end) return 'match over'
    return checkCommand(this.state, this.side, c)
  }
  /** Sends a command. Returns the reason when the last view already rules it out.
   * `brace { timing }` presses the open brace ring now; the server judges the moment (the timing given is not sent).
   * `strike { slot, timing }` presses the open Strike ring when there is one. With none open (a screen that ran its
   * own ring first, as the local match does) it asks for the Strike and then presses the server's ring at the moment
   * that earns the timing given: it works, but the wind-up is shown twice. Prefer `strike(slot)` then `press()`. */
  submit(c: Command): string | null {
    if (c.type === 'strike' || c.type === 'jointStrike') {
      if (this.prompts.some((p) => p.kind === 'strike')) return this.press('strike') ? null : 'no target'
      const why = c.type === 'strike' ? this.strike(c.slot) : this.strike(c.a, c.b)
      if (why === null) this.auto = c.timing ?? null
      return why
    }
    if (c.type === 'strikeTiming') return this.press('strike') ? null : 'no timing awaited'
    if (c.type === 'concede') { this.concede(); return null }
    if (c.type === 'brace') return this.press('brace') ? null : 'nothing to brace'
    const why = this.check(c)
    if (why !== null) return why
    const seq = this.seq++
    this.remember(seq, c)
    this.net.send({ t: 'cmd', seq, c })
    return null
  }
  /** Asks to Strike with the Sortie in `slot`. The server answers with a `strike` prompt (`onPrompt`); call `press()` on the mark. */
  /** With `partner` it is a joint Strike (JOINT-1): `slot` leads, `partner` adds its power; one ring, as for a Strike. */
  strike(slot: number, partner?: number): string | null {
    const why = this.check(partner === undefined ? { type: 'strike', slot } : { type: 'jointStrike', a: slot, b: partner })
    if (why !== null) return why
    const seq = this.seq++
    this.remember(seq, null)
    this.net.send({ t: 'strikeIntent', seq, slot, ...(partner !== undefined ? { partner } : {}) })
    return null
  }
  /** Presses the open timing ring (the newest, or the newest of `kind`). The server judges when the press arrived. */
  press(kind?: 'strike' | 'brace'): boolean {
    const p = [...this.prompts].reverse().find((x) => !kind || x.kind === kind)
    if (!p) return false
    this.prompts = this.prompts.filter((x) => x !== p)
    this.net.send({ t: 'promptAnswer', id: p.id })
    return true
  }
  concede(): void { this.net.send({ t: 'concede' }) }
  /** Tells the server the current film is over on this screen (`skip`: the player tapped past it). Safe to call twice. */
  filmDone(skip = false): boolean {
    const f = this.film
    if (!f) return false
    return this.net.send({ t: 'filmDone', id: f.id, skip })
  }
  private remember(seq: number, c: Command | null): void { this.sent.set(seq, c); if (this.sent.size > 64) this.sent.delete(this.sent.keys().next().value!) }

  /** @internal fed by NetClient */
  receive(m: ServerMsg): void {
    switch (m.t) {
      case 'matchStart': case 'snap': { const prev = this.state; this.state = m.state; this.tick = m.tick; this.tickAt = this.now(); if (m.t === 'matchStart') { this.prompts = m.prompt ? [{ ...m.prompt, at: this.now() }] : []; this.film = m.film ? { ...m.film, at: this.now() } : null } this.onTick?.(this.state, [], prev); return }
      case 'tick': {
        const prev = this.state
        try { this.state = patch(prev, m.d as Patch | null) as State } catch { this.desyncs++; this.net.send({ t: 'resync' }); return }
        this.tick = m.tick; this.tickAt = this.now()
        if (m.h !== undefined && hashState(this.state) !== m.h) { this.desyncs++; this.net.send({ t: 'resync' }) }
        foldStats(this.stats, m.ev)
        this.onTick?.(this.state, m.ev, prev)
        return
      }
      case 'prompt': {
        this.prompts.push({ ...m.prompt, at: this.now() })
        if (m.prompt.kind === 'strike' && this.auto !== null) {
          const p = m.prompt, timing = this.auto
          this.auto = null
          const t = setTimeout(() => { this.timers.delete(t); if (this.prompts.some((x) => x.id === p.id)) this.press('strike') }, pressAtFor(timing, p.durationMs, p.ring))
          this.timers.add(t)
        }
        this.onPrompt?.(m.prompt)
        return
      }
      case 'promptResult': this.prompts = this.prompts.filter((p) => p.id !== m.id); this.onPromptResult?.(m); return
      case 'freeze': this.onFreeze?.(m); return
      case 'film': { const { t: _t, ...f } = m; this.film = { ...f, at: this.now() }; this.onFilm?.(f); return }
      case 'filmEnd': if (this.film?.id === m.id) { this.film = null; this.tickAt = this.now() } this.onFilmEnd?.(m); return
      case 'reject': { const c = this.sent.get(m.seq) ?? null; this.sent.delete(m.seq); if (c === null) this.auto = null; this.onReject?.({ seq: m.seq, reason: m.reason, command: c }); return }
      case 'opp': this.opponentConnected = m.connected; this.opponentGraceMs = m.graceMs; this.onOpponent?.(m.connected, m.graceMs); return
      case 'matchEnd': this.end = m; this.prompts = []; this.film = null; if (m.stats) this.stats = m.stats; this.onEnd?.(m); return
      default: return
    }
  }
}

export class NetClient {
  status: NetStatus = 'idle'
  profile: Profile | null = null
  info: ServerInfo | null = null
  /** round trip to the server in ms (smoothed), and server clock minus local clock */
  latencyMs = 0
  clockOffsetMs = 0
  match: NetMatch | null = null
  queued: { mode: QueueMode; fillAi: boolean } | null = null
  roomCode: string | null = null
  /** the server's offer of an AI opponent while queued (answer with `answerFill`) */
  fillOffer: { mode: QueueMode; waitedMs: number } | null = null
  /** the room pairing after a match: null when there is none (see the `rematch` server message) */
  rematchState: { state: 'available' | 'waiting' | 'offered' | 'declined' | 'expired'; by: string } | null = null
  /** why the server closed this client for good (signed in elsewhere, protocol version), else null */
  closedWhy: string | null = null
  private ws: SocketLike | null = null
  private handlers = new Map<string, Set<Handler<never>>>()
  private waiters: Waiter[] = []
  private token: string | null = null
  private attempt = 0
  private retry: ReturnType<typeof setTimeout> | null = null
  private pinger: ReturnType<typeof setInterval> | null = null
  private wanted = false
  private now: () => number
  private opened: { resolve: () => void; reject: (e: Error) => void }[] = []

  constructor(private opts: NetOptions) {
    this.now = opts.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()))
    try { const raw = opts.storage?.getItem(TOKEN_KEY); if (raw) { const t = JSON.parse(raw) as { token?: unknown; expires?: unknown }; if (typeof t.token === 'string' && typeof t.expires === 'number' && t.expires > Date.now()) this.token = t.token } } catch { /* a bad stored token is simply not used */ }
  }

  /** Listens for a server message type, or for `status` changes. Returns the function that stops listening. */
  on<T extends ServerMsg['t']>(type: T, fn: Handler<ServerMsgOf<T>>): () => void
  on(type: 'status', fn: Handler<NetStatus>): () => void
  on(type: string, fn: Handler<never>): () => void {
    const set = this.handlers.get(type) ?? new Set()
    set.add(fn); this.handlers.set(type, set)
    return () => { set.delete(fn) }
  }
  private emit(type: string, m: unknown): void { for (const fn of this.handlers.get(type) ?? []) (fn as Handler<unknown>)(m) }
  private setStatus(s: NetStatus): void { if (this.status !== s) { this.status = s; this.emit('status', s) } }
  get signedIn(): boolean { return this.profile !== null }

  /** Opens the connection (and keeps it open). Resolves after the server's `welcome`: a stored session is resumed by then. */
  connect(): Promise<void> {
    this.wanted = true
    this.closedWhy = null
    if (this.status === 'online') return Promise.resolve()
    const p = new Promise<void>((resolve, reject) => { this.opened.push({ resolve, reject }) })
    if (!this.ws) this.open()
    return p
  }
  close(): void {
    this.wanted = false
    if (this.retry) { clearTimeout(this.retry); this.retry = null }
    this.ws?.close(1000, 'bye')
  }
  private open(): void {
    const Impl = this.opts.socket ?? (globalThis as unknown as { WebSocket: new (url: string) => SocketLike }).WebSocket
    this.setStatus('connecting')
    let ws: SocketLike
    try { ws = new Impl(this.opts.url) } catch (e) { this.dropped(e instanceof Error ? e.message : 'could not connect'); return }
    this.ws = ws
    ws.onopen = () => { this.raw({ t: 'hello', v: PROTOCOL_VERSION, ...(this.token ? { token: this.token } : {}), ...(this.opts.films ? { films: true } : {}) }) }
    ws.onmessage = (ev) => { let m: ServerMsg; try { m = JSON.parse(String(ev.data)) as ServerMsg } catch { return } this.receive(m) }
    ws.onerror = () => { /* onclose follows */ }
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.dropped('connection lost') } }
  }
  private dropped(why: string): void {
    if (this.pinger) { clearInterval(this.pinger); this.pinger = null }
    const err = new NetError('offline', why)
    for (const w of this.waiters.splice(0)) w.reject(err)
    this.setStatus(this.wanted ? 'offline' : 'idle')
    if (!this.wanted || this.opts.reconnect === false || this.closedWhy) { for (const o of this.opened.splice(0)) o.reject(err); return }
    // backoff: 0.5 s, 1 s, 2 s ... 8 s, with a little jitter so two windows do not knock together
    const wait = Math.min(8000, 500 * 2 ** this.attempt++) * (0.8 + Math.random() * 0.4)
    this.retry = setTimeout(() => { this.retry = null; if (this.wanted && !this.ws) this.open() }, wait)
  }
  private raw(m: ClientMsg): boolean {
    if (!this.ws || this.ws.readyState !== 1) return false
    this.ws.send(JSON.stringify(m))
    return true
  }
  /** Sends a message when connected (after `welcome`). Returns false when offline. */
  send(m: ClientMsg): boolean { return this.status === 'online' && this.raw(m) }

  private ask<T extends ServerMsg['t']>(m: ClientMsg, ...expect: T[]): Promise<ServerMsgOf<T>> {
    return new Promise((resolve, reject) => {
      if (!this.send(m)) { reject(new NetError('offline', 'Not connected to the server.')); return }
      this.waiters.push({ expect, tag: m.t, resolve: resolve as (m: ServerMsg) => void, reject })
    })
  }
  private setToken(token: string | null, expires = 0): void {
    this.token = token
    try { if (token) this.opts.storage?.setItem(TOKEN_KEY, JSON.stringify({ token, expires })); else this.opts.storage?.removeItem(TOKEN_KEY) } catch { /* memory only */ }
  }

  private receive(m: ServerMsg): void {
    switch (m.t) {
      case 'welcome': {
        this.info = m.info; this.profile = m.profile; this.attempt = 0
        if (!m.profile && this.token) this.setToken(null)
        if (!m.inMatch && this.match && !this.match.end) this.match = null
        this.queued = null; this.roomCode = null
        this.setStatus('online')
        for (const o of this.opened.splice(0)) o.resolve()
        const beat = (): void => { this.raw({ t: 'ping', c: this.now() }) }
        beat()
        if (this.pinger) clearInterval(this.pinger)
        this.pinger = setInterval(beat, this.opts.pingMs ?? 2000)
        break
      }
      case 'pong': {
        this.raw({ t: 'ack', n: m.n })
        const rtt = Math.max(0, this.now() - m.c)
        this.latencyMs = this.latencyMs ? this.latencyMs * 0.7 + rtt * 0.3 : rtt
        this.clockOffsetMs = m.now - (Date.now() - rtt / 2)
        break
      }
      case 'auth': this.profile = m.profile; this.setToken(m.token, m.expires); break
      case 'profile': this.profile = m.profile; break
      case 'loggedOut': this.profile = null; this.setToken(null); this.queued = null; this.roomCode = null; break
      case 'queued': this.queued = { mode: m.mode, fillAi: m.fillAi }; this.roomCode = null; this.fillOffer = null; this.rematchState = null; break
      case 'queueLeft': this.queued = null; this.fillOffer = null; break
      case 'fillOffer': this.fillOffer = { mode: m.mode, waitedMs: m.waitedMs }; break
      case 'rematch': this.rematchState = { state: m.state, by: m.by }; break
      case 'room': this.roomCode = m.code; this.queued = null; break
      case 'roomClosed': this.roomCode = null; break
      case 'kicked': this.closedWhy = m.msg; this.wanted = false; break
      case 'matchStart': {
        this.queued = null; this.roomCode = null; this.fillOffer = null; this.rematchState = null
        if (this.match && this.match.matchId === m.matchId && !this.match.end) this.match.receive(m)
        else this.match = new NetMatch(this, m, this.now)
        break
      }
      case 'tick': case 'snap': case 'prompt': case 'promptResult': case 'freeze': case 'film': case 'filmEnd': case 'reject': case 'opp': this.match?.receive(m); break
      case 'matchEnd': this.profile = m.profile; this.rematchState = m.rematch ? { state: 'available', by: '' } : null; if (this.match?.matchId === m.matchId) this.match.receive(m); break
      case 'error': if (m.code === 'version') { this.closedWhy = m.msg; this.wanted = false } break
      default: break
    }
    // answers: the server handles one connection's messages in order, so the oldest waiter of a kind is the one answered
    if (m.t === 'error') {
      const i = this.waiters.findIndex((w) => w.tag === m.re)
      if (i >= 0) this.waiters.splice(i, 1)[0]!.reject(new NetError(m.code, m.msg))
    } else {
      const i = this.waiters.findIndex((w) => w.expect.includes(m.t))
      if (i >= 0) this.waiters.splice(i, 1)[0]!.resolve(m)
    }
    this.emit(m.t, m)
  }

  // ---- accounts ----
  async register(name: string, pass: string): Promise<Profile> { return (await this.ask({ t: 'register', name, pass }, 'auth')).profile }
  async login(name: string, pass: string): Promise<Profile> { return (await this.ask({ t: 'login', name, pass }, 'auth')).profile }
  async guest(name?: string): Promise<Profile> { return (await this.ask({ t: 'guest', ...(name ? { name } : {}) }, 'auth')).profile }
  /** A guest takes a Commander name and a passphrase and keeps its cards (ranked needs this). */
  async upgrade(name: string, pass: string): Promise<Profile> { return (await this.ask({ t: 'upgrade', name, pass }, 'profile')).profile }
  async logout(): Promise<void> { await this.ask({ t: 'logout' }, 'loggedOut') }
  // ---- collection (all decided by the server) ----
  async refreshProfile(): Promise<Profile> { return (await this.ask({ t: 'getProfile' }, 'profile')).profile }
  async chooseStarter(id: string): Promise<Profile> { return (await this.ask({ t: 'chooseStarter', id }, 'profile')).profile }
  /** Offers the browser's `bl-save` to a new account. The server grants a capped part of it (see docs/status/M4-server.md). */
  async importSave(save: unknown): Promise<Profile> { return (await this.ask({ t: 'importSave', save }, 'profile')).profile }
  async saveDeck(deck: DeckEntry, select = false): Promise<Profile> { return (await this.ask({ t: 'saveDeck', deck, ...(select ? { select: true } : {}) }, 'profile')).profile }
  async selectDeck(id: string): Promise<Profile> { return (await this.ask({ t: 'selectDeck', id }, 'profile')).profile }
  async deleteDeck(id: string): Promise<Profile> { return (await this.ask({ t: 'deleteDeck', id }, 'profile')).profile }
  async claimReward(id: string): Promise<Profile> { return (await this.ask({ t: 'claimReward', id }, 'profile')).profile }
  /** Takes a finished mission's reward (the server checks it is finished and unpaid, and rolls any card). */
  async claimMission(id: string): Promise<MissionPaid> { const { t: _t, ...paid } = await this.ask({ t: 'claimMission', id }, 'missionPaid'); return paid }
  async craft(id: string): Promise<Profile> { return (await this.ask({ t: 'craft', id }, 'profile')).profile }
  async leaderboard(): Promise<LeaderRow[]> { return (await this.ask({ t: 'leaderboard' }, 'leaderboard')).rows }
  // ---- finding a match: each resolves when the server has taken the request; the match itself arrives as `matchStart` ----
  async queue(mode: QueueMode, deck: Deck, fillAi = false): Promise<void> { await this.ask({ t: 'queue', mode, deck, ...(fillAi ? { fillAi: true } : {}) }, 'queued') }
  cancelQueue(): void { this.send({ t: 'queueCancel' }) }
  /** Answers the server's `fillOffer`: true starts an unrated match against the AI, false keeps waiting for a person. */
  answerFill(accept: boolean): void { this.fillOffer = null; this.send({ t: 'fillAnswer', accept }) }
  /** After a room match (`matchEnd.rematch`): true asks for or agrees to another with the same decks, false declines for both. */
  rematch(accept: boolean): void { this.send({ t: 'rematch', accept }) }
  async createRoom(deck: Deck): Promise<string> { return (await this.ask({ t: 'roomCreate', deck }, 'room')).code }
  async joinRoom(code: string, deck: Deck): Promise<void> { await this.ask({ t: 'roomJoin', code, deck }, 'matchStart') }
  leaveRoom(): void { this.send({ t: 'roomLeave' }) }
  /** Resolves with the next match to start (or the one already running). */
  nextMatch(): Promise<NetMatch> {
    if (this.match && !this.match.end) return Promise.resolve(this.match)
    return new Promise((resolve) => { const off = this.on('matchStart', () => { off(); resolve(this.match!) }) })
  }
}
