// The shared protocol pieces (deltas, message schema, timing judgement) and the browser network client against a real server.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { netView } from '../../server/match'
import { db, starters } from '../../server/profile'
import type { MatchDriver } from '../../src/client/driver'
import { advance, aiCommands, createMatch, hashState, seedRng, view } from '../../src/engine'
import type { InputCommand, State } from '../../src/engine'
import { defaultServerUrl, NetClient, NetError, TOKEN_KEY, type SocketLike, type StorageLike } from '../../src/net/client'
import { diff, patch, type Patch } from '../../src/net/delta'
import { cleanCommand, isDeckShape, judgeTiming, parseClientMsg, pressAtFor, PROTOCOL_VERSION } from '../../src/net/protocol'
import { startTestServer, until, type Harness } from '../server/helpers'

describe('net: view deltas', () => {
  it('diff then patch reproduces every value and shares what did not change', () => {
    const a = { n: 1, s: 'x', list: [1, { k: 1 }, 3], keep: { deep: [1, 2] }, gone: true, nil: null }
    const b = { n: 2, s: 'x', list: [1, { k: 2 }], keep: a.keep, added: { z: 1 }, nil: null }
    const p = diff(a, b)
    const out = patch(a, p) as typeof b
    expect(out).toEqual(b)
    expect(out.keep).toBe(a.keep)
    expect(diff(a, a)).toBeNull()
    expect(diff(a, JSON.parse(JSON.stringify(a)))).toBeNull()
    expect(patch(a, null)).toBe(a)
    expect(patch([1, 2], diff([1, 2], [1, 2, 3, 4]))).toEqual([1, 2, 3, 4])
    expect(patch({ a: [1] }, diff({ a: [1] }, { a: { b: 1 } }))).toEqual({ a: { b: 1 } })
    expect(() => patch(5, { o: {} })).toThrow()
    expect(() => patch({}, { a: {}, n: 1 })).toThrow()
  })

  it('a whole AI match streamed as deltas (through JSON) keeps the client view hash equal to the server view hash', () => {
    let s = createMatch({ seed: 7, env: 'storm', decks: { A: starters.concord!, B: starters.league! }, cards: db })
    let ra = seedRng(1), rb = seedRng(2)
    let last = netView(s, 'B')
    let client = JSON.parse(JSON.stringify(last)) as State
    let bytes = 0, ticks = 0
    while (!s.ended && ticks < 1500) {
      const a = aiCommands(view(s, 'A'), 'A', 'normal', ra); ra = a.rngState
      const b = aiCommands(view(s, 'B'), 'B', 'normal', rb); rb = b.rngState
      s = advance(s, [...a.commands.map((c) => ({ ...c, side: 'A' }) as InputCommand), ...b.commands.map((c) => ({ ...c, side: 'B' }) as InputCommand)]).state
      const nv = netView(s, 'B')
      const wire = JSON.stringify(diff(last, nv))
      bytes += wire.length
      client = patch(client, JSON.parse(wire) as Patch | null) as State
      last = nv
      ticks++
      if (ticks % 100 === 0) expect(hashState(client)).toBe(hashState(nv))
    }
    expect(hashState(client)).toBe(hashState(netView(s, 'B')))
    expect(client.log).toEqual([])
    // a delta is a small fraction of a full view
    expect(bytes / ticks).toBeLessThan(JSON.stringify(last).length / 4)
  })
})

