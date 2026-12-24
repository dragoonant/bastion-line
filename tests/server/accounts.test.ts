// Account rules that close known gaps: guests and ranked, turning a guest into a Commander with a passphrase, the
// Tactics level gate following the progression data flag, pruning of stored matches, and a timing ring that is
// sent again to a player who reconnects while it is open.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultConfig } from '../../server/config'
import { Match, type Link } from '../../server/match'
import { db, starters } from '../../server/profile'
import { PROGRESSION } from '../../src/client/progress'
import { checkCommand, DEFAULT_TUNING, legalCommands } from '../../src/engine'
import type { ServerMsg, ServerMsgOf } from '../../src/net/protocol'
import { raw, startTestServer, type Harness, type Raw } from './helpers'

const PASS = 'a test passphrase 1'

describe('M4 server: guests, ranked and stored matches', () => {
  let h: Harness
  beforeAll(async () => { h = await startTestServer({ tickMs: 20, maxCatchUp: 1, guestRanked: false, matchesKeep: 2 }) })
  afterAll(async () => { await h.stop() })
  const end = async (a: Raw, b: Raw): Promise<void> => {
    const ia = a.msgs.length, ib = b.msgs.length
    a.send({ t: 'concede' })
    const [, eb] = await Promise.all([a.next('matchEnd', () => true, ia), b.next('matchEnd', () => true, ib)])
    const pick = eb.reward.options?.[0]
    if (pick) { const i = b.msgs.length; b.send({ t: 'claimReward', id: pick }); await b.next('profile', () => true, i) }
  }

  it('a guest cannot queue ranked (a new guest would reset the rating) but can play casual, rooms and the AI', async () => {
    const g = await raw(h)
    const rg = await g.ready('concord')
    g.send({ t: 'queue', mode: 'ranked', deck: rg.deck })
    const e = await g.next('error', (m) => m.re === 'queue')
    expect(e.code).toBe('auth')
    expect(e.msg).toContain('passphrase')
    expect(h.server.queued).toBe(0)
    g.send({ t: 'queue', mode: 'casual', deck: rg.deck })
    await g.next('queued')
    g.send({ t: 'queueCancel' })
    await g.next('queueLeft')
  })

  it('a guest takes a name and a passphrase, keeps its cards and decks, and may then play ranked; the passphrase signs in', async () => {
    const g = await raw(h)
    const rg = await g.ready('dominion')
    g.send({ t: 'getProfile' })
    const before = (await g.next('profile', () => true, g.msgs.length)).profile
    expect(before.guest).toBe(true)
    // refused: too short a passphrase, a taken name
    const other = await raw(h)
    await other.hello(); other.send({ t: 'register', name: 'Taken Name', pass: PASS }); await other.next('auth')
    g.send({ t: 'upgrade', name: 'Fresh Name', pass: 'short' })
    expect((await g.next('error', (m) => m.re === 'upgrade')).code).toBe('pass')
    g.send({ t: 'upgrade', name: 'taken name', pass: PASS })
    expect((await g.next('error', (m) => m.re === 'upgrade', g.msgs.length)).code).toBe('name')
    const i = g.msgs.length
    g.send({ t: 'upgrade', name: 'Fresh Name', pass: PASS })
    const after = (await g.next('profile', () => true, i)).profile
    expect(after.guest).toBe(false)
    expect(after.name).toBe('Fresh Name')
    expect(after.id).toBe(before.id)
    expect(after.collection).toEqual(before.collection)
    expect(after.decks).toEqual(before.decks)
    expect(g.texts.join('')).not.toContain(PASS)
    // a second upgrade is refused; ranked is open now
    g.send({ t: 'upgrade', name: 'Another', pass: PASS })
    expect((await g.next('error', (m) => m.re === 'upgrade', g.msgs.length)).code).toBe('auth')
    g.send({ t: 'queue', mode: 'ranked', deck: rg.deck })
    expect((await g.next('queued')).mode).toBe('ranked')
    g.send({ t: 'queueCancel' })
    // the new name and passphrase sign in from elsewhere to the same Commander; the old guest name is gone
    const c = await raw(h)
    await c.hello(); c.send({ t: 'login', name: 'fresh name', pass: PASS })
    expect((await c.next('auth')).profile.id).toBe(before.id)
    const d = await raw(h)
    await d.hello(); d.send({ t: 'login', name: before.name, pass: PASS })
    expect((await d.next('error', (m) => m.re === 'login')).code).toBe('auth')
  })

  it('PROG-2 Tactics gate follows the data flag: off, a level 1 Commander launches with Tactics; on, without them', async () => {
    const start = async (): Promise<{ a: Raw; b: Raw; s: ServerMsgOf<'matchStart'> }> => {
      const a = await raw(h), b = await raw(h)
      const ra = await a.ready('concord'), rb = await b.ready('league')
      expect(Object.keys(ra.deck.tactics).length + (Array.isArray(ra.deck.tactics) ? ra.deck.tactics.length : 0)).toBeGreaterThan(0)
      a.send({ t: 'roomCreate', deck: ra.deck })
      b.send({ t: 'roomJoin', code: (await a.next('room')).code, deck: rb.deck })
      const s = await a.next('matchStart')
      await b.next('matchStart')
      return { a, b, s }
    }
    const count = (s: ServerMsgOf<'matchStart'>): number => s.state.sides.A.tactics.length + s.state.sides.B.tactics.length
    const was = PROGRESSION.tacticsUnlock.enforced
    try {
      PROGRESSION.tacticsUnlock.enforced = false
      const off = await start()
      expect(count(off.s)).toBeGreaterThan(0)
      await end(off.a, off.b)
      PROGRESSION.tacticsUnlock.enforced = true
      const on = await start()
      expect(count(on.s)).toBe(0)
      await end(on.a, on.b)
    } finally { PROGRESSION.tacticsUnlock.enforced = was }
  })

  it('stored matches are pruned to matchesKeep, oldest first', async () => {
    for (let i = 0; i < 2; i++) {
      const a = await raw(h), b = await raw(h)
      const ra = await a.ready('concord'), rb = await b.ready('dominion')
      a.send({ t: 'roomCreate', deck: ra.deck })
      b.send({ t: 'roomJoin', code: (await a.next('room')).code, deck: rb.deck })
      await Promise.all([a.next('matchStart'), b.next('matchStart')])
      await end(a, b)
    }
    h.server.store.flush()
    const files = h.server.store.list('matches').filter((f) => f.endsWith('.json'))
    expect(files).toHaveLength(2)
    expect(h.server.finished).toBeGreaterThanOrEqual(4)
    // the two newest are the ones kept
    expect(files.map((f) => f.slice(0, -5)).sort()).toEqual(h.server.finishedIds.slice(-2).sort())
  })
})

