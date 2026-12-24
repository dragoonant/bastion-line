// Small card set used by ALL engine tests, so tests never depend on the real card files.
// It covers every class, doctrine, weapon kind, ability mode/targeting, Strike shape, skill trigger, link kind, signature and effect type.
import { buildCardDb } from '../../src/engine/cards'
import type { Ability, Aptitude, Class, Deck, Effect, Env, Faction, LinksData, OperatorCard, RigCard, Strike, TacticCard, Weapon } from '../../src/engine/cards'
import type { Setup } from '../../src/engine/types'

const apt = (o: Aptitude, g: Aptitude, s: Aptitude, d: Aptitude = 'B'): Record<Env, Aptitude> => ({ orbit: o, ground: g, storm: s, deep: d })
const W = (kind: Weapon['kind'], range: number): Weapon => ({ kind, range })
const ab = (name: string, targeting: Ability['targeting'], cost: number, cooldown: number, effects: Effect[], range?: number, mode: Ability['mode'] = 'manual'): Ability =>
  ({ name, text: name, mode, targeting, cost, cooldown, ...(range !== undefined ? { range } : {}), effects })
const st = (name: string, shape: Strike['shape'], cost: number, power: number, effects: Effect[] = [], radius?: number): Strike =>
  ({ name, text: name, cost, shape, power, ...(radius !== undefined ? { radius } : {}), ...(effects.length ? { effects } : {}) })
const boon = (stat: NonNullable<Effect['stat']>, tier: NonNullable<Effect['tier']>, seconds: number, area: Effect['area'] = 'self'): Effect => ({ type: 'buff', area, stat, tier, kind: 'boon', seconds })
const hex = (stat: NonNullable<Effect['stat']>, tier: NonNullable<Effect['tier']>, seconds: number, area: Effect['area'] = 'target'): Effect => ({ type: 'buff', area, stat, tier, kind: 'hex', seconds })

interface RigX { ability?: Ability; links?: string[]; signature?: string; sub?: Weapon }
const rig = (id: string, chassis: string, faction: Faction, c: Class, cost: number, hp: number, melee: number, ranged: number, speed: number, a: Record<Env, Aptitude>, main: Weapon, strike: Strike, x: RigX = {}): RigCard => ({
  id, set: 0, name: chassis, chassis, faction, rarity: 'line', class: c, cost, hp, melee, ranged, speed, aptitude: a,
  weapons: { main, ...(x.sub ? { sub: x.sub } : {}) }, ...(x.ability ? { ability: x.ability } : {}), strike, links: x.links ?? [`${faction}-banner`], ...(x.signature ? { signature: x.signature } : {}),
})

