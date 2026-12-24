// The guided first match: a short scripted lesson played on the real engine. The Commander takes one enemy Bastion
// the way the How to Play page describes it, one step at a time; the clock waits at each step until they act.
// Pure TypeScript (no DOM): the script decides what the opponent does, which player commands a step accepts,
// when the clock waits, and what the screen should point at. `TutorialSim` (sim.ts) runs it; the engine's rules
// are untouched: the lesson is a fixed seed, a chosen pair of starter decks, a handicap and a few tuning overrides.
import { checkCommand, createMatch, query, tn } from '../../engine'
import type { Command, Deck, Doctrine, GameEvent, Lane, Setup, State } from '../../engine'
import { db, starterIds, starters } from '../data'

export const TUTORIAL_SEED = 4117
/** the lane the lesson is flown in */
export const TUTORIAL_LANE: Lane = 0
export const TUTORIAL_ENEMY = 'Range Target Wing'
export const STEPS = ['warden', 'hunter', 'breachers', 'strike', 'brace', 'finish'] as const
export type StepId = (typeof STEPS)[number]
export type Phase = StepId | 'done'

/** What a step points at: cards in the hand, a spot or a stretch of the lane, a machine's Strike button, the ring. */
export interface TutorTarget { cards: number[]; spot?: { lane: Lane; pos: number }; strip?: { lane: Lane; from: number; to: number }; strike?: number; ring?: 'strike' | 'brace' }
export interface TutorView {
  phase: Phase
  /** 1-based step number and how many there are */
  n: number; of: number
  /** the clock is waiting for the Commander */
  waiting: boolean
  title: string
  body: string
  /** what to do right now, in one line */
  ask: string
  target: TutorTarget
  bastionDown: boolean
}

const doctrineSlots = (s: State, side: 'A' | 'B', d: Doctrine): number[] => s.sides[side].sorties.filter((u) => u.def.doctrine === d).map((u) => u.slot)

/** The lesson's decks, picked from the starters by what they field (no card ids are named here): the Commander's has
 *  a Warden, a Hunter and two Breachers; the range targets fly another starter that has a Warden and a Hunter. */
export function tutorialDecks(): { A: Deck; B: Deck } | null {
  const count = (deck: Deck): Record<Doctrine, number> => {
    const s = createMatch({ seed: 1, env: 'orbit', decks: { A: deck, B: deck }, cards: db })
    return { hunter: doctrineSlots(s, 'A', 'hunter').length, warden: doctrineSlots(s, 'A', 'warden').length, breacher: doctrineSlots(s, 'A', 'breacher').length }
  }
  const all = starterIds.map((id) => ({ id, deck: starters[id]!, n: count(starters[id]!) }))
  const mine = all.find((x) => x.n.warden >= 1 && x.n.hunter >= 1 && x.n.breacher >= 2)
  const theirs = all.find((x) => x.id !== mine?.id && x.n.warden >= 1 && x.n.hunter >= 1)
  return mine && theirs ? { A: mine.deck, B: theirs.deck } : null
}

/** The lesson's match setup. The handicap and the overrides make the steps dependable and quick: no opening shield,
 *  a softer target Bastion, a long clock and a part-filled Strike gauge. The opponent is scripted and passive. */
export function tutorialSetup(): Setup | null {
  const decks = tutorialDecks()
  if (!decks) return null
  return {
    seed: TUTORIAL_SEED, env: 'orbit', decks, cards: db,
    handicap: { A: { supplyRate: 2 }, B: { hullMult: 0.6 } },
    tuning: { 'bastion.shieldSeconds': 0, 'match.seconds': 900, 'fieldEvent.chance': 0, 'strike.start': 2, 'hotLaunch.bonus': 0 },
  }
}

export class TutorialScript {
  phase: Phase = 'warden'
  /** the clock waits for the Commander's move */
  waiting = true
  readonly lane = TUTORIAL_LANE
  readonly wardens: number[]; readonly hunters: number[]; readonly breachers: number[]
  private readonly foeWarden: number; private readonly foeHunter: number
  private foeHunterSent = false
  /** Breachers launched during the step's wait (the two go in together) */
  private pair = new Set<number>()
  private braced = false
  private foeStrikes = 0
  private braceSince = -1
  bastionDown = false
  /** every step reached, in order (tests and the debug hook) */
  readonly trail: Phase[] = ['warden']

