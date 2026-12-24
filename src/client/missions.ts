// Missions (PROG-5): beginner missions that teach the game and seven weekly missions, counted from finished matches.
// Pure functions over plain JSON, with the clock passed in: the same module can run on a server for online accounts.
// Nothing here applies a rule: a match's facts are counts from the event-log statistics and the deck that was flown.
import { query } from '../engine'
import type { Deck } from '../engine'
import missionsJson from './data/missions.json'
import { db } from './data'
import type { MatchStats } from './stats'

export type Metric =
  | 'matches' | 'wins' | 'ladderWins' | 'launches' | 'downs' | 'strikes' | 'timedStrikes' | 'perfectStrikes' | 'braces' | 'perfectBraces'
  | 'abilities' | 'tactics' | 'bastions' | 'structureDamage' | 'unitDamage' | 'wardens' | 'hunters' | 'breachers' | 'doctrines' | 'links' | 'bastionsKept'
  | 'jointStrikes' | 'overdrives'
export interface MissionReward { parts?: number; /** roll one card with this outcome's reward odds */ card?: 'win' | 'draw' | 'loss' }
export interface MissionDef { id: string; title: string; text: string; metric: Metric; goal: number; min?: number; teaches?: string; reward: MissionReward }
export interface MissionTables { weeklyCount: number; beginner: MissionDef[]; weekly: MissionDef[] }
export const MISSIONS = missionsJson as unknown as MissionTables

export interface Prog { n: number; claimed: boolean }
export interface MissionsState { beginner: Record<string, Prog>; /** the UTC week the weekly progress belongs to */ week: number; weekly: Record<string, Prog> }
export const emptyMissions = (): MissionsState => ({ beginner: {}, week: 0, weekly: {} })

/** What one finished match counts for, by metric, from the player's own side. */
export type MatchFacts = Record<Metric, number>
export interface FactsInput { outcome: 'win' | 'loss' | 'draw'; /** a ladder match */ rung: boolean; stats: MatchStats; /** the side the player flew */ side?: 'A' | 'B'; deck: Deck; /** Bastions a side starts with */ bastions?: number }
export function factsOf(r: FactsInput): MatchFacts {
  const side = r.side ?? 'A'
  const me = r.stats[side], foe = r.stats[side === 'A' ? 'B' : 'A']
  const doctrine = (d: string): number => r.deck.sorties.filter((s) => db.operators[s.operator]?.doctrine === d).length
  const wardens = doctrine('warden'), hunters = doctrine('hunter'), breachers = doctrine('breacher')
  const start = r.bastions ?? 2
  return {
    matches: 1, wins: r.outcome === 'win' ? 1 : 0, ladderWins: r.outcome === 'win' && r.rung ? 1 : 0,
    launches: me.launches, downs: me.downs, strikes: me.strikes, perfectStrikes: me.perfectStrikes, timedStrikes: me.perfectStrikes + (me.goodStrikes ?? 0),
    braces: me.braces, perfectBraces: me.perfectBraces, abilities: me.abilities, tactics: me.tactics,
    bastions: foe.bastionsLost, structureDamage: me.structureDamage, unitDamage: me.unitDamage ?? 0,
    wardens, hunters, breachers, doctrines: [wardens, hunters, breachers].filter((n) => n > 0).length,
    links: query.links(db, r.deck).active.length,
    bastionsKept: r.outcome === 'win' ? Math.max(0, start - me.bastionsLost) : 0,
    jointStrikes: me.jointStrikes ?? 0, overdrives: me.overdrives ?? 0,
  }
}

const WEEK_MS = 7 * 24 * 3600 * 1000
const FIRST_MONDAY = 4 * 24 * 3600 * 1000 // 1970-01-05 00:00 UTC
/** The UTC week number of a time (weeks start on Monday 00:00 UTC). */
export const weekOf = (now: number): number => Math.floor((now - FIRST_MONDAY) / WEEK_MS)
/** When the week of `now` ends. */
export const weekEnds = (now: number): number => FIRST_MONDAY + (weekOf(now) + 1) * WEEK_MS
/** The week's missions: `weeklyCount` of the pool, the same for everyone in that week. */
export function weeklyFor(week: number, t: MissionTables = MISSIONS): MissionDef[] {
  const pool = t.weekly.slice()
  let h = (Math.imul(week ^ 0x9e3779b9, 2654435761) >>> 0) || 1
  const next = (): number => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296 }
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); const x = pool[i]!; pool[i] = pool[j]!; pool[j] = x }
  const ids = new Set(pool.slice(0, Math.min(t.weeklyCount, pool.length)).map((m) => m.id))
  return t.weekly.filter((m) => ids.has(m.id)) // listed in the data's order
}

