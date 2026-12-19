// App state: which screen is up, the save, and the actions that change it. Every change is written to `bl-save`.
import { create } from 'zustand'
import { deckErrors, ENGINE_VERSION } from '../engine'
import type { Deck, Env } from '../engine'
import { setVolumes } from './audio'
import { db, ownedCards, starters, deckFaction, FACTION_NAME, starterIds } from './data'
import { historyEntry, onMatchEnd, type MatchResult } from './rewards'
import { browserStorage, deckFromDraft, draftFromDeck, emptyDraft, freshSave, loadSave, writeSave, type AiLevel, type MatchMeta, type MatchSnapshot, type SaveData, type SavedDeck, type Settings } from './save'

export type Screen = 'title' | 'starter' | 'setup' | 'match' | 'result' | 'deck' | 'collection' | 'settings'
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '')
export const debug = {
  unlockAll: params.get('unlock') === 'all',
  autoplay: params.get('autoplay') === '1',
  speed: Math.max(1, Math.min(60, Number(params.get('speed') ?? 1) || 1)),
  quality: params.get('quality'),
  seed: params.get('seed') ? Number(params.get('seed')) : null,
  nocoach: params.get('coach') === '0',
}

const storage = browserStorage()
const loaded = loadSave(storage)
if (debug.quality === 'low' || debug.quality === 'medium' || debug.quality === 'high') loaded.save.settings.quality = debug.quality
setVolumes(loaded.save.settings)

export interface AppState {
  screen: Screen
  save: SaveData
  /** a save was found on this visit (Continue is offered) */
  hasSave: boolean
  notice: string | null
  owned: Set<string>
  meta: MatchMeta | null
  resume: MatchSnapshot | null
  result: MatchResult | null
  matchKey: number
  go(s: Screen): void
  dismissNotice(): void
  setCommander(name: string): void
  newGame(): void
  pickStarter(id: string): void
  updateSettings(p: Partial<Settings>): void
  putDeck(d: SavedDeck): void
  deleteDeck(id: string): void
  selectDeck(id: string): void
  startMatch(o: { env: Env; level: AiLevel; deckId: string }): string | null
  resumeMatch(): void
  snapshot(s: MatchSnapshot | null): void
  finishMatch(r: MatchResult): void
  coachSeen(id: string): void
  coachOff(): void
}

const canContinue = (s: SaveData): boolean => !!s.commander && s.decks.length > 0

export const useApp = create<AppState>((set, get) => {
  const commit = (patch: Partial<SaveData>, more: Partial<AppState> = {}): void => {
    const save = { ...get().save, ...patch }
    const err = writeSave(storage, save)
    set({ save, ...more, ...(err ? { notice: err } : {}) })
  }
  return {
    screen: 'title',
    save: loaded.save,
    hasSave: loaded.existed && canContinue(loaded.save),
    notice: loaded.problem,
    owned: ownedCards(debug.unlockAll),
    meta: null, resume: null, result: null, matchKey: 0,
    go: (screen) => set({ screen }),
    dismissNotice: () => set({ notice: null }),
    setCommander: (name) => commit({ commander: name.trim().slice(0, 24) || 'Commander' }),
    newGame: () => { const f = freshSave(); commit({ starter: null, decks: [], selectedDeck: null, history: [], match: null, coachSeen: [], coachOff: false, settings: get().save.settings, commander: get().save.commander || f.commander }, { screen: 'starter', hasSave: false }) },
    pickStarter: (id) => {
      const deck = starters[id]; if (!deck) return
      const f = deckFaction(deck)
      const d: SavedDeck = { id: `starter-${id}`, name: `First Sortie: ${f ? FACTION_NAME[f] : id}`, draft: draftFromDeck(deck) }
      commit({ starter: id, decks: [d, ...get().save.decks.filter((x) => x.id !== d.id)], selectedDeck: d.id }, { screen: 'setup', hasSave: true })
    },
    updateSettings: (p) => { const settings = { ...get().save.settings, ...p }; setVolumes(settings); commit({ settings }) },
    putDeck: (d) => { const decks = get().save.decks; commit({ decks: decks.some((x) => x.id === d.id) ? decks.map((x) => (x.id === d.id ? d : x)) : [...decks, d] }) },
    deleteDeck: (id) => { const decks = get().save.decks.filter((d) => d.id !== id); commit({ decks, selectedDeck: get().save.selectedDeck === id ? decks[0]?.id ?? null : get().save.selectedDeck }) },
    selectDeck: (id) => commit({ selectedDeck: id }),
    startMatch: ({ env, level, deckId }) => {
      const sd = get().save.decks.find((d) => d.id === deckId)
      if (!sd) return 'Choose a deck first.'
      const deckA = deckFromDraft(sd.draft)
      const errs = deckErrors(db, deckA)
      if (errs.length) return 'That deck is not legal yet. Fix it in the deck builder.'
      const seed = debug.seed ?? Math.floor(Math.random() * 0x7fffffff)
      // the opposing force: a starter deck of another faction, chosen by the seed
      const mine = deckFaction(deckA)
      const pool = starterIds.filter((k) => deckFaction(starters[k]!) !== mine)
      const pick = (pool.length ? pool : starterIds)[seed % (pool.length || starterIds.length)]!
      const deckB: Deck = starters[pick]!
      const fb = deckFaction(deckB)
      const meta: MatchMeta = { seed, env, level, deckId, deckName: sd.name, deckA, deckB, enemyName: fb ? FACTION_NAME[fb] : 'Opposing force' }
      commit({ selectedDeck: deckId, match: null }, { meta, resume: null, result: null, screen: 'match', matchKey: get().matchKey + 1 })
      return null
    },
    resumeMatch: () => {
      const m = get().save.match
      if (!m || m.engine !== ENGINE_VERSION) { commit({ match: null }, { notice: 'The saved match came from an older rules version and could not be reopened.', screen: 'setup' }); return }
      set({ meta: m.meta, resume: m, result: null, screen: 'match', matchKey: get().matchKey + 1 })
    },
    snapshot: (match) => commit({ match }),
    finishMatch: (r) => {
      onMatchEnd(r)
      commit({ match: null, history: [...get().save.history, historyEntry(r, Date.now())].slice(-50) }, { result: r, resume: null, screen: 'result', hasSave: true })
    },
    coachSeen: (id) => { if (!get().save.coachSeen.includes(id)) commit({ coachSeen: [...get().save.coachSeen, id] }) },
    coachOff: () => commit({ coachOff: true }),
  }
})

export const newDeckId = (): string => `deck-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`
export const blankDeck = (n: number): SavedDeck => ({ id: newDeckId(), name: `Deck ${n}`, draft: emptyDraft() })
