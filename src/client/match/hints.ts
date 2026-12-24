// Live coach hints for matches against the AI: which tip to show, and when. Pure: it reads the engine's state, its
// events and `query.*` only (no rules maths here), and keeps its own small memory. The match controller steps it
// once a tick; the strip in the HUD shows what it returns.
import { query, tn, type GameEvent, type State } from '../../engine'

/** In priority order: when several are due at once, the first one is shown. */
export const HINT_IDS = ['surge', 'breacherDown', 'loneBreacher', 'wardenAway', 'twoWardens', 'strikeFull', 'supplyFull'] as const
export type HintId = (typeof HINT_IDS)[number]

/** The coach's own pacing (seconds of match time). None of these is a rule of the game. */
export const HINT_RULES = {
  /** at most one tip in this long */
  gap: 20,
  /** each tip at most this often in one match */
  perMatch: 2,
  /** the same tip again only after this long */
  repeat: 60,
  /** a tip about a moment (a launch, a loss) is dropped if it could not be shown within this long */
  momentLife: 12,
  /** a Breacher counts as sent alone when no second one of ours is in its lane this long after the launch */
  pairWindow: 3,
  /** "downed soon after landing" means within this long */
  shortLife: 6,
  /** Supply must sit near the top this long before the tip */
  supplyHold: 4,
  /** share of the Supply cap that counts as "near full" */
  supplyNear: 0.9,
  /** the Strike gauge must sit full this long before the tip */
  strikeHold: 6,
  /** how long a tip stays up when it is not dismissed */
  show: 10,
}

export interface Hint { id: HintId; /** the lane the tip is about (0 or 1), when it is about one */ lane: number | null; /** match seconds when it was shown */ at: number }
interface Moment { id: HintId; lane: number | null; at: number }
export interface HintMemory {
  shownAt: number
  counts: Record<HintId, number>
  last: Record<HintId, number>
  moments: Moment[]
  /** Breacher launches still inside `pairWindow`: is a partner coming? */
  lone: { lane: number; at: number }[]
  /** match seconds at which each of the player's machines landed (by slot) */
  landedAt: Record<number, number>
  /** was each enemy Bastion guarded on the last tick */
  guarded: [boolean, boolean]
  supplySince: number | null
  strikeSince: number | null
}
const zero = (v: number): Record<HintId, number> => Object.fromEntries(HINT_IDS.map((id) => [id, v])) as Record<HintId, number>
export const newHintMemory = (): HintMemory => ({ shownAt: -1e9, counts: zero(0), last: zero(-1e9), moments: [], lone: [], landedAt: {}, guarded: [false, false], supplySince: null, strikeSince: null })

/** What is true on the field right now, as the tips need it. Side A is the player. */
export function hintFacts(s: State) {
  const mine = s.sides.A.sorties, theirs = s.sides.B.sorties
  const guard = query.guard(s).B.bastions
  const layout = query.fieldLayout(s).B.bastions
  const gauge = query.strikeGauge(s, 'A')
  return {
    seconds: s.tick / tn(s, 'tick.hz'),
    wardensOut: mine.filter((u) => u.status === 'field' && u.def.doctrine === 'warden').length,
    /** the player's fielded Breachers by lane */
    breachers: ([0, 1] as const).map((lane) => mine.filter((u) => u.status === 'field' && u.def.doctrine === 'breacher' && u.lane === lane).length),
    enemyBastion: ([0, 1] as const).map((lane) => ({ guarded: guard[lane], standing: !layout[lane]!.fallen, wardenAlive: theirs.some((u) => u.status === 'field' && u.def.doctrine === 'warden' && u.lane === lane) })),
    supplyNear: query.supply(s, 'A') >= tn(s, 'supply.max') * HINT_RULES.supplyNear,
    cardReady: mine.some((u) => u.status === 'ready'),
    strikeFull: gauge.whole >= gauge.max,
    onField: mine.some((u) => u.status === 'field'),
    held: s.hold !== null,
  }
}

/**
 * One tick. Updates `mem`, and returns the tip to show now, or null.
 * `canShow` false (a ring is open, another note is up) only delays: moments are remembered for `momentLife`.
 */
