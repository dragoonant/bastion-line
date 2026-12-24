// Authoring source for the launch card set "First Sortie" (set 1), rules v0.2 (the depth pass).
// Run: node tools/cards/build-cards.mjs -> writes src/data/cards/*.json, src/data/links.json, src/data/budget.json, docs/cards.md
// Stats are solved from the budget; rules text is generated from the effects (tiers and durations in words, exact numbers),
// so a card face never disagrees with its data. Flavour lines, art notes and story beats live in set1-docs.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate } from './links-eval.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DOCS = JSON.parse(readFileSync(resolve(ROOT, 'tools/cards/set1-docs.json'), 'utf8'));
const BUDGET = {
  tolerance: 0.08,
  scoreWeights: { hp: 0.1, melee: 1, ranged: 1, speed: 0.5 },
  rig: { base: 100, perCost: 30 },
  operator: { base: 70, perCost: 35 },
  rarityMult: {
    rig: { line: 1, veteran: 0.96, elite: 0.86, ace: 1, legend: 1.06 },
    operator: { line: 1, veteran: 0.96, elite: 0.86, ace: 1, legend: 1.06 },
  },
  design: {
    rig: { line: 1, veteran: 0.96, elite: 0.86, ace: 1, legend: 1.06 },
    operator: { line: 1, veteran: 0.96, elite: 0.86, ace: 1, legend: 1.06 },
  },
};
const RAR = { L: 'line', V: 'veteran', E: 'elite', A: 'ace', G: 'legend' };
const FAC = { C: 'concord', D: 'dominion', L: 'league' };

// ---------------- effect helpers ----------------
const boon = (stat, tier, seconds, area = 'self') => ({ type: 'buff', area, stat, tier, kind: 'boon', seconds });
const hex = (stat, tier, seconds, area = 'target') => ({ type: 'buff', area, stat, tier, kind: 'hex', seconds });
const fix = (stat, tier, area = 'self') => ({ type: 'buff', area, stat, tier, kind: 'fixed' });
const damage = (amount, area = 'target', o = {}) => ({ type: 'damage', area, ...o, amount });
const heal = (amount, area = 'self', o = {}) => ({ type: 'heal', area, ...o, amount });
const barrier = (amount, seconds, area = 'self', o = {}) => ({ type: 'barrier', area, ...o, amount, seconds });
const stun = (seconds, area = 'target', o = {}) => ({ type: 'stun', area, ...o, seconds });
const push = (distance, area = 'target', o = {}) => ({ type: 'push', area, ...o, distance });
const supply = (amount) => ({ type: 'supply', amount });
const gauge = (amount) => ({ type: 'strikeGauge', amount });
const repair = (seconds) => ({ type: 'repairTime', seconds });
const hit = (mult, o = {}) => ({ type: 'strikeHit', area: 'target', ...o, mult });
const blast = (radius, mult) => ({ type: 'blast', radius, mult });
const cone = (length, mult) => ({ type: 'cone', length, mult });
const lineFx = (length, mult) => ({ type: 'line', length, mult });
const shell = (radius, mult, delay) => ({ type: 'shell', radius, mult, delay });
const barrage = (radius, amount) => ({ type: 'barrage', radius, amount });
const leap = (radius, mult) => ({ type: 'leap', radius, mult });
const taunt = (radius, seconds) => ({ type: 'taunt', radius, seconds });
const mark = (seconds, tier) => ({ type: 'mark', area: 'target', seconds, tier });
const stealth = (seconds) => ({ type: 'stealth', seconds });
const duel = (seconds) => ({ type: 'duel', area: 'target', seconds });
const summon = (unit, count, hull, attack, range, seconds) => ({ type: 'summon', unit, count, hull, attack, range, seconds });
const wbreak = (seconds) => ({ type: 'weaponBreak', area: 'target', seconds });
const strip = (area = 'target') => ({ type: 'strip', area });
const cleanse = (area = 'allAllies', o = {}) => ({ type: 'cleanse', area, ...o });
const undying = (seconds) => ({ type: 'undying', seconds });
const berserk = () => ({ type: 'berserk' });
const poise = (seconds) => ({ type: 'poise', seconds });
const slow = (radius, seconds, tier) => ({ type: 'slowField', radius, seconds, tier });
const ram = (distance, stunS) => ({ type: 'ram', area: 'target', distance, stun: stunS });
const revenge = (mult) => ({ type: 'revenge', area: 'target', mult });
const rextend = (seconds) => ({ type: 'repairExtend', seconds });
const mswap = (kind, range) => ({ type: 'modeSwap', weapon: { kind, range } });
const salvo = (length, mult) => ({ type: 'salvo', length, mult });
const escalate = (...levels) => ({ type: 'escalate', levels });
const discount = (what, amount, uses) => ({ type: 'discount', what, amount, uses });
const sshield = (mult, seconds) => ({ type: 'structureShield', mult, seconds });
const aboost = (tier) => ({ type: 'abilityBoost', tier });
const transform = (tier) => ({ type: 'transform', tier });
const aptp = () => ({ type: 'aptitudePower' });
const kgrow = (tier) => ({ type: 'killGrowth', tier });
const allyR = (radius) => ({ team: 'ally', radius });