  constructor(s: State) {
    this.wardens = doctrineSlots(s, 'A', 'warden'); this.hunters = doctrineSlots(s, 'A', 'hunter'); this.breachers = doctrineSlots(s, 'A', 'breacher').slice(0, 2)
    this.foeWarden = doctrineSlots(s, 'B', 'warden')[0] ?? 0
    this.foeHunter = doctrineSlots(s, 'B', 'hunter')[0] ?? 0
  }

  private go(p: Phase, waiting: boolean): void { if (p !== this.phase) this.trail.push(p); this.phase = p; this.waiting = waiting }
  private hz(s: State): number { return tn(s, 'tick.hz') }
  /** the stretch of the lane just outside the enemy Bastion's guns, as landing positions for side A */
  strip(s: State): { from: number; to: number } {
    const b = query.fieldLayout(s).B.bastions[this.lane]!
    const r = query.launchRange(s, 'A', this.lane)
    const to = Math.min(r.max, Math.floor(b.x - b.range - 1))
    return { from: Math.max(r.min, to - 10), to }
  }
  private foeGuards(s: State): boolean { return query.guard(s).B.bastions[this.lane] === true }
  private foeWardenUp(s: State): boolean { return s.sides.B.sorties[this.foeWarden]?.status === 'field' }
  private mine(s: State, slots: number[]): State['sides']['A']['sorties'] { return s.sides.A.sorties.filter((u) => slots.includes(u.slot) && u.status === 'field' && u.lane === this.lane) }
  private ready(s: State, slots: number[]): number[] { return slots.filter((i) => s.sides.A.sorties[i]?.status === 'ready') }
  private strikeSlot(s: State): number | null {
    for (const i of this.breachers) if (checkCommand(s, 'A', { type: 'strike', slot: i }) === null) return i
    return null
  }

  // ---- the opponent: launches a Warden to its post at the start, later one Hunter that Strikes; nothing else ----
  opponent(s: State): Command[] {
    const out: Command[] = []
    const len = tn(s, 'field.length')
    const posOf = (x: number): number => { const r = query.launchRange(s, 'B', this.lane); return Math.max(r.min, Math.min(r.max, Math.round(len - x))) }
    const w = s.sides.B.sorties[this.foeWarden]
    if (s.tick === 0 && w?.status === 'ready') out.push({ type: 'launch', slot: this.foeWarden, lane: this.lane, pos: posOf(query.fieldLayout(s).B.wardenPostX[this.lane]!) })
    if (this.phase === 'brace' && !s.hold) {
      const h = s.sides.B.sorties[this.foeHunter]
      const prey = this.mine(s, [...this.breachers, ...this.hunters])[0]
      if (h?.status === 'ready' && !this.foeHunterSent && prey) {
        const c: Command = { type: 'launch', slot: this.foeHunter, lane: this.lane, pos: posOf(prey.x + 9) }
        if (checkCommand(s, 'B', c) === null) { out.push(c); this.foeHunterSent = true }
      } else if (h?.status === 'field' && checkCommand(s, 'B', { type: 'strike', slot: this.foeHunter }) === null) out.push({ type: 'strike', slot: this.foeHunter, timing: 'good' })
    }
    return out
  }

  // ---- what the Commander may do at this step (null = allowed; the engine still has the last word) ----
  allow(s: State, c: Command): string | null {
    if (c.type === 'strikeTiming' || c.type === 'brace') return null
    if (this.phase === 'done') return 'The lesson is over'
    const after = (p: StepId): boolean => STEPS.indexOf(this.phase as StepId) > STEPS.indexOf(p)
    if (c.type === 'launch') {
      const lane = c.lane === this.lane ? null : `This lesson is flown in lane ${this.lane + 1}: launch there`
      if (this.wardens.includes(c.slot)) return this.phase === 'warden' ? lane : 'One Warden is enough. Leave the others in the hangar'
      if (this.hunters.includes(c.slot)) {
        if (this.phase === 'warden') return 'First the Warden: launch the marked card'
        return lane ?? (c.pos !== undefined && c.pos > this.strip(s).to ? 'Too close: land outside the Bastion\'s guns, on the marked stretch' : null)
      }
      if (this.breachers.includes(c.slot)) {
        if (this.phase === 'warden' || this.phase === 'hunter') return this.phase === 'warden' ? 'First the Warden: launch the marked card' : 'Not yet: a Breacher dies to a guarded Bastion. Clear the Warden with a Hunter first'
        if (lane) return lane
        // anywhere short of the guns is accepted (the marked stretch is the advice; the card must stay launchable)
        if (c.pos !== undefined && c.pos > this.strip(s).to) return 'Too close: land just outside the Bastion\'s guns, on the marked stretch'
        return null
      }
      return 'That machine sits this lesson out. Launch the marked card'
    }
    if (c.type === 'strike') {
      if (!this.breachers.includes(c.slot)) return 'Save the gauge: the Strike belongs to a Breacher on the Bastion'
      return after('breachers') ? null : 'Not yet'
    }
    return 'Not in this lesson. Follow the marked step'
  }
  /** an accepted command of the Commander's */
  accepted(s: State, c: Command): void {
    if (c.type === 'launch') {
      if (this.phase === 'warden' && this.wardens.includes(c.slot)) this.waiting = false
      else if (this.phase === 'hunter' && this.hunters.includes(c.slot)) this.waiting = false
      else if (this.phase === 'breachers' && this.breachers.includes(c.slot)) {
        this.pair.add(c.slot)
        // the pair is in when every Breacher that could be launched has been
        if (this.ready(s, this.breachers).every((i) => this.pair.has(i))) this.waiting = false
      }
    } else if (c.type === 'strike' && this.phase === 'strike') this.waiting = false
  }

