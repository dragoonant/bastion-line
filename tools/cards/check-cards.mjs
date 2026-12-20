// Self-check for the set 1 card data (rules v0.2). Dependency-free. Run: node tools/cards/check-cards.mjs
// Complements `npm run validate:data` (schemas, budget, link warnings) with set-composition and design checks.
// Privacy (real name, home path) is checked separately by the grep run on the staged diff before each commit.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate } from './links-eval.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const load = (p) => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8'));
const rigs = load('src/data/cards/rigs.json');
const ops = load('src/data/cards/operators.json');
const tacs = load('src/data/cards/tactics.json');
const starters = load('src/data/cards/starters.json');
const budget = load('src/data/budget.json');
const links = load('src/data/links.json');

const errors = [];
const err = (m) => errors.push(m);

const RAR = ['line', 'veteran', 'elite', 'ace', 'legend'];
const FAC = ['concord', 'dominion', 'league'];
const CLASSES = ['brawler', 'marksman', 'raider'];
const DOCS = ['hunter', 'breacher', 'warden'];
const APT = ['C', 'B', 'A', 'S'];
const ENVS = ['orbit', 'ground', 'storm', 'deep'];
const EFF = ['damage', 'heal', 'buff', 'stun', 'supply', 'push', 'repairTime', 'strikeHit', 'blast', 'cone', 'line', 'shell', 'barrage', 'leap', 'taunt', 'mark', 'stealth', 'duel', 'summon', 'weaponBreak', 'strip', 'cleanse', 'undying', 'berserk', 'barrier', 'slowField', 'poise', 'ram', 'revenge', 'repairExtend', 'modeSwap', 'salvo', 'escalate', 'strikeGauge', 'discount', 'structureShield', 'abilityBoost', 'transform', 'aptitudePower', 'killGrowth'];
const AREAS = ['self', 'target', 'laneAllies', 'laneEnemies', 'allAllies', 'allEnemies', 'radius', 'enemyStructure', 'ownBastion'];
const BSTATS = ['melee', 'ranged', 'speed', 'damageTaken', 'rate', 'strikePower', 'structureDamage'];
const TIERS = ['small', 'medium', 'large'];
const TRIGGERS = ['onLaunch', 'every', 'onKill', 'allyDowned', 'onLockSortie', 'onLockStructure', 'sharedTarget', 'oneSidedLock', 'lockedByMany', 'hullBelow', 'hullAbove', 'onAbility', 'onStrike', 'onRelocate', 'surge', 'bastionLost', 'guarding'];
const CONTINUOUS = ['sharedTarget', 'oneSidedLock', 'lockedByMany', 'hullAbove', 'guarding'];
const SHAPES = ['single', 'line', 'areaTarget', 'areaSelf', 'cone'];
const POINTFX = ['blast', 'shell', 'barrage', 'leap'];
const TOOLBOX = ['strikeHit', 'blast', 'cone', 'line', 'shell', 'barrage', 'leap', 'taunt', 'mark', 'stealth', 'duel', 'summon', 'weaponBreak', 'strip', 'cleanse', 'undying', 'berserk', 'barrier', 'slowField', 'ram', 'revenge', 'repairExtend', 'modeSwap', 'salvo', 'escalate', 'strikeGauge', 'discount', 'structureShield', 'abilityBoost', 'transform', 'aptitudePower', 'killGrowth'];