// ---------------- text generation ----------------
const SJ = { self: 'this Sortie', target: 'the target', laneAllies: 'friendly Sorties in the lane', laneEnemies: 'enemy Sorties in the lane', allAllies: 'all friendly Sorties', allEnemies: 'all enemy Sorties', enemyStructure: 'the enemy structure in front', ownBastion: "this lane's Bastion" };
const STATW = { melee: 'melee', ranged: 'ranged', speed: 'speed', rate: 'attack rate', strikePower: 'Strike power', structureDamage: 'structure damage', damageTaken: 'damage taken' };
const subj = (e, ctx) => (e.area === 'radius' ? `${e.team === 'ally' ? 'friendly' : 'enemy'} Sorties within ${e.radius}${ctx === 'point' ? ' of the point' : ctx === 'lock' ? ' of the target' : ''}` : SJ[e.area ?? 'self']);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const hits = (m) => `${m} ${m === 1 ? 'attack' : 'attacks'} of damage`;
function clause(e, ctx) {
  const s = subj(e, ctx);
  const dur = e.seconds !== undefined ? ` for ${e.seconds} s` : ' until downed';
  switch (e.type) {
    case 'damage': return `Deal ${e.amount} damage to ${s}`;
    case 'heal': return `Restore ${e.amount} hull to ${s}`;
    case 'buff': {
      const st = STATW[e.stat];
      if (e.kind === 'hex') return e.stat === 'damageTaken' ? `Raise damage taken by ${s} by a ${e.tier} amount${dur}` : `Lower ${st} of ${s} by a ${e.tier} amount${dur}`;
      if (e.stat === 'damageTaken') return `Cut damage taken by ${s} by a ${e.tier} amount${dur}`;
      return `Raise ${st} of ${s} by a ${e.tier} amount${dur}`;
    }
    case 'stun': return `Stun ${s} for ${e.seconds} s`;
    case 'supply': return `Gain ${e.amount} Supply`;
    case 'push': return `Push ${s} back ${e.distance}`;
    case 'repairTime': return `Shorten the repair of downed friendly Sorties by ${e.seconds} s`;
    case 'strikeHit': return e.onlyIfHexed ? `Finisher: if the target carries a hex, hit it for ${hits(e.mult)}${e.alwaysCrit ? ', always a critical hit' : ''}` : `Hit the target again for ${hits(e.mult)}`;
    case 'blast': return `Blast around the target (radius ${e.radius}) for ${hits(e.mult)}`;
    case 'cone': return `Sweep a cone of length ${e.length} for ${hits(e.mult)}`;
    case 'line': return `Fire a piercing line of length ${e.length} for ${hits(e.mult)}`;
    case 'shell': return `Shell the chosen point: after ${e.delay} s, radius ${e.radius} takes ${hits(e.mult)}`;
    case 'barrage': return `Barrage the chosen point from off the map: radius ${e.radius} takes ${e.amount} damage`;
    case 'leap': return `Leap to the chosen point in any lane and land for ${hits(e.mult)} in radius ${e.radius}`;
    case 'taunt': return `Taunt: enemies within ${e.radius} lock this Sortie for ${e.seconds} s`;
    case 'mark': return `Mark the target for ${e.seconds} s: friendly Sorties in the lane focus it and it takes a ${e.tier} amount more damage`;
    case 'stealth': return `Stealth for ${e.seconds} s (ends when this Sortie takes damage)`;
    case 'duel': return `Duel the target for ${e.seconds} s: only the two of them can hurt each other`;
    case 'summon': return `Summon ${plural(e.count, e.unit)} (hull ${e.hull}, attack ${e.attack}, range ${e.range}) for ${e.seconds} s`;
    case 'weaponBreak': return `Break the main weapon of ${s} for ${e.seconds} s`;
    case 'strip': return `Remove every boon from ${s}`;
    case 'cleanse': return `Remove every hex from ${s}`;
    case 'undying': return `Hull cannot fall below 1 for ${e.seconds} s`;
    case 'berserk': return 'Berserk until downed: attack up a large amount, no dodge or guard, next repair 10 s longer';
    case 'barrier': return `Give ${s} a barrier of ${e.amount} for ${e.seconds} s (absorbs damage and blocks new hexes)`;
    case 'slowField': return `Lay a slow field (radius ${e.radius}, ${e.seconds} s): enemies inside are slowed by a ${e.tier} amount`;
    case 'poise': return `Ignore flinch and push for ${e.seconds} s`;
    case 'ram': return `Ram the target back ${e.distance} and stun it for ${e.stun} s`;
    case 'revenge': return `Hit the target for up to ${hits(e.mult)}, rising as hull falls`;
    case 'repairExtend': return `An enemy downed by this hit repairs ${e.seconds} s longer`;
    case 'modeSwap': return `Switch the main weapon to ${e.weapon.kind} range ${e.weapon.range} until downed (cannot be undone)`;
    case 'salvo': return `Fire a salvo: a cone of length ${e.length} for ${hits(e.mult)}, then the main weapon is spent until downed`;
    case 'escalate': return e.levels.map((lv, i) => `Use ${i + 1}${i === e.levels.length - 1 ? ' and later' : ''}: ${sentences(lv, ctx, true)}`).join(' ');
    case 'strikeGauge': return `Gain ${e.amount} Strike ${e.amount === 1 ? 'segment' : 'segments'}`;
    case 'discount':
      if (e.what === 'ability') return e.uses === 1 ? `Your next ability use costs ${e.amount} less` : `Your next ${e.uses} ability uses cost ${e.amount} less`;
      return e.uses === 1 ? `Your next launch costs ${e.amount} less` : `Your next ${e.uses} launches cost ${e.amount} less`;
    case 'structureShield': return `Friendly structures take ${e.mult} times damage for ${e.seconds} s`;
    case 'abilityBoost': return `This Rig's ability is boosted by a ${e.tier} amount`;
    case 'transform': return `Transform until downed: all stats up a ${e.tier} amount`;
    case 'aptitudePower': return "Power scales with this Rig's aptitude for the environment";
    case 'killGrowth': return `Power grows by a ${e.tier} amount for each enemy this Sortie has downed (up to 5)`;
    default: throw new Error('no text for ' + e.type);
  }
}
const sentences = (fx, ctx, inline = false) => fx.map((e) => clause(e, ctx) + (inline ? ';' : '.')).join(' ').replace(/;$/, '.');
const CONTINUOUS = ['sharedTarget', 'oneSidedLock', 'lockedByMany', 'hullAbove', 'guarding'];
const TRIG = {
  onLaunch: () => 'On launch: ',
  every: (s) => `Every ${s.seconds} s deployed (up to ${s.maxStacks} times): `,
  onKill: () => 'When this Sortie downs an enemy: ',
  allyDowned: () => 'When a friendly Sortie in the lane is downed: ',
  onLockSortie: () => 'When this Sortie locks an enemy Sortie: ',
  onLockStructure: () => 'When this Sortie locks a structure: ',
  sharedTarget: () => 'While a friendly Sortie locks the same target: ',
  oneSidedLock: () => 'While its target does not lock it back: ',
  lockedByMany: (s) => `While ${s.min} or more enemies lock this Sortie: `,
  hullBelow: (s) => `Once, when hull falls below ${s.value}%: `,
  hullAbove: (s) => `While hull is above ${s.value}%: `,
  onAbility: () => "When this Rig's ability is used: ",
  onStrike: () => 'When this Sortie uses a Strike: ',
  onRelocate: () => 'When this Warden relocates (applies to the structure it leaves): ',
  surge: () => 'When Surge begins: ',
  bastionLost: () => 'When a friendly Bastion falls: ',
  guarding: () => 'While at its post: ',
};
const SHAPEW = { single: 'single target', line: 'piercing line', areaTarget: 'area on the target', areaSelf: 'area around itself', cone: 'cone' };

// ---------------- stat solving ----------------
const clampv = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const RIG_SHARE = {
  brawler: { hp: 0.4, p: 0.36, s: 0.14, sp: 0.1 },
  marksman: { hp: 0.27, p: 0.5, s: 0.1, sp: 0.13 },
  raider: { hp: 0.34, p: 0.27, s: 0.19, sp: 0.2 },
};
function solveRig(cls, cost, rarity, tilt, main, sub) {
  const T = (BUDGET.rig.base + BUDGET.rig.perCost * cost) * BUDGET.rarityMult.rig[rarity];
  const prim = main.kind === 'melee' ? 'melee' : 'ranged', sec = prim === 'melee' ? 'ranged' : 'melee';
  const hasSec = !!sub && sub.kind === sec;
  const sh = { ...RIG_SHARE[cls] };
  sh.hp -= tilt; sh.p += tilt;
  if (!hasSec) { sh.hp += sh.s * 0.7; sh.p += sh.s * 0.3; sh.s = 0; }
  const v = { hp: clampv(sh.hp * T * 10, 500, 2600), melee: 0, ranged: 0, speed: clampv(sh.sp * T * 2, 30, 120) };
  v[prim] = clampv(sh.p * T, 20, 200);
  v[sec] = clampv(sh.s * T, 20, 200);
  const score = () => v.hp * 0.1 + v.melee + v.ranged + v.speed * 0.5;
  let res = T - score();
  if (res > 0) {
    const toHp = Math.min(res, (2600 - v.hp) / 10); v.hp += toHp * 10; res -= toHp;
    for (const k of [prim, sec]) { const add = Math.min(res, 200 - v[k]); v[k] += add; res -= add; }
  } else v[prim] = Math.max(20, v[prim] + res);
  v.hp = Math.round(v.hp / 10) * 10; v.melee = Math.round(v.melee); v.ranged = Math.round(v.ranged); v.speed = Math.round(v.speed);
  const d = Math.round(T - score());
  v[prim] = clampv(v[prim] + d, 20, 200);
  return v;
}
const OP_SHARE = {
  hunter: { hp: 0.27, melee: 0.2, ranged: 0.35, speed: 0.18 },
  breacher: { hp: 0.3, melee: 0.42, ranged: 0.12, speed: 0.16 },
  warden: { hp: 0.45, melee: 0.13, ranged: 0.27, speed: 0.15 },
};
function solveOp(doc, cost, rarity) {
  const T = (BUDGET.operator.base + BUDGET.operator.perCost * cost) * BUDGET.rarityMult.operator[rarity];
  const s = OP_SHARE[doc];
  const v = { hp: Math.round(s.hp * T) * 10, melee: Math.round(s.melee * T), ranged: Math.round(s.ranged * T), speed: Math.round(s.speed * T * 2) };
  const d = Math.round(T - (v.hp * 0.1 + v.melee + v.ranged + v.speed * 0.5));
  if (doc === 'breacher') v.melee += d; else v.ranged += d;
  return v;
}
const APTR = ['C', 'B', 'A', 'S'];
function aptitude(f, a) {
  const [o, g, s] = [a[0], a[1], a[2]];
  let deep = a[3];
  if (!deep) {
    const i = (c) => APTR.indexOf(c);
    deep = f === 'C' ? APTR[Math.max(0, i(o) - 2)] : f === 'D' ? APTR[Math.max(0, i(g) - 1)] : APTR[Math.min(2, i(s))];
  }
  return { orbit: o, ground: g, storm: s, deep };
}
const parseW = (str) => {
  const m = /^([mr])(\d)(?:([mrs])(\d))?$/.exec(str);
  const k = { m: 'melee', r: 'ranged', s: 'shield' };
  const w = { main: { kind: k[m[1]], range: +m[2] } };
  if (m[3]) w.sub = { kind: k[m[3]], range: +m[4] };
  return w;
};