/** Starts the weekly missions again when the week has changed. Returns the same object when nothing changes. */
export function rollWeek(st: MissionsState, now: number): MissionsState {
  const week = weekOf(now)
  return st.week === week ? st : { beginner: st.beginner, week, weekly: {} }
}

export interface MissionRow { def: MissionDef; group: 'beginner' | 'weekly'; n: number; done: boolean; claimed: boolean }
/** Every mission on the board right now, beginner first. */
export function board(st: MissionsState, now: number, t: MissionTables = MISSIONS): MissionRow[] {
  const cur = rollWeek(st, now)
  const row = (def: MissionDef, group: 'beginner' | 'weekly', p: Prog | undefined): MissionRow => ({ def, group, n: Math.min(def.goal, p?.n ?? 0), done: (p?.n ?? 0) >= def.goal, claimed: p?.claimed === true })
  return [...t.beginner.map((d) => row(d, 'beginner', cur.beginner[d.id])), ...weeklyFor(cur.week, t).map((d) => row(d, 'weekly', cur.weekly[d.id]))]
}

export interface Progressed { id: string; group: 'beginner' | 'weekly'; title: string; before: number; after: number; goal: number; done: boolean }
const gain = (d: MissionDef, f: MatchFacts): number => (d.min !== undefined ? (f[d.metric] >= d.min ? 1 : 0) : Math.max(0, Math.floor(f[d.metric] ?? 0)))
/** Counts one finished match. Returns the new state and the missions that moved. */
export function applyMatch(st: MissionsState, f: MatchFacts, now: number, t: MissionTables = MISSIONS): { state: MissionsState; progressed: Progressed[] } {
  const cur = rollWeek(st, now)
  const out: MissionsState = { beginner: { ...cur.beginner }, week: cur.week, weekly: { ...cur.weekly } }
  const progressed: Progressed[] = []
  const step = (d: MissionDef, group: 'beginner' | 'weekly'): void => {
    const p = out[group][d.id] ?? { n: 0, claimed: false }
    if (p.n >= d.goal) return
    const add = gain(d, f)
    if (add <= 0) return
    const after = Math.min(d.goal, p.n + add)
    out[group][d.id] = { n: after, claimed: p.claimed }
    progressed.push({ id: d.id, group, title: d.title, before: p.n, after, goal: d.goal, done: after >= d.goal })
  }
  for (const d of t.beginner) step(d, 'beginner')
  for (const d of weeklyFor(cur.week, t)) step(d, 'weekly')
  return { state: out, progressed }
}

/** Marks a finished mission as claimed and says what it pays. Null when it is not on the board, not finished, or already claimed. */
export function claim(st: MissionsState, id: string, now: number, t: MissionTables = MISSIONS): { state: MissionsState; reward: MissionReward; def: MissionDef } | null {
  const cur = rollWeek(st, now)
  const row = board(cur, now, t).find((r) => r.def.id === id)
  if (!row || !row.done || row.claimed) return null
  const out: MissionsState = { beginner: { ...cur.beginner }, week: cur.week, weekly: { ...cur.weekly } }
  out[row.group][id] = { n: row.def.goal, claimed: true }
  return { state: out, reward: row.def.reward, def: row.def }
}
export const unclaimed = (st: MissionsState, now: number, t: MissionTables = MISSIONS): number => board(st, now, t).filter((r) => r.done && !r.claimed).length

/** Reads stored mission progress defensively (a save file or a server profile). */
export function cleanMissions(v: unknown): MissionsState {
  const out = emptyMissions()
  const o = v as { beginner?: unknown; week?: unknown; weekly?: unknown } | null
  if (!o || typeof o !== 'object') return out
  const group = (g: unknown): Record<string, Prog> => {
    const r: Record<string, Prog> = {}
    if (g && typeof g === 'object' && !Array.isArray(g)) for (const [id, p] of Object.entries(g as Record<string, unknown>)) {
      const q = p as { n?: unknown; claimed?: unknown } | null
      if (q && typeof q === 'object' && typeof q.n === 'number' && Number.isFinite(q.n) && q.n >= 0) r[id] = { n: Math.floor(q.n), claimed: q.claimed === true }
    }
    return r
  }
  out.beginner = group(o.beginner); out.weekly = group(o.weekly)
  out.week = typeof o.week === 'number' && Number.isFinite(o.week) ? Math.floor(o.week) : 0
  return out
}
export const rewardText = (r: MissionReward): string => [r.parts ? `${r.parts} Parts` : '', r.card ? 'a card' : ''].filter(Boolean).join(' and ') || 'nothing'