// ---- composition ----
const COMP_RIG = { concord: [6, 5, 3, 2, 1], dominion: [6, 6, 2, 2, 1], league: [5, 6, 3, 1, 1] };
const COMP_OP = { concord: [5, 4, 2, 1, 1], dominion: [4, 5, 2, 1, 1], league: [4, 4, 2, 2, 1] };
const countBy = (cards, f) => RAR.map((r) => cards.filter((c) => c.rarity === r && (!f || c.faction === f)).length);
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
if (!eq(countBy(rigs), [17, 17, 8, 5, 3]) || rigs.length !== 50) err(`rig counts ${countBy(rigs)} (${rigs.length})`);
if (!eq(countBy(ops), [13, 13, 6, 4, 3]) || ops.length !== 39) err(`operator counts ${countBy(ops)} (${ops.length})`);
if (tacs.length !== 12 || tacs.filter((t) => t.slot === 'main').length !== 6 || tacs.filter((t) => t.slot === 'sub').length !== 6) err('tactics must be 6 main and 6 sub');
for (const f of FAC) {
  if (!eq(countBy(rigs, f), COMP_RIG[f])) err(`${f} rigs ${countBy(rigs, f)} != ${COMP_RIG[f]}`);
  if (!eq(countBy(ops, f), COMP_OP[f])) err(`${f} operators ${countBy(ops, f)} != ${COMP_OP[f]}`);
}
const seq = (cards, prefix) => cards.forEach((c, i) => { const want = `${prefix}-${String(i + 1).padStart(3, '0')}`; if (c.id !== want) err(`id ${c.id} should be ${want}`); });
seq(rigs, 'R1'); seq(ops, 'O1'); seq(tacs, 'T1');
for (const [label, cards] of [['rig', rigs], ['operator', ops], ['tactic', tacs]]) {
  const names = new Set();
  for (const c of cards) {
    if (names.has(c.name)) err(`duplicate ${label} name ${c.name}`);
    names.add(c.name);
    if (!c.flavor || c.flavor.length > 110) err(`${c.id} flavor missing or long`);
  }
}

// ---- generic effect checks ----
const use = { effect: {}, trigger: {}, link: {} };
const bump = (m, k) => { m[k] = (m[k] || 0) + 1; };
function flat(fx) { return fx.flatMap((e) => (e.type === 'escalate' ? [e, ...e.levels.flatMap((lv) => flat(lv))] : [e])); }
function nums(fx) {
  const acc = [];
  for (const e of flat(fx)) {
    if (e.type === 'escalate') continue;
    for (const k of ['amount', 'seconds', 'radius', 'distance', 'length', 'delay', 'mult', 'count', 'hull', 'attack', 'range', 'stun', 'uses']) if (e[k] !== undefined) acc.push({ v: e[k], k, e });
  }
  return acc;
}
function checkEffects(id, fx, where) {
  if (!Array.isArray(fx) || !fx.length) { err(`${id}: ${where} needs effects`); return; }
  for (const e of flat(fx)) {
    bump(use.effect, e.type);
    if (!EFF.includes(e.type)) err(`${id}: bad effect type ${e.type}`);
    if (e.area !== undefined && !AREAS.includes(e.area)) err(`${id}: bad area ${e.area}`);
    if (e.area === 'radius' && (!e.team || !e.radius)) err(`${id}: radius area needs team and radius`);
    if (e.type === 'buff') {
      if (!BSTATS.includes(e.stat) || !TIERS.includes(e.tier) || !['boon', 'hex', 'fixed'].includes(e.kind)) err(`${id}: bad buff ${JSON.stringify(e)}`);
      if (e.kind !== 'fixed' && !(e.seconds > 0)) err(`${id}: ${e.kind} buff needs seconds`);
      if (e.kind === 'hex' && ['self', 'laneAllies', 'allAllies'].includes(e.area)) err(`${id}: hex on own side`);
      if (e.kind === 'boon' && ['target', 'laneEnemies', 'allEnemies'].includes(e.area)) err(`${id}: boon on enemies`);
    }
    if (e.type === 'stun' && !(e.seconds >= 1 && e.seconds <= 3)) err(`${id}: stun out of 1-3 s`);
    if (e.type === 'heal' && ['allEnemies', 'laneEnemies', 'enemyStructure', 'ownBastion'].includes(e.area)) err(`${id}: bad heal area`);
    if (e.type === 'summon' && !(e.count >= 1 && e.count <= 3)) err(`${id}: summon count`);
    if (['barrier', 'structureShield', 'taunt', 'mark', 'duel', 'stealth', 'undying', 'weaponBreak', 'slowField', 'poise'].includes(e.type) && !(e.seconds > 0)) err(`${id}: ${e.type} needs seconds`);
  }
}
function checkText(id, text, fx, extra = [], skipSeconds = false) {
  if (!text) { err(`${id}: text missing`); return; }
  const found = text.match(/\d+(?:\.\d+)?/g) || [];
  for (const { v, k } of nums(fx)) {
    if (skipSeconds && k === 'seconds') continue;
    if (!found.includes(String(v))) err(`${id}: number ${v} (${k}) not in text "${text}"`);
  }
  for (const v of extra) if (!found.includes(String(v))) err(`${id}: number ${v} not in text`);
  for (const e of flat(fx)) if (e.tier && !text.includes(e.tier)) err(`${id}: tier ${e.tier} not in text`);
}

