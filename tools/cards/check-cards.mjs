// Self-check for the set 1 card data. Dependency-free. Run: node tools/cards/check-cards.mjs
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const load = (p) => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8'));
const rigs = load('src/data/cards/rigs.json');
const ops = load('src/data/cards/operators.json');
const tacs = load('src/data/cards/tactics.json');
const starters = load('src/data/cards/starters.json');
const budget = load('src/data/budget.json');

const errors = [];
const err = (m) => errors.push(m);

const RAR = ['line', 'veteran', 'elite', 'ace', 'legend'];
const FAC = ['concord', 'dominion', 'league'];
const CLASSES = ['brawler', 'marksman', 'raider'];
const DOCS = ['hunter', 'breacher', 'warden'];
const APT = ['C', 'B', 'A', 'S'];
const EFF = ['damage', 'heal', 'shield', 'buff', 'stun', 'supply', 'gauge', 'push', 'repairTime'];
const AREAS = ['self', 'target', 'laneAllies', 'laneEnemies', 'allAllies', 'allEnemies', 'radius', 'enemyStructure', 'ownBastion'];
const STATS = ['melee', 'ranged', 'speed', 'damageTaken', 'interval'];
const TRIGGERS = ['onLaunch', 'onKill', 'hullBelow', 'allyDowned', 'guarding', 'surge', 'bastionLost'];
const TARGETS_AB = ['self', 'lane', 'point'];
const TARGETS_TAC = ['none', 'lane', 'point'];

// ---- composition table (docs/spec/20-card-data.md) plus per-faction split ----
const COMP_RIG = { concord: [6, 5, 3, 2, 1], dominion: [6, 6, 2, 2, 1], league: [5, 6, 3, 1, 1] };
const COMP_OP = { concord: [5, 4, 2, 1, 1], dominion: [4, 5, 2, 1, 1], league: [4, 4, 2, 2, 1] };
const TOTAL_RIG = [17, 17, 8, 5, 3];
const TOTAL_OP = [13, 13, 6, 4, 3];
const TOTAL_TAC = [3, 3, 2, 0, 0];

function countBy(cards, f) {
  return RAR.map((r) => cards.filter((c) => c.rarity === r && (!f || c.faction === f)).length);
}
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
if (rigs.length !== 50) err(`rigs: expected 50, got ${rigs.length}`);
if (ops.length !== 39) err(`operators: expected 39, got ${ops.length}`);
if (tacs.length !== 8) err(`tactics: expected 8, got ${tacs.length}`);
if (!eq(countBy(rigs), TOTAL_RIG)) err(`rig rarity counts ${countBy(rigs)} != ${TOTAL_RIG}`);
if (!eq(countBy(ops), TOTAL_OP)) err(`operator rarity counts ${countBy(ops)} != ${TOTAL_OP}`);
if (!eq(countBy(tacs), TOTAL_TAC)) err(`tactic rarity counts ${countBy(tacs)} != ${TOTAL_TAC}`);
for (const f of FAC) {
  if (!eq(countBy(rigs, f), COMP_RIG[f])) err(`${f} rigs ${countBy(rigs, f)} != ${COMP_RIG[f]}`);
  if (!eq(countBy(ops, f), COMP_OP[f])) err(`${f} operators ${countBy(ops, f)} != ${COMP_OP[f]}`);
}

// ---- ids ----
const seq = (cards, prefix) => cards.forEach((c, i) => { const want = `${prefix}-${String(i + 1).padStart(3, '0')}`; if (c.id !== want) err(`id ${c.id} should be ${want}`); });
seq(rigs, 'R1'); seq(ops, 'O1'); seq(tacs, 'T1');
for (const [label, cards] of [['rig', rigs], ['operator', ops], ['tactic', tacs]]) {
  const names = new Set();
  for (const c of cards) { if (names.has(c.name)) err(`duplicate ${label} name ${c.name}`); names.add(c.name); if (c.set !== 1) err(`${c.id} set != 1`); if (!c.flavor || c.flavor.length > 110) err(`${c.id} flavor missing or long`); }
}

