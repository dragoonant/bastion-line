import { describe, expect, it } from 'vitest'
import { CORRUPT_KEY, SAVE_KEY, SAVE_VERSION, deckFromDraft, draftFromDeck, freshSave, loadSave, migrate, writeSave, type StorageLike } from '../../src/client/save'
import { starters, starterIds } from '../../src/client/data'

function mem(init: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...init }
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v }, removeItem: (k) => { delete data[k] } }
}

describe('save', () => {
  it('starts fresh with no problem when nothing is stored', () => {
    const r = loadSave(mem())
    expect(r.existed).toBe(false); expect(r.problem).toBeNull(); expect(r.save.v).toBe(SAVE_VERSION)
  })
  it('round-trips through storage', () => {
    const st = mem()
    const s = freshSave()
    s.commander = 'Tester'; s.decks = [{ id: 'd1', name: 'One', draft: draftFromDeck(starters[starterIds[0]!]!) }]; s.selectedDeck = 'd1'; s.settings.quality = 'low'
    expect(writeSave(st, s)).toBeNull()
    const r = loadSave(st)
    expect(r.existed).toBe(true); expect(r.save).toEqual(s)
    expect(deckFromDraft(r.save.decks[0]!.draft)).toEqual(starters[starterIds[0]!])
  })
  it('migrates a version 1 save (engine decks, coachDone)', () => {
    const v1 = { v: 1, commander: 'Old', decks: [{ id: 'a', name: 'Mine', deck: starters[starterIds[1]!] }], selectedDeck: 'a', coachDone: true }
    const s = migrate(v1)
    expect(s.v).toBe(SAVE_VERSION); expect(s.commander).toBe('Old'); expect(s.coachOff).toBe(true)
    expect(deckFromDraft(s.decks[0]!.draft)).toEqual(starters[starterIds[1]!]); expect(s.selectedDeck).toBe('a')
  })
  it('repairs odd fields instead of failing', () => {
    const s = migrate({ v: SAVE_VERSION, commander: 42, decks: 'no', settings: { quality: 'ultra', master: 7 }, selectedDeck: 'ghost' })
    expect(s.commander).toBe(''); expect(s.decks).toEqual([]); expect(s.settings.quality).toBe('high'); expect(s.settings.master).toBe(1); expect(s.selectedDeck).toBeNull()
  })
  it('recovers from a corrupt save with a message and keeps the old text', () => {
    const st = mem({ [SAVE_KEY]: '{"v":2,"comm' })
    const r = loadSave(st)
    expect(r.existed).toBe(false); expect(r.problem).toMatch(/could not be read/); expect(r.save).toEqual(freshSave())
    expect(st.data[CORRUPT_KEY]).toBe('{"v":2,"comm'); expect(st.data[SAVE_KEY]).toBeUndefined()
  })
  it('refuses a save from a newer build and a non-object', () => {
    expect(loadSave(mem({ [SAVE_KEY]: JSON.stringify({ v: 99 }) })).problem).toMatch(/newer/)
    expect(loadSave(mem({ [SAVE_KEY]: '[1,2]' })).problem).toBeTruthy()
  })
  it('reports refused storage', () => {
    expect(loadSave(null).problem).toMatch(/refused/)
    const full: StorageLike = { getItem: () => null, setItem: () => { throw new Error('quota') }, removeItem: () => {} }
    expect(writeSave(full, freshSave())).toBeTruthy()
  })
})
