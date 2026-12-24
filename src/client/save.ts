// Save and Continue (D19, rule 22). One versioned envelope under `bl-save`: commander, decks, selected deck,
// settings, match history and the snapshot of a match in progress. Never silent: an unreadable save is
// set aside under `bl-save-corrupt` and the player is told. Version 3 adds the reward loop: the collection
// (owned copies per card), Parts, the reward generator state, a reward waiting to be picked, ladder progress and XP.
// Version 4 adds mission progress (PROG-5).
import type { Deck, Env, State } from '../engine'
import startersJson from '../data/cards/starters.json'
import { matchXp } from './xp'
import type { MatchStats } from './stats'
import { cleanMissions, emptyMissions, type MissionsState } from './missions'

export const SAVE_KEY = 'bl-save'
export const CORRUPT_KEY = 'bl-save-corrupt'
export const SAVE_VERSION = 4

export type Quality = 'high' | 'medium' | 'low'
export type AiLevel = 'easy' | 'normal' | 'hard'
export interface Settings { quality: Quality; master: number; music: number; effects: number; reducedMotion: boolean; colourSafe: boolean; /** automatic close-ups: the camera goes to a machine as it is destroyed and to a Bastion as it falls */ closeUps: boolean; /** live coach tips in matches against the AI */ coachHints: boolean }
export interface DraftSortie { rig?: string; operator?: string }
export interface DeckDraft { sorties: DraftSortie[]; tactics: { main?: string; sub?: string } }
export interface SavedDeck { id: string; name: string; draft: DeckDraft }
export interface HistoryEntry { at: number; result: 'win' | 'loss' | 'draw'; reason: string; env: Env; level: AiLevel; deck: string; seconds: number; enemy?: string; rung?: string }
export interface MatchMeta { /** the guided first match: scripted, nothing is saved or awarded */ tutorial?: boolean; seed: number; env: Env; level: AiLevel; deckId: string; deckName: string; deckA: Deck; deckB: Deck; enemyName: string; /** the ladder rung being fought, when it is a campaign match */ rung?: string; /** the rung's engine handicap (HANDI-1), when it has one */ handicap?: { A?: { supplyRate?: number; hullMult?: number }; B?: { supplyRate?: number; hullMult?: number } }; /** a network match: both Commanders' names and the kind of match */ online?: { you: string; opponent: string; mode: string; ai: boolean } }
export interface MatchSnapshot { engine: string; meta: MatchMeta; state: State; aiRng: number[]; stats: MatchStats; savedAt: number }
export interface SaveData {
  v: typeof SAVE_VERSION
  commander: string
  starter: string | null
  decks: SavedDeck[]
  selectedDeck: string | null
  settings: Settings
  history: HistoryEntry[]
  coachSeen: string[]
  coachOff: boolean
  /** the guided first match: flown, turned down, or not yet offered */
  tutorial: 'done' | 'skipped' | null
  match: MatchSnapshot | null
  /** owned copies by card id */
  collection: Record<string, number>
  parts: number
  /** state of the seeded reward generator: advanced once per match, so a reload cannot reroll */
  rewardRng: number
  /** a won match's card faces, kept until the Commander picks one */
  pendingReward: PendingReward | null
  ladder: { cleared: number }
  xp: number
  /** beginner and weekly mission progress (PROG-5) */
  missions: MissionsState
}
export interface PendingReward { options: string[]; at: number; enemy: string }

export const SLOTS = 5
export const emptyDraft = (): DeckDraft => ({ sorties: Array.from({ length: SLOTS }, () => ({})), tactics: {} })
export const draftFromDeck = (d: Deck): DeckDraft => {
  const out = emptyDraft()
  d.sorties.slice(0, SLOTS).forEach((s, i) => { out.sorties[i] = { rig: s.rig, operator: s.operator } })
  out.tactics = { ...d.tactics }
  return out
}
/** The engine Deck of a draft: complete pairs only, in slot order. */
export const deckFromDraft = (d: DeckDraft): Deck => ({
  sorties: d.sorties.filter((s): s is { rig: string; operator: string } => !!s.rig && !!s.operator).map((s) => ({ rig: s.rig, operator: s.operator })),
  tactics: { ...(d.tactics.main ? { main: d.tactics.main } : {}), ...(d.tactics.sub ? { sub: d.tactics.sub } : {}) },
})