// ---- numbers in effects must appear in text ----
function numsIn(o, acc = []) {
  if (Array.isArray(o)) o.forEach((x) => numsIn(x, acc));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) {
    if (['amount', 'seconds', 'radius', 'distance', 'mult'].includes(k)) acc.push(v);
    else numsIn(v, acc);
  }
  return acc;
}
function textHasNumbers(id, text, nums) {
  const found = (text.match(/\d+(?:\.\d+)?/g) || []);
  for (const n of nums) if (!found.includes(String(n))) err(`${id}: number ${n} not in text "${text}"`);
}
function checkEffects(id, fx, ctx) {
  if (!Array.isArray(fx) || !fx.length) { err(`${id}: ${ctx} needs effects`); return; }
  for (const e of fx) {
    if (!EFF.includes(e.type)) err(`${id}: bad effect type ${e.type}`);
    if (!AREAS.includes(e.area)) err(`${id}: bad area ${e.area}`);
    if (e.area === 'radius' && (!e.team || !e.radius)) err(`${id}: radius area needs team and radius`);
    if (e.type === 'buff' && !STATS.includes(e.stat)) err(`${id}: bad buff stat ${e.stat}`);
    if (e.type === 'buff' && !(e.mult > 0 && e.seconds > 0)) err(`${id}: buff needs mult and seconds`);
    if (e.type === 'shield' && !(e.amount > 0 && e.seconds > 0)) err(`${id}: shield needs amount and seconds`);
    if (e.type === 'stun' && !(e.seconds >= 1 && e.seconds <= 3)) err(`${id}: stun out of 1-3 s`);
    if (['damage', 'heal', 'supply', 'gauge'].includes(e.type) && !(e.amount > 0)) err(`${id}: ${e.type} needs amount`);
    if (e.type === 'push' && !(e.distance > 0)) err(`${id}: push needs distance`);
    if (e.type === 'repairTime' && !(e.seconds > 0)) err(`${id}: repairTime needs seconds`);
    if (e.type === 'heal' && ['allEnemies', 'laneEnemies', 'enemyStructure'].includes(e.area)) err(`${id}: heal on enemy area`);
    if (e.type === 'buff' && (e.mult < 0.5 || e.mult > 2)) err(`${id}: buff mult out of 0.5-2`);
  }
}

const use = { effect: {}, trigger: {}, link: {}, area: {} };
const bump = (m, k) => { m[k] = (m[k] || 0) + 1; };
const countFx = (fx) => fx.forEach((e) => { bump(use.effect, e.type); bump(use.area, e.area); });
const linkKind = (l) => (l.when.factionCount ? 'factionCount' : l.when.partner ? 'partner' : l.when.sameSortie ? 'sameSortie' : 'bad');