// ---------------- RIG TABLE ----------------
// A(name, mode m|l, targeting, cost, range, effects, [cooldown])   S(name, cost, shape, effects, {radius, sig, cut})
const A = (name, mode, targeting, cost, range, fx, cd = 30) => ({ name, mode: mode === 'l' ? 'onLaunch' : 'manual', targeting, cost: mode === 'l' ? 0 : cost, range, fx, cd: mode === 'l' ? 0 : cd });
const S = (name, cost, shape, fx = [], o = {}) => ({ name, cost, shape, fx, ...o });
const SIGC = { 'kestrel-zero': 'ilya-varen', mistral: 'thora-ekdal', gannet: 'caius-merrow', harrier: 'maren-solvik', tern: 'orrin-halvard', zephyr: 'selene-arkos', albatross: 'livia-corvane', 'tarn-wall': 'odalys-brandt', barbican: 'bohdan-krall', flint: 'katarina-voss', rampart: 'wenzel-hroch', redoubt: 'mirek-stahl', scarp: 'gerda-lindt', granite: 'dagmar-ostrow', deepbore: 'renko-tal', auger: 'vey-marrick', weasel: 'joss-harrow', rivet: 'hask-brennan', cutworm: 'dura-quill', gimlet: 'pim-ottoway', jackal: 'nan-sable' };
const CHAR_SIG = Object.fromEntries(Object.entries(SIGC).map(([c, w]) => [w, c]));