export function stepHints(mem: HintMemory, s: State, events: readonly GameEvent[], canShow = true): Hint | null {
  const f = hintFacts(s)
  const now = f.seconds
  const moment = (id: HintId, lane: number | null): void => { if (!mem.moments.some((m) => m.id === id)) mem.moments.push({ id, lane, at: now }) }

  for (const e of events) {
    const slot = typeof e.slot === 'number' ? e.slot : -1
    const u = e.side === 'A' ? s.sides.A.sorties[slot] : undefined
    if (e.type === 'surge') moment('surge', null)
    if (!u) continue
    const lane = typeof e.lane === 'number' ? e.lane : u.lane
    if (e.type === 'arrive') mem.landedAt[slot] = now
    if (e.type === 'launch') {
      delete mem.landedAt[slot]
      if (u.def.doctrine === 'breacher') mem.lone.push({ lane, at: now })
    }
    if (e.type === 'downed') {
      const landed = mem.landedAt[slot]
      if (u.def.doctrine === 'breacher' && landed !== undefined && now - landed <= HINT_RULES.shortLife) moment('breacherDown', lane)
      delete mem.landedAt[slot]
    }
  }
  // a Breacher that still has no partner in its lane once the pair window is over, at a Bastion whose Warden is at its post
  for (const l of mem.lone.filter((x) => now - x.at >= HINT_RULES.pairWindow)) {
    const b = f.enemyBastion[l.lane]
    if (b && b.standing && b.guarded && f.breachers[l.lane] === 1) moment('loneBreacher', l.lane)
  }
  mem.lone = mem.lone.filter((x) => now - x.at < HINT_RULES.pairWindow)
  // the enemy Warden walked off its post: the Bastion was guarded, is not now, and the Warden is still on the field
  for (const lane of [0, 1] as const) {
    const b = f.enemyBastion[lane]!
    if (mem.guarded[lane] && !b.guarded && b.standing && b.wardenAlive) moment('wardenAway', lane)
    mem.guarded[lane] = b.guarded
  }
  const supplyDue = f.supplyNear && f.cardReady
  mem.supplySince = supplyDue ? mem.supplySince ?? now : null
  const strikeDue = f.strikeFull && f.onField
  mem.strikeSince = strikeDue ? mem.strikeSince ?? now : null
  mem.moments = mem.moments.filter((m) => now - m.at <= HINT_RULES.momentLife)

  if (!canShow || f.held || now - mem.shownAt < HINT_RULES.gap) return null
  const due = (id: HintId): boolean => mem.counts[id] < HINT_RULES.perMatch && now - mem.last[id] >= HINT_RULES.repeat
  const standing: Partial<Record<HintId, boolean>> = {
    twoWardens: f.wardensOut >= 2,
    strikeFull: mem.strikeSince !== null && now - mem.strikeSince >= HINT_RULES.strikeHold,
    supplyFull: mem.supplySince !== null && now - mem.supplySince >= HINT_RULES.supplyHold,
  }
  for (const id of HINT_IDS) {
    if (!due(id)) continue
    const m = mem.moments.find((x) => x.id === id)
    if (!m && !standing[id]) continue
    mem.moments = mem.moments.filter((x) => x.id !== id)
    mem.shownAt = now; mem.last[id] = now; mem.counts[id]++
    return { id, lane: m ? m.lane : null, at: now }
  }
  return null
}

/** The words of each tip. Lane numbers are shown as the field names them (1 and 2). */
export function hintText(id: HintId, lane: number | null): { title: string; body: string } {
  const ln = lane === null ? 'that lane' : `lane ${lane + 1}`
  switch (id) {
    case 'twoWardens': return { title: 'Two Wardens out', body: 'One Warden at its post already guards a lane; a second adds nothing to the guard. Make the next launch a Hunter or a Breacher.' }
    case 'loneBreacher': return { title: 'Breacher sent in alone', body: `The Bastion in ${ln} has a Warden at its post, so it takes little damage. Send a Hunter at the Warden first, then two Breachers together.` }
    case 'breacherDown': return { title: 'Breacher lost on landing', body: 'It landed under the guns. Set Breachers down just outside the Bastion\'s gun range, two at a time, after a Hunter has drawn the Warden.' }
    case 'supplyFull': return { title: 'Supply is nearly full', body: 'Nothing is banked above the cap. Launch a card now and keep the meter moving.' }
    case 'wardenAway': return { title: 'Their Warden left its post', body: `The Bastion in ${ln} is unguarded and takes full damage. Push there now: Breachers, then a Strike.` }
    case 'strikeFull': return { title: 'Strike gauge is full', body: 'It fills no further. Strike now: an unguarded Bastion, or the machine that is holding you up.' }
    case 'surge': return { title: 'Surge', body: 'Supply comes faster for both sides. If the clock runs out, the side with more hull left wins: guard yours and break theirs.' }
  }
}
