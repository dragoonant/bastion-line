// One-off, mechanical conversion of the set-1 card files from the v0.1 shapes to the v0.2 shapes
// (docs/spec/20-card-data.md). Idempotent: files already in v0.2 shape (rig.weapons present) are left alone.
// Run: node tools/cards/migrate-v1-to-v2.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const rd = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'))
const wr = (p, v) => writeFileSync(join(root, p), JSON.stringify(v, null, 2) + '\n')
const rigs = rd('src/data/cards/rigs.json'), ops = rd('src/data/cards/operators.json'), tacs = rd('src/data/cards/tactics.json'), starters = rd('src/data/cards/starters.json')
if (rigs[0].weapons) { console.log('already migrated'); process.exit(0) }

const STRIKE_POWER_SCALE = 4        // STRIKE-6 multiplies power by strike.scale 0.25; x4 keeps v0.1 Strike damage
const OP_STAT_SCALE = 2.5           // CARD-6: Operators carry Rig-scale stats
const sec = (s) => (s <= 25 ? 20 : s <= 35 ? 30 : 40)
const tierOf = (m) => { const r = m >= 1 ? m : 1 / m; return r < 1.15 ? 'small' : r < 1.275 ? 'medium' : 'large' }
const good = (stat, m) => (stat === 'damageTaken' || stat === 'interval' ? m < 1 : m > 1)

function effect(e) {
  const o = { ...e }
  if (e.type === 'buff') {
    const stat = e.stat === 'interval' ? 'rate' : e.stat
    const kind = good(e.stat, e.mult) ? 'boon' : 'hex'
    const { mult, ...rest } = o
    return { ...rest, stat, tier: tierOf(mult), kind, seconds: sec(e.seconds ?? 20) }
  }
  if (e.type === 'shield') { const { type, ...rest } = o; return { type: 'barrier', ...rest } }
  if (e.type === 'gauge') return { type: 'strikeGauge', amount: Math.round((e.amount / 100) * 2 * 100) / 100 }
  if (e.type === 'heal' && e.area === 'ownBastion') return { type: 'structureShield', mult: 0.7, seconds: 12 }
  return o
}

// ---- describing effects in words (CARD-8: tiers and durations, no raw multipliers) ----
const SUBJ = { self: 'this Sortie', target: 'the target', laneAllies: 'friendly Sorties in the lane', laneEnemies: 'enemy Sorties in the lane', allAllies: 'all friendly Sorties', allEnemies: 'all enemy Sorties', enemyStructure: 'the enemy structure in front', ownBastion: 'the friendly Bastion' }
const subj = (e) => (e.area === 'radius' ? `${e.team === 'ally' ? 'friendly' : 'enemy'} Sorties within ${e.radius} of the point` : SUBJ[e.area ?? 'self'])
const STAT = { melee: 'melee', ranged: 'ranged', speed: 'speed', damageTaken: 'damage taken', rate: 'attack rate', strikePower: 'Strike power', structureDamage: 'structure damage' }
function say(e) {
  switch (e.type) {
    case 'damage': return `Deal ${e.amount} damage to ${subj(e)}.`
    case 'heal': return `Heal ${subj(e)} for ${e.amount}.`
    case 'buff': return `${cap(subj(e))}: ${STAT[e.stat]}, ${e.tier} ${e.kind}, for ${e.seconds} s.`
    case 'barrier': return `Give ${subj(e)} a barrier of ${e.amount} for ${e.seconds} s.`
    case 'stun': return `Stun ${subj(e)} for ${e.seconds} s.`
    case 'supply': return `Gain ${e.amount} Supply.`
    case 'push': return `Push ${subj(e)} back ${e.distance}.`
    case 'repairTime': return `Downed friendly Sorties return ${e.seconds} s sooner.`
    case 'strikeGauge': return `Gain ${e.amount} Strike segment${e.amount === 1 ? '' : 's'}.`
    case 'structureShield': return `Friendly structures take ${Math.round((1 - e.mult) * 100)}% less damage for ${e.seconds} s.`
    default: return `${e.type}.`
  }
}
const cap = (s) => s[0].toUpperCase() + s.slice(1)
const sayAll = (es) => es.map(say).join(' ')
const TRIG = { onLaunch: 'On launch', onKill: 'When this Sortie downs an enemy', allyDowned: 'When a friendly Sortie in the lane is downed', surge: 'When Surge begins', bastionLost: 'When a friendly Bastion falls', guarding: 'While at its post' }