// [name, chassis, f, rar, class, cost, aptitude, weapons, ability|null, strike, links, tilt]
const RIGS = [
  // ---- Concord ----
  ['Kestrel', 'kestrel', 'C', 'L', 'raider', 3, 'ABB', 'r2m1', A('Vane Burst', 'm', 'self', 2, 0, [boon('speed', 'large', 20)]), S('Falling Feather', 2, 'single'), ['vane-flight', 'prototype'], -0.085],
  ['Mistral', 'mistral', 'C', 'L', 'marksman', 2, 'ABC', 'r4', null, S('Cold Front', 2, 'single', [hex('speed', 'medium', 20)]), ['skerry-wing', 'marksmen'], -0.085],
  ['Gannet', 'gannet', 'C', 'L', 'brawler', 3, 'ACB', 'm1r2', A('Plunge', 'm', 'lock', 3, 1, [blast(6, 2)]), S("Diver's Edge", 3, 'areaTarget', [], { radius: 5 }), ['vane-flight', 'heavy-frames'], -0.065],
  ['Harrier', 'harrier', 'C', 'L', 'raider', 2, 'BAC', 'r2m1', null, S('Talon Rake', 2, 'single'), ['rail-gate', 'scouts'], 0],
  ['Tern', 'tern', 'C', 'L', 'marksman', 3, 'BCA', 'r3', A('Drone Rack', 'm', 'self', 3, 0, [summon('drone', 2, 300, 25, 2, 40)]), S('Longreach', 2, 'single'), ['skerry-wing', 'marksmen'], -0.115],
  ['Zephyr', 'zephyr', 'C', 'L', 'marksman', 2, 'ACB', 'r3s1', A('Veil Wind', 'm', 'self', 3, 0, [heal(300, 'radius', allyR(12))]), S('Soft Gale', 2, 'single', [push(6)]), ['foundry-guard', 'marksmen'], -0.125],
  ['Kestrel Lancer', 'kestrel', 'C', 'V', 'raider', 4, 'ABB', 'm2r2', A("Lancer's Challenge", 'm', 'lock', 3, 2, [duel(20)]), S('Lance of Light', 3, 'line'), ['vane-flight', 'veterans'], 0.02],
  ['Mistral Gale', 'mistral', 'C', 'V', 'marksman', 3, 'BCA', 'r4m1', A('Squall Line', 'm', 'lock', 4, 4, [slow(8, 30, 'medium')]), S('Gale Volley', 3, 'cone'), ['skerry-wing', 'marksmen'], 0],
  ['Harrier Talon', 'harrier', 'C', 'V', 'raider', 3, 'BAB', 'r2m1', A('Low Pass', 'l', 'self', 0, 0, [stealth(20)]), S('Hooked Pass', 2, 'single'), ['rail-gate', 'scouts'], 0],
  ['Tern Longshot', 'tern', 'C', 'V', 'marksman', 4, 'AAC', 'r4', A('Rail Lens', 'm', 'self', 4, 0, [mswap('ranged', 4)]), S('Far Horizon', 3, 'line'), ['skerry-wing', 'marksmen'], 0.03],
  ['Albatross', 'albatross', 'C', 'V', 'brawler', 4, 'ABC', 'm2s1', A('Wing Wall', 'm', 'self', 3, 0, [barrier(400, 20)]), S('Long Shadow', 3, 'areaSelf', [push(6, 'radius', { team: 'enemy', radius: 6 })], { radius: 6 }), ['foundry-guard', 'heavy-frames'], 0],
  ['Gannet Diver', 'gannet', 'C', 'E', 'brawler', 3, 'SBC', 'm1r2', A('Dive Crash', 'm', 'anywhere', 5, 0, [leap(6, 3)]), S('Breakwater Fall', 3, 'areaTarget', [aptp()], { radius: 6 }), ['vane-flight', 'prototype'], 0.03],
  ['Zephyr Halo', 'zephyr', 'C', 'E', 'marksman', 2, 'ACB', 'r3s1', A('Halo Field', 'm', 'self', 4, 0, [cleanse('radius', allyR(14)), barrier(300, 20, 'radius', allyR(14))]), S('Ring of Clear Air', 3, 'areaSelf', [heal(300)], { radius: 8 }), ['foundry-guard', 'prototype'], -0.03],
  ['Albatross Mantle', 'albatross', 'C', 'E', 'brawler', 5, 'AAB', 'm2s1', A('Mantle Drop', 'm', 'self', 4, 0, [taunt(12, 25), barrier(500, 20)]), S('Mantle Slam', 2, 'single', [strip()]), ['foundry-guard', 'heavy-frames'], 0],
  ['Mistral Tempest', 'mistral', 'C', 'A', 'marksman', 4, 'BCS', 'r4m1', A('Tempest Array', 'm', 'lock', 5, 4, [salvo(20, 6)]), S('Eye of the Storm', 4, 'cone', [aptp()]), ['skerry-wing', 'marksmen'], 0.03],
  ['Albatross Aegis', 'albatross', 'C', 'A', 'brawler', 5, 'AAB', 'm2s1', A('Aegis Fan', 'm', 'lock', 5, 2, [cone(12, 3), sshield(0.5, 12)]), S('Aegis Crush', 3, 'areaSelf', [stun(1.5, 'radius', { team: 'enemy', radius: 8 })], { radius: 8 }), ['foundry-guard', 'heavy-frames'], 0],
  ['Kestrel Zero', 'kestrel-zero', 'C', 'G', 'raider', 4, 'SAB', 'r3m1', A('Zero Drive', 'm', 'self', 4, 0, [escalate([boon('speed', 'large', 30)], [boon('speed', 'large', 30), boon('ranged', 'large', 30)], [boon('speed', 'large', 30), boon('ranged', 'large', 30), gauge(1)])]), S('Zero Point', 4, 'single', [transform('large'), boon('speed', 'medium', 30)], { sig: 'Zero Point: Running Hot', cut: 'Ilya: Zero, run clean. Run clean.' }), ['vane-flight', 'prototype'], 0.02],
  // ---- Dominion ----
  ['Rampart', 'rampart', 'D', 'L', 'brawler', 4, 'BAC', 'm1s1', null, S('Slab Slam', 2, 'single'), ['tarn-garrison', 'heavy-frames'], -0.025],
  ['Basalt', 'basalt', 'D', 'L', 'brawler', 2, 'CAB', 'm1', null, S('Column Drop', 2, 'single'), ['quarry-corps', 'heavy-frames'], -0.025],
  ['Barbican', 'barbican', 'D', 'L', 'marksman', 5, 'BAC', 'r4', A('Mortar Shell', 'm', 'point', 3, 4, [shell(6, 3, 3)]), S('Mortar Round', 3, 'areaTarget', [], { radius: 6 }), ['northern-guns', 'marksmen'], -0.025],
  ['Flint', 'flint', 'D', 'L', 'raider', 2, 'BAB', 'r2m1', null, S('Flint Edge', 2, 'single'), ['sapper-companies', 'scouts'], -0.025],
  ['Redoubt', 'redoubt', 'D', 'L', 'marksman', 3, 'BAC', 'r3s1', A('Tower Shield', 'm', 'self', 3, 0, [barrier(300, 20, 'radius', allyR(10))]), S('Shield Bash', 2, 'single', [push(6), damage(120)]), ['northern-guns', 'marksmen'], -0.055],
  ['Scarp', 'scarp', 'D', 'L', 'raider', 3, 'CBA', 'r2m1', null, S('Rockfall', 2, 'single'), ['sapper-companies', 'scouts'], 0],
  ['Basalt Ram', 'basalt', 'D', 'V', 'brawler', 3, 'CAB', 'm1', A('Ramming Speed', 'm', 'lock', 3, 1, [ram(10, 1.5)]), S('Ram Strike', 2, 'single', [stun(1)]), ['quarry-corps', 'heavy-frames'], 0.03],
  ['Barbican Heavy', 'barbican', 'D', 'V', 'marksman', 4, 'CAC', 'r4', A('Heavy Shell', 'm', 'point', 4, 4, [shell(8, 4, 3)]), S('Heavy Round', 3, 'areaTarget', [], { radius: 7 }), ['northern-guns', 'marksmen'], 0.02],
  ['Flint Sapper', 'flint', 'D', 'V', 'raider', 3, 'BAB', 'r2m1', A('Breach Line', 'm', 'lock', 3, 2, [lineFx(14, 3)]), S("Sapper's Kiss", 3, 'line'), ['sapper-companies', 'scouts'], 0],
  ['Redoubt Guard', 'redoubt', 'D', 'V', 'marksman', 3, 'BAC', 'r3s1', A('Rally Guard', 'm', 'self', 3, 0, [heal(350, 'radius', allyR(14))]), S('Lockstep', 2, 'single'), ['northern-guns', 'veterans'], -0.02],
  ['Scarp Courser', 'scarp', 'D', 'V', 'raider', 2, 'BAC', 'r3m1', A('Rifle Mode', 'm', 'self', 3, 0, [mswap('ranged', 3)]), S("Courser's Lance", 2, 'single'), ['sapper-companies', 'scouts'], 0],
  ['Granite', 'granite', 'D', 'V', 'brawler', 4, 'CAB', 'm1s1', A('Stone Skin', 'm', 'self', 3, 0, [undying(8), heal(200)]), S('Granite Fist', 2, 'single', [ram(6, 1)]), ['quarry-corps', 'heavy-frames'], -0.02],
  ['Barbican Siegebreaker', 'barbican', 'D', 'E', 'marksman', 3, 'BSC', 'r4m1', A('Wallsplitter Barrage', 'm', 'anywhere', 5, 0, [barrage(8, 700)]), S('Wallsplitter', 3, 'line', [kgrow('small')]), ['northern-guns', 'prototype'], 0.03],
  ['Granite Bulwark', 'granite', 'D', 'E', 'brawler', 4, 'CSB', 'm2s1', A('Fortify', 'm', 'self', 4, 0, [taunt(14, 25), poise(25)]), S('Bulwark Charge', 3, 'areaSelf', [heal(400)], { radius: 8 }), ['quarry-corps', 'heavy-frames'], -0.02],
  ['Rampart Sentinel', 'rampart', 'D', 'A', 'brawler', 3, 'BSC', 'm1s1', A('Last Measure', 'm', 'lock', 4, 1, [undying(6), revenge(6)]), S("Sentinel's Verdict", 2, 'single', [duel(20), revenge(3)]), ['tarn-garrison', 'veterans'], 0.02],
  ['Scarp Marshal', 'scarp', 'D', 'A', 'raider', 4, 'BAA', 'r2m1', A('Command Charge', 'm', 'lock', 4, 3, [mark(30, 'large'), boon('melee', 'medium', 30, 'laneAllies')]), S("Marshal's Baton", 4, 'single', [kgrow('small'), boon('melee', 'medium', 30)]), ['sapper-companies', 'veterans'], 0],
  ['Tarn Wall', 'tarn-wall', 'D', 'G', 'brawler', 5, 'BSC', 'm2s1', A('Hold at Tarn', 'm', 'self', 5, 0, [sshield(0.5, 20), barrier(500, 30, 'laneAllies')]), S('Last Wall', 4, 'areaSelf', [heal(600), boon('damageTaken', 'large', 30)], { radius: 10, sig: 'Last Wall: Tarn Deep', cut: 'Brandt: Not one step.' }), ['tarn-garrison', 'rivals-contract'], 0],
  // ---- League ----
  ['Auger', 'auger', 'L', 'L', 'brawler', 3, 'CBA', 'm1', A('Bore In', 'l', 'self', 0, 0, [boon('structureDamage', 'medium', 40)]), S('Drill Bite', 2, 'single'), ['deepcut-clan', 'heavy-frames'], 0.10],
  ['Jackal', 'jackal', 'L', 'L', 'raider', 2, 'BCA', 'm1r2', null, S('Snap Bite', 2, 'single'), ['pack-company', 'scouts'], 0.07],
  ['Gimlet', 'gimlet', 'L', 'L', 'marksman', 3, 'CBA', 'r4', A('Needle Lance', 'm', 'lock', 3, 4, [hit(1.5)]), S('Pin Shot', 2, 'single'), ['outer-lights', 'marksmen'], 0.07],
  ['Mattock', 'mattock', 'L', 'L', 'brawler', 4, 'CBA', 'm2', null, S('Haymaker', 2, 'single'), ['deepcut-clan', 'heavy-frames'], 0.07],
  ['Weasel', 'weasel', 'L', 'L', 'raider', 3, 'BBA', 'r2m1', null, S('Quick Knife', 2, 'single'), ['pack-company', 'scouts'], 0.07],
  ['Jackal Prowler', 'jackal', 'L', 'V', 'raider', 3, 'BCA', 'm1r2', A('Hamstring', 'm', 'lock', 3, 1, [wbreak(20), hit(3, { onlyIfHexed: true, alwaysCrit: true })]), S('Night Bite', 2, 'single', [hex('speed', 'medium', 20)]), ['pack-company', 'scouts'], 0.02],
  ['Gimlet Longbore', 'gimlet', 'L', 'V', 'marksman', 3, 'CBA', 'r4', A('Spotter Beam', 'm', 'lock', 4, 4, [mark(30, 'medium'), hit(2, { onlyIfHexed: true, alwaysCrit: true })]), S('Long Bore', 2, 'single'), ['outer-lights', 'marksmen'], 0],
  ['Mattock Breaker', 'mattock', 'L', 'V', 'brawler', 4, 'CBA', 'm2', A('Pit Brawl', 'm', 'lock', 3, 2, [cone(8, 3), rextend(10)]), S('Breaker Blow', 3, 'cone', [berserk()]), ['deepcut-clan', 'salvagers'], 0.02],
  ['Weasel Cutpurse', 'weasel', 'L', 'V', 'raider', 3, 'BCA', 'r2m1', A('Slip Away', 'l', 'self', 0, 0, [stealth(20)]), S('Cut and Run', 2, 'single'), ['pack-company', 'salvagers'], 0],
  ['Cutworm', 'cutworm', 'L', 'V', 'marksman', 3, 'BCA', 'r4', A('Rack Emplacement', 'm', 'self', 3, 0, [summon('turret', 1, 600, 45, 3, 40)]), S('Cutworm Barrage', 3, 'areaTarget', [], { radius: 6 }), ['scrap-guild', 'marksmen'], 0.02],
  ['Rivet', 'rivet', 'L', 'V', 'brawler', 2, 'CBA', 'm1', A('Weld Up', 'm', 'self', 2, 0, [heal(250, 'radius', allyR(10)), repair(6)]), S('Rivet Gun', 2, 'single', [hex('speed', 'small', 20)]), ['scrap-guild', 'salvagers'], -0.03],
  ['Auger Hardrock', 'auger', 'L', 'E', 'brawler', 3, 'CBS', 'm1', A('Hard Rock', 'm', 'self', 3, 0, [berserk()]), S('Core Sample', 2, 'single', [stun(1.5)]), ['deepcut-clan', 'veterans'], 0.03],
  ['Gimlet Hellbore', 'gimlet', 'L', 'E', 'marksman', 4, 'BCS', 'r4m1', A('Hellbore', 'm', 'lock', 4, 4, [salvo(24, 5)]), S('Pinned Down', 3, 'line', [wbreak(20)]), ['outer-lights', 'prototype'], 0.02],
  ['Cutworm Swarm', 'cutworm', 'L', 'E', 'marksman', 2, 'CBA', 'r4', A('Swarm Rack', 'm', 'lock', 4, 4, [escalate([blast(6, 2)], [blast(8, 3)], [barrage(10, 500)])]), S('Swarm Cloud', 3, 'areaTarget', [push(6, 'radius', { team: 'enemy', radius: 8 })], { radius: 8 }), ['scrap-guild', 'marksmen'], 0.02],
  ['Jackal Packlord', 'jackal', 'L', 'A', 'raider', 4, 'BCS', 'm1r2', A('Pounce', 'm', 'anywhere', 5, 0, [leap(6, 3), boon('melee', 'large', 30)]), S('Alpha Strike', 2, 'single', [kgrow('small')]), ['pack-company', 'veterans'], 0.02],
  ['Deepbore', 'deepbore', 'L', 'G', 'brawler', 4, 'BBS', 'm2', A('Deep Breach', 'm', 'lock', 4, 2, [boon('structureDamage', 'large', 30), hit(5), rextend(15)]), S('Bottomless', 4, 'line', [transform('large')], { sig: 'Bottomless: Final Price', cut: 'Magpie: Close the contract.' }), ['deepcut-clan', 'rivals-contract'], 0.03],
];