describe('net: protocol schema', () => {
  it('rebuilds known messages from known fields and refuses everything else', () => {
    expect(parseClientMsg({ t: 'hello', v: PROTOCOL_VERSION, extra: 1 })).toEqual({ t: 'hello', v: PROTOCOL_VERSION })
    expect(parseClientMsg({ t: 'cmd', seq: 1, c: { type: 'launch', slot: 0, lane: 1, pos: 12, lat: -0.5 } })).toEqual({ t: 'cmd', seq: 1, c: { type: 'launch', slot: 0, lane: 1, pos: 12, lat: -0.5 } })
    for (const bad of [null, 1, 'x', [], {}, { t: 1 }, { t: 'hello' }, { t: 'hello', v: 1.5 }, { t: 'cmd', seq: -1, c: { type: 'relocate', slot: 0 } }, { t: 'cmd', seq: 1, c: { type: 'launch', slot: 0, lane: 2, pos: 1 } },
      { t: 'cmd', seq: 1, c: { type: 'launch', slot: 0, lane: 0, pos: Infinity } }, { t: 'cmd', seq: 1, c: { type: 'launch', slot: 0, lane: 0, depth: 'forward' } }, { t: 'promptAnswer', id: 'x' }, { t: 'promptAnswer', id: 1.5 },
      { t: 'queue', mode: 'pro', deck: starters.concord }, { t: 'roomJoin', code: '', deck: starters.concord }, { t: 'register', name: 'a'.repeat(100), pass: 'x' }, { t: 'saveDeck', deck: { id: 'bad id!', name: 'n', deck: starters.concord } }])
      expect(parseClientMsg(bad)).toBeNull()
    // commands a client may never send directly, and commands that carry anything extra (a side, a timing)
    expect(cleanCommand({ type: 'strike', slot: 0, timing: 'perfect' })).toBeNull()
    expect(cleanCommand({ type: 'brace', timing: 'perfect' })).toBeNull()
    expect(cleanCommand({ type: 'relocate', slot: 0, side: 'B' })).toBeNull()
    expect(cleanCommand({ type: 'tactic', slot: 'main', lane: 0, point: 40 })).toEqual({ type: 'tactic', slot: 'main', lane: 0, point: 40 })
    expect(isDeckShape(starters.dominion)).toBe(true)
    expect(isDeckShape({ sorties: Array.from({ length: 50 }, () => ({ rig: 'a', operator: 'b' })), tactics: {} })).toBe(false)
    expect(isDeckShape({ sorties: [{ rig: 'a', operator: 'b', x: 1 }], tactics: {} })).toBe(false)
  })

  it('judges a press by where it lands in the ring: late or early is a miss', () => {
    const ring = { sweet: 0.78, perfect: 0.07, good: 0.17 }
    expect(judgeTiming(780, 1000, ring)).toBe('perfect')
    expect(judgeTiming(849, 1000, ring)).toBe('perfect')
    expect(judgeTiming(900, 1000, ring)).toBe('good')
    expect(judgeTiming(620, 1000, ring)).toBe('good')
    expect(judgeTiming(100, 1000, ring)).toBe('miss')
    expect(judgeTiming(990, 1000, ring)).toBe('miss')
    expect(judgeTiming(1001, 1000, ring)).toBe('miss')
    expect(judgeTiming(-5, 1000, ring)).toBe('miss')
    for (const t of ['perfect', 'good', 'miss'] as const) expect(judgeTiming(pressAtFor(t, 1300, ring), 1300, ring)).toBe(t)
  })

  it('picks the server address from the page address', () => {
    expect(defaultServerUrl({ protocol: 'http:', hostname: 'localhost', port: '5290' })).toBe('ws://localhost:5295/ws')
    expect(defaultServerUrl({ protocol: 'http:', hostname: '192.168.1.20', port: '5295' })).toBe('ws://192.168.1.20:5295/ws')
    expect(defaultServerUrl({ protocol: 'http:', hostname: 'localhost', port: '6000' })).toBe('ws://localhost:6000/ws')
    // a hosted page behind an HTTPS front: the same host, the default port, a secure socket
    expect(defaultServerUrl({ protocol: 'https:', hostname: 'play.example.test', port: '' })).toBe('wss://play.example.test/ws')
  })
})