// ---- rigs ----
const chassisSet = new Set(rigs.map((r) => r.chassis));
const characterSet = new Set(ops.map((o) => o.character));
function checkLink(id, l) {
  if (!l) return;
  const k = linkKind(l); bump(use.link, k);
  if (k === 'bad') err(`${id}: bad link when`);
  if (k === 'factionCount' && (!FAC.includes(l.when.factionCount.faction) || !(l.when.factionCount.min >= 2 && l.when.factionCount.min <= 5))) err(`${id}: bad factionCount`);
  if (k === 'partner' || k === 'sameSortie') { const ref = l.when[k]; if (!chassisSet.has(ref) && !characterSet.has(ref)) err(`${id}: link ref ${ref} is no chassis or character`); }
  if (!l.stats || !Object.keys(l.stats).length) err(`${id}: link has no stats`);
  for (const [s, v] of Object.entries(l.stats || {})) { if (!['hp', 'melee', 'ranged', 'speed'].includes(s) || !(v > 0 && v <= 20)) err(`${id}: bad link stat ${s}=${v}`); }
}
const score = (c) => c.hp * budget.scoreWeights.hp + c.melee * budget.scoreWeights.melee + c.ranged * budget.scoreWeights.ranged + c.speed * budget.scoreWeights.speed;
for (const c of rigs) {
  if (!FAC.includes(c.faction)) err(`${c.id} faction`);
  if (!RAR.includes(c.rarity)) err(`${c.id} rarity`);
  if (!CLASSES.includes(c.class)) err(`${c.id} class`);
  if (!(c.cost >= 2 && c.cost <= 5)) err(`${c.id} cost`);
  if (!(c.hp >= 500 && c.hp <= 2200)) err(`${c.id} hp ${c.hp}`);
  for (const k of ['melee', 'ranged']) if (!(c[k] >= 20 && c[k] <= 140)) err(`${c.id} ${k} ${c[k]}`);
  if (!(c.speed >= 30 && c.speed <= 110)) err(`${c.id} speed ${c.speed}`);
  for (const e of ['orbit', 'ground', 'storm']) if (!APT.includes(c.aptitude[e])) err(`${c.id} aptitude ${e}`);
  if (c.rarity === 'legend' && !Object.values(c.aptitude).includes('S')) err(`${c.id} legend needs an S`);
  if (c.rarity === 'line' && Object.values(c.aptitude).includes('S')) err(`${c.id} line card with S`);
  const target = (budget.rig.base + budget.rig.perCost * c.cost) * budget.rarityMult[c.rarity];
  const dev = Math.abs(score(c) - target) / target;
  if (dev > budget.tolerance) err(`${c.id} ${c.name}: score ${score(c).toFixed(1)} vs target ${target.toFixed(1)} (${(dev * 100).toFixed(1)}%)`);
  const a = c.ability;
  if (!(a.cost >= 1 && a.cost <= 4) || !(a.cooldown >= 8 && a.cooldown <= 25) || !TARGETS_AB.includes(a.target)) err(`${c.id} ability numbers/target`);
  checkEffects(c.id, a.effects, 'ability'); countFx(a.effects);
  textHasNumbers(c.id, a.text, numsIn(a.effects));
  for (const e of a.effects) if (e.type === 'damage' && e.area === 'radius') { const atk = Math.max(c.melee, c.ranged); if (e.amount < atk * 1.9 || e.amount > atk * 4.1) err(`${c.id}: area damage ${e.amount} vs attack ${atk}`); }
  for (const e of a.effects) { if (e.type === 'heal' && (e.amount < 150 || e.amount > 400)) err(`${c.id} heal ${e.amount}`); if (e.type === 'shield' && (e.amount < 150 || e.amount > 500)) err(`${c.id} shield ${e.amount}`); if (e.type === 'buff' && e.mult > 1 && (e.mult < 1.15 || e.mult > 1.6)) err(`${c.id} buff ${e.mult}`); }
  const atk = Math.max(c.melee, c.ranged);
  const wantPower = 6 * atk * budget.rarityMult[c.rarity];
  if (c.strike.power > wantPower * 1.05 || c.strike.power < wantPower * 0.7) err(`${c.id} strike power ${c.strike.power} vs ${wantPower.toFixed(0)}`);
  if (c.strike.effects.length) { checkEffects(c.id, c.strike.effects, 'strike'); countFx(c.strike.effects); }
  checkLink(c.id, c.link);
  for (const k of ['name', 'chassis']) if (!c[k]) err(`${c.id} missing ${k}`);
}
// chassis consistency
const byChassis = {};
for (const c of rigs) (byChassis[c.chassis] ||= []).push(c);
for (const [ch, cs] of Object.entries(byChassis)) {
  if (cs.length > 3) err(`chassis ${ch} has ${cs.length} cards`);
  if (new Set(cs.map((c) => c.faction)).size > 1) err(`chassis ${ch} spans factions`);
  if (new Set(cs.map((c) => c.rarity)).size !== cs.length) err(`chassis ${ch} repeats a rarity`);
}
for (const f of FAC) {
  const lineRigs = rigs.filter((c) => c.faction === f && c.rarity === 'line');
  for (const cl of CLASSES) if (!lineRigs.some((c) => c.class === cl)) err(`${f} has no line ${cl}`);
  if (rigs.filter((c) => c.faction === f && c.rarity === 'legend').length !== 1) err(`${f} needs one legend rig`);
}