describe('M4 server: a timing ring open at a reconnect is sent again', () => {
  it('matchStart after a reconnect carries the open ring with the time left and its mark where it was', () => {
    let now = 1_000_000
    const cfg = { ...defaultConfig(), tickMs: 100, log: false }
    const inbox: { A: ServerMsg[]; B: ServerMsg[] } = { A: [], B: [] }
    const link = (side: 'A' | 'B'): Link => ({ send: (m) => { inbox[side].push(m) }, rttMs: 0 })
    const pub = { name: 'x', tier: 'Unplaced', step: 0, rating: null, level: 1, ai: false }
    const m = new Match('t', 'room', { seed: 5, env: 'orbit', decks: { A: starters.concord!, B: starters.dominion! }, cards: db, tuning: { ...DEFAULT_TUNING } },
      { A: { accountId: 'a', pub, link: link('A'), ai: null }, B: { accountId: 'b', pub, link: link('B'), ai: null } }, cfg, () => now, () => {})
    for (const side of ['A', 'B'] as const) for (const u of m.state.sides[side].sorties) Object.assign(u, { status: 'field', lane: 0, x: side === 'A' ? 48 : 52, transit: 0, recover: 0, landed: -100000 })
    m.state.sides.A.strike = 5000
    const tick = (): void => { now += 100; m.pump(now) }
    for (let i = 0; i < 4; i++) tick()
    const slot = [0, 1, 2, 3, 4].find((i) => checkCommand(m.state, 'A', { type: 'strike', slot: i }) === null)!
    m.handle('A', { t: 'strikeIntent', seq: 1, slot })
    tick()
    const strikeRing = inbox.A.find((x): x is ServerMsgOf<'prompt'> => x.t === 'prompt')!.prompt
    const braceRing = inbox.B.find((x): x is ServerMsgOf<'prompt'> => x.t === 'prompt')!.prompt
    expect(strikeRing.kind).toBe('strike')
    expect(braceRing.kind).toBe('brace')
    // both drop for 400 ms of the ring and come back
    m.detach('A'); m.detach('B')
    for (let i = 0; i < 4; i++) tick()
    inbox.A = []; inbox.B = []
    m.attach('A', link('A')); m.attach('B', link('B'))
    for (const [side, ring] of [['A', strikeRing], ['B', braceRing]] as const) {
      const s = inbox[side].find((x): x is ServerMsgOf<'matchStart'> => x.t === 'matchStart')!
      expect(s.resumed).toBe(true)
      const p = s.prompt!
      expect(p.id).toBe(ring.id)
      expect(p.kind).toBe(ring.kind)
      expect(p.durationMs).toBe(ring.durationMs - 400)
      // the mark is at the same moment of the original ring
      expect(p.durationMs * p.ring.sweet + 400).toBeCloseTo(ring.durationMs * ring.ring.sweet, 5)
      expect(p.durationMs * p.ring.perfect).toBeCloseTo(ring.durationMs * ring.ring.perfect, 5)
    }
    // the re-sent ring still takes the press: the timing reaches the engine
    now += strikeRing.durationMs * strikeRing.ring.sweet - 400
    m.handle('A', { t: 'promptAnswer', id: strikeRing.id })
    const res = inbox.A.find((x): x is ServerMsgOf<'promptResult'> => x.t === 'promptResult')!
    expect(res.late).toBe(false)
    expect(res.timing).toBe('perfect')
    m.pump(now)
    expect(m.state.hold?.timing ?? m.state.log.find((c) => c.type === 'strikeTiming')?.timing).toBe('perfect')
  })
  it('JOINT-1 the rings of a joint Strike name its second Sortie for the attacker and the defender; a plain Strike names none', () => {
    let now = 1_000_000
    const cfg = { ...defaultConfig(), tickMs: 100, log: false }
    const inbox: { A: ServerMsg[]; B: ServerMsg[] } = { A: [], B: [] }
    const link = (side: 'A' | 'B'): Link => ({ send: (m) => { inbox[side].push(m) }, rttMs: 0 })
    const pub = { name: 'x', tier: 'Unplaced', step: 0, rating: null, level: 1, ai: false }
    const m = new Match('t', 'room', { seed: 5, env: 'orbit', decks: { A: starters.concord!, B: starters.dominion! }, cards: db, tuning: { ...DEFAULT_TUNING } },
      { A: { accountId: 'a', pub, link: link('A'), ai: null }, B: { accountId: 'b', pub, link: link('B'), ai: null } }, cfg, () => now, () => {})
    for (const side of ['A', 'B'] as const) for (const u of m.state.sides[side].sorties) Object.assign(u, { status: 'field', lane: 0, x: side === 'A' ? 48 : 52, transit: 0, recover: 0, landed: -100000, hp: u.def.maxHp })
    m.state.sides.A.strike = 9000
    const tick = (): void => { now += 100; m.pump(now) }
    for (let i = 0; i < 4; i++) tick()
    const pair = legalCommands(m.state, 'A').find((c) => c.type === 'jointStrike')
    expect(pair?.type).toBe('jointStrike')
    if (pair?.type !== 'jointStrike') return
    m.handle('A', { t: 'strikeIntent', seq: 1, slot: pair.a, partner: pair.b })
    tick()
    const rings = (side: 'A' | 'B') => inbox[side].filter((x): x is ServerMsgOf<'prompt'> => x.t === 'prompt').map((x) => x.prompt)
    expect(rings('A')[0]).toMatchObject({ kind: 'strike', slot: pair.a, partner: pair.b })
    expect(rings('B')[0]).toMatchObject({ kind: 'brace', slot: pair.a, partner: pair.b })
    // a reconnect during the ring sends it again with the partner
    m.detach('B'); inbox.B = []; m.attach('B', link('B'))
    expect(inbox.B.find((x): x is ServerMsgOf<'matchStart'> => x.t === 'matchStart')!.prompt).toMatchObject({ kind: 'brace', partner: pair.b })
  })
})