export const FIXTURE_RIGS: RigCard[] = [
  rig('FR1', 'bulwark', 'concord', 'brawler', 3, 800, 70, 20, 40, apt('B', 'A', 'C'), W('melee', 1), st('Ram Strike', 'single', 2, 1600, [{ type: 'stun', area: 'target', seconds: 1.5 }]),
    { sub: W('shield', 1), ability: ab('Plate Up', 'self', 2, 14, [{ type: 'barrier', area: 'self', amount: 400, seconds: 6 }]), links: ['concord-banner', 'pair-a'], signature: 'ash' }),
  rig('FR2', 'anvil', 'dominion', 'brawler', 4, 1000, 85, 20, 30, apt('B', 'S', 'C'), W('melee', 1), st('Hammer', 'areaSelf', 3, 2000, [{ type: 'heal', area: 'self', amount: 100 }], 10),
    { ability: ab('Quake', 'point', 3, 15, [{ type: 'blast', radius: 8, mult: 2 }], 3) }),
  rig('FR3', 'ram', 'league', 'brawler', 2, 600, 55, 20, 40, apt('A', 'B', 'B'), W('melee', 1), st('Shove', 'single', 2, 1400, [{ type: 'push', area: 'target', distance: 8 }]),
    { ability: ab('Rage', 'self', 0, 0, [boon('melee', 'medium', 20)], undefined, 'onLaunch') }),
  rig('FR4', 'longbow', 'concord', 'marksman', 3, 520, 20, 95, 50, apt('S', 'B', 'B'), W('ranged', 4), st('Pinpoint', 'line', 3, 2200), { sub: W('melee', 1), ability: ab('Barrage', 'anywhere', 2, 12, [{ type: 'barrage', radius: 8, amount: 260 }]), links: ['concord-banner', 'duo-b'] }),
  rig('FR5', 'lance', 'dominion', 'marksman', 4, 600, 25, 120, 50, apt('B', 'A', 'B'), W('ranged', 4), st('Rail Shot', 'single', 2, 2800, [hex('damageTaken', 'medium', 5)]), { ability: ab('Painted Target', 'lock', 2, 16, [{ type: 'mark', area: 'target', seconds: 20, tier: 'medium' }], 4) }),
  rig('FR6', 'needle', 'league', 'marksman', 2, 500, 20, 70, 40, apt('B', 'B', 'A'), W('ranged', 3), st('Prick', 'cone', 3, 1500), { sub: W('melee', 1), ability: ab('Ghost', 'self', 1, 14, [{ type: 'stealth', seconds: 20 }]) }),
  rig('FR7', 'kestrel', 'concord', 'raider', 3, 700, 60, 55, 70, apt('A', 'B', 'C'), W('ranged', 2), st('Falling Feather', 'single', 2, 1800, [{ type: 'transform', area: 'self', tier: 'medium' }]),
    { sub: W('melee', 1), ability: ab('Vane Burst', 'self', 2, 12, [boon('speed', 'large', 20)]), links: ['concord-banner', 'pair-a'], signature: 'ives' }),
  rig('FR8', 'falcon', 'dominion', 'raider', 4, 750, 75, 70, 80, apt('A', 'A', 'B'), W('ranged', 2), st('Stoop', 'single', 2, 2200, [{ type: 'aptitudePower' }, { type: 'killGrowth' }]),
    { sub: W('melee', 1), ability: ab('Stoop Dive', 'anywhere', 3, 18, [{ type: 'leap', radius: 10, mult: 2 }]) }),
  rig('FR9', 'wren', 'league', 'raider', 2, 550, 45, 40, 60, apt('B', 'B', 'S'), W('melee', 1), st('Peck', 'areaTarget', 3, 1200, [], 10),
    { sub: W('ranged', 2), ability: ab('Salvage', 'self', 1, 20, [{ type: 'supply', amount: 3 }, { type: 'repairTime', seconds: 5 }]), links: ['league-banner', 'duo-b'] }),
  rig('FR10', 'drum', 'dominion', 'marksman', 3, 650, 20, 80, 40, apt('B', 'B', 'B', 'S'), W('ranged', 3), st('Drum Roll', 'single', 2, 2000, [{ type: 'buff', area: 'self', stat: 'strikePower', tier: 'small', kind: 'boon', seconds: 20 }]),
    { ability: ab('Shell', 'point', 2, 16, [{ type: 'shell', radius: 8, mult: 3, delay: 2 }], 4) }),
  rig('FR11', 'hornet', 'league', 'raider', 3, 600, 50, 55, 65, apt('B', 'B', 'B'), W('ranged', 2), st('Sting', 'single', 2, 1700, [{ type: 'repairExtend', area: 'target', seconds: 8 }]),
    { sub: W('melee', 1), ability: ab('Drones', 'self', 2, 20, [{ type: 'summon', unit: 'drone', count: 2, hull: 150, attack: 30, range: 2, seconds: 20 }]) }),
  rig('FR12', 'sentry', 'dominion', 'brawler', 3, 900, 60, 30, 30, apt('B', 'B', 'B'), W('melee', 1), st('Hold Fast', 'single', 2, 1500),
    { ability: ab('Turret', 'self', 2, 20, [{ type: 'summon', unit: 'turret', count: 1, hull: 250, attack: 40, range: 3, seconds: 30 }]) }),
  rig('FR13', 'bastille', 'concord', 'brawler', 4, 1100, 90, 20, 30, apt('B', 'B', 'B'), W('melee', 1), st('Breach', 'single', 2, 2400),
    { ability: ab('Ram Charge', 'lock', 3, 18, [{ type: 'ram', area: 'target', distance: 10, stun: 1 }, { type: 'weaponBreak', area: 'target', seconds: 5 }], 1) }),
  rig('FR14', 'decoy', 'league', 'raider', 3, 700, 55, 55, 60, apt('B', 'B', 'B'), W('melee', 1), st('Bait', 'single', 2, 1500),
    { sub: W('ranged', 2), ability: ab('Hold Me', 'self', 2, 18, [{ type: 'taunt', radius: 20, seconds: 10 }, { type: 'poise', area: 'self', seconds: 10 }]) }),
  rig('FR15', 'duelist', 'concord', 'raider', 3, 700, 70, 50, 60, apt('B', 'B', 'B'), W('melee', 1), st('Riposte', 'single', 2, 1900),
    { ability: ab('Challenge', 'lock', 2, 18, [{ type: 'duel', seconds: 8 }, { type: 'undying', area: 'self', seconds: 4 }], 2) }),
  rig('FR16', 'grinder', 'dominion', 'brawler', 3, 800, 80, 20, 35, apt('B', 'B', 'B'), W('melee', 1), st('Crush', 'single', 2, 1800),
    { ability: ab('Fury', 'self', 2, 20, [{ type: 'berserk', area: 'self' }, { type: 'revenge', mult: 2, seconds: 20 }]) }),
  rig('FR17', 'siege', 'league', 'marksman', 4, 600, 20, 100, 35, apt('B', 'B', 'B'), W('ranged', 4), st('Siege Round', 'single', 2, 2400),
    { sub: W('melee', 1), ability: ab('Salvo', 'self', 3, 20, [{ type: 'salvo', length: 30, mult: 3 }]) }),
  rig('FR18', 'tinker', 'concord', 'marksman', 3, 550, 20, 85, 45, apt('B', 'B', 'B'), W('ranged', 3), st('Overload', 'single', 2, 1900),
    { sub: W('melee', 1), ability: ab('Mode Swap', 'self', 2, 20, [{ type: 'modeSwap', weapon: { kind: 'ranged', range: 4 } }, { type: 'strip', area: 'laneEnemies' }, { type: 'cleanse', area: 'laneAllies' }]) }),
  rig('FR19', 'cascade', 'dominion', 'raider', 3, 700, 60, 60, 65, apt('B', 'B', 'B'), W('ranged', 2), st('Cascade', 'single', 2, 1800),
    { sub: W('melee', 1), ability: ab('Escalate', 'lock', 2, 8, [{ type: 'escalate', levels: [[{ type: 'strikeHit', mult: 1 }], [{ type: 'strikeHit', mult: 2 }], [{ type: 'strikeHit', mult: 3, alwaysCrit: true }]] }], 3) }),
  rig('FR20', 'aegis', 'league', 'brawler', 3, 900, 65, 20, 30, apt('B', 'B', 'B'), W('melee', 1), st('Bulwark Slam', 'single', 2, 1700),
    { ability: ab('Field Works', 'point', 2, 20, [{ type: 'slowField', radius: 10, seconds: 12, tier: 'medium' }, { type: 'structureShield', mult: 0.7, seconds: 10 }, { type: 'discount', what: 'launch', amount: 1, uses: 1 }, { type: 'strikeGauge', amount: 0.5 }, { type: 'abilityBoost', area: 'self', tier: 'medium' }], 3) }),
]