  // ---- after each engine tick ----
  tick(s: State, events: GameEvent[]): void {
    for (const e of events) {
      if (e.type === 'bastionFallen' && e.side === 'B' && e.lane === this.lane) this.bastionDown = true
      if (e.type === 'brace' && e.side === 'A' && (e.timing === 'good' || e.timing === 'perfect')) this.braced = true
    }
    if (events.some((e) => e.type === 'strike' && e.side === 'B')) this.foeStrikes++
    if (query.fieldLayout(s).B.bastions[this.lane]?.fallen) this.bastionDown = true
    const now = s.clock / this.hz(s)
    switch (this.phase) {
      case 'warden':
        // both Wardens at their posts: the lesson's opening picture
        if (!this.waiting && query.guard(s).A.bastions[this.lane] && this.foeGuards(s)) this.go('hunter', true)
        break
      case 'hunter':
        if (this.waiting) break
        if (!this.foeWardenUp(s)) { this.pair.clear(); this.go('breachers', true); break }
        // the Hunter was lost: send the next one as soon as one is ready
        if (this.mine(s, this.hunters).length === 0 && !this.hunters.some((i) => s.sides.A.sorties[i]?.status === 'field') && this.ready(s, this.hunters).length) this.waiting = true
        break
      case 'breachers':
        if (this.waiting) break
        if (this.bastionDown) { this.go('brace', false); this.braceSince = now; break }
        if (this.strikeSlot(s) !== null) { this.go('strike', true); break }
        // both lost before they could Strike: again, together, once they are repaired
        if (!this.breachers.some((i) => s.sides.A.sorties[i]?.status === 'field') && this.ready(s, this.breachers).length === this.breachers.length) { this.pair.clear(); this.waiting = true }
        break
      case 'strike':
        if (this.waiting) { if (this.bastionDown || this.strikeSlot(s) === null) this.go(this.bastionDown ? 'brace' : 'breachers', false); break }
        if (events.some((e) => e.type === 'strike' && e.side === 'A') || this.bastionDown) { this.go('brace', false); this.braceSince = now }
        break
      case 'brace':
        // one braced Strike, or two tries, or nothing left for the range Hunter to Strike
        if (this.braced && this.foeStrikes > 0 && !s.hold) { this.go('finish', false); break }
        if (!s.hold && (this.foeStrikes >= 2 || now - this.braceSince > 45)) this.go('finish', false)
        break
      case 'finish':
        if (this.bastionDown && !s.hold) this.go('done', true)
        break
      case 'done': break
    }
  }

