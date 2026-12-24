// Online play, client side: the seat mirror, the network driver over a fake match, the online store and screens
// over a fake net client. No server and no browser here (the two-browser run is tests/e2e/client-online.spec.ts).
import { OnlineMissions } from '../../src/client/screens/OnlineMissions'
import tuningJson from '../../src/data/tuning.json'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, starters, starterIds } from '../../src/client/data'
import { MatchSim } from '../../src/client/sim'
import { emptyStats } from '../../src/client/stats'
import { mirrorCommand, mirrorEvents, mirrorState, mirrorStats } from '../../src/client/online/mirror'
import { OnlineDriver, type NetMatchLike, type NetPrompt } from '../../src/client/online/onlineDriver'
import { candidates, deckProblem, onlineDriver, probeServer, resetOnline, serverBase, setNetFactory, setOnlineHost, usableDecks, useOnline, wsUrl, type MatchEndInfo, type NetMatchInfo, type OnlineNet } from '../../src/client/online/store'
import { Online } from '../../src/client/screens/Online'
import { OnlineResult } from '../../src/client/screens/OnlineResult'
import { OnlineDeck } from '../../src/client/screens/OnlineDeck'
import { freshSave, type MatchMeta } from '../../src/client/save'
import { checkCommand, hashState, legalCommands, query, type Command, type GameEvent, type Setup, type State } from '../../src/engine'
import { NetError } from '../../src/net/client'
import type { Profile } from '../../src/net/protocol'

const setup = (seed = 7): Setup => ({ seed, env: 'orbit', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[1]!]! }, cards: db })
const LEN = (tuningJson as unknown as Record<string, number>)['field.length']! // never a literal: the field is rescaled by balance passes

