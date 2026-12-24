// The local match server: one Node process with HTTP (health, leaderboard, the built client) and a WebSocket
// endpoint at /ws (accounts, collection, queues, rooms, live matches). No database: JSON files under the data
// directory. Local-playtest grade, plain HTTP/WS; see docs/status/M4-server.md for the limits.
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { networkInterfaces } from 'node:os'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { WebSocketServer, type WebSocket } from 'ws'
import { DEFAULT_TUNING, ENGINE_VERSION, ENVS, replay, hashState } from '../src/engine'
import type { CardDb, Deck, Difficulty, Setup, Side } from '../src/engine'
import { levelInfo, tacticsOpen } from '../src/client/progress'
import { LIMITS, PROTOCOL_VERSION, parseClientMsg } from '../src/net/protocol'
import type { ClientMsg, ErrorCode, MatchMode, PublicPlayer, QueueMode, ServerInfo, ServerMsg } from '../src/net/protocol'
import { Accounts, type Account, type AuthResult } from './accounts'
import type { Config } from './config'
import { Match, type MatchRecord, type SeatInit } from './match'
import { chooseStarter, claimMission, claimReward, countMissions, craft, db, deckProblems, deleteDeck, grantMatchReward, importSave, publicProfile, saveDeck, starters } from './profile'
import { applyResult, rankInfo, tierIndex } from './rating'
import { JsonStore } from './store'

interface Conn {
  id: number
  ws: WebSocket
  ip: string
  hello: boolean
  /** this client plays Strike films (`hello { films: true }`) */
  films: boolean
  account: Account | null
  /** round trip measured by the server (pong -> ack), ms */
  rttMs: number
  pings: Map<number, number>
  nextPing: number
  tokens: number
  refilledAt: number
  strikes: number
  busy: Promise<void>
  send(m: ServerMsg): void
}
interface QueueEntry { account: Account; mode: QueueMode; deck: Deck; fillAi: boolean; since: number; offerAfter: number; offeredAt: number | null }
/** Two players who just finished a room match and may play again with the same decks. */
interface Pairing { a: { account: Account; deck: Deck }; b: { account: Account; deck: Deck }; asked: Account | null; until: number }
interface Room { code: string; host: Account; deck: Deck; createdAt: number }

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
}
const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const AI_NAMES = ['Drill Commander Hale', 'Drill Commander Oru', 'Drill Commander Vance']

const stableJson = (v: unknown): string => {
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']'
  if (v && typeof v === 'object') { const o = v as Record<string, unknown>; return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + stableJson(o[k])).join(',') + '}' }
  return JSON.stringify(v ?? null)
}

/** Loads a stored match and the setup it was played with. */
export function loadRecord(store: JsonStore, id: string): { record: MatchRecord; setup: Setup } | null {
  if (!/^[a-z0-9-]{1,64}$/.test(id)) return null
  const record = store.read<MatchRecord | null>(`matches/${id}.json`, null)
  if (!record) return null
  const cards = store.read<CardDb | null>(`cards/${record.cardsHash}.json`, null)
  if (!cards) return null
  return { record, setup: { seed: record.seed, env: record.env, decks: record.decks, tuning: record.tuning, cards } }
}
/** Re-runs a stored match with the engine's `replay()` and compares the final state hash. */
export function verifyRecord(store: JsonStore, id: string): { ok: boolean; hash: string; expected: string } | null {
  const r = loadRecord(store, id)
  if (!r) return null
  const hash = hashState(replay(r.setup, r.record.log, r.record.finalTick))
  return { ok: hash === r.record.hash, hash, expected: r.record.hash }
}

export class GameServer {
  readonly store: JsonStore
  readonly accounts: Accounts
  readonly http: HttpServer
  readonly wss: WebSocketServer
  readonly matches = new Map<string, Match>()
  readonly startedAt = Date.now()
  /** finished matches since start */
  finished = 0
  /** ids of the matches finished since start, newest last (tests and the soak read it) */
  readonly finishedIds: string[] = []
  /** step timing over every finished match (ms) */
  readonly stepStats = { steps: 0, totalMs: 0, maxMs: 0 }
  port = 0
  /** whether [::1] is ours too; when false, `localhost` may reach another program and 127.0.0.1 is the safe address */
  loopback6 = false
  /** worst gap between two runs of the match loop (ms): how late a tick can have been */
  loopLagMs = 0
  private conns = new Set<Conn>()
  private byAccount = new Map<string, Conn>()
  private matchOf = new Map<string, Match>()
  private queue: QueueEntry[] = []
  private rooms = new Map<string, Room>()
  private pairings = new Map<string, Pairing>()
  private timers: ReturnType<typeof setInterval>[] = []
  private nextConn = 1
  private cardsHash: string
  private cardsStored = false
  private distDir: string
  private lastPump = 0
  private http6: HttpServer | null = null

