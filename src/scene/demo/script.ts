import type { AbilityKind, Env, Faction, Lane, RigClass, SceneDeployable, SceneEvent, SceneFrame, SceneSortie, SceneStructure, Side, SortieState, Doctrine } from '../types'
import operatorPortraits from '../../../public/art/operators/manifest.json'

/**
 * A deterministic, hand-authored 92 second fake match (no engine). Frames at 10 Hz plus events.
 * Everything the scene can show is exercised here: launches from both carriers into both lanes,
 * all three classes, crits, one ability of each kind, a shield, a stun, a heal, a Warden holding at
 * a Bastion, a Bastion falling, the Carrier exposed, Surge, two Strikes (one perfect, one braced),
 * downed units (each death sequence, kill-cam and retreat card) and a destroyed Carrier. The depth pass adds: a guarded Bastion (dome + link, shots
 * deflected), a taunt, a mark, a stealth launch with a reveal and a leap, a deployed turret and drone, a
 * piercing line, a cone, the shared Strike gauge and the two-sided Strike hold.
 */
export const DEMO_DURATION = 92
export const FRAME_DT = 0.1

type KF = [number, number][]
interface Actor {
  id: string; side: Side; lane: Lane; cls: RigClass; faction: Faction; chassis: string; doctrine: Doctrine
  launch: number; down?: number; hp: number
  pilot?: string
  path: KF
  gauge?: KF; shield?: KF
  states?: [number, number, SortieState][]
  stealth?: [number, number][]
  marked?: [number, number][]
  /** placed launch: landing pos 0..1 from the owner's Carrier line, sideways -1..1, flight seconds */
  place?: { pos: number; lat: number; eta: number }
}
interface Duel { src: string; tgt: string; t0: number; t1: number; every: number; amount: number; weapon?: 'melee' | 'ranged'; critEvery?: number }
interface StructDuel { src: string; tgt: string; t0: number; t1: number; every: number; total: number; weapon: 'melee' | 'ranged'; critEvery?: number; deflected?: boolean }

const A = (o: Partial<Actor> & Pick<Actor, 'id' | 'cls' | 'lane' | 'chassis' | 'launch' | 'hp' | 'path'>): Actor =>
  ({ side: 'A', faction: 'concord', doctrine: 'hunter', ...o })
const B = (o: Partial<Actor> & Pick<Actor, 'id' | 'cls' | 'lane' | 'chassis' | 'launch' | 'hp' | 'path'>): Actor =>
  ({ side: 'B', faction: 'dominion', doctrine: 'hunter', ...o })