// ---------------- OPERATOR TABLE ----------------
const TIER = { L: 'small', V: 'medium', E: 'medium', A: 'large', G: 'large' };
const SECS = { L: 30, V: 30, E: 40, A: 40, G: 40 };
const SK = (name, trigger, fx, o = {}) => ({ name, trigger, fx, ...o });
// [name, character, f, rar, doctrine, cost, skillFn(rar, tier, secs), links]
const OPS = [
  // ---- Concord ----
  ['Ilya Varen, Test Operator', 'ilya-varen', 'C', 'L', 'hunter', 1, (r, t, s) => SK('First In', 'onLaunch', [boon('ranged', t, s), gauge(0.2)]), ['vane-flight', 'prototype']],
  ['Maren Solvik', 'maren-solvik', 'C', 'L', 'breacher', 2, (r, t, s) => SK('Rail Breach', 'onLockStructure', [boon('structureDamage', t, s)]), ['rail-gate', 'rivals-rail']],
  ['Livia Corvane', 'livia-corvane', 'C', 'L', 'warden', 2, () => SK('Dome Shift', 'onRelocate', [sshield(0.6, 10)]), ['foundry-guard', 'veterans']],
  ['Thora Ekdal', 'thora-ekdal', 'C', 'L', 'hunter', 2, (r, t, s) => SK('Quick Eyes', 'onKill', [boon('speed', t, s)]), ['skerry-wing', 'skerry-trio']],
  ['Caius Merrow', 'caius-merrow', 'C', 'L', 'breacher', 1, () => SK('Spare Parts', 'onLaunch', [discount('ability', 1, 1)]), ['foundry-guard', 'salvagers']],
  ['Maren Solvik, Rail Captain', 'maren-solvik', 'C', 'V', 'breacher', 2, (r, t, s) => SK('Rail Breach', 'onLockStructure', [boon('structureDamage', t, s)]), ['rail-gate', 'rivals-rail']],
  ['Livia Corvane, Dome Marshal', 'livia-corvane', 'C', 'V', 'warden', 3, () => SK('Dome Shift', 'onRelocate', [sshield(0.5, 12)]), ['foundry-guard', 'veterans']],
  ['Orrin Halvard', 'orrin-halvard', 'C', 'V', 'breacher', 2, () => SK('Late Hour', 'every', [fix('melee', 'medium')], { seconds: 40, maxStacks: 3 }), ['skerry-wing', 'skerry-trio']],
  ['Selene Arkos', 'selene-arkos', 'C', 'V', 'hunter', 1, () => SK('Steady Hands', 'onLaunch', [aboost('medium')]), ['skerry-wing', 'skerry-trio']],
  ['Ilya Varen, Zero Runner', 'ilya-varen', 'C', 'E', 'hunter', 2, (r, t, s) => SK('First In', 'onLaunch', [boon('ranged', t, s), gauge(0.4)]), ['vane-flight', 'rivals-foundry']],
  ['Thora Ekdal, Squadron Lead', 'thora-ekdal', 'C', 'E', 'hunter', 2, (r, t, s) => SK('Quick Eyes', 'onKill', [boon('speed', t, s), gauge(0.2)]), ['skerry-wing', 'skerry-trio']],
  ['Maren Solvik, Ace of the Rail', 'maren-solvik', 'C', 'A', 'breacher', 3, (r, t, s) => SK('Rail Breach', 'onLockStructure', [boon('structureDamage', t, s), gauge(0.3), hex('damageTaken', 'small', 20, 'allEnemies')]), ['rail-gate', 'rivals-rail']],
  ['Ilya Varen, The Zero Returns', 'ilya-varen', 'C', 'G', 'hunter', 3, (r, t, s) => SK('First In', 'onLaunch', [boon('ranged', t, s), boon('speed', t, s), gauge(0.6), hex('ranged', 'medium', 20, 'allEnemies')]), ['vane-flight', 'rivals-foundry']],
  // ---- Dominion ----
  ['Bohdan Krall', 'bohdan-krall', 'D', 'L', 'hunter', 1, (r, t) => SK('Suppressing Fire', 'onLockSortie', [hex('damageTaken', t, 20)]), ['northern-guns', 'iron-trio']],
  ['Katarina Voss', 'katarina-voss', 'D', 'L', 'breacher', 2, (r, t) => SK('Cutting Torch', 'hullAbove', [boon('structureDamage', t, 2)], { value: 50 }), ['sapper-companies', 'rivals-rail']],
  ['Wenzel Hroch', 'wenzel-hroch', 'D', 'L', 'warden', 2, (r, t) => SK('Dig In', 'guarding', [boon('damageTaken', t, 2)]), ['tarn-garrison', 'veterans']],
  ['Mirek Stahl', 'mirek-stahl', 'D', 'L', 'hunter', 1, () => SK('Iron Habit', 'hullBelow', [heal(300), boon('damageTaken', 'small', 20), aboost('small')], { value: 40, once: true }), ['northern-guns', 'veterans']],
  ['Wenzel Hroch, Line Sergeant', 'wenzel-hroch', 'D', 'V', 'warden', 2, (r, t) => SK('Dig In', 'guarding', [boon('damageTaken', t, 2)]), ['tarn-garrison', 'veterans']],
  ['Odalys Brandt, Warden of Tarn', 'odalys-brandt', 'D', 'V', 'warden', 3, (r, t) => SK('Wall of Tarn Deep', 'lockedByMany', [boon('damageTaken', t, 2)], { min: 2 }), ['tarn-garrison', 'rivals-contract']],
  ['Bohdan Krall, Gun Sergeant', 'bohdan-krall', 'D', 'V', 'hunter', 2, (r, t) => SK('Suppressing Fire', 'onLockSortie', [hex('damageTaken', t, 20)]), ['northern-guns', 'rivals-foundry']],
  ['Gerda Lindt', 'gerda-lindt', 'D', 'V', 'breacher', 1, () => SK('Timed Fuse', 'surge', [boon('structureDamage', 'medium', 30), gauge(0.5)]), ['sapper-companies', 'iron-trio']],
  ['Dagmar Ostrow', 'dagmar-ostrow', 'D', 'V', 'breacher', 3, () => SK('Rebuild', 'bastionLost', [boon('melee', 'medium', 30, 'allAllies'), repair(10)]), ['quarry-corps', 'iron-trio']],
  ['Bohdan Krall, Gun Captain', 'bohdan-krall', 'D', 'E', 'hunter', 2, () => SK('Suppressing Fire', 'onLockSortie', [hex('damageTaken', 'large', 20), wbreak(10)]), ['northern-guns', 'iron-trio']],
  ['Katarina Voss, Tunnel Chief', 'katarina-voss', 'D', 'E', 'breacher', 2, () => SK('Cutting Torch', 'hullAbove', [boon('structureDamage', 'large', 2)], { value: 50 }), ['sapper-companies', 'rivals-rail']],
  ['Odalys Brandt, the Wall', 'odalys-brandt', 'D', 'A', 'warden', 3, (r, t) => SK('Wall of Tarn Deep', 'lockedByMany', [boon('damageTaken', t, 2), boon('ranged', 'medium', 2)], { min: 2 }), ['tarn-garrison', 'rivals-contract']],
  ['Odalys Brandt, Last Bastion', 'odalys-brandt', 'D', 'G', 'warden', 3, (r, t) => SK('Wall of Tarn Deep', 'lockedByMany', [boon('damageTaken', t, 2), boon('ranged', t, 2), boon('melee', 'medium', 2)], { min: 2 }), ['tarn-garrison', 'rivals-contract']],
  // ---- League ----
  ['"Magpie" Renko Tal', 'renko-tal', 'L', 'L', 'breacher', 2, () => SK('Sticky Fingers', 'onLaunch', [supply(1)]), ['deepcut-clan', 'rivals-contract']],
  ['"Sprat" Joss Harrow', 'joss-harrow', 'L', 'L', 'hunter', 1, () => SK("Runner's Edge", 'every', [fix('speed', 'small')], { seconds: 30, maxStacks: 3 }), ['pack-company', 'lantern-trio']],
  ['"Cinder" Vey Marrick', 'vey-marrick', 'L', 'L', 'hunter', 2, (r, t) => SK('Ambush Fire', 'oneSidedLock', [boon('ranged', t, 2)]), ['deepcut-clan', 'veterans']],
  ['"Tinker" Hask Brennan', 'hask-brennan', 'L', 'L', 'warden', 2, (r, t) => SK('Jury Rig', 'sharedTarget', [boon('melee', t, 2)]), ['scrap-guild', 'salvagers']],
  ['"Sprat" Joss Harrow, Runner', 'joss-harrow', 'L', 'V', 'hunter', 1, () => SK("Runner's Edge", 'every', [fix('speed', 'medium')], { seconds: 30, maxStacks: 3 }), ['pack-company', 'lantern-trio']],
  ['"Fuse" Dura Quill', 'dura-quill', 'L', 'V', 'breacher', 2, (r, t) => SK('Short Fuse', 'onStrike', [boon('melee', t, 20), boon('speed', t, 20)]), ['deepcut-clan', 'salvagers']],
  ['"Rook" Pim Ottoway', 'pim-ottoway', 'L', 'V', 'warden', 2, (r, t, s) => SK("Rook's Gambit", 'allyDowned', [boon('ranged', t, s), gauge(0.3)]), ['outer-lights', 'lantern-trio']],
  ['"Lantern" Nan Sable', 'nan-sable', 'L', 'V', 'hunter', 3, (r, t) => SK('Flare Marker', 'onAbility', [hex('damageTaken', t, 20, 'laneEnemies')]), ['outer-lights', 'lantern-trio']],
  ['"Cinder" Vey Marrick, Burnout', 'vey-marrick', 'L', 'E', 'breacher', 3, () => SK('Ambush Fire', 'oneSidedLock', [boon('ranged', 'large', 2), boon('melee', 'medium', 2)]), ['deepcut-clan', 'veterans']],
  ['"Lantern" Nan Sable, Beacon', 'nan-sable', 'L', 'E', 'warden', 2, () => SK('Flare Marker', 'onAbility', [hex('damageTaken', 'large', 20, 'laneEnemies'), boon('ranged', 'medium', 30, 'laneAllies')]), ['outer-lights', 'lantern-trio']],
  ['"Magpie" Renko Tal, Contract Broker', 'renko-tal', 'L', 'A', 'breacher', 3, () => SK('Sticky Fingers', 'onLaunch', [supply(2), gauge(0.3)]), ['deepcut-clan', 'rivals-contract']],
  ['"Rook" Pim Ottoway, Checkmate', 'pim-ottoway', 'L', 'A', 'hunter', 2, (r, t, s) => SK("Rook's Gambit", 'allyDowned', [boon('ranged', t, s), gauge(0.3), hex('ranged', 'medium', 20, 'allEnemies')]), ['outer-lights', 'lantern-trio']],
  ['"Magpie" Renko Tal, Last Offer', 'renko-tal', 'L', 'G', 'breacher', 3, () => SK('Sticky Fingers', 'onLaunch', [supply(3), gauge(0.5), hex('speed', 'medium', 20, 'allEnemies')]), ['deepcut-clan', 'rivals-contract']],
];

