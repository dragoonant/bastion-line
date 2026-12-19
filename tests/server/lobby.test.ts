// The lobby additions on a real server: the AI fill offer, room rematch, deck edits, the health endpoint's CORS
// header, the result statistics and the fast-tick flag.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { configFromArgs } from '../../server/config'
import { LIMITS } from '../../src/net/protocol'
import type { ServerMsgOf } from '../../src/net/protocol'
import { raw, sleep, startTestServer, type Harness, type Raw } from './helpers'

async function roomMatch(h: Harness): Promise<{ a: Raw; b: Raw; sa: ServerMsgOf<'matchStart'>; sb: ServerMsgOf<'matchStart'> }> {
  const a = await raw(h), b = await raw(h)
  const ra = await a.ready('concord'), rb = await b.ready('dominion')
  a.send({ t: 'roomCreate', deck: ra.deck })
  const room = await a.next('room')
  b.send({ t: 'roomJoin', code: room.code, deck: rb.deck })
  const [sa, sb] = await Promise.all([a.next('matchStart'), b.next('matchStart')])
  return { a, b, sa, sb }
}
/** Ends the running match by A's concession and takes the winner's card, so both are free again. */
async function finish(a: Raw, b: Raw): Promise<{ ea: ServerMsgOf<'matchEnd'>; eb: ServerMsgOf<'matchEnd'> }> {
  const ia = a.msgs.length, ib = b.msgs.length
  a.send({ t: 'concede' })
  const [ea, eb] = await Promise.all([a.next('matchEnd', () => true, ia), b.next('matchEnd', () => true, ib)])
  for (const [r, e] of [[a, ea], [b, eb]] as const) {
    const pick = e.reward.options?.[0]
    if (pick) { const i = r.msgs.length; r.send({ t: 'claimReward', id: pick }); await r.next('profile', () => true, i) }
  }
  return { ea, eb }
}

