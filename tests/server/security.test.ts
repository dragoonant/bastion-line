// Trust boundary tests against a real server: commands, hidden information, hostile input, accounts, decks.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eventsFor, netView } from '../../server/match'
import { advance, checkCommand, createMatch } from '../../src/engine'
import type { InputCommand, State } from '../../src/engine'
import { patch, type Patch } from '../../src/net/delta'
import { LIMITS, parseClientMsg } from '../../src/net/protocol'
import type { ServerMsgOf } from '../../src/net/protocol'
import { db, starters } from '../../server/profile'
import { raw, sleep, startTestServer, type Harness, type Raw } from './helpers'

/** Two guests in a private room match; returns both sockets with their sides. */
async function roomMatch(h: Harness): Promise<{ a: Raw; b: Raw; sa: ServerMsgOf<'matchStart'>; sb: ServerMsgOf<'matchStart'>; ta: string; tb: string }> {
  const a = await raw(h), b = await raw(h)
  const ra = await a.ready('concord'), rb = await b.ready('dominion')
  a.send({ t: 'roomCreate', deck: ra.deck })
  const room = await a.next('room')
  expect(room.code).toHaveLength(LIMITS.roomCodeLength)
  b.send({ t: 'roomJoin', code: room.code.toLowerCase(), deck: rb.deck })
  const [sa, sb] = await Promise.all([a.next('matchStart'), b.next('matchStart')])
  return { a, b, sa, sb, ta: ra.token, tb: rb.token }
}
/** The view a raw socket holds after applying every tick it has received. */
function viewOf(r: Raw): State {
  let s: State | null = null
  for (const m of r.msgs) {
    if (m.t === 'matchStart' || m.t === 'snap') s = m.state
    else if (m.t === 'tick' && s) s = patch(s, m.d as Patch | null) as State
  }
  return s!
}