// ---------------- TACTICS ----------------
// [name, rarity, slot, target, requiresLink|null, effects, flavor]
const TACTICS = [
  ['Rapid Refit', 'L', 'main', 'none', null, [repair(25)], 'Hands in the bay, hands on the line.'],
  ['Field Triage', 'L', 'main', 'none', null, [heal(400, 'allAllies'), gauge(1)], 'Parts are cheaper than pilots.'],
  ['Cache Drop', 'L', 'sub', 'none', null, [supply(5)], 'Somebody left the crates open.'],
  ['Rally Cry', 'L', 'sub', 'none', null, [boon('melee', 'large', 20, 'allAllies'), boon('ranged', 'large', 20, 'allAllies')], 'Order of the day: nobody goes backwards.'],
  ['Orbital Lance', 'V', 'main', 'point', null, [barrage(10, 600)], 'The Girdle only fires it when it is sure.'],
  ['Wing Surge', 'V', 'main', 'none', 'vane-flight', [supply(4), gauge(2)], 'The whole wing breathes in at once.'],
  ['Smoke Wall', 'V', 'sub', 'point', null, [slow(10, 20, 'medium'), { ...hex('melee', 'large', 20, 'radius'), team: 'enemy', radius: 10 }], 'A wall of grey the width of a lane.'],
  ['Cleansing Flare', 'V', 'sub', 'none', null, [cleanse('allAllies'), gauge(0.5)], 'Burn the static off the line.'],
  ['Stripping Pulse', 'E', 'main', 'none', null, [strip('allEnemies'), gauge(1)], 'Every borrowed advantage, called in at once.'],
  ['Dome Lock', 'E', 'main', 'none', 'two-wardens', [sshield(0.3, 20), barrier(300, 20, 'allAllies'), gauge(2)], 'Two Wardens, one dome, no way through.'],
  ['Bulwark Pulse', 'E', 'sub', 'none', null, [sshield(0.3, 12)], 'For twelve seconds the walls forget how to break.'],
  ['Emergency Recall', 'E', 'sub', 'none', null, [repair(30), discount('launch', 1, 2)], 'One word from the Commander, and the fallen launch again.'],
];

// ---------------- LINKS ----------------
const TAGS = {
  'vane-flight': ['Vane Flight', 'banner', 'concord', 3, [['speed', 'small']]],
  'skerry-wing': ['Skerry Wing', 'banner', 'concord', 3, [['ranged', 'small']]],
  'foundry-guard': ['Foundry Guard', 'banner', 'concord', 3, [['hp', 'small']]],
  'rail-gate': ['Rail Gate Crews', 'banner', 'concord', 2, [['melee', 'small']]],
  'tarn-garrison': ['Tarn Garrison', 'banner', 'dominion', 2, [['hp', 'small']]],
  'northern-guns': ['Northern Gun Line', 'banner', 'dominion', 3, [['ranged', 'small']]],
  'quarry-corps': ['Quarry Corps', 'banner', 'dominion', 3, [['melee', 'small']]],
  'sapper-companies': ['Sapper Companies', 'banner', 'dominion', 2, [['melee', 'small']]],
  'deepcut-clan': ['Deepcut Clan', 'banner', 'league', 3, [['melee', 'small']]],
  'pack-company': ['Pack Company', 'banner', 'league', 3, [['speed', 'small']]],
  'scrap-guild': ['Scrap Guild', 'banner', 'league', 3, [['hp', 'small']]],
  'outer-lights': ['Outer Lights', 'banner', 'league', 3, [['ranged', 'small']]],
  prototype: ['Prototype', 'trait', null, 2, [['strikePower', 'medium']]],
  veterans: ['Old Hands', 'trait', null, 3, [['hp', 'small']]],
  marksmen: ['Sharpshooters', 'trait', null, 3, [['ranged', 'small']]],
  'heavy-frames': ['Heavy Frames', 'trait', null, 3, [['hp', 'small']]],
  scouts: ['Scouts', 'trait', null, 3, [['speed', 'small']]],
  salvagers: ['Salvagers', 'trait', null, 3, [['melee', 'small']]],
  'rivals-rail': ['Rail and Tunnel', 'trait', null, 2, [['melee', 'medium']]],
  'rivals-foundry': ['Foundry Rivals', 'trait', null, 2, [['ranged', 'medium']]],
  'rivals-contract': ['Contract Rivals', 'trait', null, 2, [['hp', 'medium']]],
  'skerry-trio': ['The Skerry Three', 'trait', 'concord', 3, [['ranged', 'small'], ['speed', 'small']]],
  'iron-trio': ['The Iron Three', 'trait', 'dominion', 3, [['hp', 'small'], ['melee', 'small']]],
  'lantern-trio': ['The Lantern Three', 'trait', 'league', 3, [['ranged', 'small'], ['strikePower', 'small']]],
};
const STATLINK = { hp: 'hull', melee: 'melee', ranged: 'ranged', speed: 'speed', strikePower: 'Strike power' };
const COUNTS = [
  ['two-wardens', 'Double Dome', { doctrine: 'warden', min: 2 }, { to: 'bastionGuns', tier: 'medium' }, 'Two or more Wardens in the deck: Bastion guns one medium tier up.'],
  ['three-breachers', 'Salvage Crews', { doctrine: 'breacher', min: 3 }, { to: 'repair', amount: 5 }, 'Three or more Breachers in the deck: repair takes 5 s less.'],
  ['two-raiders', 'Wolf Pack', { class: 'raider', min: 2 }, { to: 'sorties', filter: { class: 'raider' }, stat: 'melee', tier: 'small' }, 'Two or more raiders in the deck: raiders get melee one small tier up.'],
  ['three-hunters', 'Hunter Net', { doctrine: 'hunter', min: 3 }, { to: 'sorties', filter: { doctrine: 'hunter' }, stat: 'ranged', tier: 'small' }, 'Three or more Hunters in the deck: Hunter Sorties get ranged one small tier up.'],
  ['two-marksmen', 'Gun Line', { class: 'marksman', min: 2 }, { to: 'sorties', filter: { class: 'marksman' }, stat: 'ranged', tier: 'small' }, 'Two or more marksmen in the deck: marksmen get ranged one small tier up.'],
  ['two-brawlers', 'Wall Frames', { class: 'brawler', min: 2 }, { to: 'sorties', filter: { class: 'brawler' }, stat: 'hp', tier: 'small' }, 'Two or more brawlers in the deck: brawlers get hull one small tier up.'],
  ['two-breachers', 'Ram Crews', { doctrine: 'breacher', min: 2 }, { to: 'sorties', filter: { doctrine: 'breacher' }, stat: 'melee', tier: 'small' }, 'Two or more Breachers in the deck: Breacher Sorties get melee one small tier up.'],
];
const links = { tags: {}, counts: [] };
for (const [id, [name, kind, faction, threshold, fx]] of Object.entries(TAGS)) {
  const stats = fx.map(([s, t]) => `${STATLINK[s]} one ${t} tier up`).join(' and ');
  const who = kind === 'banner' ? 'Cards of this banner' : fx.length > 1 ? 'The named three' : 'Cards with this trait';
  const tag = { name, kind };
  if (faction) tag.faction = faction;
  tag.threshold = threshold;
  tag.text = `${who}: ${stats} while ${threshold} or more in the deck carry it.`;
  tag.effects = fx.map(([stat, tier]) => ({ stat, tier }));
  links.tags[id] = tag;
}
for (const [id, name, when, apply, text] of COUNTS) links.counts.push({ id, name, text, when, apply });