describe('seat mirror', () => {
  const sim = MatchSim.start(setup(21), 'hard', 9)
  sim.autopilot = true
  const states: State[] = []
  const events: GameEvent[] = []
  sim.onTick = (s, ev) => { if (s.tick % 40 === 0) states.push(s); events.push(...ev) }
  sim.advanceSeconds(120)

  it('mirroring twice gives the same state back', () => {
    expect(states.length).toBeGreaterThan(10)
    // len - (len - x) can differ from x in the last bit: numbers are compared within a hair, everything else exactly
    const diffs: string[] = []
    const walk = (a: unknown, b: unknown, p: string): void => {
      if (diffs.length > 5) return
      if (typeof a === 'number' && typeof b === 'number') { if (Math.abs(a - b) > 1e-9) diffs.push(`${p}: ${a} / ${b}`); return }
      if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${p}.${k}`)
        return
      }
      if (a !== b) diffs.push(`${p}: ${JSON.stringify(a)} / ${JSON.stringify(b)}`)
    }
    for (const s of states) walk(s, mirrorState(mirrorState(s)), `tick ${s.tick}`)
    expect(diffs).toEqual([])
  })
  it('side B on the real field is side A on the mirrored one: same units, hull and gauges', () => {
    for (const s of states) {
      const m = mirrorState(s)
      expect(m.sides.A.sorties.map((u) => u.def.rigId)).toEqual(s.sides.B.sorties.map((u) => u.def.rigId))
      expect(m.sides.A.carrier.hp).toBe(s.sides.B.carrier.hp)
      expect(query.gauge(m, 'A')).toBeCloseTo(query.gauge(s, 'B'), 9)
      expect(query.strikeGauge(m, 'A')).toEqual(query.strikeGauge(s, 'B'))
      const fa = query.fieldLayout(m).A, fb = query.fieldLayout(s).B
      expect(fa.carrier.x).toBeCloseTo(LEN - fb.carrier.x, 9)
      for (const u of s.sides.B.sorties) if (u.status === 'field') expect(m.sides.A.sorties[u.slot]!.x).toBeCloseTo(LEN - u.x, 9)
    }
  })
  it('a command is legal on the mirrored view exactly when its mirror is legal for the real seat', () => {
    let n = 0
    for (const s of states) {
      const m = mirrorState(s)
      const cmds: Command[] = [...legalCommands(s, 'B'), { type: 'ability', slot: 0, point: 30 }, { type: 'ability', slot: 1, point: 71, lane: 1 }, { type: 'tactic', slot: 'main', lane: 0, point: 12 }, { type: 'launch', slot: 2, lane: 1, pos: 44 }, { type: 'relocate', slot: 3 }]
      for (const c of cmds) {
        const real = checkCommand(s, 'B', c)
        let mc = mirrorCommand(c, LEN), seen = checkCommand(m, 'A', mc)
        if (seen !== real && mc.type === 'ability' && typeof mc.point === 'number') {
          // a point exactly on the edge of an ability's range: `length - x` leaves float dust now that positions are
          // fractions, so the verdict may differ by that dust. A hair inside the edge it must agree.
          const ux = m.sides.A.sorties[mc.slot]!.x
          mc = { ...mc, point: mc.point + Math.sign(ux - mc.point) * 1e-9 }; seen = checkCommand(m, 'A', mc)
        }
        expect(seen, JSON.stringify(c) + ' tick ' + s.tick).toBe(real); n++
      }
    }
    expect(n).toBeGreaterThan(50)
  })
  it('events swap sides and positions, and a command maps back to itself', () => {
    const m = mirrorEvents(events, LEN)
    expect(m.length).toBe(events.length)
    for (let i = 0; i < events.length; i++) {
      const a = events[i] as unknown as { side?: string; point?: number }, b = m[i] as unknown as { side?: string; point?: number }
      if (a.side === 'A' || a.side === 'B') expect(b.side).toBe(a.side === 'A' ? 'B' : 'A')
      if (typeof a.point === 'number') expect(b.point).toBeCloseTo(LEN - a.point, 9)
    }
    const c: Command = { type: 'ability', slot: 1, point: 37, lane: 0 }
    expect(mirrorCommand(mirrorCommand(c, LEN), LEN)).toEqual(c)
    expect(mirrorCommand({ type: 'launch', slot: 0, lane: 1, pos: 20 }, LEN)).toEqual({ type: 'launch', slot: 0, lane: 1, pos: 20 })
  })
})

// ---- a fake network match and a fake net client -------------------------------------------------------------------
function fakeMatch(seat: 'A' | 'B'): NetMatchInfo & { sent: Command[]; strikes: number[]; joints: [number, number][]; presses: string[]; conceded: boolean; push(n: number): void; fire: { prompt(p: NetPrompt): void; end(m: MatchEndInfo): void; opp(c: boolean, g: number): void } } {
  const sim = MatchSim.start(setup(5), 'normal', 3)
  const m = {
    matchId: 'm1', mode: 'room' as const, side: seat, hz: 10, stats: emptyStats(), held: false, ended: false, end: null as MatchEndInfo | null,
    you: { name: 'Vale', tier: 'bronze', step: 1, rating: 1000, level: 2, ai: false }, opponent: { name: 'Okoro', tier: 'bronze', step: 2, rating: 1040, level: 3, ai: false },
    opponentConnected: true, opponentGraceMs: 0,
    state: sim.state, onTick: null, onPrompt: null, onPromptResult: null, onReject: null, onOpponent: null, onEnd: null,
    sent: [] as Command[], strikes: [] as number[], joints: [] as [number, number][], presses: [] as string[], conceded: false,
    check(c: Command) { return checkCommand(m.state, seat, c) },
    submit(c: Command) { const no = checkCommand(m.state, seat, c); if (no === null) m.sent.push(c); return no },
    strike(slot: number, partner?: number) { if (partner === undefined) m.strikes.push(slot); else m.joints.push([slot, partner]); return null },
    press(kind?: string) { m.presses.push(kind ?? ''); return true },
    concede() { m.conceded = true },
    dispose() {},
    push(n: number) { for (let i = 0; i < n; i++) { const prev = sim.state; let ev: GameEvent[] = []; sim.onTick = (_s, e) => { ev = e }; sim.advanceSeconds(0.1); m.state = sim.state; (m.onTick as ((s: State, e: GameEvent[], p: State) => void) | null)?.(sim.state, ev, prev) } },
    fire: {
      prompt(p: NetPrompt) { (m.onPrompt as ((p: NetPrompt) => void) | null)?.(p) },
      end(e: MatchEndInfo) { m.end = e; (m as { ended: boolean }).ended = true; (m.onEnd as unknown as ((e: MatchEndInfo) => void) | null)?.(e) },
      opp(c: boolean, g: number) { (m.onOpponent as ((c: boolean, g: number) => void) | null)?.(c, g) },
    },
  }
  return m as unknown as ReturnType<typeof fakeMatch>
}

describe('network driver', () => {
  it('presents a side-B seat as side A and sends commands back in the seat\'s own terms', () => {
    const net = fakeMatch('B')
    const d = new OnlineDriver(net)
    expect(d.side).toBe('A'); expect(d.seat).toBe('B'); expect(d.canHold).toBe(false)
    expect(d.state.sides.A.sorties.map((u) => u.def.rigId)).toEqual(net.state.sides.B.sorties.map((u) => u.def.rigId))
    const seen: number[] = []
    d.onTick = (s, _e, prev) => { seen.push(s.tick); expect(prev.tick).toBe(s.tick - 1); expect(s.sides.A.carrier.max).toBe(net.state.sides.B.carrier.max) }
    net.push(30)
    expect(seen.length).toBe(30)
    let launch = legalCommands(d.state, 'A').find((c) => c.type === 'launch')
    for (let i = 0; i < 300 && !launch; i++) { net.push(1); launch = legalCommands(d.state, 'A').find((c) => c.type === 'launch') }
    if (!launch) throw new Error('no launch became legal')
    expect(d.check(launch)).toBeNull()
    expect(d.submit(launch)).toBeNull()
    expect(net.sent).toEqual([launch]) // launch depth is measured from the owner's own Carrier: unchanged
    d.submit({ type: 'tactic', slot: 'main', lane: 0, point: 20 })
    const t = net.sent.find((c) => c.type === 'tactic')
    if (t && t.type === 'tactic') expect(t.point).toBe(80)
    expect(d.run()).toBe(0); expect(d.snapshot()).toBeNull()
  })
  it('a side-A seat passes through untouched', () => {
    const net = fakeMatch('A')
    const d = new OnlineDriver(net)
    expect(d.state).toBe(net.state)
    net.push(3)
    expect(d.state).toBe(net.state)
  })
  it('JOINT-1 OVERDRIVE-1 online: a Joint Strike goes out as a Strike request with its partner, Overdrive as a plain command', () => {
    const net = fakeMatch('B')
    const d = new OnlineDriver(net)
    expect(d.remote.strike(1, 3)).toBeNull()
    expect(net.joints).toEqual([[1, 3]]); expect(net.strikes).toEqual([])
    expect(d.remote.strike(2)).toBeNull(); expect(net.strikes).toEqual([2])
    // before Surge the mirrored view refuses Overdrive with the engine's reason, and nothing is sent
    expect(d.check({ type: 'overdrive' })).toBe('not unlocked')
    expect(d.submit({ type: 'overdrive' })).toBe('not unlocked'); expect(net.sent).toEqual([])
    // the plate reads the same query on the mirrored view as the seat's own
    expect(query.overdrive(d.state, 'A')).toEqual(query.overdrive(net.state, 'B'))
  })
  it('JOINT-1 online: a ring the server marks with a partner reaches the match screen as a Joint Strike ring, a plain ring without', () => {
    const net = fakeMatch('B')
    const d = new OnlineDriver(net)
    const got: (number | undefined)[] = []
    d.remote.onPrompt = (p) => got.push(p.partner)
    net.fire.prompt({ id: 1, kind: 'brace', slot: 2, name: 'Lance', partner: 4, durationMs: 1300, ring: { sweet: 0.78, perfect: 0.07, good: 0.17 } })
    net.fire.prompt({ id: 2, kind: 'brace', slot: 2, name: 'Lance', durationMs: 1300, ring: { sweet: 0.78, perfect: 0.07, good: 0.17 } })
    expect(got).toEqual([4, undefined])
  })
  it('passes the server\'s rings, the opponent status and the end through the remote hooks', () => {
    const net = fakeMatch('B')
    const d = new OnlineDriver(net)
    const got: string[] = []
    d.remote.onPrompt = (p) => got.push(`prompt:${p.kind}:${p.durationMs}`)
    d.remote.onOpponent = (c, g) => got.push(`opp:${c}:${g}`)
    d.remote.onEnd = (e) => got.push(`end:${e.outcome}:${e.reason}`)
    expect(d.remote.strike(2)).toBeNull(); expect(net.strikes).toEqual([2])
    net.fire.prompt({ id: 1, kind: 'strike', slot: 2, name: 'Lance', durationMs: 1300, ring: { sweet: 0.78, perfect: 0.07, good: 0.17 } })
    d.remote.press('strike'); expect(net.presses).toEqual(['strike'])
    net.fire.opp(false, 60000)
    d.remote.concede(); expect(net.conceded).toBe(true)
    net.fire.end(endInfo('loss', 'concede'))
    expect(got).toEqual(['prompt:strike:1300', 'opp:false:60000', 'end:loss:concede'])
    expect(d.ended).toBe(true)
  })
  it('the autopilot plays the seat through the same commands', () => {
    const net = fakeMatch('B')
    const d = new OnlineDriver(net)
    d.autopilot = true
    net.push(120)
    expect(net.sent.some((c) => c.type === 'launch')).toBe(true)
    d.dispose()
  })
  it('the autopilot does not repeat a command the server has not answered yet (each repeat was a rejection and a toast)', () => {
    const net = fakeMatch('A')
    const d = new OnlineDriver(net)
    d.autopilot = true
    // the server is slow: the same state comes round again and again, and every command is taken without the state changing
    const keys: string[] = []
    ;(net as unknown as { submit(c: Command): string | null }).submit = (c) => { keys.push(c.type + ':' + ('slot' in c ? c.slot : '')); return null }
    const tick = net.onTick as unknown as (s: State, e: GameEvent[], p: State) => void
    for (let i = 0; i < 9; i++) tick(net.state, [], net.state)
    expect(keys.length).toBeGreaterThan(0)
    expect(new Set(keys).size).toBe(keys.length)
    d.dispose()
  })
})

// ---- the store ---------------------------------------------------------------------------------------------------------
const starter = starters[starterIds[0]!]!
const cardsOf = (d: typeof starter): Record<string, number> => Object.fromEntries([...d.sorties.flatMap((s) => [s.rig, s.operator]), ...(d.tactics.main ? [d.tactics.main] : []), ...(d.tactics.sub ? [d.tactics.sub] : [])].map((id) => [id, 1]))
const profile = (over: Partial<Profile> = {}): Profile => ({
  id: 'c1', name: 'Vale', guest: false, starter: starterIds[0]!, collection: cardsOf(starter), parts: 40, xp: 30, level: 2, title: 'Ensign',
  decks: [{ id: 'd1', name: 'First deck', deck: starter }, { id: 'd2', name: 'Borrowed', deck: starters[starterIds[1]!]! }], selectedDeck: 'd1', pendingReward: null,
  ranked: { rating: 1000, games: 0, wins: 0, losses: 0, draws: 0, streak: 0, placed: false, tier: 'bronze', step: 1 }, history: [], imported: false, ...over,
} as Profile)
const endInfo = (outcome: 'win' | 'loss' | 'draw', reason = 'carrier', options: string[] | null = null): MatchEndInfo => ({
  matchId: 'm1', mode: 'room', outcome, result: { winner: outcome === 'win' ? 'B' : 'A', reason, seconds: 181, gauges: { A: 12.5, B: 64 } } as MatchEndInfo['result'], rating: null,
  reward: { outcome, xp: 20, levelBefore: 2, levelAfter: 3, granted: null, options, noCard: null },
  profile: profile(options ? { pendingReward: { options, at: 1, enemy: 'Okoro' } } : {}),
})

class FakeNet implements OnlineNet {
  status: OnlineNet['status'] = 'idle'
  profile: Profile | null = null
  info = { reconnectMs: 60000, aiFillMs: 20000, strikeMs: 1300, ring: { sweet: 0.78, perfect: 0.07, good: 0.17 }, lan: true } as unknown as OnlineNet['info']
  latencyMs = 23.4
  match: NetMatchInfo | null = null
  closedWhy: string | null = null
  calls: string[] = []
  seenPass: string[] = []
  private subs = new Map<string, Set<(m: never) => void>>()
  on(type: string, fn: (m: never) => void) { let s = this.subs.get(type); if (!s) this.subs.set(type, (s = new Set())); s.add(fn); return () => { s!.delete(fn) } }
  emit(type: string, m: unknown = {}) { for (const f of this.subs.get(type) ?? []) (f as (m: unknown) => void)(m) }
  async connect() { this.status = 'online'; this.emit('status', 'online') }
  close() { this.status = 'idle' }
  async register(name: string, pass: string) { this.calls.push(`register:${name}`); this.seenPass.push(pass); if (name === 'Taken') throw new NetError('name', 'That name is already enlisted.'); return (this.profile = profile({ name, starter: null, decks: [], selectedDeck: null, collection: {} })) }
  async login(name: string, pass: string) { this.calls.push(`login:${name}`); this.seenPass.push(pass); if (pass !== 'correct horse') throw new NetError('auth', 'Wrong name or passphrase.'); return (this.profile = profile({ name })) }
  async guest(name?: string) { this.calls.push(`guest:${name ?? ''}`); return (this.profile = profile({ name: name ?? 'Guest 41', guest: true, starter: null, decks: [], selectedDeck: null, collection: {} })) }
  async logout() { this.calls.push('logout'); this.profile = null }
  async upgrade(name: string, pass: string) { this.calls.push(`upgrade:${name}`); this.seenPass.push(pass); if (name === 'Taken') throw new NetError('name', 'That name is already enlisted.'); return (this.profile = { ...this.profile!, name, guest: false }) }
  async chooseStarter(id: string) { this.calls.push(`starter:${id}`); return (this.profile = profile({ name: this.profile!.name, guest: this.profile!.guest, starter: id, decks: [{ id: 'd1', name: 'First deck', deck: starters[id]! }], collection: cardsOf(starters[id]!) })) }
  imported: unknown = null
  async importSave(save: unknown) { this.calls.push('import'); this.imported = save; return (this.profile = profile({ imported: true })) }
  async saveDeck(d: Profile['decks'][number], select?: boolean) { this.calls.push(`saveDeck:${d.name}:${select}`); return (this.profile = profile({ decks: [...this.profile!.decks, d], selectedDeck: d.id })) }
  async claimReward(id: string) { this.calls.push(`claim:${id}`); if (!this.profile?.pendingReward?.options.includes(id)) throw new NetError('reward', 'That card is not on offer.'); return (this.profile = profile({ collection: { ...this.profile.collection, [id]: 1 } })) }
  async leaderboard() { this.calls.push('leaders'); return [{ rank: 1, name: 'Okoro', rating: 1180, tier: 'silver', step: 2, games: 9, wins: 6 }, { rank: 2, name: 'Vale', rating: 1000, tier: 'bronze', step: 1, games: 1, wins: 0 }] }
  async queue(mode: string, _d: unknown, fillAi?: boolean) { this.calls.push(`queue:${mode}:${!!fillAi}`) }
  cancelQueue() { this.calls.push('cancelQueue') }
  async createRoom() { this.calls.push('createRoom'); return 'QX7K2M' }
  async joinRoom(code: string) { this.calls.push(`join:${code}`); if (code !== 'QX7K2M') throw new NetError('room', 'No room has that code.') }
  leaveRoom() { this.calls.push('leaveRoom') }
}

describe('online store', () => {
  let net: FakeNet
  let shown: string[]
  let entered: MatchMeta[]
  let store: Map<string, string>
  let health: Record<string, 'json' | 'opaque' | 'down'>
  let clock = 1000
  beforeEach(() => {
    resetOnline()
    net = new FakeNet(); shown = []; entered = []; store = new Map(); health = {}; clock = 1000
    setNetFactory(() => net)
    setOnlineHost({
      enterMatch: (m) => entered.push(m), show: (s) => shown.push(s), now: () => clock,
      location: () => ({ protocol: 'http:', hostname: 'localhost', port: '5290', origin: 'http://localhost:5290' }),
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v) }, removeItem: (k) => { store.delete(k) } },
      fetch: async (url, init) => {
        const h = health[url.replace(/\/health$/, '')] ?? 'down'
        if (h === 'down') throw new Error('refused')
        if (h === 'opaque') { if (init?.mode !== 'no-cors') throw new Error('cors'); return { ok: false, type: 'opaque', json: async () => ({}) } }
        return { ok: true, type: 'basic', json: async () => ({ ok: true, protocol: 1 }) }
      },
    })
  })
  const S = () => useOnline.getState()
  const ready = async (): Promise<void> => { health['http://localhost:5295'] = 'opaque'; await S().probe(); await S().open(); await S().login('Vale', 'correct horse') }

  it('server addresses: bare host, host:port, full address, and the places looked in', () => {
    expect(serverBase('192.168.1.20')).toBe('http://192.168.1.20:5295')
    expect(serverBase('box.local:6000')).toBe('http://box.local:6000')
    expect(serverBase('ws://10.0.0.4:5295/ws')).toBe('http://10.0.0.4:5295')
    expect(serverBase('   ')).toBeNull()
    expect(wsUrl('http://10.0.0.4:5295')).toBe('ws://10.0.0.4:5295/ws')
    expect(candidates({ protocol: 'https:', hostname: 'evilgouki.github.io', port: '', origin: 'https://evilgouki.github.io' }, null)).toEqual(['https://evilgouki.github.io:443', 'http://localhost:5295'])
    expect(candidates({ protocol: 'http:', hostname: 'localhost', port: '5295', origin: 'http://localhost:5295' }, '10.0.0.4')).toEqual(['http://10.0.0.4:5295', 'http://localhost:5295'])
  })
  it('no server: the entry stays shut and nothing else is touched', async () => {
    await S().probe()
    expect(S().reach).toBe('no'); expect(S().server).toBeNull()
    await S().open()
    expect(shown).toEqual([]); expect(net.status).toBe('idle')
  })
  it('finds a server on the page origin first, else on the default port (an answer without CORS headers counts)', async () => {
    health['http://localhost:5295'] = 'opaque'
    await S().probe()
    expect(S().reach).toBe('yes'); expect(S().server).toBe('http://localhost:5295')
    health['http://localhost:5290'] = 'json'
    await S().probe()
    expect(S().server).toBe('http://localhost:5290')
    expect(await probeServer('http://nowhere:1', async () => { throw new Error('x') })).toBe(false)
    expect(await probeServer('http://x:1', async () => ({ ok: true, json: async () => ({ hello: 1 }) }))).toBe(false)
  })
  it('a manual address is kept in its own key, and a wrong one says so', async () => {
    health['http://10.0.0.4:5295'] = 'json'
    await S().setManual('10.0.0.4')
    expect(S().server).toBe('http://10.0.0.4:5295'); expect(store.get('bl-server')).toBe('http://10.0.0.4:5295'); expect(S().error).toBeNull()
    await S().setManual('10.0.0.9')
    expect(S().error).toMatch(/No match server answered/)
    await S().setManual('not an address!!')
    expect(S().error).toMatch(/not a server address/)
  })
  it('sign in, a wrong passphrase, sign up, guest and sign out; the passphrase is never kept', async () => {
    health['http://localhost:5295'] = 'json'
    await S().probe(); await S().open()
    expect(shown).toEqual(['online']); expect(S().status).toBe('online'); expect(S().view).toBe('account')
    await S().login('Vale', 'wrong one!')
    expect(S().error).toBe('Wrong name or passphrase.'); expect(S().profile).toBeNull()
    await S().login('Vale', 'correct horse')
    expect(S().profile?.name).toBe('Vale'); expect(S().view).toBe('lobby'); expect(S().deckId).toBe('d1'); expect(S().error).toBeNull()
    await S().logout()
    expect(S().profile).toBeNull(); expect(S().view).toBe('account')
    await S().register('Taken', 'a long passphrase')
    expect(S().error).toBe('That name is already enlisted.')
    await S().register('Moss', 'a long passphrase')
    expect(S().view).toBe('starter')
    await S().chooseStarter(starterIds[1]!)
    expect(S().view).toBe('lobby'); expect(S().profile?.decks.length).toBe(1)
    await S().logout(); await S().guest()
    expect(S().profile?.guest).toBe(true); expect(S().view).toBe('starter')
    expect(net.seenPass.length).toBe(4)
    const dump = JSON.stringify(S()) + JSON.stringify([...store])
    for (const p of net.seenPass) expect(dump).not.toContain(p)
  })
  it('the local save is offered as a claim without the match in progress or the generator state', async () => {
    health['http://localhost:5295'] = 'json'
    await S().probe(); await S().open(); await S().guest('Vale')
    const save = { ...freshSave(), commander: 'Vale', starter: starterIds[0]!, rewardRng: 99 }
    await S().importLocal(save)
    expect(net.imported).not.toHaveProperty('match'); expect(net.imported).not.toHaveProperty('rewardRng')
    expect((net.imported as { commander: string }).commander).toBe('Vale')
    expect(S().profile?.imported).toBe(true); expect(S().view).toBe('lobby')
  })
  it('only decks that are legal with the server collection can be flown', async () => {
    await ready()
    const p = S().profile!
    expect(usableDecks(p).map((d) => d.id)).toEqual(['d1'])
    expect(deckProblem(p.decks[1]!.deck, p.collection)).toMatch(/not in your online collection/)
    expect(deckProblem({ sorties: [], tactics: {} }, p.collection)).not.toBeNull()
    S().pickDeck('d2') // not usable: queueing still goes through the server, which refuses; the lobby never offers it
    S().pickDeck('d1')
  })
  it('queue, the fill-in AI offer keeps the timer, cancel; a room code, join by code and its errors', async () => {
    await ready()
    await S().queue('ranked')
    expect(S().waiting).toEqual({ kind: 'ranked', since: 1000, fillAi: false })
    clock = 9000
    await S().queue('ranked', true)
    expect(S().waiting).toEqual({ kind: 'ranked', since: 1000, fillAi: true })
    S().cancel()
    expect(S().waiting).toBeNull(); expect(net.calls).toContain('cancelQueue')
    await S().createRoom()
    expect(S().waiting?.code).toBe('QX7K2M'); expect(S().waiting?.kind).toBe('room')
    S().cancel(); expect(net.calls).toContain('leaveRoom')
    await S().joinRoom('aaaaaa')
    expect(S().error).toBe('No room has that code.')
    await S().joinRoom(' qx7k2m ')
    expect(net.calls).toContain('join:QX7K2M'); expect(S().error).toBeNull()
    await S().loadLeaders()
    expect(S().leaders?.[0]?.name).toBe('Okoro')
  })
  it('a match start opens the match screen on the network driver; the end shows the result, and the pick goes to the server', async () => {
    await ready()
    await S().createRoom()
    net.match = fakeMatch('B')
    net.emit('matchStart')
    expect(entered.length).toBe(1)
    expect(entered[0]!.online).toEqual({ you: 'Vale', opponent: 'Okoro', mode: 'room', ai: false })
    expect(entered[0]!.enemyName).toBe('Okoro'); expect(entered[0]!.deckName).toBe('First deck')
    expect(S().waiting).toBeNull(); expect(S().inMatch).toBe(true)
    expect(onlineDriver()?.seat).toBe('B')
    const three = Object.keys(db.rigs).filter((id) => !(id in S().profile!.collection)).slice(0, 3)
    const end = endInfo('win', 'carrier', three)
    ;(net.match as unknown as { end: MatchEndInfo }).end = end
    net.profile = end.profile
    S().finishMatch()
    expect(shown.at(-1)).toBe('onlineResult'); expect(S().inMatch).toBe(false); expect(onlineDriver()).toBeNull()
    expect(S().last?.end.outcome).toBe('win'); expect(S().profile?.pendingReward?.options).toEqual(three)
    await S().claim('not-a-card')
    expect(S().error).toBe('That card is not on offer.'); expect(S().last?.claimed).toBeNull()
    await S().claim(three[1]!)
    expect(S().last?.claimed).toBe(three[1]); expect(S().profile?.pendingReward).toBeNull(); expect(S().profile?.collection[three[1]!]).toBe(1)
    S().toLobby()
    expect(shown.at(-1)).toBe('online'); expect(S().last).toBeNull()
  })
  it('a dropped connection is shown and a kick signs the Commander out', async () => {
    await ready()
    net.status = 'offline'; net.emit('status', 'offline')
    expect(S().status).toBe('offline')
    net.status = 'online'; net.emit('status', 'online')
    expect(S().status).toBe('online'); expect(S().profile?.name).toBe('Vale')
    net.closedWhy = 'Signed in from another window.'; net.emit('kicked')
    expect(S().profile).toBeNull(); expect(S().closedWhy).toBe('Signed in from another window.')
  })

  // ---- screens (rendered to markup: no browser) ----
  // rendering to markup reads a store's initial state: point it at the live one
  const html = (el: Parameters<typeof renderToStaticMarkup>[0]): string => { Object.assign(useOnline.getInitialState(), useOnline.getState()); return renderToStaticMarkup(el) }
  it('the account screen has sign in, new Commander and guest, and a passphrase field that is a password input', async () => {
    health['http://localhost:5295'] = 'json'
    await S().probe(); await S().open()
    const h = html(createElement(Online))
    expect(h).toContain('data-testid="account"'); expect(h).toContain('data-testid="acct-guest"'); expect(h).toContain('type="password"')
    expect(h).toContain('Online profile'); expect(h).toContain('Not signed in')
  })
  it('the first-deck screen shows the three starters and the server\'s import rule', async () => {
    health['http://localhost:5295'] = 'json'
    await S().probe(); await S().open(); await S().guest()
    const h = html(createElement(Online))
    for (const k of starterIds) expect(h).toContain(`data-testid="ostarter-${k}"`)
    expect(h).toContain('up to 10 other cards'); expect(h).toContain('up to 200 Parts'); expect(h).toContain('level 5')
  })
  it('a guest finds Ranked closed with the reason, and becomes a Commander with a name and passphrase that is never kept', async () => {
    await ready()
    useOnline.setState({ profile: { ...S().profile!, guest: true } })
    let h = html(createElement(Online))
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*data-testid="queue-ranked"/); expect(h).toContain('Closed to guests'); expect(h).toContain('data-testid="guest-upgrade-open"')
    expect(h).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="queue-casual"/)
    await S().upgrade('Taken', 'a long passphrase')
    expect(S().error).toContain('already enlisted'); expect(S().profile?.guest).toBe(true)
    await S().upgrade('Vale Two', 'a long passphrase')
    expect(S().profile?.guest).toBe(false); expect(S().profile?.name).toBe('Vale Two')
    expect(JSON.stringify(useOnline.getState())).not.toContain('a long passphrase')
    h = html(createElement(Online))
    expect(h).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="queue-ranked"/); expect(h).not.toContain('guest-upgrade-open')
    // a server that lets guests fly ranked says so, and the button stays open
    useOnline.setState({ profile: { ...S().profile!, guest: true }, info: { ...(S().info as object), guestRanked: true } as never })
    expect(html(createElement(Online))).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="queue-ranked"/)
  })
  it('the lobby lists only usable decks as choosable, shows rank, latency and the queues; waiting shows the code', async () => {
    await ready()
    let h = html(createElement(Online))
    expect(h).toContain('data-testid="lobby"'); expect(h).toContain('data-testid="queue-ranked"'); expect(h).toContain('data-testid="room-create"')
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*data-testid="odeck-d2"/); expect(h).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="odeck-d1"/)
    expect(h).toContain('Unplaced'); expect(h).toContain('data-testid="latency"')
    await S().createRoom()
    h = html(createElement(Online))
    expect(h).toContain('QX7K2M'); expect(h).toContain('data-testid="wait-cancel"'); expect(h).not.toContain('data-testid="queue-ranked"')
  })
  it('the result screen shows the verdict, the rating change and the three faces to pick from', async () => {
    await ready()
    net.match = fakeMatch('B'); net.emit('matchStart')
    const three = Object.keys(db.rigs).filter((id) => !(id in S().profile!.collection)).slice(0, 3)
    const end = { ...endInfo('win', 'forfeit', three), mode: 'ranked' as const, rating: { before: 1000, after: 1024, tier: 'bronze', step: 2 } }
    ;(net.match as unknown as { end: MatchEndInfo }).end = end; net.profile = end.profile
    S().finishMatch()
    const h = html(createElement(OnlineResult, { start: 'verdict' }))
    expect(h).toContain('Victory'); expect(h).toContain('1000 → 1024'); expect(h).toContain('+24'); expect(h).toContain('did not return in time')
    for (let i = 0; i < 3; i++) expect(h).toContain(`data-testid="oreward-${i}"`)
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*data-testid="online-lobby"/)
  })
  // ---- deck editor, result timeline, rematch, https ----
  it('match statistics are read in the local player\'s terms: seat B sees their own numbers as side A', () => {
    const st = emptyStats()
    st.A.launches = 3; st.B.launches = 7; st.B.strikes = 2
    st.moments = [{ kind: 'bastion', tick: 400, side: 'A', lane: 1 }, { kind: 'strike', tick: 500, side: 'B', name: 'Lance', timing: 'perfect', brace: 'none', amount: 900 }, { kind: 'surge', tick: 1800 }]
    st.bigHit = { tick: 600, side: 'B', amount: 310, weapon: 'ranged' }
    const m = mirrorStats(st)
    expect(m.A.launches).toBe(7); expect(m.B.launches).toBe(3); expect(m.A.strikes).toBe(2)
    expect(m.moments).toEqual([{ kind: 'bastion', tick: 400, side: 'B', lane: 1 }, { kind: 'strike', tick: 500, side: 'A', name: 'Lance', timing: 'perfect', brace: 'none', amount: 900 }, { kind: 'surge', tick: 1800 }])
    expect(m.bigHit?.side).toBe('A')
    expect(mirrorStats(m)).toEqual(st)
  })
  it('the online result shows the timeline and the table from the server\'s statistics, turned to the seat', async () => {
    await ready()
    net.match = fakeMatch('B'); net.emit('matchStart')
    const st = emptyStats()
    st.B.launches = 9; st.A.launches = 4
    st.moments = [{ kind: 'bastion', tick: 400, side: 'A', lane: 0 }, { kind: 'strike', tick: 620, side: 'B', name: 'Lance', timing: 'perfect', brace: 'none', amount: 900 }]
    const end = { ...endInfo('win', 'carrier'), stats: st, rematch: false }
    ;(net.match as unknown as { end: MatchEndInfo }).end = end; net.profile = end.profile
    S().finishMatch()
    expect(S().last?.stats?.A.launches).toBe(9)
    const h = html(createElement(OnlineResult, { start: 'verdict' }))
    expect(h).toContain('data-testid="online-timeline"'); expect(h).toContain('the enemy lane 1 Bastion fell'); expect(h).toContain('Your Strike Lance landed for 900')
    expect(h).toMatch(/Sorties launched<\/td><td>9<\/td><td>4<\/td>/)
    expect(h).toContain('Rematch: open a new room')
  })
  it('rematch: in the room when the server can (ask, be asked, answer), else a new room', async () => {
    await ready()
    net.match = fakeMatch('A'); net.emit('matchStart')
    ;(net.match as unknown as { end: MatchEndInfo }).end = endInfo('loss'); S().finishMatch()
    expect(S().canRematch).toBe(false)
    await S().rematch()
    expect(net.calls).toContain('createRoom'); expect(shown.at(-1)).toBe('online')
    // a server with the rematch message
    resetOnline()
    const asked: boolean[] = []
    const net2 = Object.assign(new FakeNet(), { rematch: (accept: boolean) => { asked.push(accept) } })
    setNetFactory(() => net2)
    await ready()
    expect(S().canRematch).toBe(true)
    net2.match = fakeMatch('A'); net2.emit('matchStart')
    ;(net2.match as unknown as { end: MatchEndInfo }).end = { ...endInfo('loss'), rematch: true }; S().finishMatch()
    await S().rematch()
    expect(asked).toEqual([true]); expect(S().rematchState?.state).toBe('waiting'); expect(net2.calls).not.toContain('createRoom')
    net2.emit('rematch', { state: 'offered', by: 'Okoro' })
    expect(html(createElement(OnlineResult, { start: 'verdict' }))).toContain('Okoro asks for a rematch')
    S().answerRematch(false)
    expect(asked).toEqual([true, false]); expect(S().rematchState).toBeNull()
  })
  it('PROG-5 online: the board reads the profile, a claim goes to the server, and an older server shows no missions', async () => {
    setOnlineHost({ saveDelayMs: 0, show: (s) => shown.push(s), now: () => clock, location: () => ({ protocol: 'http:', hostname: 'localhost', port: '5290', origin: 'http://localhost:5290' }), storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, fetch: async () => ({ ok: true, type: 'basic', json: async () => ({ ok: true, protocol: 1 }) }) })
    await S().probe(); await S().open(); await S().login('Vale', 'correct horse')
    expect(S().canMissions).toBe(false) // this fake server has no claimMission
    const asked: string[] = []
    const done = { beginner: { 'b-first-sortie': { n: 1, claimed: false } }, week: 0, weekly: {} }
    Object.assign(net, { claimMission: async (id: string) => { asked.push(id); net.profile = { ...net.profile!, parts: 20, missions: { ...done, beginner: { 'b-first-sortie': { n: 1, claimed: true } } } } as Profile; return { id, title: 'First sortie', reward: { parts: 20 }, card: null, converted: 0 } } })
    net.profile = { ...net.profile!, missions: done } as Profile
    net.emit('profile')
    expect(S().canMissions).toBe(true)
    S().openMissions()
    expect(shown.at(-1)).toBe('onlineMissions')
    let h = html(createElement(OnlineMissions))
    expect(h).toContain('Online mission board'); expect(h).toMatch(/data-testid="mission-b-first-sortie" data-done="1" data-claimed="0"/)
    await S().claimMission('b-first-sortie')
    expect(asked).toEqual(['b-first-sortie']); expect(S().missionPaid?.title).toBe('First sortie'); expect(S().profile!.parts).toBe(20)
    h = html(createElement(OnlineMissions))
    expect(h).toContain('data-testid="mission-paid"'); expect(h).toMatch(/data-testid="mission-b-first-sortie" data-done="1" data-claimed="1"/)
  })
  it('the online deck editor works on the server\'s decks: a legal edit is saved, an unfinished deck stays a working copy', async () => {
    setOnlineHost({ saveDelayMs: 0, show: (s) => shown.push(s), now: () => clock, location: () => ({ protocol: 'http:', hostname: 'localhost', port: '5290', origin: 'http://localhost:5290' }), storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, fetch: async () => ({ ok: true, type: 'basic', json: async () => ({ ok: true, protocol: 1 }) }) })
    await S().probe(); await S().open(); await S().login('Vale', 'correct horse')
    S().openDecks()
    expect(shown.at(-1)).toBe('onlineDeck')
    const d = S().drafts[0]!
    expect(S().drafts.map((x) => x.name)).toEqual(S().profile!.decks.map((x) => x.name)); expect(S().draftState[d.id]).toBe('saved')
    // rename: legal, goes to the server under the same id
    S().putDraft({ ...d, name: 'Night watch' })
    await Promise.resolve(); await Promise.resolve()
    expect(net.calls.some((c) => c.startsWith('saveDeck:Night watch'))).toBe(true); expect(S().draftState[d.id]).toBe('saved')
    // take a Rig out: not legal, nothing is sent, the note says why
    const n = net.calls.length
    const broken = { ...d, draft: { sorties: d.draft.sorties.map((x, i) => (i === 0 ? { operator: x.operator! } : { ...x })), tactics: { ...d.draft.tactics } } }
    S().putDraft(broken)
    expect(net.calls.length).toBe(n); expect(S().draftState[d.id]).toBe('unsaved'); expect(S().draftNote).toContain('Not on the server yet')
    // a card the online collection lacks is refused the same way
    const foreign = Object.keys(db.rigs).find((id) => !(id in S().profile!.collection))!
    S().putDraft({ ...d, draft: { sorties: d.draft.sorties.map((x, i) => (i === 0 ? { ...x, rig: foreign } : { ...x })), tactics: { ...d.draft.tactics } } })
    expect(net.calls.length).toBe(n); expect(S().draftState[d.id]).toBe('unsaved')
    // this fake server has no delete: the editor says so and keeps the deck
    await S().deleteDraft(d.id)
    expect(S().draftNote).toContain('cannot delete'); expect(S().drafts.some((x) => x.id === d.id)).toBe(true)
    const h = html(createElement(OnlineDeck))
    expect(h).toContain('Online decks'); expect(h).toContain('To the lobby'); expect(h).toContain('data-testid="deck-note"')
    S().closeDecks(); expect(shown.at(-1)).toBe('online')
  })
  it('on an https page a plain http server cannot be reached: the title says to open the game from the server', async () => {
    setOnlineHost({ location: () => ({ protocol: 'https:', hostname: 'pages.example', port: '', origin: 'https://pages.example' }), fetch: async () => { throw new Error('mixed content') }, storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } })
    await S().probe()
    expect(S().reach).toBe('no'); expect(S().secure).toBe(true)
  })
})