describe('M4 server: commands and hidden information', () => {
  let h: Harness
  beforeAll(async () => { h = await startTestServer({ tickMs: 20, maxCatchUp: 1 }) })
  afterAll(async () => { await h.stop() })

  it('a private room pairs two players by code, on opposite sides, unrated', async () => {
    const { sa, sb } = await roomMatch(h)
    expect(sa.matchId).toBe(sb.matchId)
    expect(new Set([sa.side, sb.side])).toEqual(new Set(['A', 'B']))
    expect(sa.mode).toBe('room')
    expect(sa.opponent.name).toBe(sb.you.name)
  })

  it('an illegal command and a command for the other side are rejected', async () => {
    const { a, b, sa, sb } = await roomMatch(h)
    // illegal by the rules: a landing point far outside the legal range
    a.send({ t: 'cmd', seq: 1, c: { type: 'launch', slot: 0, lane: 0, pos: 999 } })
    expect((await a.next('reject', (m) => m.seq === 1)).reason).toBe('pos out of range')
    // a command that names a side: refused whole, never applied to either side
    a.send({ t: 'cmd', seq: 2, c: { type: 'launch', slot: 0, lane: 0, pos: 10, side: sb.side } })
    expect((await a.next('error', (m) => m.re === 'cmd')).code).toBe('malformed')
    // Strike and brace timings cannot be sent as commands: the server takes them only through its own prompts
    a.send({ t: 'cmd', seq: 3, c: { type: 'strike', slot: 0, timing: 'perfect' } })
    a.send({ t: 'cmd', seq: 4, c: { type: 'brace', timing: 'perfect' } })
    await a.next('error', (m) => m.re === 'cmd', a.msgs.length - 1)
    // a Strike with nothing on the field is refused by the engine's own check
    a.send({ t: 'strikeIntent', seq: 5, slot: 0 })
    expect((await a.next('reject', (m) => m.seq === 5)).reason).toBe('sortie not on field')
    // a prompt answer for a prompt that does not exist does nothing
    a.send({ t: 'promptAnswer', id: 12345 })
    // a legal launch is applied to the sender's own side only
    a.send({ t: 'cmd', seq: 6, c: { type: 'launch', slot: 1, lane: 1, pos: 10, lat: 0.5 } })
    await b.next('tick', (m) => m.ev.some((e) => e.type === 'launch' || e.type === 'launchInbound'))
    await sleep(60)
    const vb = viewOf(b)
    expect(vb.sides[sa.side].sorties[1]!.status).toBe('field')
    expect(vb.sides[sa.side].sorties[0]!.status).toBe('ready')
    expect(vb.sides[sb.side].sorties.every((u) => u.status === 'ready')).toBe(true)
    expect(a.msgs.filter((m) => m.t === 'reject').map((m) => (m as ServerMsgOf<'reject'>).seq).sort()).toEqual([1, 5])
    // the other player never sees the sender's rejections
    expect(b.msgs.some((m) => m.t === 'reject')).toBe(false)
    expect(b.texts.join('').includes('pos out of range')).toBe(false)
  })

  it('a client cannot obtain the opponent hidden data from any message: the brace stays hidden until the Strike lands', () => {
    // the pieces every outgoing match message is built from, on a state where B has braced against A's Strike
    let s = createMatch({ seed: 5, env: 'orbit', decks: { A: starters.concord!, B: starters.dominion! }, cards: db })
    for (const side of ['A', 'B'] as const) for (const u of s.sides[side].sorties) Object.assign(u, { status: 'field', lane: 0, x: side === 'A' ? 48 : 52, transit: 0, recover: 0, landed: -100000 })
    s.sides.A.strike = 5000
    let r = advance(s, [])
    for (let i = 0; i < 3; i++) { r = advance(r.state, []) }
    s = r.state
    const slot = [0, 1, 2, 3, 4].find((i) => checkCommand(s, 'A', { type: 'strike', slot: i, timing: 'good' }) === null)
    expect(slot).not.toBeUndefined()
    r = advance(s, [{ side: 'A', type: 'strike', slot: slot!, timing: 'good' } as InputCommand]); s = r.state
    expect(s.hold?.side).toBe('A')
    r = advance(s, [{ side: 'B', type: 'brace', timing: 'perfect' } as InputCommand]); s = r.state
    expect(s.hold?.brace).toBe('perfect')
    // the attacker's view and events: no brace anywhere
    const va = netView(s, 'A')
    expect(va.hold!.brace).toBeNull()
    expect(va.log).toEqual([])
    expect(va.rng).toEqual([])
    const ea = eventsFor(r.events, 'A')
    expect(ea.some((e) => e.type === 'brace')).toBe(false)
    expect(JSON.stringify({ hold: va.hold, queue: va.queue, ea }).includes('perfect')).toBe(false)
    // the true state does hold it, and the defender sees its own
    expect(JSON.stringify(s.log)).toContain('perfect')
    expect(netView(s, 'B').hold!.brace).toBe('perfect')
    expect(eventsFor(r.events, 'B').some((e) => e.type === 'brace')).toBe(true)
    expect(netView(s, 'B').log).toEqual([])
  })

  it('a two-phase Strike keeps the attacker timing from the defender until it lands (VIEW-1 through the server pieces)', () => {
    let s = createMatch({ seed: 5, env: 'orbit', decks: { A: starters.concord!, B: starters.dominion! }, cards: db })
    for (const side of ['A', 'B'] as const) for (const u of s.sides[side].sorties) Object.assign(u, { status: 'field', lane: 0, x: side === 'A' ? 48 : 52, transit: 0, recover: 0, landed: -100000 })
    s.sides.A.strike = 5000
    let r = advance(s, [])
    for (let i = 0; i < 3; i++) { r = advance(r.state, []) }
    s = r.state
    const slot = [0, 1, 2, 3, 4].find((i) => checkCommand(s, 'A', { type: 'strike', slot: i }) === null)
    expect(slot).not.toBeUndefined()
    r = advance(s, [{ side: 'A', type: 'strike', slot: slot! } as InputCommand]); s = r.state
    expect(s.hold?.twoPhase).toBe(true)
    expect(s.hold?.timing).toBeNull()
    r = advance(s, [{ side: 'A', type: 'strikeTiming', timing: 'perfect' } as InputCommand]); s = r.state
    expect(s.hold?.timing).toBe('perfect')
    const vb = netView(s, 'B')
    const eb = eventsFor(r.events, 'B')
    expect(eb.some((e) => e.type === 'strikeTiming')).toBe(false)
    expect(JSON.stringify({ hold: vb.hold, queue: vb.queue, eb }).includes('perfect')).toBe(false)
    expect(vb.log).toEqual([])
    // the attacker sees its own
    expect(netView(s, 'A').hold!.timing).toBe('perfect')
    expect(eventsFor(r.events, 'A').some((e) => e.type === 'strikeTiming')).toBe(true)
    // once the defender braces the Strike lands and both timings are public in the `strike` event
    r = advance(s, [{ side: 'B', type: 'brace', timing: 'good' } as InputCommand])
    const landed = eventsFor(r.events, 'B').find((e) => e.type === 'strike')
    expect(landed?.timing).toBe('perfect')
    expect(landed?.brace).toBe('good')
  })

  it('reconnect mid-match works: the same match, a full snapshot, the opponent is told', async () => {
    const { a, b, sa, ta } = await roomMatch(h)
    a.send({ t: 'cmd', seq: 1, c: { type: 'launch', slot: 0, lane: 0, pos: 10 } })
    await a.next('tick', (m) => m.tick > 5)
    a.close()
    const gone = await b.next('opp', (m) => !m.connected)
    expect(gone.graceMs).toBe(h.server.cfg.reconnectMs)
    const a2 = await raw(h)
    const w = await a2.hello(ta)
    expect(w.inMatch).toBe(true)
    expect(w.profile).not.toBeNull()
    const again = await a2.next('matchStart')
    expect(again.resumed).toBe(true)
    expect(again.matchId).toBe(sa.matchId)
    expect(again.side).toBe(sa.side)
    expect(again.tick).toBeGreaterThan(5)
    expect(again.state.sides[sa.side].sorties[0]!.status).toBe('field')
    await b.next('opp', (m) => m.connected)
    // the stream carries on from the snapshot
    const t = await a2.next('tick')
    expect(t.tick).toBeGreaterThan(again.tick - 1)
    expect(h.server.matches.has(sa.matchId)).toBe(true)
  })

  it('concede ends the match for both; pause does not exist', async () => {
    const { a, b } = await roomMatch(h)
    a.send({ t: 'pause' })
    expect((await a.next('error')).code).toBe('malformed')
    a.send({ t: 'concede' })
    const [ea, eb] = await Promise.all([a.next('matchEnd'), b.next('matchEnd')])
    expect(ea.outcome).toBe('loss'); expect(eb.outcome).toBe('win')
    expect(ea.result.reason).toBe('concede')
    expect(ea.rating).toBeNull()
    // conceded at once: nobody gets a card, both get XP
    expect(ea.reward.noCard).not.toBeNull(); expect(eb.reward.noCard).not.toBeNull()
    expect(eb.reward.xp).toBeGreaterThan(ea.reward.xp)
  })
})