// ---- links ----
const tags = {}, counts = []
const BANNERS = { concord: ['Aurel Vanguard', 'Aurel Escort'], dominion: ['Karst Wall', 'Karst Reserve'], league: ['Vesper Raiders', 'Vesper Salvagers'] }
const bannerFx = [{ stat: 'speed', tier: 'small' }, { stat: 'hp', tier: 'small' }]
const bannerId = (f, i) => `${f}-${i ? 'second' : 'first'}`
for (const f of Object.keys(BANNERS)) for (const i of [0, 1]) tags[bannerId(f, i)] = { name: BANNERS[f][i], kind: 'banner', faction: f, threshold: 3, text: `Cards of this banner: ${i ? 'hull' : 'speed'} one small tier up while 3 or more in the deck carry it.`, effects: [bannerFx[i]] }
const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
const traitOf = new Map()   // card id -> trait tag
const traitFx = (stats) => Object.entries(stats).map(([stat, v]) => ({ stat, tier: v >= 10 ? 'medium' : 'small' }))
function giveTrait(card, tag) { if (!traitOf.has(card.id)) traitOf.set(card.id, tag) }
function carriersOf(name) { return [...rigs.filter((r) => r.chassis === name), ...ops.filter((o) => o.character === name)] }
for (const c of [...rigs, ...ops]) {
  const l = c.link
  if (!l) continue
  const own = c.chassis ?? c.character
  if (l.when.factionCount) continue
  const other = l.when.partner ?? l.when.sameSortie
  const id = [own, other].sort().join('-')
  if (!tags[id]) tags[id] = { name: l.name, kind: 'trait', threshold: 2, text: `Cards of this link: ${traitFx(l.stats).map((e) => `${e.stat === 'hp' ? 'hull' : e.stat} ${e.tier} tier up`).join(', ')} while 2 or more in the deck carry it.`, effects: traitFx(l.stats) }
  for (const k of carriersOf(own)) giveTrait(k, id)
  for (const k of carriersOf(other)) giveTrait(k, id)
}
const banner = (c) => bannerId(c.faction, hash(c.chassis ?? c.character) & 1)
const linksFor = (c) => (traitOf.has(c.id) ? [banner(c), traitOf.get(c.id)] : [banner(c)])
counts.push(
  { id: 'two-wardens', name: 'Double Dome', text: 'Two or more Wardens in the deck: Bastion guns one medium tier up.', when: { doctrine: 'warden', min: 2 }, apply: { to: 'bastionGuns', tier: 'medium' } },
  { id: 'three-breachers', name: 'Salvage Crews', text: 'Three or more Breachers in the deck: repair takes 5 s less.', when: { doctrine: 'breacher', min: 3 }, apply: { to: 'repair', amount: 5 } },
  { id: 'two-raiders', name: 'Wolf Pack', text: 'Two or more raiders in the deck: raiders get melee one small tier up.', when: { class: 'raider', min: 2 }, apply: { to: 'sorties', filter: { class: 'raider' }, stat: 'melee', tier: 'small' } },
)

