// App state: which screen is up, the save, and the actions that change it. Every change is written to `bl-save`.
import { create } from 'zustand'
import { deckErrors, ENGINE_VERSION } from '../engine'
import type { Deck, Env } from '../engine'
import { setVolumes } from './audio'
import { allCardIds, db, starters, deckFaction, FACTION_NAME, starterIds } from './data'
import { craftCard, scrapSpare, tacticsOpen, grantCard, levelInfo, REWARDS, rollOffer, rungDeck, rungHandicap, RUNGS, rungState, starterCollection, unlocksAt, xpFor, type Gains } from './progress'
import { applyMatch, claim, emptyMissions, factsOf, type MissionReward, type Progressed } from './missions'
import { historyEntry, onMatchEnd, outcome, type MatchResult } from './rewards'
import { TUTORIAL_ENEMY, TUTORIAL_SEED, tutorialDecks } from './tutorial/script'
import { browserStorage, deckFromDraft, draftFromDeck, emptyDraft, freshSave, loadSave, writeSave, type AiLevel, type MatchMeta, type MatchSnapshot, type SaveData, type SavedDeck, type Settings } from './save'

export type Screen = 'howto' | 'title' | 'starter' | 'setup' | 'match' | 'afterAction' | 'result' | 'reward' | 'missions' | 'deck' | 'collection' | 'settings' | 'online' | 'onlineResult' | 'onlineDeck' | 'onlineMissions'
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '')
export const debug = {
  unlockAll: params.get('unlock') === 'all',
  autoplay: params.get('autoplay') === '1',
  speed: Math.max(1, Math.min(60, Number(params.get('speed') ?? 1) || 1)),
  quality: params.get('quality'),
  seed: params.get('seed') ? Number(params.get('seed')) : null,
  nocoach: params.get('coach') === '0',
  /** `?hints=1`: live coach tips even with `?coach=0` (the first-match notes stay off) */
  hints: params.get('hints') === '1',
  /** try-out tuning for local matches: `?tune=move.scale:0.1,carrier.dps:240` (never sent online: the server owns its numbers) */
  tune: Object.fromEntries((params.get('tune') ?? '').split(',').map((kv) => kv.split(':')).filter((p) => p.length === 2 && p[0] && Number.isFinite(Number(p[1]))).map(([k, v]) => [k!, Number(v)])) as Record<string, number>,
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
  /** what the last match gave: XP, level, unlocks (shown on the result screen) */
  gains: Gains | null
  /** the card just received (a loss's random card, or the picked or built one), for the reveal */
  granted: { id: string; converted: number } | null
  /** the missions the last match moved (shown on the debrief) */
  missionGains: Progressed[]
  /** the mission reward just claimed, for the Missions screen */
  missionPaid: { title: string; reward: MissionReward; card: string | null; converted: number } | null
  matchKey: number
  go(s: Screen): void
  /** show the match screen for a network match (nothing is written to the local save) */
  enterOnlineMatch(meta: MatchMeta): void
  dismissNotice(): void
  setCommander(name: string): void
  newGame(): void
  pickStarter(id: string): void
  updateSettings(p: Partial<Settings>): void
  putDeck(d: SavedDeck): void
  deleteDeck(id: string): void
  selectDeck(id: string): void
  startMatch(o: { env: Env; level: AiLevel; deckId: string; rung?: string }): string | null
  /** Keep one of the card faces a win put on offer. */
  claimReward(id: string): void
  /** Build a card from Parts. Returns the reason when it cannot be built. */
  craft(id: string): string | null
  /** Break down one spare copy of a card for Parts. */
  scrap(id: string): void
  clearGranted(): void
  /** Take a finished mission's reward. */
  claimMission(id: string): void
  resumeMatch(): void
  snapshot(s: MatchSnapshot | null): void
  finishMatch(r: MatchResult): void
  coachSeen(id: string): void
  coachOff(): void
  /** Start the guided first match (a scripted lesson: nothing is saved or awarded). Returns the reason when it cannot. */
  startTutorial(): string | null
  /** Leave the guided first match: `done` when the lesson was flown to its end. */
  finishTutorial(done: boolean): void
  /** Turn the first-visit offer of the guided match down (it stays on the title menu). */
  skipTutorial(): void
}

const canContinue = (s: SaveData): boolean => !!s.commander && s.decks.length > 0
/** The cards the Commander may put in a deck: the collection, or everything with ?unlock=all. */
const ownedOf = (s: SaveData): Set<string> => (debug.unlockAll ? new Set(allCardIds()) : new Set(Object.keys(s.collection).filter((id) => (s.collection[id] ?? 0) > 0)))
const newRewardSeed = (): number => (debug.seed ?? Math.floor(Math.random() * 0xffffffff)) >>> 0

