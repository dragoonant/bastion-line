// The online deck editor: the same builder, working on the decks the match server holds for the online profile.
// A deck is sent as soon as it is legal with the online collection; an unfinished one stays a working copy here.
import { LIMITS } from '../../net/protocol'
import { useOnline } from '../online/store'
import { DeckBuilder, type DeckBook } from './DeckBuilder'

export function OnlineDeck() {
  const { profile, drafts, draftSel, draftState, draftNote, putDraft, selectDraft, deleteDraft, closeDecks } = useOnline()
  if (!profile) return null
  const cur = drafts.find((d) => d.id === draftSel) ?? drafts[0]
  const st = cur ? draftState[cur.id] : undefined
  const book: DeckBook = {
    online: true, decks: drafts, selected: cur?.id ?? null, owned: new Set(Object.keys(profile.collection).filter((id) => (profile.collection[id] ?? 0) > 0)),
    slots: LIMITS.decksMax,
    putDeck: putDraft, selectDeck: selectDraft, deleteDeck: (id) => { void deleteDraft(id) },
    back: closeDecks, backLabel: 'To the lobby',
    note: draftNote ?? (st === 'saved' ? 'Saved to the server.' : st === 'saving' ? 'Saving to the server.' : st ? 'Not on the server yet: finish the deck.' : `${profile.name}'s decks on the server.`),
  }
  return <div data-testid="online-deck" data-state={st ?? 'none'} style={{ display: 'contents' }}><DeckBuilder book={book} /></div>
}