/** the Operator portrait for a demo pilot name ("'Cinder' Vey Marrick" -> vey-marrick.png), for the retreat card */
const PORTRAITS = operatorPortraits as Record<string, string>
const portraitOf = (pilot?: string): string | undefined => {
  const key = pilot?.replace(/'[^']*'/g, '').trim().toLowerCase().replace(/\s+/g, '-')
  const file = key ? PORTRAITS[key] : undefined
  return file ? `${import.meta.env?.BASE_URL ?? '/'}art/operators/${file}` : undefined
}
const BASE: Actor[] = [
  A({ id: 'A-kestrel', pilot: 'Ilya Varen', cls: 'marksman', lane: 1, chassis: 'kestrel', launch: 2, hp: 2200, path: [[2, 6], [8, 38], [90, 38]], gauge: [[2, 0], [33, 100], [33.05, 0], [90, 70]], shield: [[0, 0]] }),
  A({ id: 'A-mistral', pilot: 'Maren Solvik', cls: 'brawler', lane: 0, chassis: 'mistral', launch: 3, hp: 3600, path: [[3, 6], [9, 49], [22.5, 49], [26, 62], [31, 62], [32.5, 75], [47, 75], [49, 96], [90, 96]], gauge: [[3, 0], [60, 60], [90, 60]] }),
  A({ id: 'A-swift', pilot: 'Thora Ekdal', cls: 'raider', lane: 1, chassis: 'swift', launch: 9, down: 68, hp: 1800, path: [[9, 6], [15, 50], [90, 50]] }),
  A({ id: 'A-aegis', pilot: 'Livia Corvane', cls: 'brawler', lane: 1, chassis: 'aegis', launch: 36, hp: 3000, path: [[36, 6], [47, 65], [90, 65]], doctrine: 'hunter' }),
  A({ id: 'A-wraith', pilot: 'Selene Arkos', cls: 'raider', lane: 1, chassis: 'wraith', launch: 5, hp: 1700, path: [[5, 6], [12, 30], [22, 44], [24, 44], [25, 58], [90, 58]], stealth: [[5, 22]], states: [[24, 25, 'relocating']] }),
  B({ id: 'B-basalt', pilot: 'Bohdan Krall', cls: 'brawler', lane: 0, chassis: 'basalt', launch: 3.5, down: 20.2, hp: 2600, path: [[3.5, 94], [9, 55], [21, 55]] }),
  B({ id: 'B-rampart', pilot: 'Wenzel Hroch', cls: 'marksman', lane: 1, chassis: 'rampart', launch: 4, down: 35.1, hp: 2000, path: [[4, 94], [9, 66], [40, 66]], shield: [[0, 0], [12, 0], [12.4, 70], [20, 20], [22, 0]], marked: [[10.4, 35]] }),
  B({ id: 'B-jackal', pilot: "'Cinder' Vey Marrick", cls: 'raider', lane: 1, chassis: 'jackal', launch: 8, hp: 2100, faction: 'league', path: [[8, 94], [15, 58], [90, 58]], states: [[19, 22, 'stunned'], [60, 62, 'strikeWindup']], gauge: [[8, 0], [60, 100], [60.05, 0], [90, 40]] }),
  B({ id: 'B-auger', pilot: "'Sprat' Joss Harrow", cls: 'marksman', lane: 0, chassis: 'auger', launch: 12, down: 30.6, hp: 1700, faction: 'league', path: [[12, 94], [17, 68], [40, 68]] }),
  B({ id: 'B-bulwark', pilot: 'Odalys Brandt', cls: 'brawler', lane: 1, chassis: 'bulwark', launch: 6, hp: 3200, doctrine: 'warden', path: [[6, 94], [9, 72], [90, 72]] }),
  // placed launches: a deep-forward drop that is punished, and a defender dropped just short of a Bastion
  A({ id: 'A-lancer', pilot: 'Caius Merrow', cls: 'raider', lane: 0, chassis: 'gannet', launch: 4, down: 10.6, hp: 1500, path: [[4, 72], [90, 72]], place: { pos: 0.72, lat: -0.35, eta: 1.7 } }),
  A({ id: 'A-guard', pilot: 'Orrin Halvard', cls: 'brawler', lane: 0, chassis: 'mistral', launch: 44.5, hp: 2800, path: [[44.5, 31], [90, 31]], place: { pos: 0.31, lat: 0.3, eta: 1.8 } }),
  B({ id: 'B-magpie', pilot: "'Magpie' Renko Tal", cls: 'brawler', lane: 0, chassis: 'magpie', launch: 36, down: 76, hp: 1900, faction: 'league', path: [[36, 94], [41, 60], [47, 28], [50, 25], [90, 25]] }),
]