describe('net: the browser client against a real server', () => {
  let h: Harness
  const sockets: WebSocket[] = []
  /** `ws` sockets, kept so the test can cut a connection the way a network drop would */
  const Sock = class extends WebSocket { constructor(url: string) { super(url); sockets.push(this) } } as unknown as new (url: string) => SocketLike
  const memory = (): StorageLike & { data: Map<string, string> } => { const data = new Map<string, string>(); return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v) }, removeItem: (k) => { data.delete(k) } } }
  beforeAll(async () => { h = await startTestServer({ tickMs: 20, maxCatchUp: 1 }) })
  afterAll(async () => { await h.stop() })

  it('connects, signs in, keeps its token, measures latency, and gets typed errors', async () => {
    const store = memory()
    const c = new NetClient({ url: h.url, socket: Sock, storage: store, pingMs: 30 })
    const statuses: string[] = []
    c.on('status', (s) => statuses.push(s))
    await c.connect()
    expect(c.status).toBe('online')
    expect(c.info?.reconnectMs).toBe(h.server.cfg.reconnectMs)
    expect(c.signedIn).toBe(false)
    await expect(c.login('Nobody', 'whatever it is')).rejects.toMatchObject({ code: 'auth' })
    const p = await c.register('Net Tester', 'a long passphrase')
    expect(p.name).toBe('Net Tester')
    expect(store.data.get(TOKEN_KEY)).toContain('token')
    expect(store.data.get(TOKEN_KEY)).not.toContain('passphrase')
    await expect(c.queue('casual', starters.concord!)).rejects.toBeInstanceOf(NetError)
    const p2 = await c.chooseStarter('league')
    expect(p2.decks).toHaveLength(1)
    await expect(c.saveDeck({ id: 'mine', name: 'Copy', deck: p2.decks[0]!.deck }, true)).resolves.toMatchObject({ selectedDeck: 'mine' })
    await expect(c.craft('R1-001')).rejects.toMatchObject({ code: 'reward' })
    expect(await c.leaderboard()).toEqual([])
    await until(() => c.latencyMs > 0, 3000, 'a latency sample')
    expect(c.latencyMs).toBeLessThan(150)
    expect(statuses).toContain('online')
    // a second client with the same storage resumes the session without a passphrase
    c.close()
    const d = new NetClient({ url: h.url, socket: Sock, storage: store, reconnect: false })
    await d.connect()
    expect(d.profile?.name).toBe('Net Tester')
    await d.logout()
    expect(store.data.has(TOKEN_KEY)).toBe(false)
    d.close()
  })

  it('reconnects with backoff after a drop and is put back into its match with a fresh snapshot', async () => {
    const a = new NetClient({ url: h.url, socket: Sock, storage: memory(), pingMs: 50 })
    const b = new NetClient({ url: h.url, socket: Sock, storage: memory(), pingMs: 50 })
    await Promise.all([a.connect(), b.connect()])
    await a.guest('Alpha'); await b.guest('Bravo')
    const da = (await a.chooseStarter('concord')).decks[0]!.deck, dbk = (await b.chooseStarter('dominion')).decks[0]!.deck
    const code = await a.createRoom(da)
    expect(a.roomCode).toBe(code)
    await b.joinRoom(code, dbk)
    const ma = await a.nextMatch(), mb = await b.nextMatch()
    expect(ma.matchId).toBe(mb.matchId)
    expect(ma.side).not.toBe(mb.side)
    // the driver has the local sim's shape: check, submit, onTick(state, events, prev)
    const driver: MatchDriver = ma
    expect(driver.canHold).toBe(false)
    expect(driver.run(0.1)).toBe(0)
    expect(driver.snapshot()).toBeNull()
    let ticks = 0
    ma.onTick = (state, _events, prev) => { ticks++; expect(state.tick).toBeGreaterThanOrEqual(prev.tick) }
    expect(ma.check({ type: 'launch', slot: 0, lane: 0, pos: 500 })).toBe('pos out of range')
    expect(ma.submit({ type: 'launch', slot: 0, lane: 0, pos: 500 })).toBe('pos out of range')
    expect(ma.submit({ type: 'launch', slot: 0, lane: 0, pos: 12 })).toBeNull()
    expect(ma.strike(0)).not.toBeNull()
    await until(() => ma.state.sides[ma.side].sorties[0]!.status === 'field', 5000, 'the launch to show in the view')
    expect(ma.alpha()).toBeGreaterThanOrEqual(0)
    expect(ticks).toBeGreaterThan(0)
    // the opponent sees it too, and no hash check has failed on either end
    await until(() => mb.state.sides[ma.side].sorties[0]!.status === 'field', 5000, 'the opponent view')
    // cut A's connection as a network drop would
    const before = ma.tick
    for (const s of sockets) if (s.readyState === WebSocket.OPEN && s === (a as unknown as { ws: WebSocket }).ws) s.terminate()
    await until(() => a.status === 'offline', 3000, 'the drop to be noticed')
    await until(() => !mb.opponentConnected, 3000, 'the opponent to be told')
    await until(() => a.status === 'online' && mb.opponentConnected, 8000, 'the reconnect')
    expect(a.match).toBe(ma)
    await until(() => ma.tick > before + 3, 5000, 'ticks after the reconnect')
    expect(ma.state.sides[ma.side].sorties[0]!.status).toBe('field')
    ma.concede()
    await until(() => ma.end !== null && mb.end !== null, 5000, 'the match to end')
    expect(mb.end!.outcome).toBe('win')
    expect(ma.desyncs + mb.desyncs).toBe(0)
    expect(ma.stats[ma.side].launches).toBe(1)
    expect(b.profile?.history).toHaveLength(1)
    a.close(); b.close()
  })
})