// ---- rigs ----
const score = (c) => c.hp * budget.scoreWeights.hp + c.melee * budget.scoreWeights.melee + c.ranged * budget.scoreWeights.ranged + c.speed * budget.scoreWeights.speed;
const charSet = new Set(ops.map((o) => o.character));
const chassisSet = new Set(rigs.map((r) => r.chassis));
const rigSig = {}; const opSig = {};
let shieldSubs = 0, noSub = 0, noAbility = 0;
for (const c of rigs) {
  const id = c.id;
  if (!FAC.includes(c.faction) || !RAR.includes(c.rarity) || !CLASSES.includes(c.class)) err(`${id}: faction/rarity/class`);
  if (!(c.cost >= 2 && c.cost <= 5)) err(`${id} cost`);
  if (!(c.hp >= 500 && c.hp <= 2600)) err(`${id} hp ${c.hp}`);
  for (const k of ['melee', 'ranged']) if (!(c[k] >= 20 && c[k] <= 200)) err(`${id} ${k} ${c[k]}`);
  if (!(c.speed >= 30 && c.speed <= 120)) err(`${id} speed ${c.speed}`);
  for (const e of ENVS) if (!APT.includes(c.aptitude[e])) err(`${id} aptitude ${e}`);
  if (c.rarity === 'legend' && !Object.values(c.aptitude).includes('S')) err(`${id} legend needs an S`);
  const target = (budget.rig.base + budget.rig.perCost * c.cost) * budget.rarityMult.rig[c.rarity];
  const dev = Math.abs(score(c) - target) / target;
  if (dev > budget.tolerance) err(`${id} ${c.name}: score ${score(c).toFixed(1)} vs target ${target.toFixed(1)} (${(dev * 100).toFixed(1)}%)`);
  const w = c.weapons;
  if (!w || !w.main || w.main.kind === 'shield' || !(w.main.range >= 1 && w.main.range <= 4)) err(`${id} main weapon`);
  if (w.sub) {
    if (!(w.sub.range >= 1 && w.sub.range <= 4)) err(`${id} sub range`);
    if (w.sub.kind === 'shield') { shieldSubs++; if (w.sub.range !== 1) err(`${id} shield range`); }
  } else noSub++;
  if (c.class === 'marksman' && w.main.range < 3) err(`${id}: marksman main range ${w.main.range}`);
  if (c.class === 'brawler' && w.main.kind !== 'melee') err(`${id}: brawler main weapon is not melee`);
  const a = c.ability;
  if (!a) noAbility++;
  if (a) {
    checkEffects(id, a.effects, 'ability');
    if (!['manual', 'onLaunch'].includes(a.mode) || !['lock', 'point', 'anywhere', 'self'].includes(a.targeting)) err(`${id} ability mode/targeting`);
    if (a.mode === 'onLaunch' && (a.cost !== 0 || a.cooldown !== 0 || a.targeting !== 'self')) err(`${id} onLaunch ability shape`);
    if (a.mode === 'manual' && (a.cost < 2 || a.cost > 6)) err(`${id} manual ability cost`);
    if ((a.targeting === 'lock' || a.targeting === 'point') && !(a.range >= 1 && a.range <= 4)) err(`${id} ability range`);
    if ((a.targeting === 'point' || a.targeting === 'anywhere') && !flat(a.effects).some((e) => POINTFX.includes(e.type) || e.area === 'radius')) err(`${id} point ability without a point effect`);
    checkText(id, a.text, a.effects, a.range !== undefined ? [a.range] : []);
  }
  const s = c.strike;
  if (!SHAPES.includes(s.shape) || s.cost < 2 || s.cost > 5) err(`${id} strike shape/cost`);
  if (s.shape !== 'single' && s.cost < 3) err(`${id}: area/line/cone strike should cost 3+`);
  if ((s.shape === 'areaTarget' || s.shape === 'areaSelf') && !s.radius) err(`${id} area strike radius`);
  const want = 24 * Math.max(c.melee, c.ranged);
  if (s.power > want * 1.3 || s.power < want * 0.7) err(`${id} strike power ${s.power} vs ${want.toFixed(0)}`);
  if (s.effects) { checkEffects(id, s.effects, 'strike'); checkText(id + ' strike', s.text, s.effects, [s.power]); }
  if (!s.text || !s.text.includes(String(s.power))) err(`${id} strike text must state power`);
  if (s.signatureName && !s.cutIn) err(`${id} signatureName needs cutIn`);
  bump(use.effect, '_shape_' + s.shape);
  if (!(c.links.length >= 1 && c.links.length <= 2)) err(`${id} links`);
  c.links.forEach((t, i) => {
    const d = links.tags[t];
    if (!d) { err(`${id}: unknown tag ${t}`); return; }
    if (i === 0 && (d.kind !== 'banner' || d.faction !== c.faction)) err(`${id}: first link must be an own-faction banner`);
    if (i === 1 && d.kind !== 'trait') err(`${id}: second link must be a trait`);
    if (d.faction && d.faction !== c.faction) err(`${id}: tag ${t} belongs to ${d.faction}`);
  });
  if (c.signature) { rigSig[c.chassis] = c.signature; if (!charSet.has(c.signature)) err(`${id} signature ${c.signature}`); }
}
const lineNoAb = rigs.filter((r) => r.rarity === 'line' && !r.ability).length;
console.log(`Rigs with no ability: ${noAbility}/50 (line: ${lineNoAb}/17), shield carriers ${shieldSubs}, no sub weapon ${noSub}`);
if (lineNoAb < 7 || lineNoAb > 10) err('about half of line Rigs should have no ability');
if (shieldSubs < 4 || noSub < 5) err('need a few shield carriers and a few no-sub Rigs');
if (!rigs.some((r) => r.rarity === 'line' && r.cost >= 4) || !rigs.some((r) => r.rarity === 'elite' && r.cost === 2)) err('CARD-5: need line cards at cost 4-5 and elite cards at cost 2');
const prem = rigs.filter((r) => r.strike.cost === 4).length;
if (prem < 3 || prem > 8) err(`a few premium (cost 4) Strikes expected, got ${prem}`);
const byChassis = {};
for (const c of rigs) (byChassis[c.chassis] ||= []).push(c);
for (const [ch, cs] of Object.entries(byChassis)) {
  if (cs.length > 3) err(`chassis ${ch} has ${cs.length} cards`);
  if (new Set(cs.map((c) => c.faction)).size > 1) err(`chassis ${ch} spans factions`);
  if (new Set(cs.map((c) => c.rarity)).size !== cs.length) err(`chassis ${ch} repeats a rarity`);
}
for (const f of FAC) {
  const lr = rigs.filter((c) => c.faction === f && c.rarity === 'line');
  for (const cl of CLASSES) if (!lr.some((c) => c.class === cl)) err(`${f} has no line ${cl}`);
}
for (const e of ENVS) { const n = rigs.filter((c) => ['A', 'S'].includes(c.aptitude[e])).length; if (n < 10) err(`env ${e} has only ${n} specialists`); }