/** casting: every actor gets a real chassis, its class and its faction palette (no stand-in box machines) */
export type Match = 'dominion' | 'league' | 'dominion2' | 'league2'
export const MATCHES: Match[] = ['dominion', 'league', 'dominion2', 'league2']
const CLASS_OF: Record<string, RigClass> = {
  kestrel: 'marksman', mistral: 'brawler', gannet: 'raider', rampart: 'brawler', barbican: 'marksman', flint: 'marksman', auger: 'brawler', jackal: 'raider', gimlet: 'raider',
  // the rest follow the card table
  harrier: 'raider', tern: 'marksman', zephyr: 'marksman', albatross: 'brawler', 'kestrel-zero': 'raider', basalt: 'brawler', redoubt: 'marksman', scarp: 'raider',
  granite: 'brawler', 'tarn-wall': 'brawler', mattock: 'brawler', weasel: 'raider', cutworm: 'marksman', rivet: 'brawler', deepbore: 'brawler',
}
/** chassis whose kit is a melee weapon: they close in and use the melee clip */
const MELEE_KIT = new Set(['gannet', 'auger', 'gimlet', 'deepbore', 'basalt', 'granite', 'mattock', 'rivet', 'tarn-wall'])
/** per actor, the chassis it wears in each match; between the four matches all 24 chassis appear */
const CAST: Record<string, Record<Match, string>> = {
  'A-kestrel': { dominion: 'kestrel', league: 'kestrel', dominion2: 'harrier', league2: 'zephyr' },
  'A-mistral': { dominion: 'mistral', league: 'mistral', dominion2: 'tern', league2: 'tern' },
  'A-swift': { dominion: 'gannet', league: 'gannet', dominion2: 'zephyr', league2: 'harrier' },
  'A-aegis': { dominion: 'mistral', league: 'mistral', dominion2: 'albatross', league2: 'albatross' },
  'A-wraith': { dominion: 'gannet', league: 'gannet', dominion2: 'kestrel-zero', league2: 'gannet' },
  'A-lancer': { dominion: 'gannet', league: 'gannet', dominion2: 'harrier', league2: 'kestrel-zero' },
  'A-guard': { dominion: 'mistral', league: 'mistral', dominion2: 'albatross', league2: 'mistral' },
  'B-basalt': { dominion: 'flint', league: 'gimlet', dominion2: 'redoubt', league2: 'mattock' },
  'B-rampart': { dominion: 'barbican', league: 'jackal', dominion2: 'scarp', league2: 'weasel' },
  'B-jackal': { dominion: 'flint', league: 'jackal', dominion2: 'granite', league2: 'cutworm' },
  'B-auger': { dominion: 'barbican', league: 'gimlet', dominion2: 'basalt', league2: 'rivet' },
  'B-bulwark': { dominion: 'rampart', league: 'auger', dominion2: 'tarn-wall', league2: 'deepbore' },
  'B-magpie': { dominion: 'rampart', league: 'auger', dominion2: 'scarp', league2: 'weasel' },
}
const bFaction = (m: Match): Faction => (m.startsWith('league') ? 'league' : 'dominion')
/** the factions of both sides in a match (the page preloads their structure models) */
let sideOverride: { A?: Faction; B?: Faction } = {}
/** show another faction's structures on a side (screenshots of the third matchup); the machines keep the match's cast */
export function setSides(a?: Faction, b?: Faction): void { sideOverride = { A: a, B: b } }
export const matchFactions = (m: Match): Faction[] => [sideOverride.A ?? 'concord', sideOverride.B ?? bFaction(m)]
function cast(m: Match): Actor[] {
  return BASE.map((a) => {
    const chassis = CAST[a.id]![m]
    return { ...a, chassis, cls: CLASS_OF[chassis]!, faction: a.side === 'A' ? 'concord' : bFaction(m) }
  })
}
/** the chassis in play in a match (what the page preloads) */
export const matchChassis = (m: Match = match): string[] => [...new Set(Object.values(CAST).map((c) => c[m]))]
/** per chassis in this match: its first actor, launch time and first attack time (for the roster shots) */
export function demoPlan(): { chassis: string; id: string; side: Side; launch: number; attack: number }[] {
  const out: { chassis: string; id: string; side: Side; launch: number; attack: number }[] = []
  for (const a of ACTORS) {
    if (out.some((o) => o.chassis === a.chassis)) continue
    const first = Math.min(...[...DUELS, ...SDUELS].filter((d) => d.src === a.id).map((d) => d.t0), 1e9)
    out.push({ chassis: a.chassis, id: a.id, side: a.side, launch: a.launch, attack: first < 1e8 ? first + 0.5 : a.launch + 6 })
  }
  return out
}
let ACTORS: Actor[] = cast('dominion')
export let match: Match = 'dominion'
export function setMatch(m: Match): void { match = m; ACTORS = cast(m); DEMO_EVENTS = buildEvents() }
/** a shooter with a melee kit swings, everything else fires; structures and deployables keep the scripted weapon */
const weaponFor = (src: string, scripted: 'melee' | 'ranged' | undefined): 'melee' | 'ranged' | undefined => {
  const a = ACTORS.find((x) => x.id === src)
  return a ? (MELEE_KIT.has(a.chassis) ? 'melee' : 'ranged') : scripted
}

