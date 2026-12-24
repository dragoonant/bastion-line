// D31, Strike films online: when a Strike lands the server holds the match clock for both players while the film
// plays; it resumes when every screen is done, when either player skips, or at a hard cap. Real server, two bots.
import { afterEach, describe, expect, it } from 'vitest'
import type { Config } from '../../server/config'
import { loadRecord, verifyRecord } from '../../server/server'
import type { ServerMsgOf } from '../../src/net/protocol'
import type { BotOptions } from '../../tools/server/bot'
import { sleep, startTestServer, until, type Harness } from './helpers'

type Mark = { at: number; t: 'tick' | 'film' | 'filmEnd'; tick?: number; id?: number; why?: string; by?: string }
interface Run { marks: Mark[][]; ends: ServerMsgOf<'matchEnd'>[]; sides: string[]; matchId: string; strikes: number }

let h: Harness | null = null
afterEach(async () => { await h?.stop(); h = null })

/** Two bots in the casual queue. The match is conceded by the first bot once `films` films have ended (0: play it out). */
async function run(cfg: Partial<Config>, a: Partial<BotOptions>, b: Partial<BotOptions>, films: number, during?: (bots: ReturnType<Harness['bot']>[], marks: Mark[][]) => void): Promise<Run> {
  h = await startTestServer({ tickMs: 2, maxCatchUp: 4, ...cfg })
  const bots = [h.bot({ mode: 'casual', seed: 11, starter: 'concord', ...a }), h.bot({ mode: 'casual', seed: 12, starter: 'dominion', ...b })]
  const marks: Mark[][] = [[], []]
  let conceded = false
  bots.forEach((bot, i) => {
    bot.client.on('tick', (m) => marks[i]!.push({ at: performance.now(), t: 'tick', tick: m.tick }))
    bot.client.on('film', (m) => { marks[i]!.push({ at: performance.now(), t: 'film', id: m.id }); during?.(bots, marks) })
    bot.client.on('filmEnd', (m) => {
      marks[i]!.push({ at: performance.now(), t: 'filmEnd', id: m.id, why: m.why, ...(m.by ? { by: m.by } : {}) })
      if (films && !conceded && marks[0]!.filter((x) => x.t === 'filmEnd').length >= films) { conceded = true; bots[0]!.match?.concede() }
    })
  })
  await Promise.all(bots.map((x) => x.signIn()))
  const plays = bots.map((x) => x.playOne())
  const first = await plays[0]!
  // a bot that was dropped on purpose never hears the end
  const ends = [first, await Promise.race([plays[1]!, sleep(400).then(() => first)])]
  await until(() => h!.server.finished === 1)
  return { marks, ends, sides: bots.map((x) => x.match!.side), matchId: ends[0]!.matchId, strikes: bots[0]!.events.filter((e) => e.type === 'strike').length }
}
/** Each film of one stream as [film mark, filmEnd mark, ticks received in between]. */
function spans(list: Mark[]): { film: Mark; end: Mark; ticksInside: number; ms: number }[] {
  const out: { film: Mark; end: Mark; ticksInside: number; ms: number }[] = []
  for (let i = 0; i < list.length; i++) {
    if (list[i]!.t !== 'film') continue
    const j = list.findIndex((m, k) => k > i && m.t === 'filmEnd' && m.id === list[i]!.id)
    if (j < 0) continue
    out.push({ film: list[i]!, end: list[j]!, ticksInside: list.slice(i, j).filter((m) => m.t === 'tick').length, ms: list[j]!.at - list[i]!.at })
  }
  return out
}