describe('M4 server: lobby additions', () => {
  let h: Harness
  beforeAll(async () => { h = await startTestServer({ tickMs: 20, maxCatchUp: 1, aiFillMs: 120, allowOrigins: ['https://play.example.test'] }) })
  afterAll(async () => { await h.stop() })

  it('/health carries the CORS header for an allowed origin only, and answers a preflight', async () => {
    const port = new URL(h.http).port
    const ok = await fetch(`${h.http}/health`, { headers: { origin: 'http://localhost:5173' } })
    expect(ok.status).toBe(200)
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
    expect(ok.headers.get('vary')).toBe('Origin')
    expect((await ok.json()).ok).toBe(true)
    const same = await fetch(`${h.http}/health`, { headers: { origin: `http://127.0.0.1:${port}` } })
    expect(same.headers.get('access-control-allow-origin')).toBe(`http://127.0.0.1:${port}`)
    const listed = await fetch(`${h.http}/health`, { headers: { origin: 'https://play.example.test' } })
    expect(listed.headers.get('access-control-allow-origin')).toBe('https://play.example.test')
    const foreign = await fetch(`${h.http}/health`, { headers: { origin: 'https://elsewhere.example' } })
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull()
    const pre = await fetch(`${h.http}/health`, { method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'GET' } })
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
  })

  it('fill offer: a lone player who did not ask is offered the AI, may decline and is asked again, and accepts with fillAnswer', async () => {
    const a = await raw(h)
    const ra = await a.ready('league')
    // nothing is on offer before the wait
    a.send({ t: 'fillAnswer', accept: true })
    expect((await a.next('error', (m) => m.re === 'fillAnswer')).code).toBe('state')
    a.send({ t: 'queue', mode: 'ranked', deck: ra.deck })
    expect((await a.next('queued')).fillAi).toBe(false)
    const offer = await a.next('fillOffer')
    expect(offer.mode).toBe('ranked')
    expect(offer.waitedMs).toBeGreaterThanOrEqual(100)
    expect(h.server.matches.size).toBe(0)
    const i = a.msgs.length
    a.send({ t: 'fillAnswer', accept: false })
    await a.next('fillOffer', () => true, i)
    expect(h.server.queued).toBe(1)
    a.send({ t: 'fillAnswer', accept: true })
    const start = await a.next('matchStart')
    expect(start.mode).toBe('ai')
    expect(start.opponent.ai).toBe(true)
    // PROG-4: an unplaced Commander meets the lowest AI level
    const m = [...h.server.matches.values()].find((x) => x.id === start.matchId)!
    const aiSeat = m.seats[start.side === 'A' ? 'B' : 'A']
    expect(aiSeat.ai?.difficulty).toBe('easy')
    a.send({ t: 'concede' })
    const end = await a.next('matchEnd')
    expect(end.rating).toBeNull()
    expect(end.rematch).toBe(false)
  })

  it('PROG-4: a placed Commander above the lowest tier meets the configured AI level', async () => {
    const a = await raw(h)
    const ra = await a.ready('concord')
    const acc = h.server.accounts.get((await (async () => { a.send({ t: 'getProfile' }); return a.next('profile', () => true, a.msgs.length) })()).profile.id)!
    acc.p.ranked = { ...acc.p.ranked, games: 4, rating: h.server.cfg.ratingStart + 250 }
    a.send({ t: 'queue', mode: 'casual', deck: ra.deck, fillAi: true })
    const start = await a.next('matchStart')
    const m = [...h.server.matches.values()].find((x) => x.id === start.matchId)!
    expect(m.seats[start.side === 'A' ? 'B' : 'A'].ai?.difficulty).toBe(h.server.cfg.aiDifficulty)
    acc.p.ranked = { ...acc.p.ranked, rating: h.server.cfg.ratingStart - 150 }
    a.send({ t: 'concede' })
    await a.next('matchEnd')
    a.send({ t: 'queue', mode: 'casual', deck: ra.deck, fillAi: true })
    const again = await a.next('matchStart', (s) => s.matchId !== start.matchId)
    const m2 = [...h.server.matches.values()].find((x) => x.id === again.matchId)!
    expect(m2.seats[again.side === 'A' ? 'B' : 'A'].ai?.difficulty).toBe('easy')
    a.send({ t: 'concede' })
    await a.next('matchEnd', (e) => e.matchId === again.matchId)
  })

  it('rematch: both stay paired after a room match, one asks, the other agrees, and a new match starts with the same decks', async () => {
    const { a, b, sa } = await roomMatch(h)
    a.send({ t: 'cmd', seq: 1, c: { type: 'launch', slot: 0, lane: 0, pos: 10 } })
    await a.next('tick', (m) => m.tick > 8)
    const { ea, eb } = await finish(a, b)
    expect(ea.rematch).toBe(true)
    expect(eb.rematch).toBe(true)
    // the result carries the match statistics for the result screen: the same for both, whoever watched
    expect(ea.stats).toEqual(eb.stats)
    expect(ea.stats.A.launches + ea.stats.B.launches).toBe(1)
    expect(ea.stats[sa.side].launches).toBe(1)
    expect(Array.isArray(ea.stats.moments)).toBe(true)
    b.send({ t: 'rematch', accept: true })
    expect((await b.next('rematch')).state).toBe('waiting')
    const offered = await a.next('rematch')
    expect(offered.state).toBe('offered')
    expect(offered.by).not.toBe('')
    const ia = a.msgs.length, ib = b.msgs.length
    a.send({ t: 'rematch', accept: true })
    const [s2a, s2b] = await Promise.all([a.next('matchStart', () => true, ia), b.next('matchStart', () => true, ib)])
    expect(s2a.matchId).toBe(s2b.matchId)
    expect(s2a.matchId).not.toBe(sa.matchId)
    expect(s2a.mode).toBe('room')
    expect(s2a.side).not.toBe(s2b.side)
    // either can decline the next one: both are told and the pairing is over
    const e2 = await finish(a, b)
    expect(e2.ea.rematch).toBe(true)
    const ja = a.msgs.length, jb = b.msgs.length
    a.send({ t: 'rematch', accept: true })
    await b.next('rematch', (m) => m.state === 'offered', jb)
    b.send({ t: 'rematch', accept: false })
    expect((await a.next('rematch', (m) => m.state === 'declined', ja)).state).toBe('declined')
    expect((await b.next('rematch', (m) => m.state === 'declined', jb)).state).toBe('declined')
    a.send({ t: 'rematch', accept: true })
    expect((await a.next('error', (m) => m.re === 'rematch')).code).toBe('room')
    await sleep(60)
    expect(h.server.matches.size).toBe(0)
  })

  it('rematch: a player who leaves or queues elsewhere ends the offer for the other', async () => {
    const { a, b } = await roomMatch(h)
    await finish(a, b)
    a.send({ t: 'rematch', accept: true })
    await b.next('rematch', (m) => m.state === 'offered')
    const ia = a.msgs.length
    b.close()
    expect((await a.next('rematch', (m) => m.state === 'expired', ia)).state).toBe('expired')
    a.send({ t: 'rematch', accept: true })
    expect((await a.next('error', (m) => m.re === 'rematch')).code).toBe('room')
  })

  it('deck edits: save, rename by saving the same id, select and delete are checked against deckErrors and ownership', async () => {
    const a = await raw(h)
    const ra = await a.ready('concord')
    const step = async (m: Parameters<Raw['send']>[0]): Promise<ServerMsgOf<'profile'>['profile']> => { const i = a.msgs.length; a.send(m); return (await a.next('profile', () => true, i)).profile }
    let p = await step({ t: 'saveDeck', deck: { id: 'second', name: 'Second line', deck: ra.deck } })
    expect(p.decks.map((d) => d.id)).toContain('second')
    expect(p.selectedDeck).not.toBe('second')
    p = await step({ t: 'selectDeck', id: 'second' })
    expect(p.selectedDeck).toBe('second')
    p = await step({ t: 'saveDeck', deck: { id: 'second', name: 'Renamed', deck: ra.deck } })
    expect(p.decks.filter((d) => d.id === 'second')).toHaveLength(1)
    expect(p.decks.find((d) => d.id === 'second')!.name).toBe('Renamed')
    // an edit that breaks the deck rules, or uses a card the Commander does not own, is refused and nothing changes
    a.send({ t: 'saveDeck', deck: { id: 'second', name: 'Broken', deck: { sorties: ra.deck.sorties.slice(0, 2), tactics: {} } } })
    expect((await a.next('error', (m) => m.re === 'saveDeck')).code).toBe('deck')
    a.send({ t: 'selectDeck', id: 'nope' })
    expect((await a.next('error', (m) => m.re === 'selectDeck')).code).toBe('deck')
    p = await step({ t: 'getProfile' })
    expect(p.decks.find((d) => d.id === 'second')!.name).toBe('Renamed')
    p = await step({ t: 'deleteDeck', id: 'second' })
    expect(p.decks.some((d) => d.id === 'second')).toBe(false)
    expect(p.selectedDeck).toBe(p.decks[0]!.id)
    expect(LIMITS.decksMax).toBeGreaterThan(1)
  })

  it('--tick-ms and --allow-origin are read from the command line', () => {
    const c = configFromArgs(['--tick-ms', '5', '--allow-origin', 'https://play.example.test/some/page', '--port', '6001'])
    expect(c.tickMs).toBe(5)
    expect(c.maxCatchUp).toBeGreaterThanOrEqual(2)
    expect(c.allowOrigins).toEqual(['https://play.example.test'])
    expect(configFromArgs([]).tickMs).toBeNull()
    expect(configFromArgs(['--tick-ms', '0']).tickMs).toBeNull()
  })
})