const DUELS: Duel[] = [
  { src: 'A-mistral', tgt: 'B-basalt', t0: 9.4, t1: 20, every: 0.8, amount: 215, weapon: 'melee' },
  { src: 'B-basalt', tgt: 'A-mistral', t0: 9.6, t1: 20, every: 0.8, amount: 120, weapon: 'melee' },
  { src: 'B-auger', tgt: 'A-mistral', t0: 17.5, t1: 30, every: 1.4, amount: 85, weapon: 'ranged' },
  { src: 'A-kestrel', tgt: 'B-rampart', t0: 9.5, t1: 34.9, every: 1.4, amount: 62, weapon: 'ranged' },
  { src: 'B-rampart', tgt: 'A-kestrel', t0: 9.8, t1: 32.9, every: 1.4, amount: 52, weapon: 'ranged' },
  { src: 'A-swift', tgt: 'B-jackal', t0: 15.5, t1: 59.9, every: 1.0, amount: 27, weapon: 'ranged' },
  { src: 'B-jackal', tgt: 'A-swift', t0: 15.7, t1: 49.4, every: 1.0, amount: 29, weapon: 'ranged' },
  { src: 'B-jackal', tgt: 'A-aegis', t0: 49.9, t1: 53.9, every: 0.9, amount: 30, weapon: 'ranged' },
  { src: 'B-jackal', tgt: 'A-swift', t0: 54.6, t1: 59.9, every: 1.0, amount: 29, weapon: 'ranged' },
  { src: 'B-jackal', tgt: 'A-swift', t0: 62.6, t1: 67.9, every: 1.0, amount: 70, weapon: 'ranged' },
  { src: 'A-aegis', tgt: 'B-bulwark', t0: 47.5, t1: 90, every: 0.8, amount: 60, weapon: 'melee' },
  { src: 'B-bulwark', tgt: 'A-aegis', t0: 47.7, t1: 90, every: 0.8, amount: 38, weapon: 'melee' },
  { src: 'B-bastion-0', tgt: 'A-mistral', t0: 32.8, t1: 47, every: 1.6, amount: 40, weapon: 'ranged' },
  { src: 'A-bastion-0', tgt: 'B-magpie', t0: 52, t1: 75.9, every: 1.8, amount: 60, weapon: 'ranged' },
  { src: 'A-turret-1', tgt: 'B-jackal', t0: 16.8, t1: 43.8, every: 1.5, amount: 20, weapon: 'ranged' },
  { src: 'B-jackal', tgt: 'A-turret-1', t0: 38, t1: 43.9, every: 1.0, amount: 90, weapon: 'ranged' },
  { src: 'A-drone-1', tgt: 'B-jackal', t0: 27.5, t1: 49, every: 1.2, amount: 14, weapon: 'ranged' },
  // the deep drop is hunted down by the Bastion and the defender that was already on the lane
  { src: 'B-basalt', tgt: 'A-lancer', t0: 7.4, t1: 10.2, every: 0.7, amount: 190, weapon: 'ranged' },
  { src: 'B-bastion-0', tgt: 'A-lancer', t0: 6.4, t1: 10.2, every: 0.8, amount: 150, weapon: 'ranged' },
  // the defender lands just before the attacker reaches the Bastion and holds him off
  { src: 'A-guard', tgt: 'B-magpie', t0: 46.9, t1: 54, every: 0.8, amount: 80, weapon: 'melee' },
  { src: 'B-magpie', tgt: 'A-guard', t0: 47.1, t1: 54, every: 0.9, amount: 40, weapon: 'melee' },
]
const SDUELS: StructDuel[] = [
  { src: 'A-lancer', tgt: 'B-bastion-0', t0: 5.8, t1: 10.2, every: 1.2, total: 260, weapon: 'melee' },
  { src: 'A-mistral', tgt: 'B-bastion-0', t0: 32.8, t1: 47, every: 0.8, total: 3000, weapon: 'melee', critEvery: 7 },
  { src: 'A-wraith', tgt: 'B-bastion-0', t0: 26, t1: 46, every: 1.2, total: 500, weapon: 'ranged' },
  { src: 'A-kestrel', tgt: 'B-bastion-1', t0: 38, t1: 80, every: 1.4, total: 380, weapon: 'ranged', deflected: true },
  { src: 'B-magpie', tgt: 'A-bastion-0', t0: 50, t1: 76, every: 1.2, total: 1800, weapon: 'melee' },
  { src: 'A-mistral', tgt: 'B-carrier', t0: 50, t1: 84.2, every: 0.8, total: 6000, weapon: 'melee', critEvery: 9 },
]

