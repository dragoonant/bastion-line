// The numbers the How to Play page quotes. Every one is read from the engine (`query.*`, or the tuning the match
// runs on), so the page cannot drift from the rules when a balance pass moves them.
import { createMatch, query, tn, type State } from '../engine'
import { db, starterIds, starters } from './data'

let ref: State | null = null
/** A match state to read the standing numbers from when no match is running (the default tuning). */
export function referenceState(): State {
  ref ??= createMatch({ seed: 1, env: 'orbit', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[1 % starterIds.length]!]! }, cards: db })
  return ref
}

/** `×1.8`, `×0.25`: a damage multiplier as the page prints it. */
export const times = (n: number): string => `×${Number(n.toFixed(2))}`

export function howToFacts(s: State = referenceState()) {
  const layout = query.fieldLayout(s)
  return {
    edge: {
      hunterVsWarden: query.roleEdge(s, 'hunter', 'warden'),
      wardenVsBreacher: query.roleEdge(s, 'warden', 'breacher'),
      breacherVsStructure: query.roleEdge(s, 'breacher', 'structure'),
      hunterVsBreacher: query.roleEdge(s, 'hunter', 'breacher'),
      hunterVsStructure: query.roleEdge(s, 'hunter', 'structure'),
      breacherVsWarden: query.roleEdge(s, 'breacher', 'warden'),
      wardenVsHunter: query.roleEdge(s, 'warden', 'hunter'),
    },
    guard: query.guard(s).multiplier,
    relocateCost: tn(s, 'warden.relocateCost'),
    bastionRange: layout.A.bastions[0]!.range,
    bastionShieldSeconds: tn(s, 'bastion.shieldSeconds'),
    bastionShieldMult: tn(s, 'bastion.shieldMult'),
    supply: { start: tn(s, 'supply.start'), max: tn(s, 'supply.max'), interval: tn(s, 'supply.interval'), surgeInterval: tn(s, 'supply.surgeInterval') },
    repairSeconds: tn(s, 'repair.seconds'),
    strike: {
      max: query.strikeGauge(s, 'A').max, segmentSeconds: tn(s, 'strike.segmentSeconds'), windup: tn(s, 'strike.windup'),
      perfect: tn(s, 'strike.timing.perfect'), good: tn(s, 'strike.timing.good'),
      bracePerfect: tn(s, 'strike.brace.perfect'), braceGood: tn(s, 'strike.brace.good'),
    },
    surge: { timeLeft: tn(s, 'surge.timeLeft'), carrierPct: tn(s, 'surge.carrierPct') },
  }
}
export type HowToFacts = ReturnType<typeof howToFacts>