describe('M4 server: forfeit, AI fill, decks', () => {
  let h: Harness
  beforeAll(async () => { h = await startTestServer({ tickMs: 20, maxCatchUp: 1, reconnectMs: 150 }) })
  afterAll(async () => { await h.stop() })

  it('forfeit on timeout: a player who stays away past the window loses', async () => {
    const { a, b } = await roomMatch(h)
    a.close()
    const end = await b.next('matchEnd')
    expect(end.result.reason).toBe('forfeit')
    expect(end.outcome).toBe('win')
    expect(h.server.matches.size).toBe(0)
  })

  it('a deck with unowned cards is refused, and so is an illegal deck', async () => {
    const a = await raw(h)
    const ra = await a.ready('concord')
    a.send({ t: 'queue', mode: 'ranked', deck: starters.dominion! })
    const e = await a.next('error', (m) => m.re === 'queue')
    expect(e.code).toBe('deck')
    expect(e.msg).toContain('not owned')
    a.send({ t: 'queue', mode: 'casual', deck: { sorties: ra.deck.sorties.slice(0, 3), tactics: {} } })
    expect((await a.next('error', (m) => m.re === 'queue', a.msgs.length)).code).toBe('deck')
    a.send({ t: 'saveDeck', deck: { id: 'x', name: 'Stolen', deck: starters.league! } })
    expect((await a.next('error', (m) => m.re === 'saveDeck')).code).toBe('deck')
    expect(h.server.queued).toBe(0)
    // a Commander without a first deck cannot queue at all
    const c = await raw(h)
    await c.hello(); c.send({ t: 'guest' }); await c.next('auth')
    c.send({ t: 'queue', mode: 'casual', deck: starters.concord! })
    expect((await c.next('error', (m) => m.re === 'queue')).code).toBe('state')
  })

  it('fill with AI: a lone ranked player gets an AI match that does not change rating', async () => {
    const a = await raw(h)
    const ra = await a.ready('league')
    a.send({ t: 'queue', mode: 'ranked', deck: ra.deck, fillAi: true })
    expect((await a.next('queued')).fillAi).toBe(true)
    const start = await a.next('matchStart')
    expect(start.mode).toBe('ai')
    expect(start.opponent.ai).toBe(true)
    a.send({ t: 'concede' })
    const end = await a.next('matchEnd')
    expect(end.rating).toBeNull()
    expect(end.profile.ranked.games).toBe(0)
    expect(end.profile.ranked.tier).toBe('Unplaced')
  })

  it('casual queue pairs two players and leaves rating alone; cancel leaves the queue', async () => {
    const a = await raw(h), b = await raw(h)
    const ra = await a.ready(), rb = await b.ready()
    a.send({ t: 'queue', mode: 'casual', deck: ra.deck })
    await a.next('queued')
    a.send({ t: 'queueCancel' })
    await a.next('queueLeft')
    expect(h.server.queued).toBe(0)
    a.send({ t: 'queue', mode: 'casual', deck: ra.deck })
    b.send({ t: 'queue', mode: 'casual', deck: rb.deck })
    const s = await a.next('matchStart')
    expect(s.mode).toBe('casual')
    b.send({ t: 'concede' })
    expect((await a.next('matchEnd')).rating).toBeNull()
  })
})

