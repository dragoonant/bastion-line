// ARCH-1: createMatch. Bakes cards, links (LINK-8) and signature pairs (LINK-7) into plain-JSON state.
import { cardText, deckErrors } from './cards'
import type { CardDb, Effect, Env, Tier } from './cards'
import { evaluateLinks } from './links'
import type { LinkReport } from './links'
import { seedRng, sfc32Next } from './rng'
import { mergeTuning, tn } from './tuning'
import type { Bastion, Carrier, LinkBuff, Setup, Side, SideState, Sortie, SortieDef, State, TacticSlot } from './types'

const NEXT: Record<Tier, Tier> = { small: 'medium', medium: 'large', large: 'large' }
/** LINK-7: the signature pair's skill works one tier higher (flat numbers rise by `signature.amountBoost`). */
function bump(es: Effect[], amountBoost: number): Effect[] {
  return es.map((e) => {
    const o: Effect = { ...e }
    if (o.tier) o.tier = NEXT[o.tier]
    if (o.amount !== undefined) o.amount = Math.round(o.amount * amountBoost)
    if (o.levels) o.levels = o.levels.map((l) => bump(l, amountBoost))
    return o
  })
}

export function bakeSortie(s: Pick<State, 'tuning'>, db: CardDb, deck: Setup['decks']['A'], idx: number, env: Env, rep: LinkReport): SortieDef {
  const so = deck.sorties[idx]!
  const rig = db.rigs[so.rig]!, op = db.operators[so.operator]!
  const info = rep.sorties[idx]!
  let maxHp = rig.hp + op.hp
  const linkBuffs: LinkBuff[] = []
  for (const f of info.effects) {
    const m = tn(s, `tier.${f.tier}`)
    if (f.stat === 'hp') maxHp = Math.round(maxHp * m)
    else linkBuffs.push({ stat: f.stat === 'strikePower' ? 'strikePower' : f.stat, mult: m, tag: `link:${f.tag}` })
  }
  const sig = info.signature
  const skill = sig ? { ...op.skill, effects: bump(op.skill.effects, tn(s, 'signature.amountBoost')) } : op.skill
  const strike = sig && rig.strike.signatureName ? { ...rig.strike, name: rig.strike.signatureName } : rig.strike
  return {
    rigId: rig.id, opId: op.id, rigName: rig.name, opName: op.name, chassis: rig.chassis, character: op.character,
    class: rig.class, doctrine: op.doctrine, cost: rig.cost + op.cost, apt: rig.aptitude[env],
    maxHp, melee: rig.melee + op.melee, ranged: rig.ranged + op.ranged, speed: rig.speed + op.speed,
    weapons: rig.weapons, ability: rig.ability ?? null, strike, skill, links: info.tags.slice(), linkBuffs, signature: sig,
  }
}

export function freshSortie(def: SortieDef, slot: number): Sortie {
  return {
    slot, status: 'ready', def, hp: def.maxHp, lane: 0, x: 0, atkCd: 0, flinchAcc: 0, abCd: 0, skillCd: 0, everyCd: 0, stacks: 0, buffs: [],
    barrier: 0, barrierUntil: 0, stun: 0, stunImm: 0, poise: 0, wbreak: 0, undying: 0, stealth: 0, berserk: false, markUntil: 0,
    forced: null, forcedUntil: 0, duel: null, duelUntil: 0, transit: 0, recover: 0, landed: 0, foray: 0, lat: 0, transitKind: 'launch', dest: { lane: 0, x: 0 }, leapFx: null,
    repairLeft: 0, skillFired: false, lock: null, kills: 0, mainOverride: null, spent: false, escalation: 0, revenge: null, abBoost: 1,
    repairPlus: 0, repairPlusUntil: 0, transformed: false, lastHit: null,
  }
}

function makeSide(s: Pick<State, 'tuning'>, db: CardDb, setup: Setup, side: Side): SideState {
  const deck = setup.decks[side]
  const rep = evaluateLinks(db, deck)
  const hm = setup.handicap?.[side]?.hullMult ?? 1
  const bhp = Math.round(tn(s, 'bastion.hp') * hm), chp = Math.round(tn(s, 'carrier.hp') * hm)
  const bast = (): Bastion => ({ hp: bhp, max: bhp, cd: 0, fallen: false, taken: 0 })
  const carrier: Carrier = { hp: chp, max: chp, cd: [0, 0], taken: 0 }
  const sorties: Sortie[] = deck.sorties.map((_, i) => freshSortie(bakeSortie(s, db, deck, i, setup.env, rep), i))
  const tactics: TacticSlot[] = []
  for (const slot of ['main', 'sub'] as const) {
    const id = deck.tactics[slot]
    if (id !== undefined) tactics.push({ slot, id, used: false, target: db.tactics[id]!.target, effects: db.tactics[id]!.effects })
  }
  let gunMult = 1
  for (const t of rep.gunTiers) gunMult *= tn(s, `tier.${t}`)
  return {
    supply: tn(s, 'supply.start'), supplyAcc: 0, strike: Math.round(tn(s, 'strike.start') * 1000), launched: false,
    bastions: [bast(), bast()], carrier, sorties, summons: [], fields: [], tactics, discounts: [], structMult: 1, structUntil: 0, gunMult, repairBonus: rep.repairBonus,
  }
}

export function createMatch(setup: Setup): State {
  const tuning = mergeTuning(setup.tuning)
  const t = { tuning }
  const db = setup.cards
  for (const side of ['A', 'B'] as Side[]) {
    const errs = deckErrors(db, setup.decks[side], tn(t, 'deck.sorties'))
    if (errs.length) throw new Error(`illegal deck ${side}: ${errs.join('; ')}`)
  }
  const texts: Record<string, string> = {}
  for (const side of ['A', 'B'] as Side[]) {
    for (const so of setup.decks[side].sorties) { texts[so.rig] = cardText(db, so.rig); texts[so.operator] = cardText(db, so.operator) }
    for (const id of [setup.decks[side].tactics.main, setup.decks[side].tactics.sub]) if (id) texts[id] = cardText(db, id)
  }
  const state: State = {
    v: 2, tick: 0, clock: 0, rng: seedRng(setup.seed), env: setup.env, tuning, surge: false, ended: null,
    sides: { A: makeSide(t, db, setup, 'A'), B: makeSide(t, db, setup, 'B') },
    hold: null, queue: [], shells: [], nextId: 1, fieldEvent: null, fieldAnnounced: false, log: [], texts,
  }
  // HANDI-1: a per-side handicap is baked into the state only when the setup carries one, so plain matches hash as before
  if (setup.handicap) {
    const h = (x?: { supplyRate?: number; hullMult?: number }): { supplyRate: number; hullMult: number } => ({ supplyRate: Math.max(0.1, x?.supplyRate ?? 1), hullMult: Math.max(0.1, x?.hullMult ?? 1) })
    state.handicap = { A: h(setup.handicap.A), B: h(setup.handicap.B) }
  }
  // FIELD-8: a field event may start one lane's Bastions (both sides, same lane) damaged
  if (sfc32Next(state.rng) < tn(state, 'fieldEvent.chance')) {
    const lane = sfc32Next(state.rng) < 0.5 ? 0 : 1
    const pct = sfc32Next(state.rng) < 0.5 ? tn(state, 'fieldEvent.heavy') : tn(state, 'fieldEvent.light')
    state.fieldEvent = { lane, pct }
    for (const side of ['A', 'B'] as Side[]) { const b = state.sides[side].bastions[lane]; b.hp = Math.round(b.max * pct) }
  }
  return state
}