describe('M4 server: Strike films pause the match for both players (D31)', () => {
  it('a landed Strike holds the clock for both until both screens report the film done; no tick is skipped and the replay still verifies', async () => {
    const r = await run({ filmMaxMs: 3000, filmSkipAfterMs: 10 }, { films: 'watch', filmMs: 40 }, { films: 'watch', filmMs: 25 }, 0)
    expect(r.strikes).toBeGreaterThan(0)
    for (const list of r.marks) {
      const s = spans(list)
      // every Strike that landed (but one that ended the match) played a film on this stream
      expect(s.length).toBeGreaterThanOrEqual(r.strikes - 1)
      expect(s.length).toBeGreaterThan(0)
      for (const x of s) {
        expect(x.ticksInside).toBe(0) // the clock stood still for this player
        expect(x.end.why).toBe('done')
        expect(x.ms).toBeGreaterThanOrEqual(35) // it waited for the slower screen (40 ms), not the faster one
        expect(x.ms).toBeLessThan(1500)
      }
      // the tick stream has no gap and no repeat across the pauses
      const ticks = list.filter((m) => m.t === 'tick').map((m) => m.tick!)
      for (let i = 1; i < ticks.length; i++) expect(ticks[i]).toBe(ticks[i - 1]! + 1)
    }
    // both players were paused by the same films
    expect(spans(r.marks[0]!).map((x) => x.film.id)).toEqual(spans(r.marks[1]!).map((x) => x.film.id))
    // deterministic: the pause is outside the engine, so the stored log replays to the stored hash
    expect(verifyRecord(h!.server.store, r.matchId)?.ok).toBe(true)
    const rec = loadRecord(h!.server.store, r.matchId)!.record
    expect(rec.finalTick).toBe(r.ends[0]!.result.ticks)
    expect(JSON.stringify(rec.log)).not.toContain('film')
  })

  it('either player can skip: the film ends for both, not before filmSkipAfterMs, and names who skipped', async () => {
    const r = await run({ filmMaxMs: 4000, filmSkipAfterMs: 60 }, { films: 'stall' }, { films: 'skip' }, 3)
    for (const list of r.marks) {
      const s = spans(list)
      expect(s.length).toBeGreaterThanOrEqual(3)
      for (const x of s.slice(0, 3)) {
        expect(x.end.why).toBe('skip')
        expect(x.end.by).toBe(r.sides[1])
        expect(x.ticksInside).toBe(0)
        expect(x.ms).toBeGreaterThanOrEqual(50) // an instant skip is held until the hit has been shown
        expect(x.ms).toBeLessThan(2000)
      }
    }
    expect(h!.server.finished).toBe(1)
  })

  it('a client that never answers cannot freeze the match: the hard cap resumes it', async () => {
    const r = await run({ filmMaxMs: 120, filmSkipAfterMs: 10 }, { films: 'stall' }, { films: 'stall' }, 3)
    for (const list of r.marks) {
      for (const x of spans(list).slice(0, 3)) {
        expect(x.end.why).toBe('cap')
        expect(x.ms).toBeGreaterThanOrEqual(110)
        expect(x.ms).toBeLessThan(1200)
        expect(x.ticksInside).toBe(0)
      }
    }
  })

  it('a player who drops during a film is not waited for, and the forfeit clock still runs', async () => {
    let dropped = false
    const r = await run({ filmMaxMs: 20000, filmSkipAfterMs: 10, reconnectMs: 300 }, { films: 'watch', filmMs: 30 }, { films: 'stall' }, 0, (bots) => {
      if (dropped) return
      dropped = true
      bots[1]!.active = false
      bots[1]!.client.close()
    })
    const s = spans(r.marks[0]!)
    expect(s.length).toBeGreaterThan(0)
    expect(s[0]!.end.why).toBe('done')
    expect(s[0]!.ms).toBeLessThan(2000) // nowhere near the 20 s cap
    expect(r.ends[0]!.result.reason).toBe('forfeit')
    expect(r.ends[0]!.outcome).toBe('win')
  }, 30000)

  it('clients that do not play films are never paused, and one that does is not held by one that does not', async () => {
    const r = await run({ filmMaxMs: 20000 }, {}, {}, 0)
    expect(r.strikes).toBeGreaterThan(0)
    expect(r.marks[0]!.some((m) => m.t === 'film')).toBe(false)
    await h!.stop(); h = null
    const r2 = await run({ filmMaxMs: 20000, filmSkipAfterMs: 10 }, { films: 'watch', filmMs: 20 }, {}, 3)
    for (const x of spans(r2.marks[0]!).slice(0, 3)) { expect(x.end.why).toBe('done'); expect(x.ms).toBeLessThan(1500) }
    // the other player's clock is held too (D31: both), though it shows no film
    expect(spans(r2.marks[1]!).slice(0, 3).every((x) => x.ticksInside === 0)).toBe(true)
  }, 30000)
})