interface Heal { t: number; id: string; amount: number }
const HEALS: Heal[] = [{ t: 17, id: 'A-kestrel', amount: 520 }, { t: 17.1, id: 'A-swift', amount: 300 }]

type AbilityRow = { t: number; src: string; name: string; kind: AbilityKind; point?: number; targets?: string[]; to?: number; toLane?: Lane; seconds?: number; deploy?: 'drone' | 'turret' }
const ABILITIES: AbilityRow[] = [
  { t: 12, src: 'B-rampart', name: 'Bulwark Field', kind: 'shield' },
  { t: 14, src: 'A-kestrel', name: 'Lance Burst', kind: 'beam', point: 60 },
  { t: 17, src: 'A-kestrel', name: 'Field Repair', kind: 'heal' },
  { t: 19, src: 'A-swift', name: 'Arc Snare', kind: 'stun', point: 68 },
  { t: 21.5, src: 'B-auger', name: 'Cluster Salvo', kind: 'blast', point: 52 },
  { t: 24, src: 'A-swift', name: 'Afterburn', kind: 'dash' },
  { t: 5.2, src: 'A-wraith', name: 'Ghost Drive', kind: 'stealth', seconds: 17 },
  { t: 10.2, src: 'A-kestrel', name: 'Painted Target', kind: 'mark', targets: ['B-rampart'], seconds: 24.6 },
  { t: 16, src: 'A-swift', name: 'Plant Turret', kind: 'deploy', deploy: 'turret' },
  { t: 24, src: 'A-wraith', name: 'Skyhook Leap', kind: 'leap', to: 58, toLane: 0, seconds: 1 },
  { t: 26.5, src: 'A-kestrel', name: 'Hover Sentry', kind: 'deploy', deploy: 'drone' },
  { t: 41, src: 'A-aegis', name: 'Sentry Wing', kind: 'drones' },
  { t: 44, src: 'A-aegis', name: 'Rally Cry', kind: 'buff' },
  { t: 49, src: 'A-aegis', name: 'Hold Their Eyes', kind: 'taunt', targets: ['B-jackal', 'B-bulwark'], seconds: 5 },
  { t: 57, src: 'A-kestrel', name: 'Spear Line', kind: 'pierce', point: 76, targets: ['B-jackal', 'B-bulwark'] },
  { t: 64, src: 'A-aegis', name: 'Wave Breaker', kind: 'cone', targets: ['B-jackal', 'B-bulwark'] },
  { t: 70, src: 'A-aegis', name: 'Bulwark Field', kind: 'shield' },
  { t: 72, src: 'A-aegis', name: 'Field Repair', kind: 'heal' },
]