  constructor(readonly cfg: Config, private now: () => number = Date.now) {
    this.store = new JsonStore(resolve(cfg.dataDir))
    this.accounts = new Accounts(this.store, cfg, now)
    if (this.accounts.problem) this.log(`WARNING: ${this.accounts.problem}`)
    this.cardsHash = createHash('sha256').update(stableJson(db)).digest('hex').slice(0, 16)
    this.distDir = resolve(cfg.distDir)
    this.wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.maxMessageBytes, perMessageDeflate: false })
    this.http = this.makeHttp()
  }
  private makeHttp(): HttpServer {
    const http = createServer((req, res) => this.onHttp(req, res))
    http.on('upgrade', (req, socket, head) => {
      const path = (req.url ?? '').split('?')[0]
      if (path !== '/ws' || !this.originOk(req)) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return }
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onSocket(ws, req))
    })
    return http
  }

  log(line: string): void { if (this.cfg.log) console.log(`[server] ${line}`) }

  listen(): Promise<number> {
    return new Promise((res, rej) => {
      this.http.once('error', rej)
      this.http.listen(this.cfg.port, this.cfg.host, () => {
        this.port = (this.http.address() as AddressInfo).port
        this.lastPump = performance.now()
        this.timers.push(setInterval(() => this.pump(), 5), setInterval(() => this.matchmake(), this.cfg.matchmakeMs))
        // "localhost" is ::1 before 127.0.0.1 on many machines: also listen on the IPv6 loopback, so another program
        // on [::1] with the same port can never be mistaken for this server. Best effort (IPv6 may be off).
        const six = this.makeHttp()
        six.once('error', () => { this.http6 = null; res(this.port) })
        six.listen(this.port, '::1', () => { this.http6 = six; this.loopback6 = true; res(this.port) })
      })
    })
  }
  async close(): Promise<void> {
    for (const t of this.timers) clearInterval(t)
    this.timers = []
    for (const c of this.conns) c.ws.terminate()
    this.accounts.save()
    this.store.flush()
    await new Promise<void>((res) => this.wss.close(() => res()))
    for (const h of [this.http, this.http6]) if (h) await new Promise<void>((res) => { h.close(() => res()); h.closeAllConnections?.() })
  }
  /** The addresses a browser on the home network can use (with `--lan`). */
  lanUrls(): string[] {
    const out: string[] = []
    for (const list of Object.values(networkInterfaces())) for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${this.port}/`)
    return out
  }
  get info(): ServerInfo { return { reconnectMs: this.cfg.reconnectMs, aiFillMs: this.cfg.aiFillMs, strikeMs: this.cfg.strikeMs, ring: this.cfg.ring, lan: this.cfg.lan } }
  get online(): number { return this.byAccount.size }
  get queued(): number { return this.queue.length }

  // ------------------------------------------------------------------------------------------------ origin and HTTP
  /** Browsers always send Origin; it must be the page this server serves or a localhost dev server. A missing Origin
   * is a non-browser client (the bot, a test), which a browser cannot be tricked into being. */
  private originOk(req: IncomingMessage): boolean {
    const origin = req.headers.origin
    if (origin === undefined) return true
    let u: URL
    try { u = new URL(origin) } catch { return false }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    if (u.host === req.headers.host || this.cfg.allowOrigins.includes(u.origin)) return true
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]'
    return local && (Number(u.port) === this.port || this.cfg.devPorts.includes(Number(u.port)))
  }
  private onHttp(req: IncomingMessage, res: ServerResponse): void {
    const json = (code: number, body: unknown): void => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
    try {
      // CORS: the served page, the localhost dev ports and `--allow-origin` values may read `/health` and `/api/*`
      res.setHeader('vary', 'Origin')
      if (req.headers.origin !== undefined && this.originOk(req)) res.setHeader('access-control-allow-origin', req.headers.origin)
      res.setHeader('x-content-type-options', 'nosniff')
      if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'GET, HEAD', 'access-control-max-age': '600' }); res.end(); return }
      if (req.method !== 'GET' && req.method !== 'HEAD') { json(405, { error: 'method not allowed' }); return }
      const path = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/')
      if (path === '/health') { json(200, { ok: true, protocol: PROTOCOL_VERSION, engine: ENGINE_VERSION, uptimeSeconds: Math.round((Date.now() - this.startedAt) / 1000), matches: this.matches.size, finished: this.finished, online: this.online, queued: this.queue.length, accounts: this.accounts.count }); return }
      if (path === '/api/leaderboard') { json(200, { rows: this.accounts.leaderboard() }); return }
      if (path === '/api/info') { json(200, { protocol: PROTOCOL_VERSION, engine: ENGINE_VERSION, info: this.info }); return }
      if (path.startsWith('/api/')) { json(404, { error: 'not found' }); return }
      this.serveStatic(path, req, res)
    } catch { if (!res.headersSent) json(400, { error: 'bad request' }); else res.end() }
  }
  private serveStatic(path: string, req: IncomingMessage, res: ServerResponse): void {
    if (!existsSync(join(this.distDir, 'index.html'))) {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Bastion Line match server is running.\nThe client is not built yet: run "npm run build" and reload, or use "npm run dev:all".\n')
      return
    }
    let file = normalize(join(this.distDir, path))
    if (file !== this.distDir && !file.startsWith(this.distDir + sep)) { res.writeHead(403); res.end(); return }
    if (path.endsWith('/') || !existsSync(file) || !statSync(file).isFile()) {
      // a path with an extension that is not there is a 404; anything else is the app
      if (extname(path) && !path.endsWith('/')) { res.writeHead(404); res.end(); return }
      file = join(this.distDir, 'index.html')
    }
    const st = statSync(file)
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-length': st.size, 'cache-control': file.endsWith('.html') ? 'no-cache' : 'public, max-age=3600' })
    if (req.method === 'HEAD') { res.end(); return }
    createReadStream(file).on('error', () => res.destroy()).pipe(res)
  }

  // ------------------------------------------------------------------------------------------------ sockets
  /** The address the throttles count against. Behind a trusted proxy it is the last `X-Forwarded-For` entry (the one
   * the proxy itself appended; earlier entries are whatever the client claimed). */
  private clientIp(req: IncomingMessage): string {
    const direct = req.socket.remoteAddress ?? 'unknown'
    if (!this.cfg.trustProxy) return direct
    const xf = req.headers['x-forwarded-for']
    const last = (Array.isArray(xf) ? xf.join(',') : xf ?? '').split(',').map((x) => x.trim()).filter(Boolean).pop()
    return last && last.length <= 64 ? last : direct
  }
  private onSocket(ws: WebSocket, req: IncomingMessage): void {
    const conn: Conn = {
      id: this.nextConn++, ws, ip: this.clientIp(req), hello: false, films: false, account: null, rttMs: 0, pings: new Map(), nextPing: 1,
      tokens: this.cfg.rateBurst, refilledAt: this.now(), strikes: 0, busy: Promise.resolve(),
      send: (m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)) },
    }
    this.conns.add(conn)
    ws.on('error', () => { /* a protocol error (an oversized or broken frame) closes this socket only */ })
    ws.on('close', () => this.onClose(conn))
    ws.on('message', (data, isBinary) => {
      // messages of one connection are handled in order, also across the awaits of sign-in
      conn.busy = conn.busy.then(() => this.onMessage(conn, data as Buffer, isBinary)).catch((e) => { this.log(`handler error: ${e instanceof Error ? e.message : 'unknown'}`); this.err(conn, 'unknown', 'The server could not handle that message.') })
    })
  }
  private onClose(conn: Conn): void {
    this.conns.delete(conn)
    const a = conn.account
    if (!a || this.byAccount.get(a.id) !== conn) return
    this.byAccount.delete(a.id)
    this.leaveQueues(a)
    const m = this.matchOf.get(a.id)
    const side = m?.sideOf(a.id)
    if (m && side) m.detach(side)
    this.log(`${a.name} disconnected`)
  }
  private err(conn: Conn, code: ErrorCode, msg: string, re?: string): void { conn.send({ t: 'error', code, msg, ...(re ? { re } : {}) }) }

  private async onMessage(conn: Conn, data: Buffer, isBinary: boolean): Promise<void> {
    // rate: a token bucket per connection; a client that keeps flooding is dropped
    const now = this.now()
    conn.tokens = Math.min(this.cfg.rateBurst, conn.tokens + ((now - conn.refilledAt) / 1000) * this.cfg.ratePerSec)
    conn.refilledAt = now
    if (conn.tokens < 1) {
      if (++conn.strikes === 1 || conn.strikes % 50 === 0) this.err(conn, 'rate', 'Too many messages; slow down.')
      if (conn.strikes > 400) conn.ws.close(1008, 'rate')
      return
    }
    conn.tokens -= 1
    if (isBinary) { this.err(conn, 'malformed', 'Messages are JSON text.'); return }
    let raw: unknown
    try { raw = JSON.parse(data.toString('utf8')) } catch { this.err(conn, 'malformed', 'That message is not JSON.'); return }
    const tag = raw && typeof raw === 'object' && typeof (raw as { t?: unknown }).t === 'string' ? String((raw as { t: string }).t).slice(0, 24) : undefined
    if (data.length > LIMITS.maxOrdinaryBytes && tag !== 'importSave') { this.err(conn, 'tooLarge', 'That message is too large.', tag); return }
    const m = parseClientMsg(raw)
    if (!m) { this.err(conn, 'malformed', 'That message does not fit the protocol.', tag); return }
    await this.dispatch(conn, m)
  }

  private async dispatch(conn: Conn, m: ClientMsg): Promise<void> {
    if (m.t === 'ping') {
      const n = conn.nextPing++
      conn.pings.set(n, performance.now())
      if (conn.pings.size > 8) conn.pings.delete(conn.pings.keys().next().value!)
      conn.send({ t: 'pong', c: m.c, now: this.now(), n })
      return
    }
    if (m.t === 'ack') {
      const at = conn.pings.get(m.n)
      if (at !== undefined) { conn.pings.delete(m.n); const rtt = performance.now() - at; conn.rttMs = conn.rttMs ? conn.rttMs * 0.7 + rtt * 0.3 : rtt }
      return
    }
    if (m.t === 'hello') {
      if (m.v !== PROTOCOL_VERSION) { this.err(conn, 'version', `This server speaks protocol ${PROTOCOL_VERSION}; the client sent ${m.v}. Reload the page.`); conn.ws.close(1002, 'version'); return }
      conn.hello = true
      conn.films = m.films === true
      const a = !conn.account && m.token ? this.accounts.resume(m.token) : null
      if (a) this.bind(conn, a)
      conn.send({ t: 'welcome', v: PROTOCOL_VERSION, now: this.now(), info: this.info, profile: a ? publicProfile(this.cfg, a) : null, inMatch: !!a && this.matchOf.has(a.id) })
      if (a) this.rejoin(conn, a)
      return
    }
    if (!conn.hello) { this.err(conn, 'state', 'Say hello first.', m.t); return }
    if (m.t === 'leaderboard') { conn.send({ t: 'leaderboard', rows: this.accounts.leaderboard() }); return }
    if (m.t === 'register' || m.t === 'login' || m.t === 'guest') {
      if (conn.account) { this.err(conn, 'state', 'Already signed in.', m.t); return }
      const r: AuthResult = m.t === 'register' ? await this.accounts.register(m.name, m.pass, conn.ip) : m.t === 'login' ? await this.accounts.login(m.name, m.pass, conn.ip) : this.accounts.guest(m.name, conn.ip)
      if (!r.ok) { this.err(conn, r.code, r.msg, m.t); return }
      if (conn.ws.readyState !== conn.ws.OPEN) return
      this.bind(conn, r.account)
      this.log(`${r.account.name} signed in${r.account.guest ? ' (guest)' : ''}`)
      conn.send({ t: 'auth', token: r.token, expires: r.expires, profile: publicProfile(this.cfg, r.account) })
      this.rejoin(conn, r.account)
      return
    }
    const a = conn.account
    if (!a) { this.err(conn, 'auth', 'Sign in first.', m.t); return }
    const profile = (): void => { this.accounts.save(); conn.send({ t: 'profile', profile: publicProfile(this.cfg, a) }) }
    const match = this.matchOf.get(a.id)
    switch (m.t) {
      case 'logout': {
        if (match) { this.err(conn, 'state', 'Finish or concede the match first.', m.t); return }
        this.leaveQueues(a); this.accounts.logout(a); this.byAccount.delete(a.id); conn.account = null
        conn.send({ t: 'loggedOut' }); return
      }
      case 'getProfile': profile(); return
      case 'upgrade': {
        if (match) { this.err(conn, 'state', 'Finish the match first.', m.t); return }
        const r = await this.accounts.upgrade(a, m.name, m.pass)
        if (!r.ok) { this.err(conn, r.code, r.msg, m.t); return }
        this.log(`${a.name} took a passphrase (was a guest)`)
        profile(); return
      }
      case 'chooseStarter': { const why = chooseStarter(a.p, m.id); if (why) this.err(conn, 'state', why, m.t); else profile(); return }
      case 'importSave': { const why = importSave(this.cfg, a.p, m.save); if (why) this.err(conn, 'state', why, m.t); else profile(); return }
      case 'saveDeck': { const why = saveDeck(a.p, m.deck, m.select === true); if (why) this.err(conn, 'deck', why, m.t); else profile(); return }
      case 'deleteDeck': deleteDeck(a.p, m.id); profile(); return
      case 'selectDeck': { if (!a.p.decks.some((d) => d.id === m.id)) this.err(conn, 'deck', 'No stored deck has that id.', m.t); else { a.p.selectedDeck = m.id; profile() } return }
      case 'claimReward': { const r = claimReward(a.p, m.id); if (typeof r === 'string') this.err(conn, 'reward', r, m.t); else profile(); return }
      case 'claimMission': { const r = claimMission(a.p, m.id, this.now()); if (typeof r === 'string') this.err(conn, 'reward', r, m.t); else { conn.send({ t: 'missionPaid', ...r }); profile() } return }
      case 'craft': { const why = craft(a.p, m.id); if (why) this.err(conn, 'reward', why, m.t); else profile(); return }
      case 'queue': case 'roomCreate': case 'roomJoin': {
        if (match) { this.err(conn, 'state', 'A match is already running.', m.t); return }
        if (a.p.starter === null) { this.err(conn, 'state', 'Choose a first deck before playing.', m.t); return }
        if (a.p.pendingReward) { this.err(conn, 'reward', 'Pick the card you won first.', m.t); return }
        if (m.t === 'queue' && m.mode === 'ranked' && a.guest && !this.cfg.guestRanked) { this.err(conn, 'auth', 'Ranked needs a Commander with a passphrase: a guest could start over whenever a rating dropped. Casual, rooms and the AI are open to guests.', m.t); return }
        const probs = deckProblems(a.p, m.deck)
        if (probs.length) { this.err(conn, 'deck', `That deck cannot be fielded: ${probs.join('; ')}`, m.t); return }
        // queueing again in the same queue (the client does this to turn "fill with AI" on) keeps the wait already served
        const was = m.t === 'queue' ? this.queue.find((q) => q.account === a && q.mode === m.mode) : undefined
        this.leaveQueues(a)
        if (m.t === 'queue') {
          const now = this.now()
          const entry: QueueEntry = { account: a, mode: m.mode, deck: m.deck, fillAi: m.fillAi === true, since: was?.since ?? now, offerAfter: was?.offerAfter ?? now + this.cfg.aiFillMs, offeredAt: was?.offeredAt ?? null }
          conn.send({ t: 'queued', mode: m.mode, fillAi: entry.fillAi })
          // asking for the AI after the wait is over (the offer was made, or the time has passed) is accepting it: start now
          if (entry.fillAi && (entry.offeredAt !== null || now >= entry.offerAfter)) this.startMatch('ai', entry, null)
          else this.queue.push(entry)
        } else if (m.t === 'roomCreate') {
          let code = ''
          do { code = Array.from({ length: LIMITS.roomCodeLength }, () => ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)]).join('') } while (this.rooms.has(code))
          this.rooms.set(code, { code, host: a, deck: m.deck, createdAt: this.now() })
          conn.send({ t: 'room', code })
        } else {
          const room = this.rooms.get(m.code.trim().toUpperCase())
          if (!room || room.host === a || !this.byAccount.has(room.host.id)) { this.err(conn, 'room', 'No open room has that code.', m.t); return }
          this.rooms.delete(room.code)
          this.startMatch('room', { account: room.host, deck: room.deck }, { account: a, deck: m.deck })
        }
        return
      }
      case 'queueCancel': case 'roomLeave': this.leaveQueues(a, true); return
      case 'fillAnswer': {
        const q = this.queue.find((x) => x.account === a)
        if (!q || q.offeredAt === null) { this.err(conn, 'state', 'No AI opponent is on offer.', m.t); return }
        if (!m.accept) { q.offeredAt = null; q.offerAfter = this.now() + this.cfg.aiFillMs; return }
        this.queue = this.queue.filter((x) => x !== q)
        this.startMatch('ai', q, null)
        return
      }
      case 'rematch': {
        const pr = this.pairings.get(a.id)
        if (!pr) { if (m.accept) this.err(conn, 'room', 'There is nobody to play again.', m.t); return }
        const mine = pr.a.account === a ? pr.a : pr.b, theirs = pr.a.account === a ? pr.b : pr.a
        const tell = (to: Account, state: 'waiting' | 'offered' | 'declined' | 'expired', by: Account): void => { this.byAccount.get(to.id)?.send({ t: 'rematch', state, by: by.name }) }
        if (!m.accept) { this.endPairing(pr); tell(a, 'declined', a); tell(theirs.account, 'declined', a); return }
        if (match || a.p.pendingReward) { this.err(conn, a.p.pendingReward ? 'reward' : 'state', a.p.pendingReward ? 'Pick the card you won first.' : 'A match is already running.', m.t); return }
        const probs = deckProblems(a.p, mine.deck)
        if (probs.length) { this.endPairing(pr); tell(theirs.account, 'expired', a); this.err(conn, 'deck', `That deck cannot be fielded: ${probs.join('; ')}`, m.t); return }
        if (pr.asked === null || pr.asked === a) { pr.asked = a; tell(a, 'waiting', a); tell(theirs.account, 'offered', a); return }
        // both have asked: play again, same decks
        this.endPairing(pr)
        this.leaveQueues(a); this.leaveQueues(theirs.account)
        this.startMatch('room', pr.a, pr.b)
        return
      }
      case 'cmd': case 'strikeIntent': case 'promptAnswer': case 'filmDone': case 'concede': case 'resync': {
        const side = match?.sideOf(a.id)
        if (!match || !side) {
          if (m.t === 'cmd' || m.t === 'strikeIntent') conn.send({ t: 'reject', seq: m.seq, reason: 'no match' })
          else if (m.t !== 'promptAnswer' && m.t !== 'filmDone') this.err(conn, 'state', 'No match is running.', m.t)
          return
        }
        match.handle(side, m)
        return
      }
    }
  }

  /** One live connection per account: a new sign-in takes over and the old socket is told why it closed. */
  private bind(conn: Conn, a: Account): void {
    const old = this.byAccount.get(a.id)
    if (old && old !== conn) {
      old.send({ t: 'kicked', msg: 'This Commander signed in somewhere else.' })
      const m = this.matchOf.get(a.id), side = m?.sideOf(a.id)
      if (m && side) m.detach(side)
      this.leaveQueues(a)
      old.account = null
      old.ws.close(4001, 'signed in elsewhere')
    }
    conn.account = a
    this.byAccount.set(a.id, conn)
  }
  private rejoin(conn: Conn, a: Account): void {
    const m = this.matchOf.get(a.id), side = m?.sideOf(a.id)
    if (m && side && !m.result) { m.attach(side, conn); this.log(`${a.name} rejoined match ${m.id}`) }
  }
  private endPairing(pr: Pairing): void { this.pairings.delete(pr.a.account.id); this.pairings.delete(pr.b.account.id) }
  /** Going anywhere else (a queue, a room, away) ends a pending rematch; the other player is told. */
  private dropPairing(a: Account): void {
    const pr = this.pairings.get(a.id)
    if (!pr) return
    this.endPairing(pr)
    const other = pr.a.account === a ? pr.b.account : pr.a.account
    this.byAccount.get(other.id)?.send({ t: 'rematch', state: 'expired', by: a.name })
  }
  private leaveQueues(a: Account, tell = false): void {
    this.dropPairing(a)
    const inQueue = this.queue.some((q) => q.account === a)
    this.queue = this.queue.filter((q) => q.account !== a)
    let hadRoom = false
    for (const [code, r] of this.rooms) if (r.host === a) { this.rooms.delete(code); hadRoom = true }
    if (tell) { const c = this.byAccount.get(a.id); if (inQueue) c?.send({ t: 'queueLeft' }); if (hadRoom) c?.send({ t: 'roomClosed' }) }
  }

  // ------------------------------------------------------------------------------------------------ matchmaking
  private matchmake(): void {
    const now = this.now()
    for (const [code, r] of this.rooms) if (now - r.createdAt > this.cfg.roomTtlMs) { this.rooms.delete(code); this.byAccount.get(r.host.id)?.send({ t: 'roomClosed' }) }
    this.queue = this.queue.filter((q) => this.byAccount.has(q.account.id))
    for (const pr of new Set(this.pairings.values())) if (now > pr.until) { this.endPairing(pr); for (const x of [pr.a, pr.b]) this.byAccount.get(x.account.id)?.send({ t: 'rematch', state: 'expired', by: '' }) }
    const take = (a: QueueEntry, b: QueueEntry, mode: QueueMode): void => { this.queue = this.queue.filter((q) => q !== a && q !== b); this.startMatch(mode, a, b) }
    // casual: first come, first paired
    for (;;) { const c = this.queue.filter((q) => q.mode === 'casual'); if (c.length < 2) break; take(c[0]!, c[1]!, 'casual') }
    // ranked: the closest rating inside a gap that widens with the wait; two players alone are simply paired
    for (;;) {
      const r = this.queue.filter((q) => q.mode === 'ranked')
      if (r.length < 2) break
      if (r.length === 2) { take(r[0]!, r[1]!, 'ranked'); continue }
      let best: [QueueEntry, QueueEntry] | null = null, bestGap = Infinity
      for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
        const gap = Math.abs(r[i]!.account.p.ranked.rating - r[j]!.account.p.ranked.rating)
        const allowed = this.cfg.pairBase + (this.cfg.pairWidenPerSec * (now - Math.min(r[i]!.since, r[j]!.since))) / 1000
        if (gap <= allowed && gap < bestGap) { best = [r[i]!, r[j]!]; bestGap = gap }
      }
      if (!best) break
      take(best[0], best[1], 'ranked')
    }
    // a lone player who asked for it gets an AI opponent (never rated)
    // one who did not ask is offered it instead and answers with `fillAnswer`
    for (const q of this.queue.slice()) {
      if (now < q.offerAfter) continue
      if (q.fillAi) { this.queue = this.queue.filter((x) => x !== q); this.startMatch('ai', q, null) }
      else if (q.offeredAt === null) { q.offeredAt = now; this.byAccount.get(q.account.id)?.send({ t: 'fillOffer', mode: q.mode, waitedMs: now - q.since }) }
    }
  }

  private pub(a: Account): PublicPlayer {
    const r = rankInfo(this.cfg, a.p.ranked)
    return { name: a.name, tier: r.tier, step: r.step, rating: r.placed ? r.rating : null, level: levelInfo(a.p.xp).level, ai: false }
  }
  /** PROG-4: a Commander who is unplaced or in the lowest ladder tier meets only the lowest AI level in fill matches. */
  private aiLevelFor(a: Account): Difficulty {
    return a.p.ranked.games < 1 || tierIndex(this.cfg, a.p.ranked.rating) <= 0 ? 'easy' : this.cfg.aiDifficulty
  }
  /** PROG-2 as the local game applies it: while the data flag `tacticsUnlock.enforced` is on, a Commander below the
   * unlock level launches without Tactics (the deck itself is untouched). The flag is off today, so this changes nothing. */
  private fielded(a: Account, deck: Deck): Deck {
    return tacticsOpen(levelInfo(a.p.xp).level) ? deck : { ...deck, tactics: {} }
  }
  private startMatch(mode: MatchMode, one: { account: Account; deck: Deck }, two: { account: Account; deck: Deck } | null): void {
    const flip = randomInt(2) === 1
    const human = (e: { account: Account; deck: Deck }): { seat: SeatInit; deck: Deck } => ({ deck: this.fielded(e.account, e.deck), seat: { accountId: e.account.id, pub: this.pub(e.account), link: this.byAccount.get(e.account.id) ?? null, ai: null } })
    const first = human(one)
    let second: { seat: SeatInit; deck: Deck }
    if (two) second = human(two)
    else {
      const ids = Object.keys(starters)
      const deck = starters[ids[randomInt(ids.length)]!]!
      second = { deck, seat: { accountId: null, pub: { name: AI_NAMES[randomInt(AI_NAMES.length)]!, tier: 'AI', step: 0, rating: null, level: 0, ai: true }, link: null, ai: { difficulty: this.aiLevelFor(one.account), seed: randomInt(2 ** 32) } } }
    }
    const [A, B] = flip ? [second, first] : [first, second]
    // the tuning of the moment is stored with the match, so a replay survives later balance passes
    const setup: Setup = { seed: randomInt(2 ** 32), env: ENVS[randomInt(ENVS.length)]!, decks: { A: A.deck, B: B.deck }, cards: db, tuning: { ...DEFAULT_TUNING } }
    const id = `${new Date(this.now()).toISOString().slice(0, 10)}-${randomBytes(5).toString('hex')}`
    let m: Match
    try { m = new Match(id, mode, setup, { A: A.seat, B: B.seat }, this.cfg, this.now, (mm) => this.onMatchEnd(mm)) } catch (e) {
      this.log(`match could not start: ${e instanceof Error ? e.message : 'unknown'}`)
      for (const e2 of [one, two]) if (e2) this.byAccount.get(e2.account.id)?.send({ t: 'error', code: 'deck', msg: 'The match could not start with these decks.' })
      return
    }
    this.matches.set(id, m)
    for (const e of [one, two]) if (e) this.matchOf.set(e.account.id, m)
    this.log(`match ${id} (${mode}): ${A.seat.pub.name} vs ${B.seat.pub.name}`)
  }

  private pump(): void {
    const t = performance.now()
    const gap = t - this.lastPump
    this.lastPump = t
    if (gap > this.loopLagMs) this.loopLagMs = gap
    const now = this.now()
    for (const m of [...this.matches.values()]) {
      try { m.pump(now) } catch (e) { this.log(`match ${m.id} failed: ${e instanceof Error ? e.message : 'unknown'}`); this.dropMatch(m) }
    }
  }
  private dropMatch(m: Match): void {
    this.matches.delete(m.id)
    for (const side of ['A', 'B'] as Side[]) { const id = m.seats[side].accountId; if (id && this.matchOf.get(id) === m) this.matchOf.delete(id) }
  }

  /** Keeps the newest `matchesKeep` stored matches (ids begin with the date, so name order is age order within a day
   * and close enough across days: the list is kept in the order the files were written). */
  private stored: string[] | null = null
  private prune(file: string): void {
    const keep = this.cfg.matchesKeep
    if (keep <= 0) return
    this.stored ??= this.store.list('matches').filter((f) => f.endsWith('.json') && f !== file).sort()
    this.stored.push(file)
    while (this.stored.length > keep) this.store.remove(`matches/${this.stored.shift()!}`)
  }
  private onMatchEnd(m: Match): void {
    const res = m.result!
    const now = this.now()
    const acc = (side: Side): Account | undefined => { const id = m.seats[side].accountId; return id ? this.accounts.get(id) : undefined }
    const a = acc('A'), b = acc('B')
    const before = { A: a?.p.ranked.rating ?? 0, B: b?.p.ranked.rating ?? 0 }
    const rated = m.mode === 'ranked' && !!a && !!b && res.reason !== 'abandoned'
    if (rated) {
      const r = applyResult(this.cfg, a.p.ranked, b.p.ranked, res.winner === 'A' ? 1 : res.winner === 'B' ? 0 : 0.5)
      a.p.ranked = r.a; b.p.ranked = r.b
    }
    const record = m.record(this.cardsHash, ENGINE_VERSION)
    try {
      if (!this.cardsStored) { if (!this.store.exists(`cards/${this.cardsHash}.json`)) this.store.write(`cards/${this.cardsHash}.json`, db); this.cardsStored = true }
      this.store.write(`matches/${m.id}.json`, record)
      this.prune(`${m.id}.json`)
    } catch (e) { this.log(`match ${m.id} could not be stored: ${e instanceof Error ? e.message : 'unknown'}`) }
    // a room match between two people who are both still here can be played again
    const again = m.mode === 'room' && !!a && !!b && this.byAccount.has(a.id) && this.byAccount.has(b.id)
    if (again) { const pr: Pairing = { a: { account: a, deck: m.setup.decks.A }, b: { account: b, deck: m.setup.decks.B }, asked: null, until: now + this.cfg.roomTtlMs }; this.pairings.set(a.id, pr); this.pairings.set(b.id, pr) }
    const cutShort = res.reason === 'concede' || res.reason === 'forfeit' || res.reason === 'abandoned'
    for (const side of ['A', 'B'] as Side[]) {
      const me = acc(side)
      if (!me) continue
      const outcome: 'win' | 'loss' | 'draw' = res.winner === 'draw' ? 'draw' : res.winner === side ? 'win' : 'loss'
      const enemy = m.seats[side === 'A' ? 'B' : 'A'].pub.name
      const reward = grantMatchReward(me.p, outcome, { cutShort, seconds: res.seconds, enemy, now })
      // missions count every finished match, except one cut short too early to give a card (as in the local game)
      const moved = reward.noCard && cutShort ? [] : countMissions(me.p, { outcome, stats: m.stats, side, deck: m.setup.decks[side], now })
      const delta = rated ? me.p.ranked.rating - before[side] : 0
      me.p.history = [...me.p.history, { at: now, mode: m.mode, result: outcome, reason: res.reason, enemy, matchId: m.id, ratingDelta: delta }].slice(-50)
      const tier = rankInfo(this.cfg, me.p.ranked)
      m.seats[side].link?.send({ t: 'matchEnd', matchId: m.id, mode: m.mode, result: res, outcome, hash: record.hash, rating: rated ? { before: before[side], after: me.p.ranked.rating, tier: tier.tier, step: tier.step } : null, reward, profile: publicProfile(this.cfg, me), stats: m.stats, rematch: again, missions: moved })
    }
    this.accounts.save()
    this.dropMatch(m)
    this.finished++
    this.finishedIds.push(m.id)
    if (this.finishedIds.length > 500) this.finishedIds.shift()
    this.stepStats.steps += m.steps; this.stepStats.totalMs += m.totalStepMs
    if (m.maxStepMs > this.stepStats.maxMs) this.stepStats.maxMs = m.maxStepMs
    this.log(`match ${m.id} ended: ${res.winner} by ${res.reason} after ${res.seconds} s`)
    if (m.films.played) this.log(`match ${m.id} Strike films: ${m.films.played} played, ${m.films.skipped} skipped, ${m.films.capped} ended by the cap`)
    const g = m.rings
    if (g.sent) this.log(`match ${m.id} timing rings: ${g.sent} sent, ${g.judged} pressed in time, ${g.lateMs.length} pressed late${g.lateMs.length ? ` (by ${g.lateMs.join(', ')} ms)` : ''}, ${g.notPressed} not pressed`)
  }
}

export async function startServer(cfg: Config): Promise<GameServer> {
  const s = new GameServer(cfg)
  await s.listen()
  return s
}