export const defaultSettings = (): Settings => ({ quality: 'high', master: 0.8, music: 0.6, effects: 0.8, reducedMotion: false, colourSafe: false, closeUps: true, coachHints: true })
export const freshSave = (): SaveData => ({
  v: SAVE_VERSION, commander: '', starter: null, decks: [], selectedDeck: null, settings: defaultSettings(), history: [], coachSeen: [], coachOff: false, tutorial: null, match: null,
  collection: {}, parts: 0, rewardRng: 0, pendingReward: null, ladder: { cleared: 0 }, xp: 0, missions: emptyMissions(),
})

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d)
const num01 = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d)
const optStr = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)

/** Version steps. Each takes the previous shape and returns the next one. */
const MIGRATIONS: Record<number, (old: Obj) => Obj> = {
  // v1 (first client builds) kept decks as engine Decks and a single `coachDone` flag
  1: (old) => {
    const decks = Array.isArray(old.decks) ? old.decks : []
    return {
      ...old, v: 2,
      decks: decks.filter(isObj).map((d, i) => ({ id: str(d.id, `deck-${i + 1}`), name: str(d.name, `Deck ${i + 1}`), draft: isObj(d.deck) ? draftFromDeck(d.deck as unknown as Deck) : d.draft })),
      coachSeen: [], coachOff: old.coachDone === true,
    }
  },
  // v2 (milestone M2) had no collection: the Commander could use the cards of all three starter decks.
  // Those cards, and any card already in a saved deck, become the collection; XP is rebuilt from the match history.
  2: (old) => {
    const collection: Record<string, number> = {}
    const own = (id: unknown): void => { if (typeof id === 'string' && id) collection[id] = 1 }
    const fromDeck = (d: unknown): void => {
      if (!isObj(d)) return
      if (Array.isArray(d.sorties)) for (const so of d.sorties) if (isObj(so)) { own(so.rig); own(so.operator) }
      if (isObj(d.tactics)) { own(d.tactics.main); own(d.tactics.sub) }
    }
    for (const d of Object.values(startersJson as unknown as Obj)) fromDeck(d)
    for (const d of Array.isArray(old.decks) ? old.decks : []) if (isObj(d)) fromDeck(d.draft)
    const history = (Array.isArray(old.history) ? old.history : []).filter(isObj)
    let seed = 2166136261
    for (const ch of `${str(old.commander)}|${history.length}|${history.map((h) => h.at).join(',')}`) { seed ^= ch.charCodeAt(0); seed = Math.imul(seed, 16777619) }
    return {
      ...old, v: 3, collection, parts: 0, rewardRng: seed >>> 0, pendingReward: null, ladder: { cleared: 0 },
      xp: history.reduce((a, h) => a + matchXp(str(h.result)), 0),
    }
  },
  // v3 had no missions: they start empty (matches already flown do not count)
  3: (old) => ({ ...old, v: 4, missions: emptyMissions() }),
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
function cleanCollection(v: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (isObj(v)) for (const [id, n] of Object.entries(v)) if (count(n) > 0) out[id] = count(n)
  return out
}
function cleanDraft(v: unknown): DeckDraft {
  const out = emptyDraft()
  if (!isObj(v)) return out
  if (Array.isArray(v.sorties)) v.sorties.slice(0, SLOTS).forEach((s, i) => { if (isObj(s)) { const rig = optStr(s.rig), operator = optStr(s.operator); out.sorties[i] = { ...(rig ? { rig } : {}), ...(operator ? { operator } : {}) } } })
  if (isObj(v.tactics)) { const main = optStr(v.tactics.main), sub = optStr(v.tactics.sub); out.tactics = { ...(main ? { main } : {}), ...(sub ? { sub } : {}) } }
  return out
}

/** Brings any stored object up to the current shape. Throws when it is not a save at all. */
export function migrate(raw: unknown): SaveData {
  if (!isObj(raw)) throw new Error('not a save')
  let o: Obj = raw
  let v = typeof o.v === 'number' ? o.v : 1
  if (v > SAVE_VERSION) throw new Error(`save version ${v} is newer than this build (${SAVE_VERSION})`)
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v]
    if (!step) throw new Error(`no migration from save version ${v}`)
    o = step(o); v++
  }
  const base = freshSave()
  const st = isObj(o.settings) ? o.settings : {}
  const q = st.quality
  const decks: SavedDeck[] = (Array.isArray(o.decks) ? o.decks : []).filter(isObj).map((d, i) => ({ id: str(d.id, `deck-${i + 1}`), name: str(d.name, `Deck ${i + 1}`).slice(0, 32), draft: cleanDraft(d.draft) }))
  const sel = optStr(o.selectedDeck)
  const m = isObj(o.match) && isObj(o.match.state) && isObj(o.match.meta) && Array.isArray(o.match.aiRng) ? (o.match as unknown as MatchSnapshot) : null
  return {
    v: SAVE_VERSION,
    commander: str(o.commander).slice(0, 24),
    starter: optStr(o.starter) ?? null,
    decks,
    selectedDeck: sel && decks.some((d) => d.id === sel) ? sel : decks[0]?.id ?? null,
    settings: {
      quality: q === 'high' || q === 'medium' || q === 'low' ? q : base.settings.quality,
      master: num01(st.master, base.settings.master), music: num01(st.music, base.settings.music), effects: num01(st.effects, base.settings.effects),
      reducedMotion: st.reducedMotion === true, colourSafe: st.colourSafe === true, closeUps: st.closeUps !== false, coachHints: st.coachHints !== false,
    },
    history: (Array.isArray(o.history) ? o.history : []).filter(isObj).slice(-50) as unknown as HistoryEntry[],
    coachSeen: (Array.isArray(o.coachSeen) ? o.coachSeen : []).filter((x): x is string => typeof x === 'string'),
    coachOff: o.coachOff === true,
    tutorial: o.tutorial === 'done' || o.tutorial === 'skipped' ? o.tutorial : null,
    match: m,
    collection: cleanCollection(o.collection),
    parts: count(o.parts),
    rewardRng: count(o.rewardRng) >>> 0,
    pendingReward: isObj(o.pendingReward) && Array.isArray(o.pendingReward.options) && o.pendingReward.options.length > 0 && o.pendingReward.options.every((x) => typeof x === 'string')
      ? { options: o.pendingReward.options as string[], at: count(o.pendingReward.at), enemy: str(o.pendingReward.enemy) } : null,
    ladder: { cleared: isObj(o.ladder) ? count(o.ladder.cleared) : 0 },
    xp: count(o.xp),
    missions: cleanMissions(o.missions),
  }
}