describe('M4 server: accepting the AI fill starts the match at once', () => {
  let h: Harness
  const FILL = 700, TICK = 20
  beforeAll(async () => { h = await startTestServer({ tickMs: TICK, maxCatchUp: 1, aiFillMs: FILL, matchmakeMs: 15 }) })
  afterAll(async () => { await h.stop() })
  const leave = async (a: Raw, id: string): Promise<void> => { a.send({ t: 'concede' }); await a.next('matchEnd', (e) => e.matchId === id) }

  it('fillAnswer accept: matchStart arrives within about one tick, not after another wait', async () => {
    const a = await raw(h)
    const ra = await a.ready('concord')
    a.send({ t: 'queue', mode: 'casual', deck: ra.deck })
    await a.next('fillOffer')
    const t0 = performance.now()
    a.send({ t: 'fillAnswer', accept: true })
    const start = await a.next('matchStart')
    const took = performance.now() - t0
    expect(start.mode).toBe('ai')
    expect(took).toBeLessThan(TICK * 5)
    // and the match is running: the first tick follows one tick later
    await a.next('tick')
    expect(performance.now() - t0).toBeLessThan(TICK * 10)
    await leave(a, start.matchId)
  })

  it('queueing again with fillAi after the offer (what the client sends on "accept") starts at once and does not restart the wait', async () => {
    const a = await raw(h)
    const ra = await a.ready('dominion')
    a.send({ t: 'queue', mode: 'casual', deck: ra.deck })
    await a.next('fillOffer')
    const i = a.msgs.length, t0 = performance.now()
    a.send({ t: 'queue', mode: 'casual', deck: ra.deck, fillAi: true })
    expect((await a.next('queued', () => true, i)).fillAi).toBe(true)
    const start = await a.next('matchStart', () => true, i)
    expect(performance.now() - t0).toBeLessThan(TICK * 5)
    expect(start.mode).toBe('ai')
    expect(h.server.queued).toBe(0)
    await leave(a, start.matchId)
  })

  it('queueing again with fillAi before the wait is over keeps the time already waited', async () => {
    const a = await raw(h)
    const ra = await a.ready('league')
    const t0 = performance.now()
    a.send({ t: 'queue', mode: 'ranked', deck: ra.deck })
    await a.next('queued')
    await sleep(FILL / 2)
    const i = a.msgs.length
    a.send({ t: 'queue', mode: 'ranked', deck: ra.deck, fillAi: true })
    await a.next('queued', () => true, i)
    expect(h.server.queued).toBe(1)
    const start = await a.next('matchStart', () => true, i)
    const took = performance.now() - t0
    expect(took).toBeGreaterThanOrEqual(FILL - 30)
    expect(took).toBeLessThan(FILL * 1.3)
    // a different queue is a new wait
    await leave(a, start.matchId)
    a.send({ t: 'queue', mode: 'casual', deck: ra.deck })
    await a.next('fillOffer', () => true, a.msgs.length)
    const j = a.msgs.length
    a.send({ t: 'queue', mode: 'ranked', deck: ra.deck, fillAi: true })
    await a.next('queued', () => true, j)
    await sleep(FILL / 3)
    expect(h.server.queued).toBe(1)
    expect(a.msgs.slice(j).some((m) => m.t === 'matchStart')).toBe(false)
    a.send({ t: 'queueCancel' })
    await a.next('queueLeft', () => true, j)
  })
})
