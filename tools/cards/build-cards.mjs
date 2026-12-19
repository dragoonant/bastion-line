// Authoring source for the launch card set "First Sortie" (set 1).
// Run: node tools/cards/build-cards.mjs   -> writes src/data/cards/*.json, src/data/budget.json, docs/cards.md
// Stats are solved from the budget (class/doctrine shape the split); rules text is generated from the effects,
// so every number in an effect is stated in the card text. Edit the tables below, rebuild, then run check-cards.mjs.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BUDGET = {
  tolerance: 0.06,
  scoreWeights: { hp: 0.1, melee: 1, ranged: 1, speed: 0.5 },
  rig: { base: 80, perCost: 50 },
  operator: { base: 20, perCost: 25 },
  rarityMult: { line: 1.0, veteran: 1.08, elite: 1.16, ace: 1.26, legend: 1.38 },
};
const RAR = { L: 'line', V: 'veteran', E: 'elite', A: 'ace', G: 'legend' };
const FAC = { C: 'concord', D: 'dominion', L: 'league' };
const r5 = (n) => Math.round(n / 5) * 5;

// ---------- effect helpers (value < 12 on damage = multiple of the Rig's best attack stat; else fixed) ----------
const dmg = (area, v, extra = {}) => ({ type: 'damage', area, ...extra, v });
const dR = (v, radius) => dmg('radius', v, { team: 'enemy', radius });
const dL = (v) => dmg('laneEnemies', v);
const dT = (v) => dmg('target', v);
const dS = (v) => dmg('enemyStructure', v);
const hS = (amount) => ({ type: 'heal', area: 'self', amount });
const hL = (amount) => ({ type: 'heal', area: 'laneAllies', amount });
const hA = (amount) => ({ type: 'heal', area: 'allAllies', amount });
const hB = (amount) => ({ type: 'heal', area: 'ownBastion', amount });
const hR = (amount, radius) => ({ type: 'heal', area: 'radius', team: 'ally', radius, amount });
const shS = (amount, seconds) => ({ type: 'shield', area: 'self', amount, seconds });
const shL = (amount, seconds) => ({ type: 'shield', area: 'laneAllies', amount, seconds });
const shA = (amount, seconds) => ({ type: 'shield', area: 'allAllies', amount, seconds });
const bS = (stat, mult, seconds) => ({ type: 'buff', area: 'self', stat, mult, seconds });
const bL = (stat, mult, seconds) => ({ type: 'buff', area: 'laneAllies', stat, mult, seconds });
const bA = (stat, mult, seconds) => ({ type: 'buff', area: 'allAllies', stat, mult, seconds });
const bEL = (stat, mult, seconds) => ({ type: 'buff', area: 'laneEnemies', stat, mult, seconds });
const bER = (stat, mult, seconds, radius) => ({ type: 'buff', area: 'radius', team: 'enemy', radius, stat, mult, seconds });
const bT = (stat, mult, seconds) => ({ type: 'buff', area: 'target', stat, mult, seconds });
const stT = (seconds) => ({ type: 'stun', area: 'target', seconds });
const stR = (seconds, radius) => ({ type: 'stun', area: 'radius', team: 'enemy', radius, seconds });
const stL = (seconds) => ({ type: 'stun', area: 'laneEnemies', seconds });
const sup = (amount) => ({ type: 'supply', area: 'self', amount });
const gS = (amount) => ({ type: 'gauge', area: 'self', amount });
const gL = (amount) => ({ type: 'gauge', area: 'laneAllies', amount });
const gA = (amount) => ({ type: 'gauge', area: 'allAllies', amount });
const pR = (distance, radius) => ({ type: 'push', area: 'radius', team: 'enemy', radius, distance });
const pL = (distance) => ({ type: 'push', area: 'laneEnemies', distance });
const pT = (distance) => ({ type: 'push', area: 'target', distance });
const rep = (seconds) => ({ type: 'repairTime', area: 'allAllies', seconds });

const fc = (name, faction, min, stats) => ({ name, when: { factionCount: { faction, min } }, stats });
const pt = (name, id, stats) => ({ name, when: { partner: id }, stats });
const ss = (name, id, stats) => ({ name, when: { sameSortie: id }, stats });

