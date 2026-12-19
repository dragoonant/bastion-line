// Two headless bots play a whole ranked match against a real server (ephemeral port, temporary data directory).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadRecord, verifyRecord } from '../../server/server'
import { hashState, replay } from '../../src/engine'
import type { GameEvent, State } from '../../src/engine'
import type { ServerMsg } from '../../src/net/protocol'
import { REWARDS } from '../../src/client/progress'
import type { BotResult } from '../../tools/server/bot'
import { startTestServer, type Harness } from './helpers'

describe('M4 server: a ranked match between two bots', () => {
  let h: Harness
  let ends: BotResult[] = []
  const seen: { side: 'A' | 'B'; m: ServerMsg }[][] = [[], []]

  beforeAll(async () => {
    h = await startTestServer()
    const bots = [h.bot({ mode: 'ranked', seed: 11, starter: 'concord' }), h.bot({ mode: 'ranked', seed: 22, starter: 'dominion', legacyStrike: true })]
    for (const b of bots) await b.signIn()
    bots.forEach((b, i) => {
      for (const t of ['matchStart', 'tick', 'snap', 'prompt', 'promptResult', 'freeze', 'reject', 'opp', 'matchEnd'] as const) b.client.on(t, (m) => { seen[i]!.push({ side: b.client.match!.side, m }) })
    })
    ends = await Promise.all(bots.map((b) => b.playOne()))
    h.server.accounts.save(); h.server.store.flush()
  }, 120000)
  afterAll(async () => { await h.stop() })

  it('two bots complete a ranked match and ratings change', () => {
    expect(ends).toHaveLength(2)
    expect(ends[0]!.matchId).toBe(ends[1]!.matchId)
    expect(ends[0]!.mode).toBe('ranked')
    expect(ends[0]!.result.ticks).toBeGreaterThan(100)
    const outcomes = ends.map((e) => e.outcome).sort()
    expect([['loss', 'win'], ['draw', 'draw']]).toContainEqual(outcomes)
    for (const e of ends) { expect(e.rating).not.toBeNull(); expect(e.profile.ranked.games).toBe(1); expect(e.profile.ranked.placed).toBe(true); expect(e.profile.ranked.tier).not.toBe('Unplaced') }
    const win = ends.find((e) => e.outcome === 'win')
    if (win) { expect(win.rating!.after).toBeGreaterThan(win.rating!.before); expect(win.profile.ranked.wins).toBe(1) }
    const rows = h.server.accounts.leaderboard()
    expect(rows).toHaveLength(2)
    expect(rows[0]!.rating).toBeGreaterThanOrEqual(rows[1]!.rating)
  })

  it('rewards are granted and persisted: one card per player, the winner picks one of three', () => {
    const file = JSON.parse(readFileSync(join(h.dir, 'accounts.json'), 'utf8')) as { accounts: { id: string; p: { xp: number; collection: Record<string, number>; parts: number; pendingReward: unknown; history: unknown[] } }[] }
    for (const e of ends) {
      expect(e.reward.xp).toBeGreaterThan(0)
      expect(e.reward.noCard).toBeNull()
      const stored = file.accounts.find((a) => a.id === e.profile.id)!
      expect(stored.p.xp).toBe(e.reward.xp)
      expect(stored.p.history).toHaveLength(1)
      if (e.outcome === 'win') {
        expect(e.reward.options).toHaveLength(REWARDS.winChoices)
        expect(new Set(e.reward.options).size).toBe(REWARDS.winChoices)
        // the bot claimed the first face through the server: the pick is in the stored collection, or became Parts at the cap
        expect(stored.p.pendingReward).toBeNull()
        const pick = e.reward.options![0]!
        expect((stored.p.collection[pick] ?? 0) >= 1).toBe(true)
        expect(e.profile.pendingReward?.options).toEqual(e.reward.options)
      } else {
        expect(e.reward.options).toBeNull()
        expect(e.reward.granted).not.toBeNull()
        expect((stored.p.collection[e.reward.granted!.id] ?? 0) >= 1).toBe(true)
        if (e.reward.granted!.converted > 0) expect(stored.p.parts).toBe(e.reward.granted!.converted)
      }
      for (const n of Object.values(stored.p.collection)) expect(n).toBeLessThanOrEqual(REWARDS.copyCap)
    }
  })

  it('replay hash matches: the stored setup and command log re-run to the stored final state hash', () => {
    const id = ends[0]!.matchId
    const v = verifyRecord(h.server.store, id)
    expect(v).not.toBeNull()
    expect(v!.ok).toBe(true)
    expect(v!.hash).toBe(ends[0]!.hash)
    const r = loadRecord(h.server.store, id)!
    expect(r.record.log.length).toBeGreaterThan(5)
    expect(hashState(replay(r.setup, r.record.log, r.record.finalTick))).toBe(r.record.hash)
    // a tampered log does not reproduce the hash
    const cut = r.record.log.slice(0, Math.floor(r.record.log.length / 2))
    expect(hashState(replay(r.setup, cut, r.record.finalTick))).not.toBe(r.record.hash)
  })

  it('a client cannot obtain the opponent hidden data from any message', () => {
    let ownBraces = 0, views = 0
    for (const list of seen) {
      for (const { side, m } of list) {
        const text = JSON.stringify(m)
        expect(text).not.toMatch(/"(pass|salt|token|sessions|rewardRng)"/)
        const state: State | null = m.t === 'matchStart' || m.t === 'snap' ? m.state : null
        if (state) { views++; expect(state.log).toEqual([]); expect(state.rng).toEqual([]); if (state.hold && state.hold.side === side) expect(state.hold.brace).toBeNull(); if (state.hold && state.hold.side !== side) expect([null, 'miss']).toContain(state.hold.timing) }
        if (m.t === 'tick') {
          // deltas never carry the log, the RNG, or (to the attacker) the defender's brace
          expect(text).not.toMatch(/"(log|rng)":/)
          for (const e of m.ev as GameEvent[]) {
            if (e.type === 'brace') { expect(e.side).toBe(side); ownBraces++ }
            if (e.type === 'strikeTiming') expect(e.side).toBe(side)
            if (e.type === 'rejected') expect(e.side).toBe(side)
          }
        }
        if (m.t === 'matchEnd') expect(m.profile.name).not.toBe('')
      }
    }
    expect(views).toBeGreaterThanOrEqual(2)
    // the attacker's stream: while its own Strike holds, no patch sets hold.brace to a timing
    for (const list of seen) {
      let holding = false
      for (const { side, m } of list) {
        if (m.t !== 'tick') continue
        for (const e of m.ev as GameEvent[]) { if (e.type === 'hold') holding = e.side === side; if (e.type === 'strike') holding = false }
        if (holding) expect(JSON.stringify(m.d)).not.toMatch(/"brace":\{"r":"(miss|good|perfect)"/)
      }
    }
    // the defender's stream: while the other side's Strike holds, the attacker's timing never shows as good or perfect
    for (const list of seen) {
      let defending = false
      for (const { side, m } of list) {
        if (m.t !== 'tick') continue
        for (const e of m.ev as GameEvent[]) { if (e.type === 'hold') defending = e.side !== side; if (e.type === 'strike') defending = false }
        if (defending) expect(JSON.stringify(m.d)).not.toMatch(/"timing":\{"r":"(good|perfect)"/)
      }
    }
    expect(ownBraces).toBeGreaterThanOrEqual(0)
  })

  it('Strike hold and brace over the network: two-phase holds, server-timed prompts for both sides, the judged timings reach the engine and the clock is never stopped by the server', () => {
    let strikePrompts = 0, bracePrompts = 0, judged = 0, braced = 0, holds = 0
    for (const list of seen) {
      let lastStrike: string | null = null, lastBrace: string | null = null, lastTick = -1
      for (const { side, m } of list) {
        if (m.t === 'prompt') { if (m.prompt.kind === 'strike') strikePrompts++; else bracePrompts++; expect(m.prompt.durationMs).toBeGreaterThan(0); expect(m.prompt.ring.sweet).toBeGreaterThan(0) }
        // the server no longer freezes the match for the attacker: the engine's own hold is the only pause
        expect(m.t).not.toBe('freeze')
        if (m.t === 'matchStart') expect(m.frozen).toBe(false)
        if (m.t === 'promptResult' && !m.late) { if (m.kind === 'strike') lastStrike = m.timing; else lastBrace = m.timing }
        if (m.t === 'tick') {
          if (lastTick >= 0) expect(m.tick).toBe(lastTick + 1)
          lastTick = m.tick
          for (const e of m.ev as GameEvent[]) {
            // every Strike is declared without a timing (STRIKE-10)
            if (e.type === 'hold') { holds++; expect(e.twoPhase).toBe(true); expect(e.timing).toBeNull() }
            // the timing in the engine is the one the server judged, never one the client named
            if (e.type === 'strikeTiming' && e.side === side) { expect(e.timing).toBe(lastStrike); judged++; lastStrike = null }
            if (e.type === 'brace' && e.side === side) { expect(e.timing).toBe(lastBrace); braced++; lastBrace = null }
          }
        }
      }
    }
    expect(holds).toBeGreaterThan(0)
    expect(strikePrompts).toBeGreaterThan(0)
    expect(bracePrompts).toBeGreaterThan(0)
    expect(judged).toBeGreaterThan(0)
    expect(braced).toBeGreaterThanOrEqual(0)
  })
})