// ---- operators ----
const charFaction = {};
for (const c of ops) {
  if (!FAC.includes(c.faction)) err(`${c.id} faction`);
  if (!DOCS.includes(c.doctrine)) err(`${c.id} doctrine`);
  if (!(c.cost >= 1 && c.cost <= 3)) err(`${c.id} cost`);
  const target = (budget.operator.base + budget.operator.perCost * c.cost) * budget.rarityMult[c.rarity];
  const dev = Math.abs(score(c) - target) / target;
  if (dev > budget.tolerance) err(`${c.id} ${c.name}: score ${score(c).toFixed(1)} vs target ${target.toFixed(1)} (${(dev * 100).toFixed(1)}%)`);
  if (charFaction[c.character] && charFaction[c.character] !== c.faction) err(`${c.id}: character ${c.character} changes faction`);
  charFaction[c.character] = c.faction;
  const s = c.skill;
  if (!TRIGGERS.includes(s.trigger)) err(`${c.id} trigger ${s.trigger}`); else bump(use.trigger, s.trigger);
  if (s.trigger === 'hullBelow' && !(s.value > 0 && s.value < 100)) err(`${c.id} hullBelow value`);
  if (s.trigger !== 'hullBelow' && s.value !== undefined) err(`${c.id} stray value`);
  if (s.trigger === 'guarding' && s.effects.some((e) => e.type !== 'buff')) err(`${c.id} guarding effects must be buffs`);
  checkEffects(c.id, s.effects, 'skill'); countFx(s.effects);
  textHasNumbers(c.id, s.text, [...numsIn(s.effects), ...(s.value !== undefined ? [s.value] : [])]);
  for (const e of s.effects) { if (e.type === 'heal' && (e.amount < 100 || e.amount > 400)) err(`${c.id} heal ${e.amount}`); if (e.type === 'shield' && (e.amount < 150 || e.amount > 500)) err(`${c.id} shield ${e.amount}`); }
  checkLink(c.id, c.link);
}
for (const f of FAC) {
  const lineOps = ops.filter((c) => c.faction === f && c.rarity === 'line');
  for (const d of DOCS) if (!lineOps.some((c) => c.doctrine === d)) err(`${f} has no line ${d}`);
  if (ops.filter((c) => c.faction === f && c.rarity === 'legend').length !== 1) err(`${f} needs one legend operator`);
}
const chars = [...characterSet];
if (chars.length < 20 || chars.length > 24) err(`character count ${chars.length}`);
if (chassisSet.size < 22 || chassisSet.size > 26) err(`chassis count ${chassisSet.size}`);
// named characters from the setting doc, each at more than one rarity
for (const [ch, fac] of [['ilya-varen', 'concord'], ['odalys-brandt', 'dominion'], ['renko-tal', 'league']]) {
  const cs = ops.filter((o) => o.character === ch);
  if (cs.length < 2 || cs[0].faction !== fac) err(`${ch} must appear at 2+ rarities in ${fac}`);
}
if (!rigs.some((r) => r.name === 'Kestrel Zero' && r.faction === 'concord')) err('Kestrel Zero missing');
if (rigs.filter((r) => r.name.startsWith('Kestrel')).length < 3) err('Kestrel needs 3 cards');
// aptitude spread: specialists for each environment
for (const e of ['orbit', 'ground', 'storm']) {
  const n = rigs.filter((c) => ['A', 'S'].includes(c.aptitude[e])).length;
  if (n < 12) err(`env ${e} has only ${n} specialists`);
}

