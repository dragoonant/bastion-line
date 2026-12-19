// Small card set used by ALL engine tests, so tests never depend on the real card files.
import { buildCardDb } from '../../src/engine/cards'
import type { Ability, Aptitude, Class, Deck, Effect, Env, Faction, OperatorCard, RigCard, Strike, TacticCard } from '../../src/engine/cards'
import type { Setup } from '../../src/engine/types'

const apt = (o: Aptitude, g: Aptitude, s: Aptitude): Record<Env, Aptitude> => ({ orbit: o, ground: g, storm: s })
const ab = (name: string, cost: number, cooldown: number, target: Ability['target'], effects: Effect[]): Ability => ({ name, text: name, cost, cooldown, target, effects })
const st = (name: string, power: number, effects: Effect[] = []): Strike => ({ name, power, effects })
const rig = (id: string, chassis: string, faction: Faction, c: Class, cost: number, hp: number, melee: number, ranged: number, speed: number, a: Record<Env, Aptitude>, ability: Ability, strike: Strike, link?: RigCard['link']): RigCard =>
  ({ id, set: 0, name: chassis, chassis, faction, rarity: 'line', class: c, cost, hp, melee, ranged, speed, aptitude: a, ability, strike, ...(link ? { link } : {}) })

export const FIXTURE_RIGS: RigCard[] = [
  rig('FR1', 'bulwark', 'concord', 'brawler', 3, 800, 70, 20, 40, apt('B', 'A', 'C'), ab('Plate Up', 2, 14, 'self', [{ type: 'shield', area: 'self', amount: 400, seconds: 6 }]), st('Ram Strike', 480, [{ type: 'stun', area: 'target', seconds: 1.5 }])),
  rig('FR2', 'anvil', 'dominion', 'brawler', 4, 1000, 85, 20, 30, apt('B', 'S', 'C'), ab('Quake', 3, 15, 'self', [{ type: 'damage', area: 'radius', team: 'enemy', radius: 8, amount: 220 }]), st('Hammer', 620)),
  rig('FR3', 'ram', 'league', 'brawler', 2, 600, 55, 20, 40, apt('A', 'B', 'B'), ab('Rage', 1, 10, 'self', [{ type: 'buff', area: 'self', stat: 'melee', mult: 1.5, seconds: 5 }]), st('Shove', 340, [{ type: 'push', area: 'target', distance: 8 }])),
  rig('FR4', 'longbow', 'concord', 'marksman', 3, 520, 20, 95, 50, apt('S', 'B', 'B'), ab('Barrage', 2, 12, 'point', [{ type: 'damage', area: 'radius', team: 'enemy', radius: 8, amount: 260 }]), st('Pinpoint', 560)),
  rig('FR5', 'lance', 'dominion', 'marksman', 4, 600, 25, 120, 50, apt('B', 'A', 'B'), ab('Jam', 2, 16, 'lane', [{ type: 'buff', area: 'laneEnemies', stat: 'ranged', mult: 0.7, seconds: 6 }]), st('Rail Shot', 700, [{ type: 'buff', area: 'target', stat: 'damageTaken', mult: 1.3, seconds: 5 }])),
  rig('FR6', 'needle', 'league', 'marksman', 2, 500, 20, 70, 40, apt('B', 'B', 'A'), ab('Overclock', 1, 14, 'lane', [{ type: 'gauge', area: 'laneAllies', amount: 25 }]), st('Prick', 380)),
  rig('FR7', 'kestrel', 'concord', 'raider', 3, 700, 60, 55, 70, apt('A', 'B', 'C'), ab('Vane Burst', 2, 12, 'self', [{ type: 'buff', area: 'self', stat: 'speed', mult: 1.6, seconds: 4 }]), st('Falling Feather', 450), { name: 'Wingmates', when: { factionCount: { faction: 'concord', min: 3 } }, stats: { speed: 8 } }),
  rig('FR8', 'falcon', 'dominion', 'raider', 4, 750, 75, 70, 80, apt('A', 'A', 'B'), ab('Field Patch', 3, 18, 'lane', [{ type: 'heal', area: 'laneAllies', amount: 250 }]), st('Stoop', 560, [{ type: 'damage', area: 'enemyStructure', amount: 150 }]), { name: 'Hunt Pair', when: { partner: 'cato' }, stats: { hp: 10 } }),
  rig('FR9', 'wren', 'league', 'raider', 2, 550, 45, 40, 60, apt('B', 'B', 'S'), ab('Salvage', 1, 20, 'self', [{ type: 'supply', amount: 3 }, { type: 'repairTime', seconds: 5 }]), st('Peck', 300), { name: 'Bonded', when: { sameSortie: 'ives' }, stats: { melee: 15 } }),
]

const op = (id: string, character: string, faction: Faction, doctrine: OperatorCard['doctrine'], cost: number, hp: number, melee: number, ranged: number, speed: number, skill: OperatorCard['skill'], link?: OperatorCard['link']): OperatorCard =>
  ({ id, set: 0, name: character, character, faction, rarity: 'line', doctrine, cost, hp, melee, ranged, speed, skill, ...(link ? { link } : {}) })