const op = (id: string, character: string, faction: Faction, doctrine: OperatorCard['doctrine'], cost: number, hp: number, melee: number, ranged: number, speed: number, skill: Omit<OperatorCard['skill'], 'text'>, x: { links?: string[]; signature?: string } = {}): OperatorCard =>
  ({ id, set: 0, name: character, character, faction, rarity: 'line', doctrine, cost, hp, melee, ranged, speed, skill: { text: skill.name, ...skill }, links: x.links ?? [`${faction}-banner`], ...(x.signature ? { signature: x.signature } : {}) })

export const FIXTURE_OPERATORS: OperatorCard[] = [
  op('FO1', 'ash', 'concord', 'hunter', 1, 100, 6, 10, 5, { name: 'First In', trigger: 'onLaunch', effects: [boon('melee', 'small', 20)] }, { links: ['concord-banner', 'pair-a'], signature: 'bulwark' }),
  op('FO2', 'brin', 'dominion', 'hunter', 2, 150, 10, 12, 5, { name: 'Bloodied', trigger: 'onKill', effects: [{ type: 'heal', area: 'self', amount: 150 }] }),
  op('FO3', 'cato', 'league', 'hunter', 3, 200, 15, 20, 10, { name: 'Last Stand', trigger: 'hullBelow', value: 40, once: true, effects: [{ type: 'barrier', area: 'self', amount: 300, seconds: 4 }] }),
  op('FO4', 'dara', 'concord', 'breacher', 1, 100, 8, 8, 8, { name: 'Quick Start', trigger: 'onLaunch', effects: [boon('speed', 'small', 20)] }),
  op('FO5', 'edda', 'dominion', 'breacher', 2, 150, 12, 8, 5, { name: 'Vengeance', trigger: 'bastionLost', effects: [boon('melee', 'medium', 20), boon('ranged', 'medium', 20)] }),
  op('FO6', 'fenn', 'league', 'breacher', 3, 200, 18, 12, 8, { name: 'Full Assault', trigger: 'surge', effects: [boon('melee', 'medium', 20), boon('damageTaken', 'small', 20)] }),
  op('FO7', 'gale', 'concord', 'warden', 1, 100, 6, 8, 4, { name: 'Dug In', trigger: 'guarding', effects: [boon('damageTaken', 'small', 1)] }),
  op('FO8', 'hale', 'dominion', 'warden', 2, 150, 8, 14, 4, { name: 'Rally', trigger: 'allyDowned', effects: [{ type: 'heal', area: 'self', amount: 200 }, { type: 'strikeGauge', amount: 0.5 }] }),
  op('FO9', 'ives', 'league', 'warden', 3, 200, 10, 18, 6, { name: 'Overwatch', trigger: 'surge', effects: [{ type: 'damage', area: 'radius', team: 'enemy', radius: 12, amount: 150 }, boon('rate', 'small', 20)] }),
  op('FO10', 'juno', 'concord', 'hunter', 2, 150, 10, 12, 6, { name: 'Stacking Edge', trigger: 'every', seconds: 5, maxStacks: 3, effects: [{ type: 'buff', area: 'self', stat: 'melee', tier: 'small', kind: 'fixed' }] }),
  op('FO11', 'kade', 'dominion', 'hunter', 2, 150, 10, 12, 6, { name: 'Eyes On', trigger: 'onLockSortie', effects: [boon('ranged', 'small', 20)] }),
  op('FO12', 'lena', 'league', 'breacher', 2, 150, 12, 8, 6, { name: 'Wall Breaker', trigger: 'onLockStructure', effects: [{ type: 'buff', area: 'self', stat: 'structureDamage', tier: 'medium', kind: 'boon', seconds: 20 }] }),
  op('FO13', 'milo', 'concord', 'hunter', 2, 150, 10, 12, 6, { name: 'Pack Hunter', trigger: 'sharedTarget', effects: [boon('melee', 'small', 1)] }),
  op('FO14', 'nira', 'dominion', 'hunter', 2, 150, 10, 12, 6, { name: 'Lone Wolf', trigger: 'oneSidedLock', effects: [boon('ranged', 'small', 1)] }),
  op('FO15', 'otto', 'league', 'warden', 2, 150, 8, 12, 5, { name: 'Surrounded', trigger: 'lockedByMany', min: 2, effects: [boon('damageTaken', 'medium', 1)] }),
  op('FO16', 'pike', 'concord', 'hunter', 2, 150, 10, 12, 6, { name: 'Fresh', trigger: 'hullAbove', value: 70, effects: [boon('melee', 'small', 1)] }),
  op('FO17', 'quin', 'dominion', 'warden', 2, 150, 8, 12, 5, { name: 'Channel', trigger: 'onAbility', effects: [{ type: 'heal', area: 'self', amount: 100 }] }),
  op('FO18', 'rhea', 'league', 'hunter', 2, 150, 10, 12, 6, { name: 'Follow Through', trigger: 'onStrike', effects: [{ type: 'strikeGauge', amount: 0.5 }] }),
  op('FO19', 'sven', 'concord', 'warden', 2, 150, 8, 12, 5, { name: 'Shift Cover', trigger: 'onRelocate', effects: [{ type: 'structureShield', mult: 0.5, seconds: 5 }] }),
]

