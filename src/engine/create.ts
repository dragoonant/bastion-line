// ARCH-1: createMatch. Bakes cards and links (LINK-2) into plain-JSON state.
import { cardText, deckErrors } from './cards'
import type { CardDb, Link, LinkWhen, Stat } from './cards'
import { seedRng } from './rng'
import { mergeTuning, tn } from './tuning'
import type { Bastion, Carrier, Setup, Side, SideState, Sortie, SortieDef, State } from './types'

function linkActive(db: CardDb, deck: Setup['decks']['A'], idx: number, when: LinkWhen): boolean {
  const so = deck.sorties[idx]!
  const rig = db.rigs[so.rig]!, op = db.operators[so.operator]!
  if (when.factionCount) {
    let n = 0
    for (const s of deck.sorties) if (db.rigs[s.rig]!.faction === when.factionCount.faction) n++
    return n >= when.factionCount.min
  }
  if (when.sameSortie !== undefined) return rig.chassis === when.sameSortie || op.character === when.sameSortie
  if (when.partner !== undefined) {
    for (let j = 0; j < deck.sorties.length; j++) {
      if (j === idx) continue
      const s = deck.sorties[j]!
      if (db.operators[s.operator]!.character === when.partner || db.rigs[s.rig]!.chassis === when.partner) return true
    }
  }
  return false
}

export function bakeSortie(db: CardDb, deck: Setup['decks']['A'], idx: number, tuning: Record<string, number>, env: Setup['env']): SortieDef {
  const so = deck.sorties[idx]!
  const rig = db.rigs[so.rig]!, op = db.operators[so.operator]!
  const pct: Record<Stat, number> = { hp: 0, melee: 0, ranged: 0, speed: 0 }
  const names: string[] = []
  for (const l of [rig.link, op.link] as (Link | undefined)[]) {
    if (!l) continue
    if (linkActive(db, deck, idx, l.when)) {
      names.push(l.name)
      for (const k of Object.keys(l.stats) as Stat[]) pct[k] += l.stats[k] ?? 0
    }
  }
  const f = (a: number, b: number, k: Stat): number => Math.round((a + b) * (1 + pct[k] / 100))
  void tuning
  return {
    rigId: rig.id, opId: op.id, rigName: rig.name, opName: op.name, chassis: rig.chassis, character: op.character,
    class: rig.class, doctrine: op.doctrine, cost: rig.cost + op.cost, apt: rig.aptitude[env],
    maxHp: f(rig.hp, op.hp, 'hp'), melee: f(rig.melee, op.melee, 'melee'), ranged: f(rig.ranged, op.ranged, 'ranged'), speed: f(rig.speed, op.speed, 'speed'),
    ability: rig.ability, strike: rig.strike, skill: op.skill, links: names,
  }
}

function makeSide(s: Pick<State, 'tuning'>, db: CardDb, setup: Setup, side: Side): SideState {
  const deck = setup.decks[side]
  const bast = (): Bastion => ({ hp: tn(s, 'bastion.hp'), max: tn(s, 'bastion.hp'), cd: 0, fallen: false, taken: 0, lock: false })
  const carrier: Carrier = { hp: tn(s, 'carrier.hp'), max: tn(s, 'carrier.hp'), cd: [0, 0], taken: 0, lock: false }
  const sorties: Sortie[] = deck.sorties.map((_, i) => {
    const def = bakeSortie(db, deck, i, s.tuning, setup.env)
    return {
      slot: i, status: 'ready', def, hp: def.maxHp, lane: 0, x: 0, atkCd: 0, gauge: 0, abCd: 0, shield: 0, shieldUntil: 0, buffs: [],
      stun: 0, stunImm: 0, reloc: 0, relocTo: 0, repairLeft: 0, skillFired: false, lock: false, lastHit: null,
    }
  })
  return {
    supply: tn(s, 'supply.start'), supplyAcc: 0, launched: false, bastions: [bast(), bast()], carrier, sorties,
    tactics: deck.tactics.map((id) => ({ id, used: false, target: db.tactics[id]!.target, effects: db.tactics[id]!.effects })),
  }
}

export function createMatch(setup: Setup): State {
  const tuning = mergeTuning(setup.tuning)
  const t = { tuning }
  const db = setup.cards
  for (const side of ['A', 'B'] as Side[]) {
    const errs = deckErrors(db, setup.decks[side], tn(t, 'deck.sorties'), tn(t, 'deck.tacticsMin'), tn(t, 'deck.tacticsMax'))
    if (errs.length) throw new Error(`illegal deck ${side}: ${errs.join('; ')}`)
  }
  const texts: Record<string, string> = {}
  for (const side of ['A', 'B'] as Side[]) {
    for (const so of setup.decks[side].sorties) { texts[so.rig] = cardText(db, so.rig); texts[so.operator] = cardText(db, so.operator) }
    for (const id of setup.decks[side].tactics) texts[id] = cardText(db, id)
  }
  const state: State = {
    v: 1, tick: 0, rng: seedRng(setup.seed), env: setup.env, tuning, surge: false, ended: null,
    sides: { A: makeSide(t, db, setup, 'A'), B: makeSide(t, db, setup, 'B') },
    strikes: [], nextStrikeId: 1, log: [], texts,
  }
  return state
}