// ---- operators ----
const charSkill = {}, charFaction = {};
for (const c of ops) {
  const id = c.id;
  if (!FAC.includes(c.faction) || !DOCS.includes(c.doctrine)) err(`${id} faction/doctrine`);
  if (!(c.cost >= 1 && c.cost <= 3)) err(`${id} cost`);
  if (!(c.hp >= 100 && c.hp <= 2000) || !(c.melee >= 5 && c.melee <= 200) || !(c.ranged >= 5 && c.ranged <= 200) || !(c.speed >= 5 && c.speed <= 150)) err(`${id} stat range`);
  const target = (budget.operator.base + budget.operator.perCost * c.cost) * budget.rarityMult.operator[c.rarity];
  const dev = Math.abs(score(c) - target) / target;
  if (dev > budget.tolerance) err(`${id} ${c.name}: score ${score(c).toFixed(1)} vs target ${target.toFixed(1)} (${(dev * 100).toFixed(1)}%)`);
  if (charFaction[c.character] && charFaction[c.character] !== c.faction) err(`${id}: character ${c.character} changes faction`);
  charFaction[c.character] = c.faction;
  const s = c.skill;
  if (!TRIGGERS.includes(s.trigger)) err(`${id} trigger ${s.trigger}`); else bump(use.trigger, s.trigger);
  if ((s.trigger === 'hullBelow' || s.trigger === 'hullAbove') && !(s.value > 0 && s.value < 100)) err(`${id} value`);
  if (s.trigger === 'every' && !(s.seconds > 0 && s.maxStacks >= 1)) err(`${id} every params`);
  if (s.trigger === 'lockedByMany' && !(s.min >= 2)) err(`${id} lockedByMany min`);
  if (CONTINUOUS.includes(s.trigger) && s.effects.some((e) => e.type !== 'buff')) err(`${id}: continuous skill effects must be buffs`);
  checkEffects(id, s.effects, 'skill');
  const extra = [];
  for (const k of ['value', 'min']) if (s[k] !== undefined) extra.push(s[k]);
  if (s.trigger === 'every') extra.push(s.seconds, s.maxStacks);
  checkText(id, s.text, s.effects, extra, CONTINUOUS.includes(s.trigger));
  for (const e of flat(s.effects)) if (e.type === 'buff' && e.kind === 'hex' && e.area === 'allEnemies' && !['ace', 'legend'].includes(c.rarity)) err(`${id}: field-wide enemy hex below ace`);
  (charSkill[c.character] ||= []).push(c);
  if (!(c.links.length >= 1 && c.links.length <= 2)) err(`${id} links`);
  c.links.forEach((t, i) => {
    const d = links.tags[t];
    if (!d) { err(`${id}: unknown tag ${t}`); return; }
    if (i === 0 && (d.kind !== 'banner' || d.faction !== c.faction)) err(`${id}: first link must be an own-faction banner`);
    if (i === 1 && d.kind !== 'trait') err(`${id}: second link must be a trait`);
    if (d.faction && d.faction !== c.faction) err(`${id}: tag ${t} belongs to ${d.faction}`);
  });
  if (c.signature) { opSig[c.character] = c.signature; if (!chassisSet.has(c.signature)) err(`${id} signature ${c.signature}`); }
}
for (const [ch, cs] of Object.entries(charSkill)) {
  if (new Set(cs.map((c) => c.skill.trigger)).size > 1 || new Set(cs.map((c) => c.skill.name)).size > 1) err(`CARD-6: ${ch} cards must reprint one skill`);
}
for (const f of FAC) {
  const lo = ops.filter((c) => c.faction === f && c.rarity === 'line');
  for (const d of DOCS) if (!lo.some((c) => c.doctrine === d)) err(`${f} has no line ${d}`);
}
if (ops.filter((o) => o.cost === 1).length < 5) err('CARD-7: need several cost-1 Operators');
if (ops.filter((o) => o.skill.effects.some((e) => e.type === 'abilityBoost')).length < 1) err('need an abilityBoost skill');
const chars = [...charSet];
if (chars.length !== 21) err(`character count ${chars.length}`);
if (chassisSet.size !== 24) err(`chassis count ${chassisSet.size}`);
for (const [ch, fac] of [['ilya-varen', 'concord'], ['odalys-brandt', 'dominion'], ['renko-tal', 'league']]) {
  const cs = ops.filter((o) => o.character === ch);
  if (cs.length < 2 || cs[0].faction !== fac) err(`${ch} must appear at 2+ rarities in ${fac}`);
}
for (const [ch, who] of [['kestrel-zero', 'ilya-varen'], ['tarn-wall', 'odalys-brandt'], ['deepbore', 'renko-tal']]) if (rigSig[ch] !== who || opSig[who] !== ch) err(`signature ${who} <-> ${ch} missing`);
for (const [ch, who] of Object.entries(rigSig)) if (opSig[who] !== ch) err(`LINK-7: ${ch} -> ${who} is not mutual`);
for (const [who, ch] of Object.entries(opSig)) if (rigSig[ch] !== who) err(`LINK-7: ${who} -> ${ch} is not mutual`);
for (const t of TRIGGERS) if ((use.trigger[t] || 0) < 1) err(`trigger ${t} unused`);