export const FIXTURE_OPERATORS: OperatorCard[] = [
  op('FO1', 'ash', 'concord', 'hunter', 1, 100, 6, 10, 5, { name: 'First In', text: 'gain 20 gauge', trigger: 'onLaunch', effects: [{ type: 'gauge', area: 'self', amount: 20 }] }, { name: 'Shield Brothers', when: { sameSortie: 'bulwark' }, stats: { hp: 10 } }),
  op('FO2', 'brin', 'dominion', 'hunter', 2, 150, 10, 12, 5, { name: 'Bloodied', text: 'heal 150 on kill', trigger: 'onKill', effects: [{ type: 'heal', area: 'self', amount: 150 }] }),
  op('FO3', 'cato', 'league', 'hunter', 3, 200, 15, 20, 10, { name: 'Last Stand', text: 'shield below 40%', trigger: 'hullBelow', value: 40, once: true, effects: [{ type: 'shield', area: 'self', amount: 300, seconds: 4 }] }),
  op('FO4', 'dara', 'concord', 'breacher', 1, 100, 8, 8, 8, { name: 'Quick Start', text: 'speed on launch', trigger: 'onLaunch', effects: [{ type: 'buff', area: 'self', stat: 'speed', mult: 1.2, seconds: 6 }] }),
  op('FO5', 'edda', 'dominion', 'breacher', 2, 150, 12, 8, 5, { name: 'Vengeance', text: 'buff on Bastion loss', trigger: 'bastionLost', effects: [{ type: 'buff', area: 'self', stat: 'melee', mult: 1.3, seconds: 10 }, { type: 'buff', area: 'self', stat: 'ranged', mult: 1.3, seconds: 10 }] }),
  op('FO6', 'fenn', 'league', 'breacher', 3, 200, 18, 12, 8, { name: 'Full Assault', text: 'surge buff', trigger: 'surge', effects: [{ type: 'buff', area: 'self', stat: 'melee', mult: 1.25, seconds: 10 }, { type: 'buff', area: 'self', stat: 'damageTaken', mult: 0.85, seconds: 10 }] }),
  op('FO7', 'gale', 'concord', 'warden', 1, 100, 6, 8, 4, { name: 'Dug In', text: 'takes less damage at post', trigger: 'guarding', effects: [{ type: 'buff', area: 'self', stat: 'damageTaken', mult: 0.9, seconds: 1 }] }),
  op('FO8', 'hale', 'dominion', 'warden', 2, 150, 8, 14, 4, { name: 'Rally', text: 'heal and gauge when an ally falls', trigger: 'allyDowned', effects: [{ type: 'heal', area: 'self', amount: 200 }, { type: 'gauge', area: 'self', amount: 30 }] }),
  op('FO9', 'ives', 'league', 'warden', 3, 200, 10, 18, 6, { name: 'Overwatch', text: 'blast on surge', trigger: 'surge', effects: [{ type: 'damage', area: 'radius', team: 'enemy', radius: 12, amount: 150 }, { type: 'buff', area: 'self', stat: 'interval', mult: 0.8, seconds: 8 }] }),
]

export const FIXTURE_TACTICS: TacticCard[] = [
  { id: 'FT1', set: 0, name: 'Orbital Lance', rarity: 'veteran', target: 'point', text: '350 damage within 10', effects: [{ type: 'damage', area: 'radius', team: 'enemy', radius: 10, amount: 350 }] },
  { id: 'FT2', set: 0, name: 'Rally Cry', rarity: 'line', target: 'lane', text: 'lane allies +25% melee and heal 200', effects: [{ type: 'buff', area: 'laneAllies', stat: 'melee', mult: 1.25, seconds: 8 }, { type: 'heal', area: 'laneAllies', amount: 200 }] },
  { id: 'FT3', set: 0, name: 'Surge Drill', rarity: 'elite', target: 'none', text: 'supply, repair, gauge, interval, push, stun', effects: [{ type: 'supply', amount: 4 }, { type: 'repairTime', seconds: 10 }, { type: 'gauge', area: 'allAllies', amount: 20 }, { type: 'buff', area: 'allAllies', stat: 'interval', mult: 0.8, seconds: 6 }, { type: 'push', area: 'allEnemies', distance: 6 }, { type: 'stun', area: 'laneEnemies', seconds: 2 }] },
]

export const fixtureDb = buildCardDb(FIXTURE_RIGS, FIXTURE_OPERATORS, FIXTURE_TACTICS)

const sorties = (pairs: [string, string][]): Deck['sorties'] => pairs.map(([rig, operator]) => ({ rig, operator }))
export const DECK_MAIN: Deck = { sorties: sorties([['FR1', 'FO7'], ['FR4', 'FO1'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8']]), tactics: ['FT1', 'FT2'] }
/** A starter-like deck (1 Warden, 2 Hunters, 2 Breachers, costs 4-5) used by sim and the AI gate. */
export const DECK_SIM: Deck = { sorties: sorties([['FR1', 'FO7'], ['FR4', 'FO1'], ['FR7', 'FO4'], ['FR3', 'FO5'], ['FR6', 'FO3']]), tactics: ['FT1', 'FT2'] }
export const DECK_ALT: Deck = { sorties: sorties([['FR3', 'FO5'], ['FR6', 'FO9'], ['FR8', 'FO3'], ['FR9', 'FO6'], ['FR1', 'FO7']]), tactics: ['FT3'] }

/** Rule tests pin the structure hulls to the spec defaults so that tuning the shipped numbers never breaks a rule test. Pass `tuning: {}` to test the shipped tuning. */
export const SPEC_PINS = { 'bastion.hp': 3000, 'carrier.hp': 6000 }
export function fixtureSetup(over: Partial<Setup> = {}): Setup {
  return { seed: 1, env: 'ground', decks: { A: DECK_MAIN, B: DECK_MAIN }, cards: fixtureDb, ...over, tuning: over.tuning ?? SPEC_PINS }
}