export const FIXTURE_TACTICS: TacticCard[] = [
  { id: 'FT1', set: 0, name: 'Orbital Lance', rarity: 'veteran', slot: 'main', target: 'point', text: '350 damage within 10', effects: [{ type: 'damage', area: 'radius', team: 'enemy', radius: 10, amount: 350 }] },
  { id: 'FT2', set: 0, name: 'Rally Cry', rarity: 'line', slot: 'sub', target: 'lane', text: 'lane allies melee medium boon and heal 200', effects: [boon('melee', 'medium', 20, 'laneAllies'), { type: 'heal', area: 'laneAllies', amount: 200 }] },
  { id: 'FT3', set: 0, name: 'Surge Drill', rarity: 'elite', slot: 'main', target: 'none', text: 'supply, repair, segment, rate, push, stun',
    effects: [{ type: 'supply', amount: 4 }, { type: 'repairTime', seconds: 10 }, { type: 'strikeGauge', amount: 1 }, boon('rate', 'small', 20, 'allAllies'), { type: 'push', area: 'allEnemies', distance: 6 }, { type: 'stun', area: 'laneEnemies', seconds: 2 }] },
  { id: 'FT4', set: 0, name: 'Linked Shield', rarity: 'veteran', slot: 'sub', target: 'none', requiresLink: 'pair-a', text: 'structures take 30% less for 12 s', effects: [{ type: 'structureShield', mult: 0.7, seconds: 12 }] },
]