describe('M4 server: hostile input and accounts', () => {
  let h: Harness
  beforeAll(async () => { h = await startTestServer({ loginMaxFails: 3 }) })
  afterAll(async () => { await h.stop() })
  const health = async (): Promise<{ ok: boolean; online: number }> => (await fetch(`${h.http}/health`)).json() as Promise<{ ok: boolean; online: number }>

  it('malformed and oversized messages do not crash the server', async () => {
    const a = await raw(h)
    a.sendText('this is not json')
    expect((await a.next('error')).code).toBe('malformed')
    a.sendText(Buffer.from([0, 1, 2, 3]))
    a.sendText('null'); a.sendText('[1,2,3]'); a.sendText('{"t":42}'); a.sendText('{"t":"nope"}'); a.sendText('{"t":"cmd","seq":"x","c":{}}')
    a.sendText('{"t":"hello","v":"1"}'); a.sendText('{"t":"queue","mode":"ranked","deck":{"sorties":[{"rig":{"$gt":""},"operator":"x"}],"tactics":{}}}')
    a.sendText(JSON.stringify({ t: 'login', name: { toString: 'x' }, pass: ['a'] }))
    a.sendText('{"t":"hello","v":1,"__proto__":{"admin":true}}')
    await a.next('welcome')
    // before signing in, everything that needs an account is refused
    a.send({ t: 'claimReward', id: 'R1-001' })
    expect((await a.next('error', (m) => m.code === 'auth')).re).toBe('claimReward')
    // larger than an ordinary message may be: refused, connection kept
    a.sendText(JSON.stringify({ t: 'guest', name: 'x'.repeat(LIMITS.maxOrdinaryBytes) }))
    expect((await a.next('error', (m) => m.code === 'tooLarge')).re).toBe('guest')
    expect(a.closed).toBe(false)
    // larger than any message may be: that socket is closed by the transport, the server lives
    a.sendText(JSON.stringify({ t: 'importSave', save: { junk: 'y'.repeat(LIMITS.maxMessageBytes + 1000) } }))
    await sleep(200)
    expect(a.closed).toBe(true)
    // a wrong protocol version is told and closed
    const v = await raw(h)
    v.send({ t: 'hello', v: 999 })
    expect((await v.next('error')).code).toBe('version')
    // a flood is throttled, not obeyed
    const f = await raw(h)
    await f.hello()
    for (let i = 0; i < 600; i++) f.send({ t: 'leaderboard' })
    await f.next('error', (m) => m.code === 'rate')
    expect(f.msgs.filter((m) => m.t === 'leaderboard').length).toBeLessThan(200)
    expect((await health()).ok).toBe(true)
    const b = await raw(h)
    expect((await b.hello()).v).toBe(1)
  })

  it('a browser page from another site cannot open the socket; the served origin and localhost dev ports can', async () => {
    await expect(raw(h, { origin: 'http://evil.example' })).rejects.toThrow(/403/)
    await expect(raw(h, { origin: 'http://localhost:9999' })).rejects.toThrow(/403/)
    const ok = await raw(h, { origin: 'http://localhost:5290' })
    expect((await ok.hello()).profile).toBeNull()
    const same = await raw(h, { origin: h.http })
    expect((await same.hello()).v).toBe(1)
    const res = await fetch(`${h.http}/api/leaderboard`, { headers: { origin: 'http://evil.example' } })
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
    expect(((await res.json()) as { rows: unknown[] }).rows).toEqual([])
    expect((await fetch(`${h.http}/../../package.json`)).status).not.toBe(500)
  })

  it('accounts: passphrases are hashed, sessions resume by token, failed sign-ins are throttled', async () => {
    const pass = 'correct horse battery'
    const a = await raw(h)
    await a.hello()
    a.send({ t: 'register', name: 'ab', pass })
    expect((await a.next('error')).code).toBe('name')
    a.send({ t: 'register', name: 'Marshal Test', pass: 'short' })
    expect((await a.next('error', (m) => m.code === 'pass')).re).toBe('register')
    a.send({ t: 'register', name: 'Marshal Test', pass })
    const auth = await a.next('auth')
    expect(auth.profile.name).toBe('Marshal Test')
    expect(auth.profile.guest).toBe(false)
    expect(auth.token).toMatch(/^[0-9a-f]{64}$/)
    expect(auth.profile.collection).toEqual({})
    // nothing the server ever said contains the passphrase, and the profile carries no secret material
    for (const r of [a]) expect(r.texts.join('')).not.toContain(pass)
    expect(Object.keys(auth.profile)).not.toContain('pass')
    // the stored file holds neither the passphrase nor the token, only a salted hash and a token hash
    h.server.accounts.save(); h.server.store.flush()
    const text = readFileSync(join(h.dir, 'accounts.json'), 'utf8')
    expect(text).not.toContain(pass)
    expect(text).not.toContain(auth.token)
    const stored = (JSON.parse(text) as { accounts: { name: string; pass: { salt: string; hash: string } | null; sessions: { hash: string }[] }[] }).accounts.find((x) => x.name === 'Marshal Test')!
    expect(stored.pass!.salt).toMatch(/^[0-9a-f]{32}$/)
    expect(stored.pass!.hash).toMatch(/^[0-9a-f]{128}$/)
    expect(stored.sessions[0]!.hash).not.toBe(auth.token)
    // the name is taken, whatever its case
    const b = await raw(h)
    await b.hello()
    b.send({ t: 'register', name: 'marshal test', pass })
    expect((await b.next('error')).code).toBe('name')
    // resume by token on a new connection; the old one is told it was replaced
    const c = await raw(h)
    expect((await c.hello(auth.token)).profile?.name).toBe('Marshal Test')
    await a.next('kicked')
    const c2 = await raw(h)
    expect((await c2.hello('f'.repeat(64))).profile).toBeNull()
    // a wrong passphrase, then a lock after too many
    const d = await raw(h)
    await d.hello()
    for (let i = 0; i < 3; i++) { d.send({ t: 'login', name: 'Marshal Test', pass: `wrong pass ${i}` }); expect((await d.next('error', () => true, d.msgs.length)).code).toBe('auth') }
    d.send({ t: 'login', name: 'Marshal Test', pass })
    expect((await d.next('error', () => true, d.msgs.length)).code).toBe('locked')
    // an unknown name fails the same way as a wrong passphrase
    const e = await raw(h, {})
    await e.hello()
    e.send({ t: 'login', name: 'Nobody Here', pass })
    expect(['auth', 'locked']).toContain((await e.next('error')).code)
  })

  it('import of a local save grants the starter and a capped part of the rest, once', async () => {
    const cfg = h.server.cfg
    const rich: Record<string, number> = {}
    for (const id of [...Object.keys(db.rigs), ...Object.keys(db.operators), ...Object.keys(db.tactics)]) rich[id] = 9
    const save = { v: 3, commander: 'Forger', starter: 'concord', decks: [{ id: 'd1', name: 'All legends', draft: { sorties: starters.dominion!.sorties, tactics: {} } }], selectedDeck: 'd1', settings: {}, history: [], coachSeen: [], coachOff: false, match: null, collection: rich, parts: 999999, rewardRng: 1, pendingReward: { options: Object.keys(db.rigs).slice(0, 3), at: 1, enemy: 'x' }, ladder: { cleared: 12 }, xp: 999999 }
    const a = await raw(h)
    await a.hello(); a.send({ t: 'guest', name: 'Importer' }); await a.next('auth')
    a.send({ t: 'importSave', save })
    const p = (await a.next('profile')).profile
    const starterCards = new Set([...starters.concord!.sorties.flatMap((s) => [s.rig, s.operator]), ...Object.values(starters.concord!.tactics)])
    const extra = Object.keys(p.collection).filter((id) => !starterCards.has(id))
    expect(p.starter).toBe('concord')
    expect(p.imported).toBe(true)
    for (const id of starterCards) expect(p.collection[id]).toBe(1)
    expect(extra.length).toBeLessThanOrEqual(cfg.importExtraCards)
    for (const id of extra) { expect(p.collection[id]).toBe(1); expect(cfg.importRarities).toContain((db.rigs[id] ?? db.operators[id] ?? db.tactics[id])!.rarity) }
    expect(p.parts).toBe(cfg.importMaxParts)
    expect(p.level).toBe(cfg.importMaxLevel)
    expect(p.pendingReward).toBeNull()
    expect(p.name).toMatch(/^Importer-/)
    // the forged deck of unowned cards was dropped; the starter deck is there
    expect(p.decks.map((d) => d.id)).toEqual(['starter-concord'])
    // a second import, or an import into a Commander that already has a first deck, is refused
    a.send({ t: 'importSave', save })
    expect((await a.next('error', (m) => m.re === 'importSave')).code).toBe('state')
    // a save that is not a save is refused without harm
    const b = await raw(h)
    await b.hello(); b.send({ t: 'guest' }); await b.next('auth')
    b.send({ t: 'importSave', save: { v: 99 } })
    expect((await b.next('error', (m) => m.re === 'importSave')).code).toBe('state')
  })

  it('health and the page: one process serves both', async () => {
    const j = (await (await fetch(`${h.http}/health`)).json()) as Record<string, unknown>
    expect(j.ok).toBe(true)
    expect(typeof j.engine).toBe('string')
    const page = await fetch(`${h.http}/`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('npm run build')
    expect((await fetch(`${h.http}/api/nope`)).status).toBe(404)
    expect((await fetch(`${h.http}/health`, { method: 'POST' })).status).toBe(405)
  })
})

describe('M4 server: Joint Strike and Overdrive commands', () => {
  let h: Harness
  beforeAll(async () => { h = await startTestServer({ tickMs: 2, maxCatchUp: 4 }) })
  afterAll(async () => { await h.stop() })

  it('JOINT-1 / OVERDRIVE-1 reach the engine through the seat only: the engine names why each is refused at the start of a match', async () => {
    const a = await raw(h), b = await raw(h)
    const ra = await a.ready('concord'), rb = await b.ready('dominion')
    a.send({ t: 'roomCreate', deck: ra.deck })
    b.send({ t: 'roomJoin', code: (await a.next('room')).code, deck: rb.deck })
    const start = await a.next('matchStart')
    await b.next('matchStart')
    const st = start.state as unknown as State
    // nothing is on the field yet: a joint Strike is refused with the engine's own reason, as is Overdrive before Surge
    const wantJoint = checkCommand(st, start.side, { type: 'jointStrike', a: 0, b: 1 })
    const wantOd = checkCommand(st, start.side, { type: 'overdrive' })
    expect(wantJoint).not.toBeNull()
    expect(wantOd).not.toBeNull()
    a.send({ t: 'strikeIntent', seq: 1, slot: 0, partner: 1 })
    expect((await a.next('reject', (m) => m.seq === 1)).reason).toBe(wantJoint)
    a.send({ t: 'cmd', seq: 2, c: { type: 'overdrive' } })
    expect((await a.next('reject', (m) => m.seq === 2)).reason).toBe(wantOd)
    // a joint Strike cannot be sent as a plain command (its timing would then be the client's word), nor with a side
    expect(parseClientMsg({ t: 'cmd', seq: 3, c: { type: 'jointStrike', a: 0, b: 1, timing: 'perfect' } })).toBeNull()
    expect(parseClientMsg({ t: 'cmd', seq: 3, c: { type: 'overdrive', side: 'B' } })).toBeNull()
    expect(parseClientMsg({ t: 'strikeIntent', seq: 3, slot: 0, partner: 99 })).toBeNull()
    expect(parseClientMsg({ t: 'strikeIntent', seq: 3, slot: 0, partner: 1, timing: 'perfect' })).toEqual({ t: 'strikeIntent', seq: 3, slot: 0, partner: 1 })
    a.send({ t: 'concede' })
    await a.next('matchEnd')
  })
})