// ---- rigs ----
const WEAP = {
  brawler: (r) => ({ main: { kind: 'melee', range: 1 }, ...(r.hp >= 1300 ? { sub: { kind: 'shield', range: 1 } } : {}) }),
  marksman: () => ({ main: { kind: 'ranged', range: 4 }, sub: { kind: 'melee', range: 1 } }),
  raider: () => ({ main: { kind: 'ranged', range: 2 }, sub: { kind: 'melee', range: 1 } }),
}
const sigOfRig = new Map(), sigOfOp = new Map()
const charSet = new Set(ops.map((o) => o.character)), chasSet = new Set(rigs.map((r) => r.chassis))
for (const c of rigs) if (c.link?.when.sameSortie && charSet.has(c.link.when.sameSortie)) sigOfRig.set(c.chassis, c.link.when.sameSortie)
for (const c of ops) if (c.link?.when.sameSortie && chasSet.has(c.link.when.sameSortie)) sigOfOp.set(c.character, c.link.when.sameSortie)
const newRigs = rigs.map((r) => {
  const { link, ability, strike, aptitude, ...rest } = r
  const out = { ...rest, aptitude: { ...aptitude, deep: 'B' }, weapons: WEAP[r.class](r) }
  const ab = {
    name: ability.name, mode: 'manual', targeting: ability.target === 'point' ? 'point' : 'self', cost: ability.cost, cooldown: ability.cooldown,
    ...(ability.target === 'point' ? { range: 4 } : {}), effects: ability.effects.map(effect),
  }
  out.ability = { name: ab.name, text: sayAll(ab.effects), ...ab }
  const se = (strike.effects ?? []).map(effect)
  out.strike = { name: strike.name, text: `Power ${strike.power * STRIKE_POWER_SCALE}.${se.length ? ' ' + sayAll(se) : ''}`, cost: 2, shape: 'single', power: strike.power * STRIKE_POWER_SCALE, ...(se.length ? { effects: se } : {}) }
  out.links = linksFor(r)
  const sig = sigOfRig.get(r.chassis); if (sig) out.signature = sig
  return out
})
// ---- operators ----
const newOps = ops.map((o) => {
  const { link, skill, hp, melee, ranged, speed, ...rest } = o
  const eff = skill.effects.map(effect)
  const sk = { name: skill.name, trigger: skill.trigger, ...(skill.value !== undefined ? { value: skill.value } : {}), ...(skill.once ? { once: true } : {}), effects: eff }
  const pre = skill.trigger === 'hullBelow' ? `When hull falls below ${skill.value}%` : TRIG[skill.trigger]
  const out = { ...rest, hp: Math.round(hp * OP_STAT_SCALE), melee: Math.round(melee * OP_STAT_SCALE), ranged: Math.round(ranged * OP_STAT_SCALE), speed: Math.round(speed * OP_STAT_SCALE),
    skill: { name: sk.name, text: `${pre}: ${sayAll(eff)}`, ...sk }, links: linksFor(o) }
  const sig = sigOfOp.get(o.character); if (sig) out.signature = sig
  return out
})
// ---- tactics ----
const newTacs = tacs.map((t, i) => {
  const eff = t.effects.map(effect)
  return { ...t, slot: i % 2 === 0 ? 'main' : 'sub', text: sayAll(eff), effects: eff }
})
const slotOf = Object.fromEntries(newTacs.map((t) => [t.id, t.slot]))
const newStarters = {}
for (const [k, d] of Object.entries(starters)) {
  const tactics = {}
  for (const id of d.tactics) if (!tactics[slotOf[id]]) tactics[slotOf[id]] = id
  newStarters[k] = { ...d, tactics }
}
// ---- data files ----
const budget = {
  tolerance: 0.08,
  scoreWeights: { hp: 0.1, melee: 1, ranged: 1, speed: 0.5 },
  rig: { base: 80, perCost: 50 },
  operator: { base: 50, perCost: 62.5 },
  rarityMult: { rig: { line: 1, veteran: 1.08, elite: 1.16, ace: 1.26, legend: 1.38 }, operator: { line: 1, veteran: 1.08, elite: 1.16, ace: 1.26, legend: 1.38 } },
  design: { rig: { line: 1, veteran: 1.25, elite: 1.7, ace: 2.1, legend: 2.3 }, operator: { line: 1, veteran: 1.1, elite: 1.5, ace: 1.95, legend: 1.9 } },
}
wr('src/data/cards/rigs.json', newRigs); wr('src/data/cards/operators.json', newOps); wr('src/data/cards/tactics.json', newTacs); wr('src/data/cards/starters.json', newStarters)
wr('src/data/links.json', { tags, counts }); wr('src/data/budget.json', budget)
console.log(`migrated ${newRigs.length} rigs, ${newOps.length} operators, ${newTacs.length} tactics; ${Object.keys(tags).length} link tags, ${counts.length} count links`)