// ---- tactics ----
for (const c of tacs) {
  if (!TARGETS_TAC.includes(c.target)) err(`${c.id} target`);
  checkEffects(c.id, c.effects, 'tactic'); countFx(c.effects);
  textHasNumbers(c.id, c.text, numsIn(c.effects));
  for (const e of c.effects) {
    if (c.target === 'none' && !['allAllies', 'allEnemies', 'self'].includes(e.area)) err(`${c.id} none-target with area ${e.area}`);
    if (c.target === 'point' && e.area !== 'radius') err(`${c.id} point-target needs radius`);
  }
}

// ---- coverage ----
for (const t of EFF) if ((use.effect[t] || 0) < 3) err(`effect ${t} used only ${use.effect[t] || 0} times`);
for (const t of TRIGGERS) if ((use.trigger[t] || 0) < 3) err(`trigger ${t} used only ${use.trigger[t] || 0} times`);
for (const k of ['factionCount', 'partner', 'sameSortie']) if ((use.link[k] || 0) < 3) err(`link ${k} used only ${use.link[k] || 0} times`);

// ---- starters (DECK-1..3) ----
const rigById = Object.fromEntries(rigs.map((c) => [c.id, c]));
const opById = Object.fromEntries(ops.map((c) => [c.id, c]));
const tacById = Object.fromEntries(tacs.map((c) => [c.id, c]));
for (const f of FAC) {
  const d = starters[f];
  if (!d) { err(`starter ${f} missing`); continue; }
  if (d.sorties.length !== 5) err(`${f} starter needs 5 sorties`);
  if (d.tactics.length < 1 || d.tactics.length > 2) err(`${f} starter needs 1-2 tactics`);
  if (new Set(d.tactics).size !== d.tactics.length) err(`${f} starter repeats a tactic`);
  const rigIds = d.sorties.map((s) => s.rig), opIds = d.sorties.map((s) => s.operator);
  if (new Set(rigIds).size !== rigIds.length) err(`${f} starter repeats a rig id`);
  if (new Set(opIds.map((id) => opById[id]?.character)).size !== opIds.length) err(`${f} starter repeats a character`);
  for (const s of d.sorties) {
    const r = rigById[s.rig], o = opById[s.operator];
    if (!r || !o) { err(`${f} starter bad id ${s.rig}/${s.operator}`); continue; }
    if (r.rarity !== 'line' || o.rarity !== 'line') err(`${f} starter has a non-line card`);
    if (r.faction !== f) err(`${f} starter rig ${r.name} is not ${f}`);
  }
  for (const t of d.tactics) if (!tacById[t] || tacById[t].rarity !== 'line') err(`${f} starter tactic ${t} not a line tactic`);
  const own = opIds.filter((id) => opById[id].faction === f).length;
  if (own < 4) err(`${f} starter has only ${own} own-faction operators`);
}

// ---- banned words and privacy ----
const blob = JSON.stringify([rigs, ops, tacs, starters]).toLowerCase();
for (const w of ['gundam', 'zaku', 'char ', 'amuro', 'newtype', 'chibi', 'mobile suit', 'federation', 'zeon']) if (blob.includes(w)) err(`banned/franchise word "${w}" found`);

console.log('rigs', countBy(rigs).join('/'), 'operators', countBy(ops).join('/'), 'tactics', countBy(tacs).join('/'));
console.log('chassis', chassisSet.size, 'characters', chars.length);
console.log('effects', JSON.stringify(use.effect));
console.log('triggers', JSON.stringify(use.trigger));
console.log('links', JSON.stringify(use.link));
if (errors.length) { console.log(`\n${errors.length} problem(s):`); errors.forEach((e) => console.log(' - ' + e)); process.exit(1); }
console.log('check-cards: OK');