export const FIXTURE_LINKS: LinksData = {
  tags: {
    'concord-banner': { name: 'Concord', kind: 'banner', faction: 'concord', threshold: 3, text: 'speed small', effects: [{ stat: 'speed', tier: 'small' }] },
    'dominion-banner': { name: 'Dominion', kind: 'banner', faction: 'dominion', threshold: 3, text: 'hull small', effects: [{ stat: 'hp', tier: 'small' }] },
    'league-banner': { name: 'League', kind: 'banner', faction: 'league', threshold: 3, text: 'melee small', effects: [{ stat: 'melee', tier: 'small' }] },
    'pair-a': { name: 'Pair A', kind: 'trait', threshold: 2, text: 'ranged medium, strike power small', effects: [{ stat: 'ranged', tier: 'medium' }, { stat: 'strikePower', tier: 'small' }] },
    'duo-b': { name: 'Duo B', kind: 'trait', threshold: 2, text: 'hull medium', effects: [{ stat: 'hp', tier: 'medium' }] },
  },
  counts: [
    { id: 'two-wardens', name: 'Double Dome', text: 'two Wardens: guns medium', when: { doctrine: 'warden', min: 2 }, apply: { to: 'bastionGuns', tier: 'medium' } },
    { id: 'three-breachers', name: 'Salvage Crews', text: 'three Breachers: repair 5 s shorter', when: { doctrine: 'breacher', min: 3 }, apply: { to: 'repair', amount: 5 } },
    { id: 'two-raiders', name: 'Wolf Pack', text: 'two raiders: raider melee small', when: { class: 'raider', min: 2 }, apply: { to: 'sorties', filter: { class: 'raider' }, stat: 'melee', tier: 'small' } },
  ],
}

export const fixtureDb = buildCardDb(FIXTURE_RIGS, FIXTURE_OPERATORS, FIXTURE_TACTICS, FIXTURE_LINKS)

const sorties = (pairs: [string, string][]): Deck['sorties'] => pairs.map(([rig, operator]) => ({ rig, operator }))
export const DECK_MAIN: Deck = { sorties: sorties([['FR1', 'FO7'], ['FR4', 'FO1'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8']]), tactics: { main: 'FT1', sub: 'FT2' } }
/** A starter-like deck (1 Warden, 2 Hunters, 2 Breachers) used by sim and the AI gate. */
export const DECK_SIM: Deck = { sorties: sorties([['FR1', 'FO7'], ['FR4', 'FO1'], ['FR7', 'FO4'], ['FR3', 'FO5'], ['FR6', 'FO3']]), tactics: { main: 'FT1', sub: 'FT2' } }
export const DECK_ALT: Deck = { sorties: sorties([['FR3', 'FO5'], ['FR6', 'FO9'], ['FR8', 'FO3'], ['FR9', 'FO6'], ['FR2', 'FO7']]), tactics: { main: 'FT3' } }

/** Rule tests pin the numbers they assert to the spec defaults, so tuning the shipped values never breaks a rule test. Pass `tuning: {}` to test the shipped tuning. */
export const SPEC_PINS: Record<string, number> = {
  'field.length': 100, 'field.bastionX': 22, 'launch.carrierX': 6, 'launch.bastionX': 27, 'launch.forwardX': 42, 'launch.minPos': 2, 'launch.structureGap': 4, 'launch.flightPerUnit': 0.06, 'hunter.engage': 30, 'dash.trigger': 12, 'range.unit': 6, 'warden.post': 5, 'warden.zone': 14, 'warden.alert': 24, 'warden.leash': 30, 'warden.forayMax': 8, 'strike.lineLength': 30, 'strike.coneLength': 18, 'strike.radius': 12, 'strike.reach.melee': 12, 'strike.reach.ranged': 24, 'ai.place.hunter': 12, 'ai.place.breacher': 20, 'move.scale': 0.05, 'bastion.hp': 3000, 'carrier.hp': 4000, 'fieldEvent.chance': 0, 'bastion.range': 14, 'bastion.dps': 45, 'carrier.range': 18, 'carrier.dps': 90, 'role.hunterVsBreacher': 1, 'role.hunterVsStructure': 1, 'role.breacherVsHunter': 1, 'role.breacherVsStructure': 2,
}
export function fixtureSetup(over: Partial<Setup> = {}): Setup {
  return { seed: 1, env: 'ground', decks: { A: DECK_MAIN, B: DECK_MAIN }, cards: fixtureDb, ...over, tuning: over.tuning ?? SPEC_PINS }
}