// ---------------- BUILD ----------------
const strikeBase = (shape, cost, hasFx) => (cost >= 4 ? 1.2 : shape === 'single' ? 1.0 : 0.85) * (hasFx ? 0.92 : 1);
// D28: distances are authored on the old 100-unit field; the field is 1.3x longer, so every spatial value is scaled here once, before card text is written
const FIELD_SCALE = 1.3;
const D = (v) => Math.round(v * FIELD_SCALE * 4) / 4; // quarter steps stay exact in binary floating point, so mirrored geometry is exactly symmetric
const scaleSpace = (o) => {
  if (Array.isArray(o)) return o.map(scaleSpace);
  if (o && typeof o === 'object') {
    const r = {};
    for (const k of Object.keys(o)) r[k] = ['radius', 'distance', 'length'].includes(k) && typeof o[k] === 'number' ? D(o[k]) : scaleSpace(o[k]);
    return r;
  }
  return o;
};
const rigs = RIGS.map((row, i) => {
  const [name, chassis, f, rr, cls, cost, apt, wp, a, s, tags, tilt] = row;
  const rarity = RAR[rr];
  const weapons = parseW(wp);
  const stats = solveRig(cls, cost, rarity, tilt, weapons.main, weapons.sub);
  const atk = Math.max(stats.melee, stats.ranged);
  const power = Math.round((24 * atk * strikeBase(s.shape, s.cost, s.fx.length > 0)) / 10) * 10;
  const card = { id: 'R1-' + String(i + 1).padStart(3, '0'), set: 1, name, chassis, faction: FAC[f], rarity, class: cls, cost, ...stats, aptitude: aptitude(f, apt), weapons };
  if (a) {
    const ab = { name: a.name, text: '', mode: a.mode, targeting: a.targeting, cost: a.cost, cooldown: a.cd };
    if (a.targeting === 'lock' || a.targeting === 'point') ab.range = a.range;
    ab.effects = scaleSpace(a.fx);
    const ctx = a.targeting === 'point' || a.targeting === 'anywhere' ? 'point' : a.targeting === 'lock' ? 'lock' : 'self';
    ab.text = (a.mode === 'onLaunch' ? 'On launch: ' : '') + sentences(scaleSpace(a.fx), ctx) + (ab.range !== undefined ? ` Range ${ab.range}.` : '');
    card.ability = ab;
  }
  const sctx = s.shape === 'areaTarget' || s.shape === 'single' ? 'lock' : 'self';
  const st = { name: s.name, text: '', cost: s.cost, shape: s.shape, power };
  if (s.radius !== undefined) st.radius = D(s.radius);
  if (s.sig) { st.signatureName = s.sig; st.cutIn = s.cut; }
  if (s.fx.length) st.effects = scaleSpace(s.fx);
  st.text = `Strike: ${s.cost} segments, ${SHAPEW[s.shape]}${s.radius !== undefined ? `, radius ${D(s.radius)}` : ''}, power ${power}.` + (s.fx.length ? ' ' + sentences(scaleSpace(s.fx), sctx) : '');
  card.strike = st;
  card.links = tags;
  if (SIGC[chassis]) card.signature = SIGC[chassis];
  card.flavor = DOCS.rigFlavor[name];
  return card;
});

const operators = OPS.map((row, i) => {
  const [name, character, f, rr, doctrine, cost, fn, tags] = row;
  const rarity = RAR[rr];
  const stats = solveOp(doctrine, cost, rarity);
  const sk = fn(rr, TIER[rr], SECS[rr]);
  const skill = { name: sk.name, text: '', trigger: sk.trigger };
  for (const k of ['value', 'min', 'seconds', 'maxStacks', 'once']) if (sk[k] !== undefined) skill[k] = sk[k];
  let body = sentences(scaleSpace(sk.fx), 'self');
  if (CONTINUOUS.includes(sk.trigger)) body = body.replace(/ for 2 s/g, '');
  skill.text = TRIG[sk.trigger](sk) + body;
  skill.effects = scaleSpace(sk.fx);
  const card = { id: 'O1-' + String(i + 1).padStart(3, '0'), set: 1, name, character, faction: FAC[f], rarity, doctrine, cost, ...stats, skill, links: tags };
  if (CHAR_SIG[character]) card.signature = CHAR_SIG[character];
  card.flavor = DOCS.opFlavor[name];
  return card;
});

const tactics = TACTICS.map(([name, rr, slot, target, req, fx, flavor], i) => {
  const t = { id: 'T1-' + String(i + 1).padStart(3, '0'), set: 1, name, rarity: RAR[rr], slot, target };
  if (req) t.requiresLink = req;
  t.text = sentences(scaleSpace(fx), target === 'point' ? 'point' : 'self');
  t.effects = scaleSpace(fx);
  t.flavor = flavor;
  return t;
});