// tiny deterministic generator for damage variation
let seed = 4242
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }

const inWin = (w: [number, number][] | undefined, t: number): boolean => !!w && w.some(([s, e]) => t >= s && t < e)

/** the shared Strike gauges (segments); each Strike spends its cost */
const GAUGE_A: KF = [[0, 0], [10, 0.6], [33, 2.3], [33.05, 0.3], [60, 2.2], [92, 3.6]]
const GAUGE_B: KF = [[0, 0], [20, 1.0], [59.9, 2.2], [60.05, 0.2], [92, 1.4]]

function lerpKF(kf: KF, t: number): number {
  if (t <= kf[0]![0]) return kf[0]![1]
  for (let i = 1; i < kf.length; i++) {
    const a = kf[i - 1]!, b = kf[i]!
    if (t <= b[0]) return a[1] + (b[1] - a[1]) * ((t - a[0]) / Math.max(1e-6, b[0] - a[0]))
  }
  return kf[kf.length - 1]![1]
}

function buildEvents(): SceneEvent[] {
  seed = 4242
  const ev: SceneEvent[] = []
  for (const a of ACTORS) ev.push(a.place ? { type: 'launch', t: a.launch, id: a.id, side: a.side, lane: a.lane, ...a.place } : { type: 'launch', t: a.launch, id: a.id, side: a.side, lane: a.lane })
  const xOf = (id: string, t: number) => { const a = ACTORS.find((x) => x.id === id); return a ? lerpKF(a.path, t) : 50 }
  for (const d of DUELS) {
    let n = 0
    for (let t = d.t0; t <= d.t1 + 1e-6; t += d.every) {
      n++
      const crit = n % (d.critEvery ?? 6) === 0
      const base = Math.round(d.amount * (0.9 + rnd() * 0.2))
      ev.push({ type: 'hit', t: +t.toFixed(2), source: d.src, target: d.tgt, amount: crit ? Math.round(base * 1.5) : base, crit, weapon: weaponFor(d.src, d.weapon) ?? (Math.abs(xOf(d.src, t) - xOf(d.tgt, t)) < 6 ? 'melee' : 'ranged') })
    }
  }
  for (const d of SDUELS) {
    const hits: number[] = []
    for (let t = d.t0; t <= d.t1 + 1e-6; t += d.every) hits.push(+t.toFixed(2))
    const per = Math.floor(d.total / hits.length)
    let acc = 0
    hits.forEach((t, i) => {
      const last = i === hits.length - 1
      const crit = (i + 1) % (d.critEvery ?? 8) === 0
      const amt = last ? d.total - acc : per
      acc += amt
      ev.push({ type: 'structureHit', t, source: d.src, target: d.tgt, amount: amt, crit, weapon: weaponFor(d.src, d.weapon) ?? d.weapon, deflected: d.deflected })
    })
  }
  for (const ab of ABILITIES) ev.push({ type: 'ability', t: ab.t, source: ab.src, name: ab.name, kind: ab.kind, point: ab.point, targets: ab.targets, to: ab.to, toLane: ab.toLane, seconds: ab.seconds, deploy: ab.deploy })
  ev.push(
    { type: 'skill', t: 8, source: 'B-rampart', name: 'Veteran Aim' },
    { type: 'skill', t: 20.5, source: 'A-mistral', name: 'Kill Rush' },
    { type: 'skill', t: 47.5, source: 'A-aegis', name: 'Hold the Line' },
    { type: 'tactic', t: 30, side: 'A', name: 'Orbital Sweep', lane: 0, point: 68 },
    // each scripted kill shows one death sequence; the rest are left to the scene's own pick
    { type: 'downed', t: 20.2, id: 'B-basalt', style: 'dismember', line: 'Dammit... retreating!' },
    { type: 'downed', t: 10.6, id: 'A-lancer' },
    { type: 'downed', t: 30.6, id: 'B-auger', style: 'slam' },
    { type: 'strikeStart', t: 33, source: 'A-kestrel', target: 'B-rampart', name: 'Halo Lance', shape: 'line', targets: ['B-rampart', 'B-jackal', 'B-bulwark'], hold: 2 },
    { type: 'brace', t: 34.7, target: 'B-rampart', timing: 'miss' },
    { type: 'strike', t: 35, source: 'A-kestrel', target: 'B-rampart', timing: 'perfect', brace: 'miss', amount: 640 },
    { type: 'downed', t: 35.1, id: 'B-rampart', style: 'breach', line: 'Gotta reload... just you wait.' },
    { type: 'downed', t: 43.95, id: 'A-turret-1' },
    { type: 'bastionFallen', t: 47, id: 'B-bastion-0' },
    { type: 'carrierExposed', t: 47.6, id: 'B-carrier' },
    { type: 'surge', t: 52 },
    { type: 'overdrive', t: 53, side: 'A', seconds: 8 },
    // JOINT-1: two Sorties that share a link land one Strike; the cut-in stages them side by side
    { type: 'strikeStart', t: 55.6, source: 'A-aegis', target: 'B-jackal', name: 'Bulwark Rush', shape: 'single', hold: 2, partner: 'A-wraith', joint: true },
    { type: 'brace', t: 57.2, target: 'B-jackal', timing: 'good' },
    { type: 'strike', t: 57.6, source: 'A-aegis', target: 'B-jackal', timing: 'perfect', brace: 'good', amount: 520, partner: 'A-wraith', joint: true },
    { type: 'strikeStart', t: 60, source: 'B-jackal', target: 'A-swift', name: 'Razor Cascade', shape: 'single', hold: 2 },
    { type: 'brace', t: 61.65, target: 'A-swift', timing: 'perfect' },
    { type: 'strike', t: 62, source: 'B-jackal', target: 'A-swift', timing: 'good', brace: 'perfect', amount: 190 },
    { type: 'downed', t: 68, id: 'A-swift', style: 'spiral' },
    { type: 'downed', t: 76, id: 'B-magpie' },
    { type: 'end', t: 84.4, winner: 'A' },
  )
  ev.sort((a, b) => a.t - b.t)
  return ev
}