export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export interface LoadResult { save: SaveData; existed: boolean; problem: string | null }

export function loadSave(storage: StorageLike | null): LoadResult {
  if (!storage) return { save: freshSave(), existed: false, problem: 'This browser refused storage, so progress will not be kept after you close the page.' }
  let text: string | null
  try { text = storage.getItem(SAVE_KEY) } catch { return { save: freshSave(), existed: false, problem: 'This browser refused storage, so progress will not be kept after you close the page.' } }
  if (text === null) return { save: freshSave(), existed: false, problem: null }
  try {
    return { save: migrate(JSON.parse(text)), existed: true, problem: null }
  } catch (e) {
    try { storage.setItem(CORRUPT_KEY, text); storage.removeItem(SAVE_KEY) } catch { /* nothing more to do */ }
    const why = e instanceof Error ? e.message : 'unreadable'
    return { save: freshSave(), existed: false, problem: `Your save could not be read (${why}). It was set aside and a new one was started.` }
  }
}

/** Returns an error message when the browser refuses the write. */
export function writeSave(storage: StorageLike | null, save: SaveData): string | null {
  if (!storage) return 'Storage is not available.'
  try { storage.setItem(SAVE_KEY, JSON.stringify(save)); return null } catch {
    // a full store: try again without the match snapshot, which is the large part
    try { storage.setItem(SAVE_KEY, JSON.stringify({ ...save, match: null })); return 'Storage is full: the match in progress was not saved.' } catch { return 'The browser refused to save.' }
  }
}

export function browserStorage(): StorageLike | null {
  try { const s = globalThis.localStorage; s.getItem(SAVE_KEY); return s } catch { return null }
}