const rigByName = Object.fromEntries(rigs.map((c) => [c.name, c.id]));
const opByName = Object.fromEntries(operators.map((c) => [c.name, c.id]));
const tacByName = Object.fromEntries(tactics.map((c) => [c.name, c.id]));
const mkDeck = (pairs, main, sub) => ({
  sorties: pairs.map(([r, o]) => {
    if (!rigByName[r] || !opByName[o]) throw new Error(`lookup ${r} / ${o}`);
    return { rig: rigByName[r], operator: opByName[o] };
  }),
  tactics: { main: tacByName[main], sub: tacByName[sub] },
});
const STARTER_NAMES = { concord: 'Clear Skies', dominion: 'Stone Wall', league: 'Rust and Ruin' };
const starters = {
  concord: mkDeck([['Zephyr', '"Magpie" Renko Tal'], ['Tern', 'Ilya Varen, Test Operator'], ['Gannet', 'Maren Solvik'], ['Mistral', 'Mirek Stahl'], ['Kestrel', 'Livia Corvane']], 'Rapid Refit', 'Cache Drop'),
  dominion: mkDeck([['Rampart', 'Katarina Voss'], ['Basalt', '"Cinder" Vey Marrick'], ['Barbican', 'Ilya Varen, Test Operator'], ['Flint', 'Bohdan Krall'], ['Redoubt', 'Wenzel Hroch']], 'Rapid Refit', 'Cache Drop'),
  league: mkDeck([['Jackal', 'Caius Merrow'], ['Weasel', 'Livia Corvane'], ['Auger', '"Sprat" Joss Harrow'], ['Gimlet', '"Magpie" Renko Tal'], ['Mattock', '"Tinker" Hask Brennan']], 'Field Triage', 'Rally Cry'),
};
const EXAMPLES = [
  ['Gun Line', [['Mistral', 'Thora Ekdal'], ['Tern', 'Bohdan Krall, Gun Sergeant'], ['Barbican', 'Mirek Stahl'], ['Gimlet', '"Rook" Pim Ottoway, Checkmate'], ['Redoubt Guard', 'Selene Arkos']], 'Orbital Lance', 'Cleansing Flare'],
  ['Salvage Yard', [['Mattock Breaker', 'Caius Merrow'], ['Weasel Cutpurse', '"Tinker" Hask Brennan'], ['Rivet', '"Fuse" Dura Quill'], ['Auger', 'Dagmar Ostrow'], ['Jackal Prowler', '"Sprat" Joss Harrow, Runner']], 'Stripping Pulse', 'Emergency Recall'],
  ['Iron Gate', [['Albatross', 'Livia Corvane, Dome Marshal'], ['Granite', 'Wenzel Hroch, Line Sergeant'], ['Rampart Sentinel', 'Odalys Brandt, the Wall'], ['Granite Bulwark', 'Bohdan Krall, Gun Captain'], ['Albatross Mantle', '"Tinker" Hask Brennan']], 'Dome Lock', 'Bulwark Pulse'],
];

const out = (rel, data) => {
  const p = resolve(ROOT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
};
out('src/data/cards/rigs.json', rigs);
out('src/data/cards/operators.json', operators);
out('src/data/cards/tactics.json', tactics);
out('src/data/cards/starters.json', starters);
out('src/data/links.json', links);
out('src/data/budget.json', BUDGET);

// ---------------- docs/cards.md ----------------
const rigsById = Object.fromEntries(rigs.map((c) => [c.id, c]));
const opsById = Object.fromEntries(operators.map((c) => [c.id, c]));
const md = [];
const esc = (s) => String(s).replace(/\|/g, '/').replace(/"/g, "'");
md.push('# Card set 1, "First Sortie": overview (rules v0.2)', '', 'Generated by `tools/cards/build-cards.mjs` from its tables, then checked by `tools/cards/check-cards.mjs` and `npm run validate:data`. Contract: `docs/spec/20-card-data.md`. Every name is original. Machines are called "piloted war machines" in any image prompt.', '');
md.push(`Totals: ${rigs.length} Rigs, ${operators.length} Operators, ${tactics.length} Tactics, ${new Set(rigs.map((r) => r.chassis)).size} chassis, ${new Set(operators.map((o) => o.character)).size} characters, ${rigs.filter((r) => !r.ability).length} Rigs without an ability.`, '');
md.push('## Chassis (for the art team)', '', '| Chassis | Faction | Class | Signature Operator | Cards | Look |', '|---|---|---|---|---|---|');
for (const ch of [...new Set(rigs.map((r) => r.chassis))]) {
  const cs = rigs.filter((r) => r.chassis === ch);
  md.push(`| ${ch} | ${cs[0].faction} | ${cs[0].class} | ${SIGC[ch] ?? '-'} | ${cs.map((c) => `${c.name} (${c.rarity})`).join(', ')} | ${DOCS.chassis[ch][0]} |`);
}
md.push('', '## Characters', '', '| Character | Faction | Age band | Signature chassis | Appearance | Voice | Story beats by rarity |', '|---|---|---|---|---|---|---|');
for (const ch of [...new Set(operators.map((o) => o.character))]) {
  const [nm, fac, age, look, voice] = DOCS.characters[ch];
  const beats = operators.filter((o) => o.character === ch).map((o) => `${o.rarity}: ${DOCS.opBeat[o.name]}`).join(' / ');
  md.push(`| ${esc(nm)} | ${fac} | ${age} | ${CHAR_SIG[ch] ?? '-'} | ${esc(look)} | ${esc(voice)} | ${esc(beats)} |`);
}
md.push('', '## Link tags and count links', '', '| Tag | Kind | Faction | Threshold | Effect | Carried by |', '|---|---|---|---|---|---|');
const carriers = {};
for (const c of [...rigs, ...operators]) for (const t of c.links) (carriers[t] ??= []).push(c.id);
for (const [id, t] of Object.entries(links.tags)) md.push(`| ${id} (${t.name}) | ${t.kind} | ${t.faction ?? 'any'} | ${t.threshold} | ${t.effects.map((e) => `${e.stat} ${e.tier}`).join(', ')} | ${carriers[id].length} cards |`);
md.push('', '| Count link | Needs | Effect |', '|---|---|---|');
for (const c of links.counts) md.push(`| ${c.id} (${c.name}) | ${c.when.doctrine ?? c.when.class} x${c.when.min} | ${c.text} |`);
md.push('', '## Rigs', '', '| Id | Name | Rarity | Cost | Class | Weapons | Links | Ability and Strike |', '|---|---|---|---|---|---|---|---|');
const wt = (w) => `${w.main.kind[0]}${w.main.range}${w.sub ? '/' + w.sub.kind[0] + w.sub.range : ''}`;
for (const c of rigs) md.push(`| ${c.id} | ${c.name} | ${c.rarity} | ${c.cost} | ${c.class} | ${wt(c.weapons)} | ${c.links.join(', ')} | ${c.ability ? `${esc(c.ability.name)} (${c.ability.mode === 'onLaunch' ? 'free' : c.ability.cost}): ${esc(c.ability.text)}` : '(no ability)'} ${esc(c.strike.name)}: ${esc(c.strike.text)} |`);
md.push('', '## Operators', '', '| Id | Name | Rarity | Cost | Doctrine | Links | Skill |', '|---|---|---|---|---|---|---|');
for (const c of operators) md.push(`| ${c.id} | ${esc(c.name)} | ${c.rarity} | ${c.cost} | ${c.doctrine} | ${c.links.join(', ')} | ${esc(c.skill.name)}: ${esc(c.skill.text)} |`);
md.push('', '## Tactics', '', '| Id | Name | Rarity | Slot | Target | Needs link | Effect |', '|---|---|---|---|---|---|---|');
for (const c of tactics) md.push(`| ${c.id} | ${c.name} | ${c.rarity} | ${c.slot} | ${c.target} | ${c.requiresLink ?? '-'} | ${esc(c.text)} |`);
const deckLine = (name, d) => {
  const r = evaluate(d.sorties, rigsById, opsById, links);
  const pairs = d.sorties.map((s) => `${rigsById[s.rig].name} + ${esc(opsById[s.operator].name)}`).join('; ');
  const roles = ['hunter', 'breacher', 'warden'].map((x) => d.sorties.filter((s) => opsById[s.operator].doctrine === x).length).join('-');
  return `- **${name}** (Hunter-Breacher-Warden ${roles}): ${pairs}. Tactics: ${tactics.find((t) => t.id === d.tactics.main).name} (main), ${tactics.find((t) => t.id === d.tactics.sub).name} (sub). Active links: ${r.active.map((a) => a.name).join(', ') || 'none'}. Signature pairs: ${r.signatures.join(', ') || 'none'}.`;
};
md.push('', '## Starter decks', '');
for (const f of Object.keys(starters)) md.push(deckLine(`${STARTER_NAMES[f]} (${f})`, starters[f]));
md.push('', '## Example decks that mix factions through trait tags (not shipped as starters)', '');
for (const [name, pairs, main, sub] of EXAMPLES) md.push(deckLine(name, mkDeck(pairs, main, sub)));
md.push('', 'Notes: the Dominion starter borrows the Concord Warden Livia Corvane, and the League starter borrows the Dominion Breacher Katarina Voss and the Concord Breacher Caius Merrow, because each power has only four or five line Operators and a deck needs five distinct characters. Strike effects are listed inside each Strike line.', '');
writeFileSync(resolve(ROOT, 'docs/cards.md'), md.join('\n'));
console.log(`wrote ${rigs.length} rigs, ${operators.length} operators, ${tactics.length} tactics, ${Object.keys(links.tags).length} tags, ${links.counts.length} counts`);