export let DEMO_EVENTS: SceneEvent[] = buildEvents()

const HP_OF = new Map(ACTORS.map((a) => [a.id, a.hp]))
const STRUCT_HP: Record<string, number> = { bastion: 3000, carrier: 6000 }

function damageUpTo(target: string, t: number): number {
  let d = 0
  for (const e of DEMO_EVENTS) {
    if (e.t > t) break
    if ((e.type === 'hit' || e.type === 'strike') && e.target === target) d += e.amount
    if (e.type === 'structureHit' && e.target === target) d += e.amount
  }
  for (const h of HEALS) if (h.id === target && h.t <= t) d -= h.amount
  return d
}

export function frameAt(t: number, env: Env = 'orbit'): SceneFrame {
  const sorties: SceneSortie[] = []
  for (const a of ACTORS) {
    if (t < a.launch || (a.down !== undefined && t >= a.down)) continue
    const x = lerpKF(a.path, t)
    const dx = lerpKF(a.path, t + 0.2) - lerpKF(a.path, t - 0.2)
    let state: SortieState = Math.abs(dx) > 0.15 ? 'moving' : 'attacking'
    let target: string | undefined
    for (const d of DUELS) if (d.src === a.id && t >= d.t0 && t <= d.t1 + 0.8) { target = d.tgt; if (Math.abs(dx) <= 0.15) state = 'attacking' }
    for (const d of SDUELS) if (d.src === a.id && t >= d.t0 && t <= d.t1 + 0.8) { target = d.tgt; if (Math.abs(dx) <= 0.15) state = 'attacking' }
    if (a.doctrine === 'warden' && !target) state = 'moving'
    for (const [s, e, st] of a.states ?? []) if (t >= s && t < e) state = st
    const dmg = Math.max(0, damageUpTo(a.id, t))
    const hullPct = Math.max(a.down !== undefined && t > a.down - 1 ? 0 : 3, 100 - (dmg / a.hp) * 100)
    sorties.push({
      id: a.id, side: a.side, lane: a.lane, x, hullPct: Math.min(100, hullPct),
      shieldPct: a.shield ? lerpKF(a.shield, t) : 0,
      gaugePct: a.gauge ? lerpKF(a.gauge, t) : Math.min(60, 2.5 * (t - a.launch)),
      class: a.cls, doctrine: a.doctrine, faction: a.faction, chassis: a.chassis, state, targetId: target,
      stealth: inWin(a.stealth, t), marked: inWin(a.marked, t), lat: a.place?.lat, pilot: a.pilot, portrait: portraitOf(a.pilot),
    })
  }
  const structures: SceneStructure[] = []
  const endT = 84.4
  for (const side of ['A', 'B'] as const) {
    for (const lane of [0, 1] as const) {
      const id = `${side}-bastion-${lane}`
      const fallen = id === 'B-bastion-0' && t >= 47
      const dmg = damageUpTo(id, t)
      const guarded = id === 'B-bastion-1' && t >= 9
      structures.push({ id, side, kind: 'bastion', lane, x: side === 'A' ? 17.5 : 82.5, range: 22, hullPct: fallen ? 0 : Math.max(2, 100 - (dmg / STRUCT_HP.bastion!) * 100), fallen, guarded, guardedBy: guarded ? 'B-bulwark' : undefined })
    }
    const cid = `${side}-carrier`
    const dmg = damageUpTo(cid, t)
    const hp = Math.max(0, 100 - (dmg / STRUCT_HP.carrier!) * 100)
    structures.push({ id: cid, side, kind: 'carrier', range: 32, hullPct: cid === 'B-carrier' && t >= endT ? 0 : cid === 'B-carrier' ? Math.max(1.5, hp) : hp, fallen: cid === 'B-carrier' && t >= endT })
  }
  const deployables: SceneDeployable[] = []
  if (t >= 16 && t < 44) deployables.push({ id: 'A-turret-1', owner: 'A-swift', side: 'A', lane: 1, x: 44, kind: 'turret', hullPct: Math.max(4, 100 - (damageUpTo('A-turret-1', t) / 560) * 100) })
  if (t >= 26.5 && t < 50) deployables.push({ id: 'A-drone-1', owner: 'A-kestrel', side: 'A', lane: 1, x: lerpKF(ACTORS[0]!.path, t) + 3, kind: 'drone', hullPct: 100 })
  return {
    time: t, env, sorties, structures, surge: t >= 52, overdrive: { A: t >= 53 && t < 61 ? Math.ceil(61 - t) : 0 }, factions: { A: sideOverride.A ?? 'concord', B: sideOverride.B ?? bFaction(match) }, deployables,
    gauges: {
      A: { segments: lerpKF(GAUGE_A, t), max: 5, cost: 2 },
      B: { segments: lerpKF(GAUGE_B, t), max: 5, cost: 2 },
    },
  }
}

/** events with from < t <= to (an event at t = 0 is included by passing from = -1) */
export function eventsBetween(from: number, to: number): SceneEvent[] {
  return DEMO_EVENTS.filter((e) => e.t > from && e.t <= to)
}

void HP_OF
