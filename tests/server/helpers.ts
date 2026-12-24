// A real server on an ephemeral port with its data in a temporary directory, and raw sockets for asserting on messages.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'
import { defaultConfig, type Config } from '../../server/config'
import { GameServer } from '../../server/server'
import { PROTOCOL_VERSION } from '../../src/net/protocol'
import type { ClientMsg, ServerMsg, ServerMsgOf } from '../../src/net/protocol'
import { Bot, type BotOptions } from '../../tools/server/bot'

export interface Harness { server: GameServer; url: string; http: string; dir: string; stop(): Promise<void>; bot(o?: Partial<BotOptions>): Bot }

/** Fast settings: a 2 ms tick (a 240 s match in a few seconds), short rings, cheap scrypt. */
export async function startTestServer(over: Partial<Config> = {}): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), 'bl-server-'))
  const cfg: Config = { ...defaultConfig(), port: 0, dataDir: dir, distDir: join(dir, 'no-dist'), log: false, tickMs: 2, maxCatchUp: 4, strikeMs: 40, promptGraceMs: 30, scryptN: 1024, guestRanked: true, matchmakeMs: 15, aiFillMs: 100, reconnectMs: 2000, signupMax: 100000, ...over }
  const server = new GameServer(cfg)
  const port = await server.listen()
  const url = `ws://127.0.0.1:${port}/ws`
  const bots: Bot[] = []
  const raws: Raw[] = []
  const h: Harness = {
    server, url, http: `http://127.0.0.1:${port}`, dir,
    bot: (o = {}) => { const b = new Bot({ url, ...o }); bots.push(b); return b },
    stop: async () => { for (const b of bots) b.close(); for (const r of raws) r.close(); await server.close(); rmSync(dir, { recursive: true, force: true }) },
  }
  harnessRaws.set(h, raws)
  return h
}
const harnessRaws = new WeakMap<Harness, Raw[]>()

/** A bare socket: every message received is kept, as text and parsed. */
export class Raw {
  ws: WebSocket
  msgs: ServerMsg[] = []
  texts: string[] = []
  closed = false
  closeCode = 0
  private waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = []
  constructor(url: string, opts: { origin?: string } = {}) {
    this.ws = new WebSocket(url, opts.origin ? { origin: opts.origin } : {})
    this.ws.on('message', (d) => {
      const text = String(d)
      this.texts.push(text)
      const m = JSON.parse(text) as ServerMsg
      this.msgs.push(m)
      if (m.t === 'pong') this.send({ t: 'ack', n: m.n })
      this.waiters = this.waiters.filter((w) => { if (w.pred(m)) { w.resolve(m); return false } return true })
    })
    this.ws.on('close', (code) => { this.closed = true; this.closeCode = code })
    this.ws.on('error', () => { this.closed = true })
  }
  open(): Promise<void> { return new Promise((res, rej) => { this.ws.once('open', () => res()); this.ws.once('error', rej); this.ws.once('unexpected-response', (_q, r) => rej(new Error(`HTTP ${r.statusCode}`))) }) }
  send(m: ClientMsg | Record<string, unknown>): void { this.ws.send(JSON.stringify(m)) }
  sendText(s: string | Buffer): void { this.ws.send(s) }
  /** The next message of a type (or matching a test) that arrives after this call or already has. */
  next<T extends ServerMsg['t']>(t: T, pred: (m: ServerMsgOf<T>) => boolean = () => true, fromIndex = 0, ms = 20000): Promise<ServerMsgOf<T>> {
    const ok = (m: ServerMsg): boolean => m.t === t && pred(m as ServerMsgOf<T>)
    const have = this.msgs.slice(fromIndex).find(ok)
    if (have) return Promise.resolve(have as ServerMsgOf<T>)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${t} message within ${ms} ms`)), ms)
      this.waiters.push({ pred: ok, resolve: (m) => { clearTimeout(timer); resolve(m as ServerMsgOf<T>) } })
    })
  }
  async hello(token?: string, films = false): Promise<ServerMsgOf<'welcome'>> { const i = this.msgs.length; this.send({ t: 'hello', v: PROTOCOL_VERSION, ...(token ? { token } : {}), ...(films ? { films: true } : {}) }); return this.next('welcome', () => true, i) }
  /** hello, guest, starter: a Commander ready to queue. */
  async ready(starter = 'concord', films = false): Promise<{ token: string; deck: ServerMsgOf<'profile'>['profile']['decks'][number]['deck'] }> {
    await this.hello(undefined, films)
    this.send({ t: 'guest' })
    const auth = await this.next('auth')
    this.send({ t: 'chooseStarter', id: starter })
    const p = await this.next('profile')
    return { token: auth.token, deck: p.profile.decks[0]!.deck }
  }
  close(): void { try { this.ws.terminate() } catch { /* already gone */ } }
}
export async function raw(h: Harness, opts: { origin?: string } = {}): Promise<Raw> {
  const r = new Raw(h.url, opts)
  harnessRaws.get(h)?.push(r)
  await r.open()
  return r
}
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
export async function until(cond: () => boolean, ms = 20000, what = 'condition'): Promise<void> {
  const t0 = Date.now()
  while (!cond()) { if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`); await sleep(5) }
}