export const useApp = create<AppState>((set, get) => {
  const commit = (patch: Partial<SaveData>, more: Partial<AppState> = {}): void => {
    const save = { ...get().save, ...patch }
    const err = writeSave(storage, save)
    set({ save, ...(patch.collection ? { owned: ownedOf(save) } : {}), ...more, ...(err ? { notice: err } : {}) })
  }
  return {
    screen: 'title',
    save: loaded.save,
    hasSave: loaded.existed && canContinue(loaded.save),
    notice: loaded.problem,
    owned: ownedOf(loaded.save),
    meta: null, resume: null, result: null, gains: null, granted: null, missionGains: [], missionPaid: null, matchKey: 0,
    go: (screen) => set({ screen }),
    enterOnlineMatch: (meta) => set({ meta, resume: null, result: null, gains: null, granted: null, screen: 'match', matchKey: get().matchKey + 1 }),
    dismissNotice: () => set({ notice: null }),
    setCommander: (name) => commit({ commander: name.trim().slice(0, 24) || 'Commander' }),
    newGame: () => { const f = freshSave(); commit({ starter: null, decks: [], selectedDeck: null, history: [], match: null, coachSeen: [], coachOff: false, collection: {}, parts: 0, rewardRng: newRewardSeed(), pendingReward: null, ladder: { cleared: 0 }, xp: 0, missions: emptyMissions(), settings: get().save.settings, commander: get().save.commander || f.commander }, { screen: 'starter', hasSave: false }) },
    pickStarter: (id) => {
      const deck = starters[id]; if (!deck) return
      const f = deckFaction(deck)
      const d: SavedDeck = { id: `starter-${id}`, name: `First Sortie: ${f ? FACTION_NAME[f] : id}`, draft: draftFromDeck(deck) }
      // the first deck's cards are the whole collection to begin with; everything else is earned
      const collection = { ...starterCollection(id), ...get().save.collection }
      commit({ starter: id, decks: [d, ...get().save.decks.filter((x) => x.id !== d.id)], selectedDeck: d.id, collection, rewardRng: get().save.rewardRng || newRewardSeed() }, { screen: 'setup', hasSave: true })
    },
    updateSettings: (p) => { const settings = { ...get().save.settings, ...p }; setVolumes(settings); commit({ settings }) },
    putDeck: (d) => { const decks = get().save.decks; commit({ decks: decks.some((x) => x.id === d.id) ? decks.map((x) => (x.id === d.id ? d : x)) : [...decks, d] }) },
    deleteDeck: (id) => { const decks = get().save.decks.filter((d) => d.id !== id); commit({ decks, selectedDeck: get().save.selectedDeck === id ? decks[0]?.id ?? null : get().save.selectedDeck }) },
    selectDeck: (id) => commit({ selectedDeck: id }),
    startMatch: ({ env, level, deckId, rung }) => {
      const sv = get().save
      if (sv.pendingReward) { set({ screen: 'reward' }); return 'Pick the card you won first.' }
      const sd = sv.decks.find((d) => d.id === deckId)
      if (!sd) return 'Choose a deck first.'
      const deckA = deckFromDraft(sd.draft)
      const errs = deckErrors(db, deckA)
      if (errs.length) return 'That deck is not legal yet. Fix it in the deck builder.'
      if (!tacticsOpen(levelInfo(sv.xp).level)) deckA.tactics = {} // PROG-2, only when the data flag enforces it
      if (!debug.unlockAll && deckA.sorties.some((so) => !get().owned.has(so.rig) || !get().owned.has(so.operator))) return 'That deck holds a card you do not own.'
      const seed = debug.seed ?? Math.floor(Math.random() * 0x7fffffff)
      let meta: MatchMeta
      const ri = rung ? RUNGS.findIndex((r) => r.id === rung) : -1
      const r = RUNGS[ri]
      if (r) {
        // a campaign match: the ladder Commander's own deck, AI level and battlefield
        const st = rungState(ri, sv.ladder.cleared, levelInfo(sv.xp).level)
        if (st.state === 'locked') return st.why ?? 'That Commander is not open yet.'
        meta = { seed, env: r.env, level: r.handicap.level, deckId, deckName: sd.name, deckA, deckB: rungDeck(r), enemyName: r.commander, rung: r.id, ...(rungHandicap(r) ? { handicap: rungHandicap(r)! } : {}) }
      } else {
        // a skirmish: a starter deck of another faction, chosen by the seed
        const mine = deckFaction(deckA)
        const pool = starterIds.filter((k) => deckFaction(starters[k]!) !== mine)
        const pick = (pool.length ? pool : starterIds)[seed % (pool.length || starterIds.length)]!
        const deckB: Deck = starters[pick]!
        const fb = deckFaction(deckB)
        meta = { seed, env, level, deckId, deckName: sd.name, deckA, deckB, enemyName: fb ? FACTION_NAME[fb] : 'Opposing force' }
      }
      commit({ selectedDeck: deckId, match: null }, { meta, resume: null, result: null, gains: null, granted: null, screen: 'match', matchKey: get().matchKey + 1 })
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
      const sv = get().save
      const o = outcome(r)
      const ri = r.meta.rung ? RUNGS.findIndex((x) => x.id === r.meta.rung) : -1
      const first = o === 'win' && ri >= 0 && ri === sv.ladder.cleared
      const xp = xpFor(o, first)
      const levelBefore = levelInfo(sv.xp).level, levelAfter = levelInfo(sv.xp + xp).level
      const unlocked: string[] = []
      for (let l = levelBefore + 1; l <= levelAfter; l++) unlocked.push(...unlocksAt(l))
      let parts = sv.parts + (first ? REWARDS.firstClear.parts : 0)
      let collection = sv.collection, rewardRng = sv.rewardRng, pendingReward = sv.pendingReward
      let granted: AppState['granted'] = null
      let noCard: string | null = null
      if (r.conceded && r.seconds < REWARDS.concedeMinSeconds) noCard = `A match conceded in under ${REWARDS.concedeMinSeconds} s gives no card.`
      else {
        // the roll happens once, here, and its result is written to the save with the advanced generator state
        const roll = rollOffer(rewardRng, o)
        rewardRng = roll.rng
        if (o === 'win' && roll.offer.options.length > 1) pendingReward = { options: roll.offer.options, at: Date.now(), enemy: r.meta.enemyName }
        else if (roll.offer.options[0]) { const g = grantCard(collection, parts, roll.offer.options[0]); collection = g.collection; parts = g.parts; granted = { id: g.id, converted: g.converted } }
      }
      const gains: Gains = { outcome: o, xp, levelBefore, levelAfter, unlocked, firstClear: first ? { commander: r.meta.enemyName, parts: REWARDS.firstClear.parts, xp: REWARDS.firstClear.xp } : null, noCard }
      // missions count every finished match, except one conceded too early to give a card
      const now = Date.now()
      const moved = noCard ? { state: sv.missions, progressed: [] } : applyMatch(sv.missions, factsOf({ outcome: o, rung: ri >= 0, stats: r.stats, deck: r.meta.deckA }), now)
      commit({
        match: null, history: [...sv.history, historyEntry(r, now)].slice(-50), xp: sv.xp + xp, parts, collection, rewardRng, pendingReward,
        ladder: { cleared: sv.ladder.cleared + (first ? 1 : 0) }, missions: moved.state,
      }, { result: r, gains, granted, missionGains: moved.progressed, missionPaid: null, resume: null, screen: 'afterAction', hasSave: true })
    },
    claimReward: (id) => {
      const sv = get().save
      if (!sv.pendingReward || !sv.pendingReward.options.includes(id)) return
      const g = grantCard(sv.collection, sv.parts, id)
      commit({ collection: g.collection, parts: g.parts, pendingReward: null }, { granted: { id, converted: g.converted } })
    },
    craft: (id) => {
      const sv = get().save
      const made = craftCard(sv.collection, sv.parts, id)
      if (!made) return 'That card cannot be built right now.'
      commit({ collection: made.collection, parts: made.parts }, { granted: { id, converted: 0 } })
      return null
    },
    scrap: (id) => { const sv = get().save; const r = scrapSpare(sv.collection, sv.parts, id); if (r) commit({ collection: r.collection, parts: r.parts }) },
    clearGranted: () => set({ granted: null }),
    claimMission: (id) => {
      const sv = get().save
      const c = claim(sv.missions, id, Date.now())
      if (!c) return
      let parts = sv.parts + (c.reward.parts ?? 0), collection = sv.collection, rewardRng = sv.rewardRng
      let card: string | null = null, converted = 0
      if (c.reward.card) {
        // one rolled card, from the same seeded generator as match rewards (a reload cannot reroll it)
        // (with the win odds, the first of the faces a win would have offered)
        const roll = rollOffer(rewardRng || newRewardSeed(), c.reward.card)
        rewardRng = roll.rng
        const id2 = roll.offer.options[0]
        if (id2) { const g = grantCard(collection, parts, id2); collection = g.collection; parts = g.parts; card = g.id; converted = g.converted }
      }
      commit({ missions: c.state, parts, collection, rewardRng }, { missionPaid: { title: c.def.title, reward: c.reward, card, converted } })
    },
    coachSeen: (id) => { if (!get().save.coachSeen.includes(id)) commit({ coachSeen: [...get().save.coachSeen, id] }) },
    coachOff: () => commit({ coachOff: true }),
    startTutorial: () => {
      const decks = tutorialDecks()
      if (!decks) return 'The guided match needs the starter decks, and they could not be read.'
      const meta: MatchMeta = { tutorial: true, seed: TUTORIAL_SEED, env: 'orbit', level: 'easy', deckId: 'tutorial', deckName: 'Training wing', deckA: decks.A, deckB: decks.B, enemyName: TUTORIAL_ENEMY }
      set({ meta, resume: null, result: null, gains: null, granted: null, screen: 'match', matchKey: get().matchKey + 1 })
      return null
    },
    finishTutorial: (done) => {
      // nothing is awarded and nothing goes into the match history: the lesson only remembers that it was flown
      if (done || get().save.tutorial === null) commit({ tutorial: done ? 'done' : 'skipped' })
      set({ meta: null, resume: null, screen: 'title' })
    },
    skipTutorial: () => { if (get().save.tutorial === null) commit({ tutorial: 'skipped' }) },
  }
})

export const newDeckId = (): string => `deck-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`
export const blankDeck = (n: number): SavedDeck => ({ id: newDeckId(), name: `Deck ${n}`, draft: emptyDraft() })
