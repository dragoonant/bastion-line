// PROG-5 on the server: mission progress is counted from the server's own match statistics and paid by the server.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { board, MISSIONS } from '../../src/client/missions'
import { REWARDS } from '../../src/client/progress'
import { parseClientMsg } from '../../src/net/protocol'
import type { ServerMsgOf } from '../../src/net/protocol'
import { raw, startTestServer, type Harness, type Raw } from './helpers'

describe('M4 server: missions', () => {
  let h: Harness
  beforeAll(async () => { h = await startTestServer({ tickMs: 2, maxCatchUp: 4 }) })
  afterAll(async () => { await h.stop() })
  async function room(): Promise<{ a: Raw; b: Raw }> {
    const a = await raw(h), b = await raw(h)
    const ra = await a.ready('concord'), rb = await b.ready('dominion')
    a.send({ t: 'roomCreate', deck: ra.deck })
    b.send({ t: 'roomJoin', code: (await a.next('room')).code, deck: rb.deck })
    await Promise.all([a.next('matchStart'), b.next('matchStart')])
    return { a, b }
  }
  const first = MISSIONS.beginner.find((m) => m.metric === 'matches' && m.goal === 1)!

  it('a match conceded too early to give a card moves no mission', async () => {
    const { a, b } = await room()
    a.send({ t: 'concede' })
    const [ea, eb] = await Promise.all([a.next('matchEnd'), b.next('matchEnd')])
    expect(ea.reward.noCard).not.toBeNull()
    expect(ea.missions).toEqual([])
    expect(eb.missions).toEqual([])
    expect(ea.profile.missions.beginner).toEqual({})
  })

  it('a finished match counts for both players; a finished mission is paid once, by the server', async () => {
    const { a, b } = await room()
    a.send({ t: 'cmd', seq: 1, c: { type: 'launch', slot: 0, lane: 0, pos: 10 } })
    // past the early-concession limit of the reward rules, then end it
    await a.next('tick', (m) => m.tick > (REWARDS.concedeMinSeconds + 2) * 10, 0, 30000)
    a.send({ t: 'concede' })
    const [ea, eb] = await Promise.all([a.next('matchEnd'), b.next('matchEnd')])
    for (const e of [ea, eb]) {
      const moved = e.missions.find((m) => m.id === first.id)!
      expect(moved).toMatchObject({ group: 'beginner', before: 0, after: 1, goal: 1, done: true })
      expect(e.profile.missions.beginner[first.id]).toEqual({ n: 1, claimed: false })
      // the client's own board function reads the server's state
      const row = board(e.profile.missions, Date.now()).find((r) => r.def.id === first.id)!
      expect(row.done).toBe(true)
      expect(row.claimed).toBe(false)
    }
    // the loser launched once: a launches mission (if the week has one) moved by exactly the server's count
    expect(ea.stats.A.launches + ea.stats.B.launches).toBe(1)
    // the winner must pick a card before anything else is asked of them; the loser claims the mission now
    const parts0 = ea.profile.parts
    a.send({ t: 'claimMission', id: first.id })
    const paid = await a.next('missionPaid')
    expect(paid).toMatchObject({ id: first.id, title: first.title, reward: first.reward })
    const p1 = (await a.next('profile', (m) => m.profile.missions.beginner[first.id]?.claimed === true)).profile
    expect(p1.parts).toBe(parts0 + (first.reward.parts ?? 0) + paid.converted)
    if (first.reward.card) expect(paid.card).not.toBeNull()
    // twice: refused, nothing more is paid
    a.send({ t: 'claimMission', id: first.id })
    expect((await a.next('error', (m) => m.re === 'claimMission')).code).toBe('reward')
    // a mission that is not finished, and one that does not exist
    const open = board(p1.missions, Date.now()).find((r) => !r.done)!
    for (const id of [open.def.id, 'no-such-mission']) {
      const i = a.msgs.length
      a.send({ t: 'claimMission', id })
      expect((await a.next('error', (m) => m.re === 'claimMission', i)).code).toBe('reward')
    }
    a.send({ t: 'getProfile' })
    const p2 = (await a.next('profile', () => true, a.msgs.length)).profile as ServerMsgOf<'profile'>['profile']
    expect(p2.parts).toBe(p1.parts)
  }, 40000)

  it('no client message can set mission progress: claimMission carries an id and nothing else', () => {
    expect(parseClientMsg({ t: 'claimMission', id: 'x', n: 99, claimed: false, reward: { parts: 9999 } })).toEqual({ t: 'claimMission', id: 'x' })
    expect(parseClientMsg({ t: 'missionProgress', id: 'x', n: 5 })).toBeNull()
    expect(parseClientMsg({ t: 'claimMission' })).toBeNull()
  })
})