  // ---- what the screen shows ----
  view(s: State): TutorView {
    const of = STEPS.length
    const n = this.phase === 'done' ? of : STEPS.indexOf(this.phase) + 1
    const base = { phase: this.phase, n, of, waiting: this.waiting, bastionDown: this.bastionDown }
    const L = this.lane + 1
    const name = (i: number | undefined): string => (i === undefined ? '' : s.sides.A.sorties[i]?.def.rigName ?? '')
    const st = this.strip(s)
    const mid = Math.round((st.from + st.to) / 2)
    const edge = query.roleEdge(s, 'hunter', 'warden'), siege = query.roleEdge(s, 'breacher', 'structure'), guard = query.guard(s).multiplier
    const x = (v: number): string => `×${Number(v.toFixed(2))}`
    switch (this.phase) {
      case 'warden': {
        const w = this.wardens[0]
        return this.waiting
          ? { ...base, title: 'Post a Warden', body: `A Warden standing at its post makes the Bastion behind it take ${x(guard)} damage. One per lane is enough.`, ask: `Launch ${name(w)} (key ${(w ?? 0) + 1}) onto the marked post in lane ${L}.`, target: { cards: w === undefined ? [] : [w], spot: { lane: this.lane, pos: Math.round(query.fieldLayout(s).A.wardenPostX[this.lane]!) } } }
          : { ...base, title: 'Post a Warden', body: `${name(w)} is flying to its post. The enemy has posted a Warden too: their Bastion is guarded, and a guarded Bastion shrugs off Breachers.`, ask: 'Watch both Wardens take their posts.', target: { cards: [] } }
      }
      case 'hunter': {
        const h = this.ready(s, this.hunters)
        return this.waiting
          ? { ...base, title: 'Clear their Warden', body: `Hunters lock the nearest enemy machine, and they hit a Warden for ${x(edge)}. Their Warden has to go before a Breacher can do anything.`, ask: `Launch a Hunter (${h.map((i) => name(i)).join(' or ')}) onto the marked stretch of lane ${L}.`, target: { cards: h, strip: { lane: this.lane, ...st } } }
          : { ...base, title: 'Clear their Warden', body: 'Your Hunter is on their Warden. While the Warden fights or is down, the Bastion has no guard.', ask: h.length ? 'Wait for the Warden to fall, or send the second Hunter to speed it up.' : 'Wait for the Warden to fall.', target: { cards: h } }
      }
      case 'breachers': {
        const left = this.ready(s, this.breachers).filter((i) => !this.pair.has(i))
        return this.waiting
          ? { ...base, title: 'Two Breachers, together', body: `The Warden is down. Breachers hit structures for ${x(siege)}, and the Bastion's guns can only shoot one machine at a time: send two.`, ask: left.length === this.breachers.length ? `Launch both Breachers onto the marked stretch, just outside the Bastion's guns. The clock waits for the pair.` : `Now the second Breacher (${left.map((i) => name(i)).join(', ')}), beside the first.`, target: { cards: left, strip: { lane: this.lane, ...st } } }
          : { ...base, title: 'Two Breachers, together', body: 'They land together and walk in. Each one locks the Bastion; the guns can only hold one of them.', ask: 'Watch the gauge on the right: the Strike comes next.', target: { cards: [] } }
      }
      case 'strike': {
        const i = this.strikeSlot(s) ?? this.breachers[0] ?? 0
        const g = query.strikeGauge(s, 'A')
        return this.waiting
          ? { ...base, title: 'Strike the Bastion', body: `The Strike gauge holds ${g.whole} of ${g.max} segments, enough for ${name(i)}'s Strike. A ring will close on a mark: press when they meet for extra damage.`, ask: `Press Strike on ${name(i)} (or key S). Then press Space, or tap, as the ring meets the mark.`, target: { cards: [], strike: i } }
          : { ...base, title: 'Strike the Bastion', body: 'The field holds while the ring closes.', ask: 'Press Space, or tap, as the ring meets the mark.', target: { cards: [], ring: 'strike' } }
      }
      case 'brace':
        return { ...base, title: 'Brace their Strike', body: this.foeStrikes > 0 && !this.braced ? 'That one landed unbraced. Another is coming: the same ring, this time for you to brace.' : 'An enemy Hunter is flying in to Strike your machines. You get the same ring: a press on the mark cuts the hit.', ask: 'When the ring appears, press Space, or tap, as it meets the mark.', target: { cards: [], ring: 'brace' } }
      case 'finish': {
        const i = this.strikeSlot(s)
        return { ...base, title: 'Bring it down', body: this.braced ? 'Braced. Now finish the job: your Breachers are still on the Bastion.' : 'Bracing takes practice. Now finish the job: your Breachers are still on the Bastion.', ask: i !== null ? `Strike again with ${name(i)} (key S).` : 'Keep them on it until the Bastion falls. Strike again when the gauge allows.', target: i !== null ? { cards: [], strike: i } : { cards: [] } }
      }
      case 'done':
        return { ...base, title: 'Bastion down', body: 'That is the whole trick: one Warden at home, a Hunter to clear theirs, two Breachers together, and a Strike to finish. Behind a fallen Bastion the Carrier is open, and sinking it wins the match.', ask: 'Lesson complete.', target: { cards: [] } }
    }
  }
}