// ---------- text generation ----------
const STAT = { melee: 'melee', ranged: 'ranged', speed: 'speed', damageTaken: 'damage taken', interval: 'attack interval' };
function subject(e, ctx) {
  const of = ctx === 'point' ? ' of the point' : '';
  switch (e.area) {
    case 'self': return ['this Sortie', true];
    case 'target': return ['the target', true];
    case 'laneAllies': return ['allied Sorties in the lane', false];
    case 'laneEnemies': return ['enemy Sorties in the lane', false];
    case 'allAllies': return ['all allied Sorties', false];
    case 'allEnemies': return ['all enemy Sorties', false];
    case 'enemyStructure': return ['the enemy structure in front', true];
    case 'ownBastion': return ["this lane's Bastion", true];
    case 'radius': return [`${e.team === 'enemy' ? 'enemy' : 'allied'} Sorties within ${e.radius}${of}`, false];
    default: throw new Error('area ' + e.area);
  }
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
function clause(e, ctx) {
  const [s, sing] = subject(e, ctx);
  switch (e.type) {
    case 'damage': return `Deal ${e.amount} damage to ${s}`;
    case 'heal': return e.area === 'ownBastion' ? `Repair ${e.amount} hull on ${s}` : `Restore ${e.amount} hull to ${s}`;
    case 'shield': return `Give ${s} a ${e.amount} shield for ${e.seconds} s`;
    case 'buff': return `${cap(s)} ${sing ? 'gets' : 'get'} ${STAT[e.stat]} x${e.mult} for ${e.seconds} s`;
    case 'stun': return `Stun ${s} for ${e.seconds} s`;
    case 'supply': return `Gain ${e.amount} Supply`;
    case 'gauge': return e.area === 'self' ? `Gain ${e.amount} Strike gauge` : `Give ${s} ${e.amount} Strike gauge`;
    case 'push': return `Push ${s} back ${e.distance}`;
    case 'repairTime': return `Shorten the repair of downed allied Sorties by ${e.seconds} s`;
    default: throw new Error('type ' + e.type);
  }
}
const sentences = (fx, ctx) => fx.map((e) => clause(e, ctx) + '.').join(' ');
const TRIG = {
  onLaunch: () => 'On launch: ',
  onKill: () => 'When this Sortie downs an enemy: ',
  hullBelow: (v) => `Once, when hull falls below ${v}%: `,
  allyDowned: () => 'When an allied Sortie in the lane is downed: ',
  guarding: () => 'While at its post: ',
  surge: () => 'When Surge begins: ',
  bastionLost: () => 'When a friendly Bastion falls: ',
};

// ---------- stat solving ----------
const clampv = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const RIG_SHARE = {
  brawler: { hp: 0.4, melee: 0.36, ranged: 0.14, speed: 0.1 },
  marksman: { hp: 0.27, melee: 0.1, ranged: 0.5, speed: 0.13 },
  raider: { hp: 0.34, melee: 0.23, ranged: 0.23, speed: 0.2 },
};
function solveRig(cls, cost, rarity, tilt = 0) {
  const T = (BUDGET.rig.base + BUDGET.rig.perCost * cost) * BUDGET.rarityMult[rarity];
  const sh = { ...RIG_SHARE[cls] };
  sh.hp -= tilt;
  if (cls === 'brawler') sh.melee += tilt;
  else if (cls === 'marksman') sh.ranged += tilt;
  else { sh.melee += tilt / 2; sh.ranged += tilt / 2; }
  let hp = clampv(sh.hp * T * 10, 500, 2200);
  let melee = clampv(sh.melee * T, 20, 140);
  let ranged = clampv(sh.ranged * T, 20, 140);
  let speed = clampv(sh.speed * T * 2, 30, 110);
  const score = () => hp * 0.1 + melee + ranged + speed * 0.5;
  let res = T - score();
  const prim = cls === 'brawler' ? 'melee' : 'ranged';
  if (res > 0) {
    const room = (2200 - hp) / 10;
    const toHp = Math.min(res, room); hp += toHp * 10; res -= toHp;
    for (const k of ['melee', 'ranged']) { const v = k === 'melee' ? melee : ranged; const add = Math.min(res, 140 - v); if (k === 'melee') melee += add; else ranged += add; res -= add; }
  } else if (res < 0) {
    if (prim === 'melee') melee += res; else ranged += res;
  }
  hp = Math.round(hp / 10) * 10; melee = Math.round(melee); ranged = Math.round(ranged); speed = Math.round(speed);
  const d = Math.round(T - score());
  if (prim === 'melee') melee += d; else ranged += d;
  for (const k of ['melee', 'ranged']) {
    const v = k === 'melee' ? melee : ranged;
    if (v > 140) { hp += (v - 140) * 10; if (k === 'melee') melee = 140; else ranged = 140; }
  }
  return { hp, melee, ranged, speed };
}
const OP_SHARE = {
  hunter: { hp: 0.27, melee: 0.2, ranged: 0.35, speed: 0.18 },
  breacher: { hp: 0.3, melee: 0.42, ranged: 0.12, speed: 0.16 },
  warden: { hp: 0.45, melee: 0.13, ranged: 0.27, speed: 0.15 },
};
function solveOp(doc, cost, rarity) {
  const T = (BUDGET.operator.base + BUDGET.operator.perCost * cost) * BUDGET.rarityMult[rarity];
  const s = OP_SHARE[doc];
  let hp = Math.round((s.hp * T * 10) / 10) * 10, melee = Math.round(s.melee * T), ranged = Math.round(s.ranged * T), speed = Math.round(s.speed * T * 2);
  const d = Math.round(T - (hp * 0.1 + melee + ranged + speed * 0.5));
  if (doc === 'breacher') melee += d; else ranged += d;
  return { hp, melee, ranged, speed };
}

// ---------- RIG TABLE ----------
// [name, chassis, faction, rarity, class, cost, aptitude(orbit,ground,storm), tilt, ability, strike, link, flavor]
const ab = (name, cost, cooldown, target, fx) => ({ name, cost, cooldown, target, fx });
const st = (name, ...fx) => ({ name, fx });
const RIGS = [
  // ---- Concord ----
  ['Kestrel', 'kestrel', 'C', 'L', 'raider', 3, 'ABB', 0, ab('Vane Burst', 2, 12, 'self', [bS('speed', 1.6, 4)]), st('Falling Feather'), fc('Wingmates', 'concord', 3, { speed: 8 }), 'First off the rail, last to be caught.'],
  ['Mistral', 'mistral', 'C', 'L', 'marksman', 2, 'ABC', 0, ab('Sighting Pass', 2, 14, 'self', [bS('ranged', 1.3, 6)]), st('Cold Front', bT('speed', 0.7, 4)), null, 'She reads the wind before she reads the target.'],
  ['Gannet', 'gannet', 'C', 'L', 'brawler', 3, 'ACB', 0.02, ab('Plunge', 3, 15, 'point', [dR(2.5, 6)]), st('Diver\'s Edge'), pt('Dive Pair', 'harrier', { melee: 6 }), 'Fold the vanes, fall, and mean it.'],
  ['Harrier', 'harrier', 'C', 'L', 'raider', 2, 'BAC', 0, ab('Chaff Trail', 2, 12, 'lane', [bEL('ranged', 0.85, 5)]), st('Talon Rake'), null, 'Low and loud over the Foundry Nine flats.'],
  ['Tern', 'tern', 'C', 'L', 'marksman', 3, 'BCA', 0, ab('Relay Lock', 2, 14, 'lane', [gL(20)]), st('Longreach'), ss('Spotter Link', 'tern', { ranged: 4 }), 'Long patrols, longer memories.'],
  ['Zephyr', 'zephyr', 'C', 'L', 'marksman', 2, 'ACB', -0.04, ab('Veil Wind', 2, 16, 'lane', [shL(200, 6)]), st('Soft Gale', pT(6)), null, 'It shields the line the way a coat shields a shoulder.'],
  ['Kestrel Lancer', 'kestrel', 'C', 'V', 'raider', 4, 'ABB', 0.02, ab('Lance Dive', 3, 14, 'point', [dR(3, 7)]), st('Lance of Light', stT(1.5)), pt('Sworn Wing', 'ilya-varen', { ranged: 6, melee: 6 }), 'The blade of light is the second thing they see.'],
  ['Mistral Gale', 'mistral', 'C', 'V', 'marksman', 3, 'BCA', 0, ab('Squall Line', 3, 16, 'lane', [bEL('speed', 0.75, 5)]), st('Gale Volley', pT(8)), null, 'Every squall has a front, and she is it.'],
  ['Harrier Talon', 'harrier', 'C', 'V', 'raider', 3, 'BAB', 0, ab('Snare Wire', 2, 12, 'point', [stR(1.5, 5)]), st('Hooked Pass'), fc('Hunting Flight', 'concord', 4, { melee: 6, speed: 4 }), 'The wire sings before the wing arrives.'],
  ['Tern Longshot', 'tern', 'C', 'V', 'marksman', 4, 'AAC', 0.03, ab('Overwatch', 3, 18, 'self', [bS('ranged', 1.5, 6), bS('interval', 0.9, 6)]), st('Far Horizon'), null, 'She has never missed a target she could see.'],
  ['Albatross', 'albatross', 'C', 'V', 'brawler', 4, 'ABC', 0, ab('Wing Wall', 3, 18, 'self', [shS(300, 6), bS('damageTaken', 0.85, 6)]), st('Long Shadow', pR(6, 8)), null, 'Eleven metres of patience with a spread of wings.'],
  ['Gannet Diver', 'gannet', 'C', 'E', 'brawler', 4, 'SBC', 0.03, ab('Dive Crash', 3, 16, 'point', [dR(3.2, 8), stR(1, 8)]), st('Breakwater Fall', pT(10)), pt('Deepwater Pair', 'albatross', { melee: 8, hp: 5 }), 'It drops from orbit and the ground takes the news.'],
  ['Zephyr Halo', 'zephyr', 'C', 'E', 'marksman', 4, 'ACB', -0.03, ab('Halo Field', 3, 18, 'lane', [shL(350, 8), hL(200)]), st('Ring of Clear Air', shS(250, 5)), fc('Halo Doctrine', 'concord', 3, { hp: 8 }), 'Inside the ring, the war is somebody else\'s.'],
  ['Albatross Mantle', 'albatross', 'C', 'E', 'brawler', 5, 'AAB', 0, ab('Mantle Drop', 3, 20, 'lane', [hB(400), shL(200, 6)]), st('Mantle Slam', stT(1.5)), pt('Wide Wings', 'zephyr', { hp: 8 }), 'The Bastion stands because it stands over it.'],
  ['Mistral Tempest', 'mistral', 'C', 'A', 'marksman', 4, 'BCS', 0.03, ab('Tempest Array', 4, 22, 'lane', [dL(2.2), bEL('speed', 0.7, 6)]), st('Eye of the Storm', stT(2)), ss('Storm Eye', 'thora-ekdal', { ranged: 8 }), 'The storm over Ilse learned its manners from her.'],
  ['Albatross Aegis', 'albatross', 'C', 'A', 'brawler', 5, 'AAB', 0, ab('Aegis Dome', 4, 24, 'lane', [shL(450, 8), bL('damageTaken', 0.8, 8)]), st('Aegis Crush', pR(8, 8)), fc('Aegis Fleet', 'concord', 4, { hp: 6, melee: 5 }), 'When the Aegis opens, nothing on this line is lost.'],
  ['Kestrel Zero', 'kestrel-zero', 'C', 'G', 'raider', 5, 'SAB', 0.02, ab('Zero Drive', 4, 20, 'self', [bS('speed', 1.5, 8), bS('melee', 1.4, 8), gS(50)]), st('Zero Point', stT(2), pT(12)), ss('Zero\'s Pilot', 'ilya-varen', { ranged: 10, melee: 8, speed: 6 }), 'Built to be fast enough that the war could not catch it.'],
  // ---- Dominion ----
  ['Rampart', 'rampart', 'D', 'L', 'brawler', 3, 'BAC', 0, ab('Brace', 2, 14, 'self', [shS(200, 6)]), st('Slab Slam'), fc('Shield Wall', 'dominion', 3, { hp: 8 }), 'Where it stands, the map stops.'],
  ['Basalt', 'basalt', 'D', 'L', 'brawler', 2, 'CAB', 0, ab('Hard Point', 2, 12, 'self', [bS('damageTaken', 0.7, 5)]), st('Column Drop'), null, 'Cut from the cliff it was built to defend.'],
  ['Barbican', 'barbican', 'D', 'L', 'marksman', 3, 'BAC', 0, ab('Howitzer Salvo', 3, 16, 'point', [dR(3, 8)]), st('Mortar Round'), null, 'The gate that shouts back.'],
  ['Flint', 'flint', 'D', 'L', 'raider', 2, 'BAB', 0, ab('Mine Layer', 2, 14, 'point', [stR(1.5, 4)]), st('Flint Edge'), null, 'Small sparks start the long fires.'],
  ['Redoubt', 'redoubt', 'D', 'L', 'marksman', 3, 'BAC', -0.03, ab('Tower Shield', 2, 16, 'lane', [shL(220, 6)]), st('Shield Bash', pT(6)), pt('Gate and Guard', 'barbican', { ranged: 5 }), 'A tower with legs, and a good reason to use them.'],
  ['Scarp', 'scarp', 'D', 'L', 'raider', 3, 'CBA', 0, ab('Scree Slide', 2, 12, 'lane', [bEL('speed', 0.8, 5)]), st('Rockfall'), null, 'The slope comes down on whoever is under it.'],
  ['Basalt Ram', 'basalt', 'D', 'V', 'brawler', 3, 'CAB', 0.03, ab('Ramming Speed', 3, 16, 'self', [bS('melee', 1.4, 5), bS('speed', 1.3, 5)]), st('Ram Strike', stT(1)), null, 'Gates are only walls that have not met it yet.'],
  ['Barbican Heavy', 'barbican', 'D', 'V', 'marksman', 4, 'CAC', 0.02, ab('Barrage', 4, 20, 'point', [dR(3.5, 9)]), st('Heavy Shell', dR(1.5, 5)), null, 'Three kilometres of range, and no patience left.'],
  ['Flint Sapper', 'flint', 'D', 'V', 'raider', 3, 'BAB', 0, ab('Breach Charge', 3, 15, 'self', [dS(3.5)]), st('Sapper\'s Kiss'), ss('Tunnel Rats', 'katarina-voss', { melee: 8 }), 'It carries the quiet kind of thunder.'],
  ['Redoubt Guard', 'redoubt', 'D', 'V', 'marksman', 3, 'BAC', -0.02, ab('Rally Guard', 3, 18, 'lane', [hL(250)]), st('Lockstep'), pt('Brandt\'s Own', 'odalys-brandt', { hp: 8 }), 'Orders carry farther when they are heavy.'],
  ['Scarp Courser', 'scarp', 'D', 'V', 'raider', 3, 'BAC', 0, ab('Fast Relay', 2, 14, 'self', [gS(30)]), st('Courser\'s Lance'), null, 'It runs the ridge so the howitzers know where to look.'],
  ['Granite', 'granite', 'D', 'V', 'brawler', 4, 'CAB', -0.02, ab('Stone Skin', 3, 18, 'self', [shS(350, 8), hS(150)]), st('Granite Fist', stT(1.5)), fc('Quarry Guard', 'dominion', 4, { hp: 6 }), 'Hit it all day. It keeps count for you.'],
  ['Barbican Siegebreaker', 'barbican', 'D', 'E', 'marksman', 4, 'BSC', 0.03, ab('Siege Fire', 3, 18, 'self', [dS(4)]), st('Wallsplitter', pT(8)), null, 'Every fortress is somebody else\'s problem until it meets this.'],
  ['Granite Bulwark', 'granite', 'D', 'E', 'brawler', 5, 'CSB', -0.02, ab('Fortify', 4, 22, 'lane', [hB(400), shL(250, 8)]), st('Bulwark Charge', pR(8, 7)), ss('Fortress Pair', 'bohdan-krall', { hp: 8, melee: 6 }), 'It holds the door, and the door holds the house.'],
  ['Rampart Sentinel', 'rampart', 'D', 'A', 'brawler', 4, 'BSC', 0.02, ab('Sentinel Wall', 3, 20, 'lane', [bL('damageTaken', 0.75, 8), hL(200)]), st('Sentinel\'s Verdict', stT(2)), pt('Wall Doctrine', 'odalys-brandt', { hp: 8, melee: 6 }), 'Posted at dusk, still standing at dawn.'],
  ['Scarp Marshal', 'scarp', 'D', 'A', 'raider', 4, 'BAA', 0, ab('Command Charge', 3, 20, 'lane', [bL('melee', 1.3, 6), bL('speed', 1.3, 6)]), st('Marshal\'s Baton', pR(7, 8)), fc('Mountain Corps', 'dominion', 4, { melee: 6, speed: 4 }), 'The slope obeys, and so does everything on it.'],
  ['Tarn Wall', 'tarn-wall', 'D', 'G', 'brawler', 5, 'BSC', 0, ab('Hold at Tarn', 4, 25, 'lane', [bL('damageTaken', 0.6, 10), hB(400), shL(400, 10)]), st('Last Wall', stR(2, 8), pR(10, 8)), ss('Wall of Tarn Deep', 'odalys-brandt', { hp: 12, melee: 8, ranged: 8 }), 'They counted the dead at Tarn Deep, and none were on this side.'],
  // ---- League ----
  ['Auger', 'auger', 'L', 'L', 'brawler', 3, 'CBA', 0.03, ab('Bore In', 2, 12, 'self', [dS(2.5)]), st('Drill Bite'), null, 'It was built to open mountains. It is not fussy.'],
  ['Jackal', 'jackal', 'L', 'L', 'raider', 2, 'BCA', 0, ab('Pack Hunt', 2, 12, 'self', [bS('melee', 1.35, 5)]), st('Snap Bite'), fc('Pack Law', 'league', 3, { melee: 8 }), 'Never alone for long, never fair.'],
  ['Gimlet', 'gimlet', 'L', 'L', 'marksman', 3, 'CBA', 0, ab('Needle Lance', 2, 14, 'point', [dR(2.5, 4)]), st('Pin Shot'), null, 'Fine work, rough hands, no apologies.'],
  ['Mattock', 'mattock', 'L', 'L', 'brawler', 2, 'CBA', 0, ab('Swing Wide', 2, 12, 'point', [dR(2.5, 5)]), st('Haymaker'), null, 'A mining tool with a grudge and a long handle.'],
  ['Weasel', 'weasel', 'L', 'L', 'raider', 3, 'BBA', 0, ab('Slip Away', 2, 14, 'self', [bS('speed', 1.5, 5), bS('damageTaken', 0.8, 5)]), st('Quick Knife'), pt('Fence and Fox', 'jackal', { speed: 6 }), 'You only notice it after the pockets are empty.'],
  ['Jackal Prowler', 'jackal', 'L', 'V', 'raider', 3, 'BCA', 0.02, ab('Ambush', 3, 16, 'self', [bS('ranged', 1.4, 6), gS(20)]), st('Night Bite', bT('speed', 0.75, 4)), null, 'The dust hides it until the last second.'],
  ['Gimlet Longbore', 'gimlet', 'L', 'V', 'marksman', 3, 'CBA', 0, ab('Spotter Beam', 2, 14, 'lane', [bEL('damageTaken', 1.25, 6)]), st('Long Bore'), null, 'Aim is a thing you can rent.'],
  ['Mattock Breaker', 'mattock', 'L', 'V', 'brawler', 4, 'CBA', 0.02, ab('Charge Pack', 3, 16, 'point', [dR(3, 6), pR(8, 6)]), st('Breaker Blow', stT(1)), null, 'Where it swings, the line changes.'],
  ['Weasel Cutpurse', 'weasel', 'L', 'V', 'raider', 3, 'BCA', 0, ab('Lift Supplies', 1, 16, 'self', [sup(3)]), st('Cut and Run'), ss('Sticky Fingers', 'renko-tal', { speed: 8 }), 'Their supply line is her pantry.'],
  ['Cutworm', 'cutworm', 'L', 'V', 'marksman', 3, 'BCA', 0.02, ab('Rack Salvo', 3, 16, 'point', [dR(3.2, 7)]), st('Cutworm Barrage'), null, 'Sixteen tubes, no manners.'],
  ['Rivet', 'rivet', 'L', 'V', 'brawler', 3, 'CBA', -0.03, ab('Weld Up', 3, 14, 'self', [hS(250), rep(5)]), st('Rivet Gun', bT('speed', 0.8, 4)), pt('Hull Mates', 'cutworm', { hp: 8 }), 'Whatever breaks, it welds shut, then keeps going.'],
  ['Auger Hardrock', 'auger', 'L', 'E', 'brawler', 4, 'CBS', 0.03, ab('Hard Rock', 3, 18, 'self', [dS(4.2)]), st('Core Sample', stT(1.5)), ss('Deep Shift', 'vey-marrick', { melee: 8 }), 'It has never found rock it respects.'],
  ['Gimlet Hellbore', 'gimlet', 'L', 'E', 'marksman', 4, 'BCS', 0.02, ab('Hellbore', 4, 20, 'lane', [dL(2.5), stL(1.5)]), st('Pinned Down', pT(8)), null, 'One bright needle, one dark afternoon.'],
  ['Cutworm Swarm', 'cutworm', 'L', 'E', 'marksman', 4, 'CBA', 0.02, ab('Swarm Rack', 3, 18, 'point', [dR(3.5, 8), bER('speed', 0.7, 5, 8)]), st('Swarm Cloud', pR(6, 8)), fc('Salvage Fleet', 'league', 4, { ranged: 8 }), 'They stopped counting the missiles. Then they stopped counting.'],
  ['Jackal Packlord', 'jackal', 'L', 'A', 'raider', 4, 'BCS', 0.02, ab('Packlord\'s Call', 3, 20, 'lane', [bL('melee', 1.3, 6), bL('speed', 1.3, 6), gL(25)]), st('Alpha Strike', stT(2)), fc('Howling Pack', 'league', 4, { melee: 8, speed: 4 }), 'The pack follows whoever pays the best, and eats the best.'],
  ['Deepbore', 'deepbore', 'L', 'G', 'brawler', 5, 'BBS', 0.03, ab('Deep Breach', 4, 25, 'self', [dS(5), dR(3, 8)]), st('Bottomless', dS(3)), pt('Deepest Contract', 'renko-tal', { melee: 10, hp: 8 }), 'There is a bottom to everything. It has not found one yet.'],
];

// ---------- OPERATOR TABLE ----------
// [name, character, faction, rarity, doctrine, cost, skill, link, flavor, beat]
const sk = (name, trigger, fx, o = {}) => ({ name, trigger, fx, ...o });
const OPS = [
  // ---- Concord ----
  ['Ilya Varen, Test Operator', 'ilya-varen', 'C', 'L', 'hunter', 1, sk('First In', 'onLaunch', [gS(20)]), ss('Zero\'s Pilot', 'kestrel-zero', { ranged: 10, speed: 5 }), 'I was only here to test the thing.', 'A test Operator in the wrong hangar on the day Foundry Nine falls.'],
  ['Maren Solvik', 'maren-solvik', 'C', 'L', 'breacher', 2, sk('Clean Run', 'onLaunch', [bS('melee', 1.2, 6)]), pt('Rail Wing', 'livia-corvane', { melee: 6 }), 'Straight line, no prayers.', 'Rail-gate runner, noted for never reporting a scratch.'],
  ['Livia Corvane', 'livia-corvane', 'C', 'L', 'warden', 2, sk('Steady Post', 'guarding', [bS('damageTaken', 0.85, 2)]), fc('Steady Fleet', 'concord', 3, { hp: 6 }), 'I do not move. You can go around.', 'Gate warden of the inner ring, forty years of rotations in her father\'s record.'],
  ['Thora Ekdal', 'thora-ekdal', 'C', 'L', 'hunter', 2, sk('Quick Eyes', 'onKill', [gS(25)]), null, 'Count them after.', 'Scout pilot from the Skerry outposts, quick to find the next target.'],
  ['Caius Merrow', 'caius-merrow', 'C', 'L', 'breacher', 1, sk('Hull Cutter', 'onLaunch', [dS(100)]), null, 'A door is only a promise.', 'Dockyard engineer turned pilot, treats every armour plate as a puzzle.'],
  ['Maren Solvik, Rail Captain', 'maren-solvik', 'C', 'V', 'breacher', 2, sk('Rail Breach', 'onLaunch', [dS(150)]), null, 'The rail runs one way.', 'Promoted after holding the Ninth Rail Gate for a night and a day.'],
  ['Livia Corvane, Dome Marshal', 'livia-corvane', 'C', 'V', 'warden', 3, sk('Shield Dome', 'guarding', [bL('damageTaken', 0.9, 2)]), pt('Dome and Rail', 'maren-solvik', { hp: 6 }), 'Everyone behind me goes home.', 'Marshals the dome over Foundry Nine\'s last intact bay.'],
  ['Orrin Halvard', 'orrin-halvard', 'C', 'V', 'breacher', 3, sk('Flank Cut', 'surge', [bS('melee', 1.3, 8)]), null, 'Late is only another word for decisive.', 'A reservist who flies best when everything has already gone wrong.'],
  ['Selene Arkos', 'selene-arkos', 'C', 'V', 'hunter', 2, sk('Call Back', 'allyDowned', [gS(30), shS(150, 4), rep(5)]), pt('Wingleader', 'kestrel', { speed: 6 }), 'No one is gone until I stop looking.', 'Search-and-recovery pilot who refuses to log a wingmate as lost.'],
  ['Ilya Varen, Zero Runner', 'ilya-varen', 'C', 'E', 'hunter', 2, sk('Zero Lock', 'hullBelow', [shS(250, 6), bS('speed', 1.4, 6)], { value: 50, once: true }), ss('Zero\'s Pilot', 'kestrel-zero', { ranged: 8, speed: 6 }), 'It gets faster when it hurts.', 'Cut off behind the lines, he learns what Kestrel Zero was built for.'],
  ['Thora Ekdal, Squadron Lead', 'thora-ekdal', 'C', 'E', 'hunter', 3, sk('Squadron Call', 'onLaunch', [bL('ranged', 1.2, 6)]), fc('Wing Tactics', 'concord', 4, { ranged: 6 }), 'Form up. Look sharp.', 'Leads the first counter-sortie out of the Skerry docks.'],
  ['Maren Solvik, Ace of the Rail', 'maren-solvik', 'C', 'A', 'breacher', 3, sk('Rail Ace', 'onLaunch', [dS(300), bS('melee', 1.3, 8)]), null, 'The rail is mine now.', 'Takes the Dominion\'s rail gate in a single, remarkably tidy pass.'],
  ['Ilya Varen, The Zero Returns', 'ilya-varen', 'C', 'G', 'hunter', 3, sk('Foundry Nine', 'surge', [bS('ranged', 1.5, 10), bS('speed', 1.3, 10), gS(50)], { once: true }), ss('Zero\'s Pilot', 'kestrel-zero', { ranged: 14, melee: 8, speed: 8 }), 'I came back for the foundry, and the rest of you.', 'Retakes Foundry Nine with a machine that was built to run away.'],
  // ---- Dominion ----
  ['Bohdan Krall', 'bohdan-krall', 'D', 'L', 'hunter', 1, sk('Hard Draft', 'onKill', [hS(120)]), null, 'Conscription made me. Habit keeps me.', 'Conscript gunner from the northern shield, steady and unwilling.'],
  ['Katarina Voss', 'katarina-voss', 'D', 'L', 'breacher', 2, sk('Cutting Torch', 'onLaunch', [dS(120)]), null, 'Walls are for opening.', 'Combat engineer who has torn open the Girdle\'s oldest gates.'],
  ['Wenzel Hroch', 'wenzel-hroch', 'D', 'L', 'warden', 2, sk('Dig In', 'guarding', [bS('damageTaken', 0.8, 2)]), fc('Garrison Drill', 'dominion', 3, { hp: 6 }), 'The ground is mine. Ask politely.', 'Garrison sergeant who digs trenches with a machine\'s fists.'],
  ['Mirek Stahl', 'mirek-stahl', 'D', 'L', 'hunter', 2, sk('Iron Habit', 'hullBelow', [hS(200)], { value: 40, once: true }), null, 'Habit is what is left after fear.', 'Veteran of three campaigns, forty days of silence, and a worn-out manual.'],
  ['Wenzel Hroch, Line Sergeant', 'wenzel-hroch', 'D', 'V', 'warden', 2, sk('Hold Fast', 'guarding', [bL('damageTaken', 0.9, 2)]), pt('Sergeant and Colonel', 'odalys-brandt', { hp: 6 }), 'Hold. Then hold some more.', 'Promoted when the line ahead of his broke and his did not.'],
  ['Odalys Brandt, Warden of Tarn', 'odalys-brandt', 'D', 'V', 'warden', 3, sk('Never Lost', 'bastionLost', [bA('damageTaken', 0.8, 8)]), pt('Her Wall', 'rampart', { hp: 6 }), 'I have not lost a Bastion, and I have not started.', 'The Colonel takes the garrison at Tarn Deep and refuses to retire it.'],
  ['Bohdan Krall, Gun Sergeant', 'bohdan-krall', 'D', 'V', 'hunter', 2, sk('Suppressing Fire', 'onLaunch', [bER('speed', 0.85, 5, 10)]), null, 'Heads down. Not mine.', 'Promoted for pinning an entire Concord wing behind one ridge.'],
  ['Gerda Lindt', 'gerda-lindt', 'D', 'V', 'breacher', 2, sk('Sapper Team', 'surge', [dS(250)]), null, 'When the clock tightens, I do not.', 'Sapper-captain who times every charge to the last minute.'],
  ['Dagmar Ostrow', 'dagmar-ostrow', 'D', 'V', 'breacher', 3, sk('Reinforce', 'allyDowned', [shS(250, 6), rep(6)]), null, 'Replace the lost wall, brick by brick.', 'Foundry foreman drafted into the line, still rebuilding as she fights.'],
  ['Bohdan Krall, Gun Captain', 'bohdan-krall', 'D', 'E', 'hunter', 3, sk('Counter-Battery', 'onKill', [dR(200, 6)]), ss('Fortress Pair', 'granite', { hp: 6, ranged: 5 }), 'I know where they are. I always do.', 'Takes command of the northern gun line when his captain falls.'],
  ['Katarina Voss, Tunnel Chief', 'katarina-voss', 'D', 'E', 'breacher', 3, sk('Undermine', 'onLaunch', [dS(400)]), null, 'Walls like to be pushed from below.', 'Digs under the Girdle\'s shield wall to open the way.'],
  ['Odalys Brandt, the Wall', 'odalys-brandt', 'D', 'A', 'warden', 3, sk('Wall of Tarn Deep', 'guarding', [bS('damageTaken', 0.7, 2), bS('ranged', 1.2, 2)]), pt('Her Wall', 'rampart', { hp: 8, melee: 6 }), 'Not one step. Not today.', 'Colonel Brandt becomes the Wall of Tarn Deep, and tells no one why.'],
  ['Odalys Brandt, Last Bastion', 'odalys-brandt', 'D', 'G', 'warden', 3, sk('Not One Step', 'bastionLost', [shA(400, 8), bA('damageTaken', 0.75, 10)], { once: true }), ss('Wall of Tarn Deep', 'tarn-wall', { hp: 12, melee: 8, ranged: 8 }), 'If it falls, I fall with it, and so do you.', 'The last Bastion on the northern shield, and the Colonel will not leave it.'],
  // ---- League ----
  ['"Magpie" Renko Tal', 'renko-tal', 'L', 'L', 'breacher', 2, sk('Sticky Fingers', 'onLaunch', [sup(1)]), ss('Quick Hands', 'weasel', { speed: 6 }), 'Everything is for sale. Including you.', 'Siege Rig dealer who sells to anyone with credit.'],
  ['"Sprat" Joss Harrow', 'joss-harrow', 'L', 'L', 'hunter', 1, sk('Scrap Rush', 'onKill', [bS('speed', 1.3, 4)]), null, 'Small fish, big appetite.', 'A teenage salvager who is already faster than his clan\'s elders.'],
  ['"Cinder" Vey Marrick', 'vey-marrick', 'L', 'L', 'hunter', 2, sk('Hot Start', 'onLaunch', [bS('melee', 1.2, 5), bS('speed', 1.2, 5)]), null, 'Light it, point it, leave it.', 'Fire-crew veteran who crossed to the League after a refinery fire.'],
  ['"Tinker" Hask Brennan', 'hask-brennan', 'L', 'L', 'warden', 2, sk('Jury Rig', 'guarding', [bS('interval', 0.9, 2)]), fc('Scrap Guild', 'league', 3, { hp: 6 }), 'It was broken when I got it. Now it is mine.', 'Wrench-and-wire mechanic who holds a post better than a bastion.'],
  ['"Sprat" Joss Harrow, Runner', 'joss-harrow', 'L', 'V', 'hunter', 2, sk('Sprat\'s Gambit', 'hullBelow', [bS('speed', 1.5, 6), gS(40)], { value: 50, once: true }), null, 'If they want me, they have to run.', 'The boy who stole a Carrier\'s supply manifest by running past it.'],
  ['"Fuse" Dura Quill', 'dura-quill', 'L', 'V', 'breacher', 2, sk('Short Fuse', 'onLaunch', [dS(180)]), null, 'I count to three. Sometimes two.', 'Demolition clan\'s youngest, who trusts the bang more than the plan.'],
  ['"Rook" Pim Ottoway', 'pim-ottoway', 'L', 'V', 'warden', 2, sk('Rook\'s Gambit', 'allyDowned', [bS('ranged', 1.3, 6), gS(25)]), pt('Rook and Pawn', 'joss-harrow', { ranged: 6 }), 'Sacrifice is a move like any other.', 'A privateer tactician who treats every loss as an opening.'],
  ['"Lantern" Nan Sable', 'nan-sable', 'L', 'V', 'hunter', 3, sk('Flare Marker', 'onLaunch', [bEL('damageTaken', 1.15, 6)]), null, 'Look at me. Not at the others.', 'Signal-flyer for the outer clans, famous for lighting up targets in the dark.'],
  ['"Cinder" Vey Marrick, Burnout', 'vey-marrick', 'L', 'E', 'breacher', 3, sk('Burn Bright', 'surge', [bS('melee', 1.5, 8), dS(300)]), ss('Deep Shift', 'auger', { melee: 8 }), 'Now it burns. Now it all burns.', 'Burns his last fuel to open a Bastion when the surge hits.'],
  ['"Lantern" Nan Sable, Beacon', 'nan-sable', 'L', 'E', 'warden', 3, sk('Lantern Light', 'guarding', [bL('ranged', 1.2, 2)]), fc('Light Chain', 'league', 4, { ranged: 6 }), 'Follow the light. It leads somewhere.', 'Anchors a lane for the outer clans with a floodlit machine.'],
  ['"Magpie" Renko Tal, Contract Broker', 'renko-tal', 'L', 'A', 'breacher', 3, sk('Double Contract', 'onLaunch', [sup(2), dS(250)]), pt('Broker\'s Fleet', 'cutworm', { melee: 8 }), 'Both sides paid. Both sides get a delivery.', 'Sells her siege Rigs to both fronts and delivers them in the same hour.'],
  ['"Rook" Pim Ottoway, Checkmate', 'pim-ottoway', 'L', 'A', 'hunter', 3, sk('Checkmate', 'onKill', [gS(50), bS('ranged', 1.4, 6)]), null, 'You were playing checkers.', 'A tactician at the height of her game, who plays the war like a board.'],
  ['"Magpie" Renko Tal, Last Offer', 'renko-tal', 'L', 'G', 'breacher', 3, sk('The Last Offer', 'bastionLost', [sup(3), bA('melee', 1.3, 10), bA('speed', 1.2, 10)], { once: true }), pt('Deepest Contract', 'deepbore', { melee: 10, hp: 8 }), 'The price just went up. Then it went away.', 'The day one side stopped paying, and she stopped selling.'],
];

// ---------- TACTICS ----------
const TACTICS = [
  ['Field Repair', 'L', 'lane', [hL(250)], 'Parts are cheaper than pilots.'],
  ['Supply Cache', 'L', 'none', [sup(4)], 'Somebody left the crates open.'],
  ['Flare Barrage', 'L', 'point', [dR(220, 8)], 'A little light, a lot of noise.'],
  ['Orbital Lance', 'V', 'point', [dR(350, 10)], 'The Girdle only fires it when it is sure.'],
  ['Shock Net', 'V', 'lane', [stL(2), bEL('speed', 0.7, 5)], 'A net of coil-wire the width of a lane.'],
  ['Rapid Refit', 'V', 'none', [rep(15), gA(25)], 'Hands in the bay, hands on the line.'],
  ['Hold the Line', 'E', 'none', [shA(350, 8)], 'Order of the day: nobody goes backwards.'],
  ['Breaker Salvo', 'E', 'lane', [dS(800), pL(10)], 'One word from the Commander, and the wall is somebody else\'s problem.'],
];

// ---------- STARTERS (rig name + operator name) ----------
const STARTER_PICKS = {
  concord: [['Kestrel', 'Ilya Varen, Test Operator'], ['Mistral', 'Thora Ekdal'], ['Harrier', 'Maren Solvik'], ['Gannet', 'Caius Merrow'], ['Zephyr', 'Livia Corvane']],
  dominion: [['Rampart', 'Wenzel Hroch'], ['Redoubt', 'Mirek Stahl'], ['Barbican', 'Bohdan Krall'], ['Basalt', 'Katarina Voss'], ['Flint', '"Magpie" Renko Tal']],
  league: [['Auger', '"Magpie" Renko Tal'], ['Mattock', 'Katarina Voss'], ['Jackal', '"Cinder" Vey Marrick'], ['Gimlet', '"Sprat" Joss Harrow'], ['Weasel', '"Tinker" Hask Brennan']],
};
const STARTER_TACTICS = { concord: ['Flare Barrage', 'Supply Cache'], dominion: ['Field Repair', 'Supply Cache'], league: ['Flare Barrage', 'Field Repair'] };
const STARTER_NAMES = { concord: 'Clear Skies', dominion: 'Stone Wall', league: 'Rust and Ruin' };

// ---------- DOC DATA: chassis and characters ----------
const CHASSIS_DOC = {
  kestrel: ['Slim 11 m raider; broad shoulder binders with swept wing vanes; white with cobalt trim and pale gold edges; cyan visor slit; energy rifle and a wrist blade of light.'],
  'kestrel-zero': ['Prototype Kestrel, matte unpainted white with a single cobalt stripe; oversized thruster vanes folded high; bare cables at the waist; cyan lights; a long rail rifle.'],
  mistral: ['Tall slim marksman; narrow torso, long forearms, swept sensor crest; white and cobalt, gold stripe on the crest; cyan lens; long energy rifle held two-handed.'],
  gannet: ['Compact brawler; thick shoulder binders shaped like folded wings; white, cobalt shoulders, gold knuckles; cyan glow at the elbow vents; paired blades of light.'],
  harrier: ['Lean raider, forward-leaning stance; long calf thrusters; cobalt body with white vanes; small sensor crest; wrist-mounted wire launchers and a short rifle.'],
  tern: ['Marksman with a wide, flat sensor hat; thin limbs; white with cobalt bands and cyan lights; folding drone rack on the back; slim long-barrel rifle.'],
  zephyr: ['Round-shouldered support marksman; wide cobalt shield-vane ring around the back like a halo; white body, gold trim; cyan emitters on the palms; compact rifle.'],
  albatross: ['Heavy brawler, 15 m; enormous winged binders spread behind the shoulders; white with cobalt panels, pale gold trim; cyan lights along the wing edges; shield gauntlets.'],
  rampart: ['Slab-armoured brawler; round shoulder domes, heavy skirt plates; dark green with bone-white chevrons; brass trim, amber single-lens sensor; tower shield on the left arm.'],
  basalt: ['Short, wide brawler built from dark stone-coloured slabs; round domed head with one amber lens; dark green and bone-white; brass fists, no ranged weapon.'],
  barbican: ['Marksman with a gate-like front plate; one shoulder carries a short howitzer; dark green, bone-white stripes, brass vents; amber lens, heavy skirt.'],
  flint: ['Light raider, narrow skirt and small shoulder domes; dark green with bone-white edges; amber lens; autocannon in one hand, pouch of mines at the hip.'],
  redoubt: ['Tower-shield marksman; a tall shield on the left arm taller than the head; dark green, brass trim, bone-white numerals; amber lens; rifle on the right.'],
  scarp: ['Sloped, angular raider; wedge-shaped armour plates like a hillside; dark green with bone-white diagonal stripes; amber lens; short autocannon and knife.'],
  granite: ['Heavy brawler; broad shoulder domes, thick leg armour, layered skirt; dark green with bone-white lower legs; brass seams, amber lens; two large armoured fists.'],
  'tarn-wall': ['Fifteen metre fortress brawler; stacked shield plates over the shoulders and chest, brass banding; dark green, bone-white crest; one amber lens; tower shield taller than the machine.'],
  auger: ['Asymmetric brawler; one oversized drill arm, the other arm normal; crimson with gunmetal frame, hazard orange stripes; exposed cable bundles; magenta lights.'],
  jackal: ['Lean raider on digitigrade legs; crimson body, gunmetal frame, hazard orange tail fins; magenta eye strip; twin short blades and a grapple on the shoulder.'],
  gimlet: ['Marksman with an overlong needle lance on one arm; narrow body, exposed gunmetal frame; crimson and hazard orange; magenta scope; cable bundle to the back pack.'],
  mattock: ['Brawler with one oversized hammer-arm; squat body, welded salvage plating; crimson, gunmetal, orange hazard paint; magenta lights; no head crest.'],
  weasel: ['Small, quick raider with long forearms; patchwork crimson and gunmetal plating; hazard orange stripes on the legs; magenta lens; a grapple launcher at the hip.'],
  cutworm: ['Marksman with a large missile rack across one shoulder; the other shoulder bare; crimson body, gunmetal frame, orange hazard bands; magenta lights; cable bundles.'],
  rivet: ['Stocky brawler covered in welded plates and visible rivets; crimson and gunmetal; hazard orange welding scars; one large claw arm; magenta lens.'],
  deepbore: ['Fifteen metre siege brawler; huge drill arm almost as long as the machine, slim opposite arm; crimson, gunmetal frame, orange hazard bands; magenta lights; cable bundles.'],
};
const CHAR_DOC = {
  'ilya-varen': ['Ilya Varen', 'concord', 'early 20s', 'Wiry, short dark hair, cobalt flight suit with a test-pilot badge.', 'Quick, dry, a little self-mocking.'],
  'maren-solvik': ['Maren Solvik', 'concord', 'late 20s', 'Tall, pale hair tied back, rail-gate crew jacket.', 'Clipped and calm, never raises her voice.'],
  'livia-corvane': ['Livia Corvane', 'concord', 'mid 40s', 'Broad shoulders, silver-streaked braid, warden\'s white cloak.', 'Warm, low, immovable.'],
  'thora-ekdal': ['Thora Ekdal', 'concord', 'early 30s', 'Freckled, cropped red hair, scuffed scout jacket.', 'Fast, bright, impatient.'],
  'caius-merrow': ['Caius Merrow', 'concord', 'late 30s', 'Stocky, shaved head, dockyard overalls.', 'Gruff, practical, fond of puns.'],
  'orrin-halvard': ['Orrin Halvard', 'concord', 'early 50s', 'Lean, grey stubble, old reservist flight coat.', 'Slow, grave, unexpectedly funny.'],
  'selene-arkos': ['Selene Arkos', 'concord', 'late 20s', 'Dark curls under a rescue-crew cap, orange armband.', 'Gentle, stubborn, steady.'],
  'odalys-brandt': ['Colonel Odalys Brandt', 'dominion', 'mid 50s', 'Tall, iron-grey hair cut short, dark green greatcoat with brass buttons.', 'Calm, flat and absolute.'],
  'bohdan-krall': ['Bohdan Krall', 'dominion', 'late 20s', 'Heavy build, close beard, conscript\'s dark green jacket.', 'Weary, blunt, loyal.'],
  'katarina-voss': ['Katarina Voss', 'dominion', 'early 30s', 'Short dark hair, welder\'s goggles on her forehead, scorched sleeves.', 'Brisk, sarcastic.'],
  'wenzel-hroch': ['Wenzel Hroch', 'dominion', 'mid 40s', 'Thick moustache, weathered face, sergeant\'s stripes.', 'Gravelly, unhurried.'],
  'mirek-stahl': ['Mirek Stahl', 'dominion', 'early 50s', 'Thin, hollow-eyed, medals pinned under a worn coat.', 'Quiet, almost a whisper.'],
  'gerda-lindt': ['Gerda Lindt', 'dominion', 'mid 30s', 'Compact, blonde braid, sapper\'s harness and a timer at the wrist.', 'Precise, cheerful about danger.'],
  'dagmar-ostrow': ['Dagmar Ostrow', 'dominion', 'late 40s', 'Broad, rolled sleeves, foundry apron over her uniform.', 'Brusque, motherly.'],
  'renko-tal': ['"Magpie" Renko Tal', 'league', 'early 40s', 'Slim, sharp grin, crimson jacket with a hundred pockets and glittering pins.', 'Smooth, amused, always selling.'],
  'joss-harrow': ['"Sprat" Joss Harrow', 'league', 'late teens', 'Skinny, grease-stained, oversized salvager\'s coat.', 'Cocky, fast-talking.'],
  'vey-marrick': ['"Cinder" Vey Marrick', 'league', 'late 30s', 'Burn scars along one jaw, cropped hair, fire-crew coveralls.', 'Slow, rasping, dry.'],
  'hask-brennan': ['"Tinker" Hask Brennan', 'league', 'late 50s', 'Grey beard, goggles, tool belt over a patched crimson coat.', 'Mumbling, cheerful.'],
  'dura-quill': ['"Fuse" Dura Quill', 'league', 'early 20s', 'Short and wiry, singed hair, bandolier of charges.', 'Excited, loud.'],
  'pim-ottoway': ['"Rook" Pim Ottoway', 'league', 'mid 30s', 'Neat, spectacles, gunmetal coat, a board-game piece on a chain.', 'Measured, polite, merciless.'],
  'nan-sable': ['"Lantern" Nan Sable', 'league', 'early 30s', 'Tall, shaved sides, signal lamp on the shoulder, hazard orange scarf.', 'Rich, warm, theatrical.'],
};

// ---------- BUILD ----------
const rigs = RIGS.map((row, i) => {
  const [name, chassis, f, rr, cls, cost, apt, tilt, a, s, link, flavor] = row;
  const rarity = RAR[rr];
  const stats = solveRig(cls, cost, rarity, tilt);
  const atk = Math.max(stats.melee, stats.ranged);
  const res = (e) => {
    const { v, ...rest } = e;
    if (e.type === 'damage') return { ...rest, amount: v < 12 ? r5(v * atk) : v };
    return rest;
  };
  const fx = a.fx.map(res);
  const sfx = s.fx.map(res);
  const power = Math.round((6 * atk * BUDGET.rarityMult[rarity] * (sfx.length ? 0.85 : 1)) / 10) * 10;
  const card = {
    id: 'R1-' + String(i + 1).padStart(3, '0'), set: 1, name, chassis, faction: FAC[f], rarity, class: cls, cost, ...stats,
    aptitude: { orbit: apt[0], ground: apt[1], storm: apt[2] },
    ability: { name: a.name, text: sentences(fx, a.target), cost: a.cost, cooldown: a.cooldown, target: a.target, effects: fx },
    strike: { name: s.name, power, effects: sfx },
  };
  if (link) card.link = link;
  card.flavor = flavor;
  return card;
});

const operators = OPS.map((row, i) => {
  const [name, character, f, rr, doctrine, cost, s, link, flavor] = row;
  const rarity = RAR[rr];
  const stats = solveOp(doctrine, cost, rarity);
  const fx = s.fx.map(({ v, ...rest }) => (rest.type === 'damage' ? { ...rest, amount: v } : rest));
  const skill = { name: s.name, text: TRIG[s.trigger](s.value) + sentences(fx, 'self'), trigger: s.trigger };
  if (s.value !== undefined) skill.value = s.value;
  if (s.once) skill.once = true;
  skill.effects = fx;
  const card = { id: 'O1-' + String(i + 1).padStart(3, '0'), set: 1, name, character, faction: FAC[f], rarity, doctrine, cost, ...stats, skill };
  if (link) card.link = link;
  card.flavor = flavor;
  return card;
});

const tactics = TACTICS.map(([name, rr, target, fxs, flavor], i) => {
  const fx = fxs.map(({ v, ...rest }) => (rest.type === 'damage' ? { ...rest, amount: v } : rest));
  return { id: 'T1-' + String(i + 1).padStart(3, '0'), set: 1, name, rarity: RAR[rr], target, text: sentences(fx, target === 'point' ? 'point' : 'self'), effects: fx, flavor };
});

const rigByName = Object.fromEntries(rigs.map((c) => [c.name, c.id]));
const opByName = Object.fromEntries(operators.map((c) => [c.name, c.id]));
const tacByName = Object.fromEntries(tactics.map((c) => [c.name, c.id]));
const starters = {};
for (const f of Object.keys(STARTER_PICKS)) {
  starters[f] = {
    sorties: STARTER_PICKS[f].map(([r, o]) => {
      if (!rigByName[r] || !opByName[o]) throw new Error(`starter lookup ${r} / ${o}`);
      return { rig: rigByName[r], operator: opByName[o] };
    }),
    tactics: STARTER_TACTICS[f].map((t) => tacByName[t]),
  };
}

const out = (rel, data) => {
  const p = resolve(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
};
out('src/data/cards/rigs.json', rigs);
out('src/data/cards/operators.json', operators);
out('src/data/cards/tactics.json', tactics);
out('src/data/cards/starters.json', starters);
out('src/data/budget.json', BUDGET);

// ---------- docs/cards.md ----------
const sum = (c) => {
  const e = (c.ability ? c.ability.effects : c.skill ? c.skill.effects : c.effects);
  return (c.ability ? c.ability.text : c.skill ? c.skill.text : c.text);
};
const md = [];
md.push('# Card set 1, "First Sortie": overview', '', 'Generated by `tools/cards/build-cards.mjs` from its tables, then checked by `tools/cards/check-cards.mjs`. Contract: `docs/spec/20-card-data.md`. Every name is original. Machines are called "piloted war machines" in any image prompt.', '');
md.push(`Totals: ${rigs.length} Rigs, ${operators.length} Operators, ${tactics.length} Tactics, ${new Set(rigs.map((r) => r.chassis)).size} chassis, ${new Set(operators.map((o) => o.character)).size} characters.`, '');
md.push('## Chassis (for the art team)', '', '| Chassis | Faction | Class | Cards | Look |', '|---|---|---|---|---|');
const chOrder = [...new Set(rigs.map((r) => r.chassis))];
for (const ch of chOrder) {
  const cs = rigs.filter((r) => r.chassis === ch);
  md.push(`| ${ch} | ${cs[0].faction} | ${cs[0].class} | ${cs.map((c) => `${c.name} (${c.rarity})`).join(', ')} | ${CHASSIS_DOC[ch][0]} |`);
}
md.push('', '## Characters', '', '| Character | Faction | Age band | Appearance | Voice | Story beats by rarity |', '|---|---|---|---|---|---|');
const chars = [...new Set(operators.map((o) => o.character))];
OPS.forEach(() => {});
for (const ch of chars) {
  const [nm, fac, age, look, voice] = CHAR_DOC[ch];
  const beats = OPS.filter((r) => r[1] === ch).map((r) => `${RAR[r[3]]}: ${r[9]}`).join(' / ');
  md.push(`| ${nm} | ${fac} | ${age} | ${look} | ${voice} | ${beats} |`);
}
md.push('', '## Rigs', '', '| Id | Name | Rarity | Cost | Class | Ability and Strike |', '|---|---|---|---|---|---|');
for (const c of rigs) md.push(`| ${c.id} | ${c.name} | ${c.rarity} | ${c.cost} | ${c.class} | ${c.ability.name}: ${c.ability.text} Strike "${c.strike.name}" (${c.strike.power}${c.strike.effects.length ? ' plus ' + c.strike.effects.map((e) => e.type).join(', ') : ''}). |`);
md.push('', '## Operators', '', '| Id | Name | Rarity | Cost | Doctrine | Skill |', '|---|---|---|---|---|---|');
for (const c of operators) md.push(`| ${c.id} | ${c.name.replace(/"/g, "'")} | ${c.rarity} | ${c.cost} | ${c.doctrine} | ${c.skill.name}: ${c.skill.text} |`);
md.push('', '## Tactics', '', '| Id | Name | Rarity | Target | Effect |', '|---|---|---|---|---|');
for (const c of tactics) md.push(`| ${c.id} | ${c.name} | ${c.rarity} | ${c.target} | ${c.text} |`);
md.push('', '## Starter decks', '');
for (const f of Object.keys(starters)) {
  md.push(`- **${STARTER_NAMES[f]}** (${f}): ` + starters[f].sorties.map((s) => `${rigs.find((r) => r.id === s.rig).name} + ${opByName && operators.find((o) => o.id === s.operator).name.replace(/"/g, "'")}`).join('; ') + '; Tactics: ' + starters[f].tactics.map((t) => tactics.find((x) => x.id === t).name).join(', ') + '.');
}
md.push('', 'Note: only four line Operators exist for the Dominion and the League (and five for the Concord), so the Dominion and League starter decks each borrow one line Operator from another power (Renko Tal, Katarina Voss). Strikes have no text field in the contract, so extra Strike effects are listed above by type.', '');
writeFileSync(resolve(ROOT, 'docs/cards.md'), md.join('\n'));
console.log(`wrote ${rigs.length} rigs, ${operators.length} operators, ${tactics.length} tactics`);