// ---- tactics ----
let gated = 0;
for (const c of tacs) {
  if (!['main', 'sub'].includes(c.slot) || !['none', 'lane', 'point'].includes(c.target)) err(`${c.id} slot/target`);
  checkEffects(c.id, c.effects, 'tactic');
  checkText(c.id, c.text, c.effects);
  if (c.target === 'point' && !flat(c.effects).some((e) => POINTFX.includes(e.type) || e.area === 'radius')) err(`${c.id} point tactic without point effect`);
  if (c.requiresLink) { gated++; if (!links.tags[c.requiresLink] && !links.counts.some((x) => x.id === c.requiresLink)) err(`${c.id} requiresLink`); }
}
if (gated !== 2) err(`need exactly 2 link-gated Tactics, got ${gated}`);

// ---- links ----
const carriers = {};
for (const c of [...rigs, ...ops]) for (const t of c.links) (carriers[t] ||= []).push(c);
for (const [id, t] of Object.entries(links.tags)) {
  const n = (carriers[id] || []).length;
  if (n < t.threshold) err(`tag ${id}: ${n} carriers < threshold ${t.threshold}`);
  if (![2, 3, 4].includes(t.threshold)) err(`tag ${id} threshold`);
  if (id.startsWith('rivals-') && new Set((carriers[id] || []).map((c) => c.faction)).size < 2) err(`tag ${id} must span factions`);
  if (id.endsWith('-trio')) {
    if (t.effects.length !== 2) err(`trio ${id} needs two stats`);
    if (new Set((carriers[id] || []).map((c) => c.character)).size !== 3) err(`trio ${id} needs exactly three characters`);
  }
  for (const e of t.effects) if (!['hp', 'melee', 'ranged', 'speed', 'strikePower'].includes(e.stat) || !TIERS.includes(e.tier)) err(`tag ${id} effect`);
}
for (const f of FAC) { const b = Object.values(links.tags).filter((t) => t.kind === 'banner' && t.faction === f).length; if (b < 3 || b > 4) err(`${f} banners ${b}`); }
if (links.counts.length < 5) err('need several count links');
const crossTraits = Object.entries(links.tags).filter(([id, t]) => t.kind === 'trait' && !t.faction && new Set((carriers[id] || []).map((c) => c.faction)).size > 1);
if (crossTraits.length < 6) err('need several cross-faction traits');

