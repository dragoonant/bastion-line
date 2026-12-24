// The bridge announcer (PLAN D29): turns the events of each tick into at most one voice line, with a priority per
// event, a cooldown per event and one channel that a line holds while it is spoken. Pure: no audio, no DOM, time is
// the engine's tick count. The lines and their ids come from data/announcer.json.
import type { Faction, GameEvent, Side, State } from '../engine'
import announcerJson from './data/announcer.json'

export type Who = 'officer' | 'intercept'
export interface AnnouncerEvent { who: Who; priority: number; cooldownSeconds: number; once: boolean; when: string; lines: Record<string, string[]> }
export interface Voice { name: string; short: string; faction: Faction | null; direction: string }
export interface AnnouncerTables { secondsPerWord: number; minSeconds: number; voices: Record<string, Voice>; events: Record<string, AnnouncerEvent> }
export const ANNOUNCER = announcerJson as unknown as AnnouncerTables

/** A line to speak: `id` is the voice cue (and the audio manifest key). */
export interface BridgeLine { id: `vo.${string}`; event: string; who: Who; voice: string; speaker: string; text: string; priority: number; seconds: number }

export const lineId = (voice: string, event: string, n: number): `vo.${string}` => (voice === 'intercept' ? `vo.intercept.${event}.${n}` : `vo.bridge.${voice}.${event}.${n}`)
/** Every line in the data, for the audio manifest and the script document. */
export function allLines(t: AnnouncerTables = ANNOUNCER): BridgeLine[] {
  const out: BridgeLine[] = []
  for (const [event, e] of Object.entries(t.events)) for (const [voice, lines] of Object.entries(e.lines)) lines.forEach((text, i) => out.push(make(t, event, e, voice, i, text)))
  return out
}
function make(t: AnnouncerTables, event: string, e: AnnouncerEvent, voice: string, i: number, text: string): BridgeLine {
  const words = text.split(/\s+/).filter(Boolean).length
  return { id: lineId(voice, event, i + 1), event, who: e.who, voice, speaker: t.voices[voice]?.name ?? voice, text, priority: e.priority, seconds: Math.max(t.minSeconds, words * t.secondsPerWord) }
}

const isSide = (v: unknown): v is Side => v === 'A' || v === 'B'
/** The announcer events a game event stands for, from the point of view of `me`. */
export function momentsOf(e: GameEvent, me: Side, seen: { contact: boolean }): string[] {
  const side = isSide(e.side) ? e.side : null
  const mine = side === me
  switch (e.type) {
    case 'launch': return mine ? ['launch'] : []
    case 'hit': case 'structureHit': {
      const out: string[] = []
      if (!seen.contact) { seen.contact = true; out.push('firstContact') }
      const t = e.target as { kind?: unknown; side?: unknown } | undefined
      if (e.type === 'structureHit' && t?.kind === 'bastion' && t.side === me) out.push('bastionHit')
      return out
    }
    case 'bastionFallen': return mine ? ['bastionFallenOwn'] : ['bastionFallenEnemy', 'enemyBastionLost']
    case 'carrierExposed': return mine ? ['carrierExposedOwn'] : ['carrierExposedEnemy', 'enemyCarrierExposed']
    case 'surge': return ['surge']
    // JOINT-1: a joint Strike is a hold that names a partner
    case 'hold': return !side ? [] : e.joint === true ? [mine ? 'jointStrike' : 'enemyJointStrike'] : mine ? [] : ['enemyStrike']
    case 'strike': return mine && e.timing === 'perfect' ? ['strikePerfect'] : []
    case 'overdrive': return side ? [mine ? 'overdrive' : 'enemyOverdrive'] : []
    case 'end': return e.winner === me ? ['victory', 'enemyDefeat'] : e.winner === 'draw' ? [] : ['defeat']
    default: return []
  }
}

export class Announcer {
  private last = new Map<string, number>()
  private said = new Set<string>()
  private turn = new Map<string, number>()
  private seen = { contact: false }
  /** the tick the channel is busy until, and the priority of the line holding it */
  private busyUntil = -1
  private busyPriority = 0
  private started = false
  /** one waiting line (the best of what was dropped at the same moment), spoken when the channel frees */
  private waiting: { line: BridgeLine; until: number } | null = null
  constructor(readonly faction: Faction, readonly me: Side = 'A', private t: AnnouncerTables = ANNOUNCER) {}

  private pick(event: string, tick: number, hz: number): BridgeLine | null {
    const e = this.t.events[event]
    if (!e) return null
    if (e.once && this.said.has(event)) return null
    const last = this.last.get(event)
    if (last !== undefined && tick - last < e.cooldownSeconds * hz) return null
    const voice = e.who === 'intercept' ? 'intercept' : this.faction
    const lines = e.lines[voice]
    if (!lines || lines.length === 0) return null
    const i = (this.turn.get(event) ?? 0) % lines.length
    return make(this.t, event, e, voice, i, lines[i]!)
  }
  private speak(l: BridgeLine, tick: number, hz: number): BridgeLine {
    this.last.set(l.event, tick); this.said.add(l.event); this.turn.set(l.event, (this.turn.get(l.event) ?? 0) + 1)
    this.busyUntil = tick + Math.ceil(l.seconds * hz); this.busyPriority = l.priority
    return l
  }

  /** Feed one tick. Returns the line to start now, or null. */
  feed(state: State, events: readonly GameEvent[]): BridgeLine | null {
    const hz = state.tuning['tick.hz'] ?? 10, tick = state.tick
    const names: string[] = []
    if (!this.started) { this.started = true; if (!state.ended) names.push('matchStart') }
    for (const e of events) names.push(...momentsOf(e, this.me, this.seen))
    const cands = names.map((n) => this.pick(n, tick, hz)).filter((l): l is BridgeLine => l !== null).sort((a, b) => b.priority - a.priority)
    const free = tick >= this.busyUntil
    const top = cands[0]
    if (top && (free || top.priority > this.busyPriority)) {
      // the next best of the same moment waits its turn (an enemy reaction after the officer's line), but not for long
      const next = cands.find((c) => c !== top && c.event !== top.event && c.who !== top.who)
      this.waiting = next ? { line: next, until: tick + Math.ceil((top.seconds + 4) * hz) } : null
      return this.speak(top, tick, hz)
    }
    if (top && !this.waiting && top.priority >= 5) this.waiting = { line: top, until: tick + 6 * hz } // too important to drop
    if (free && this.waiting) {
      const w = this.waiting; this.waiting = null
      const e = this.t.events[w.line.event]
      if (tick <= w.until && !(e?.once && this.said.has(w.line.event))) return this.speak(w.line, tick, hz)
    }
    return null
  }
}