// ---- starters ----
const rigById = Object.fromEntries(rigs.map((c) => [c.id, c]));
const opById = Object.fromEntries(ops.map((c) => [c.id, c]));
const tacById = Object.fromEntries(tacs.map((c) => [c.id, c]));
const ratios = new Set();
const lines = [];
for (const f of FAC) {
  const d = starters[f];
  if (!d) { err(`starter ${f} missing`); continue; }
  if (d.sorties.length !== 5) err(`${f} starter needs 5 sorties`);
  const rid = d.sorties.map((s) => s.rig), oid = d.sorties.map((s) => s.operator);
  if (new Set(rid).size !== 5) err(`${f} starter repeats a rig`);
  if (new Set(oid.map((x) => opById[x]?.character)).size !== 5) err(`${f} starter repeats a character`);
  for (const s of d.sorties) {
    const r = rigById[s.rig], o = opById[s.operator];
    if (!r || !o) { err(`${f} starter bad id`); continue; }
    if (r.rarity !== 'line' || o.rarity !== 'line') err(`${f} starter has a non-line card`);
    if (r.faction !== f) err(`${f} starter rig ${r.name} is not ${f}`);
  }
  if (oid.filter((x) => opById[x].faction === f).length < 3) err(`${f} starter has under 3 own-faction operators`);
  const tm = tacById[d.tactics.main], ts = tacById[d.tactics.sub];
  if (!tm || tm.slot !== 'main' || tm.rarity !== 'line') err(`${f} starter main tactic`);
  if (!ts || ts.slot !== 'sub' || ts.rarity !== 'line') err(`${f} starter sub tactic`);
  const ev = evaluate(d.sorties, rigById, opById, links);
  if (ev.active.length < 2) err(`${f} starter switches on only ${ev.active.length} link(s)`);
  const ratio = DOCS.map((x) => d.sorties.filter((s) => opById[s.operator].doctrine === x).length).join('-');
  ratios.add(ratio);
  lines.push(`${f}: roles ${ratio}, links ${ev.active.map((a) => a.name).join(', ')}, signature pairs ${ev.signatures.length}`);
}
if (ratios.size !== 3) err('starter decks must have three different role ratios');

// ---- coverage ----
for (const t of EFF) if (!use.effect[t]) err(`effect ${t} unused`);
const rareEffects = [];
for (const t of TOOLBOX) {
  let n = use.effect[t] || 0;
  if (t === 'cone') n += use.effect._shape_cone || 0;
  if (t === 'line') n += use.effect._shape_line || 0;
  if (n < 2) err(`toolbox effect ${t} used only ${n} time(s)`);
  if (n <= 2) rareEffects.push(`${t}(${n})`);
}
const strikeFx = (type) => rigs.filter((r) => (r.strike.effects || []).some((e) => e.type === type)).length;
for (const t of ['transform', 'aptitudePower', 'killGrowth', 'heal']) if (strikeFx(t) < 2) err(`strike effect ${t} used under twice`);
if (!rigs.some((r) => flat(r.ability?.effects || []).some((e) => e.type === 'strikeHit' && e.onlyIfHexed))) err('no finisher');

// ---- banned franchise words ----
const blob = JSON.stringify([rigs, ops, tacs, starters, links]).toLowerCase();
for (const w of ['gundam', 'zaku', 'amuro', 'newtype', 'chibi', 'mobile suit', 'zeon']) if (blob.includes(w)) err(`banned word "${w}" found`);

console.log('rigs', countBy(rigs).join('/'), 'operators', countBy(ops).join('/'), 'tactics', `${tacs.filter((t) => t.slot === 'main').length} main, ${tacs.filter((t) => t.slot === 'sub').length} sub`);
console.log('chassis', chassisSet.size, 'characters', chars.length, 'tags', Object.keys(links.tags).length, 'count links', links.counts.length);
console.log('rarest effects (2 or fewer uses):', rareEffects.join(' '));
console.log('triggers', JSON.stringify(use.trigger));
for (const l of lines) console.log('starter', l);
if (errors.length) { console.log(`\n${errors.length} problem(s):`); errors.forEach((e) => console.log(' - ' + e)); process.exit(1); }
console.log('check-cards: OK');
