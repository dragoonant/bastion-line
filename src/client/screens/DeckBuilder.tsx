// Deck builder: the collection as a grid of card faces with filters, five Sortie rails (a Rig paired with an
// Operator) plus a main and a sub Tactic, live validation from the engine, live links, and import codes.
import { useMemo, useRef, useState } from 'react'
import { useWindowSize } from '../components/useBox'
import { createMatch, deckErrors, FACTIONS, CLASSES, DOCTRINES, RARITIES, query } from '../../engine'
import type { Deck } from '../../engine'
import { cue, music } from '../audio'
import { CardFace, linkName } from '../components/CardFace'
import { Check, ClassIcon, Cross, DoctrineIcon, Drop, Lens } from '../components/Icons'
import { bind, inspectHandlers, useInspect } from '../components/Inspect'
import { allCardIds, db, FACTION_NAME, kindOf, type CardKind } from '../data'
import { exportDeck, importDeck } from '../deckcode'
import { deckFromDraft, draftFromDeck, SLOTS, type DeckDraft, type SavedDeck } from '../save'
import { blankDeck, newDeckId, useApp } from '../store'
import { cap, deckProblem, shortName } from '../text'
import { deckSlots, levelInfo } from '../progress'

interface Filters { faction: string; role: string; cls: string; rarity: string; cost: string; link: string; text: string; owned: boolean }
const NO_FILTERS: Filters = { faction: '', role: '', cls: '', rarity: '', cost: '', link: '', text: '', owned: true }
const inDraft = (d: DeckDraft): Set<string> => { const s = new Set<string>(); for (const x of d.sorties) { if (x.rig) s.add(x.rig); if (x.operator) s.add(x.operator) } if (d.tactics.main) s.add(d.tactics.main); if (d.tactics.sub) s.add(d.tactics.sub); return s }

export function matches(id: string, kind: CardKind, f: Filters): boolean {
  const r = db.rigs[id], o = db.operators[id], t = db.tactics[id]
  const c = r ?? o ?? t
  if (!c) return false
  if (f.rarity && c.rarity !== f.rarity) return false
  if (f.text) { const hay = `${c.name} ${r?.ability?.name ?? ''} ${r?.ability?.text ?? ''} ${r?.strike.name ?? ''} ${o?.skill.name ?? ''} ${o?.skill.text ?? ''} ${t?.text ?? ''} ${r?.chassis ?? ''}`.toLowerCase(); if (!hay.includes(f.text.toLowerCase())) return false }
  if (kind === 'tactic') return !f.link || t?.requiresLink === f.link
  const u = (r ?? o)!
  if (f.faction && u.faction !== f.faction) return false
  if (f.cost && String(u.cost) !== f.cost) return false
  if (f.link && !u.links.includes(f.link)) return false
  if (f.role && o && o.doctrine !== f.role) return false
  if (f.cls && r && r.class !== f.cls) return false
  return true
}

/** Puts a card into a draft: a named rail, else the first rail with room for its kind. Returns null when nothing fits. */
export function place(d: DeckDraft, id: string, slot?: number): DeckDraft | null {
  const kind = kindOf(id)
  if (!kind) return null
  const next: DeckDraft = { sorties: d.sorties.map((s) => ({ ...s })), tactics: { ...d.tactics } }
  if (kind === 'tactic') { const t = db.tactics[id]!; next.tactics[t.slot] = id; return next }
  const key = kind === 'rig' ? 'rig' : 'operator'
  for (const s of next.sorties) if (s[key] === id) delete s[key] // a card sits on one rail only
  const i = slot ?? next.sorties.findIndex((s) => !s[key])
  if (i < 0 || !next.sorties[i]) return null
  next.sorties[i]![key] = id
  return next
}

function GridCard({ id, state, armed, onArm, onDragStart }: { id: string; state: 'free' | 'in' | 'locked'; armed: boolean; onArm: () => void; onDragStart: (id: string, e: React.PointerEvent) => void }) {
  const h = useRef(inspectHandlers(() => ({ kind: 'card', id }))).current
  const start = useRef<{ x: number; y: number; id: number } | null>(null)
  // the full face where there is room for it at a size whose small print is 12 px as drawn; the short face on a narrow window
  const wide = useWindowSize().w > 1150
  return (
    <CardFace id={id} scale={wide ? 0.86 : 0.62} className={`gc ${state}${armed ? ' armed' : ''}`} data-testid={`card-${id}`}
      onContextMenu={h.onContextMenu}
      onPointerDown={(e) => { h.onPointerDown(e); if (e.button === 0) start.current = { x: e.clientX, y: e.clientY, id: e.pointerId } }}
      onPointerMove={(e) => { h.onPointerMove(e); const s = start.current; if (s && s.id === e.pointerId && state === 'free' && Math.hypot(e.clientX - s.x, e.clientY - s.y) > (e.pointerType === 'mouse' ? 6 : 10)) { start.current = null; onDragStart(id, e) } }}
      onPointerUp={() => { h.onPointerUp(); const had = start.current; start.current = null; if (had && !h.consumed() && state === 'free') onArm() }}
      onPointerLeave={h.onPointerLeave} onPointerCancel={() => { h.onPointerCancel(); start.current = null }}>
      {state === 'in' && <span className="gc-tag">In deck</span>}
      {state === 'locked' && <span className="gc-tag lock">Not owned</span>}
      <button className="lens" aria-label="Inspect" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={(e) => { const r = e.currentTarget.parentElement!.getBoundingClientRect(); useInspect.getState().open({ kind: 'card', id }, { x: r.left + r.width / 2, y: r.top + r.height / 2 }, true) }}><Lens size={16} /></button>
    </CardFace>
  )
}

function SlotHalf({ id, kind, onClear }: { id?: string; kind: 'rig' | 'operator'; onClear: () => void }) {
  const h = useRef(inspectHandlers(() => (id ? { kind: 'card', id } : null))).current
  const r = id ? db.rigs[id] : undefined, o = id ? db.operators[id] : undefined
  const c = r ?? o
  if (!id || !c) return <div className={`half empty ${kind}`}><span>{kind === 'rig' ? 'Rig' : 'Operator'}</span><small>drop or click a card</small></div>
  return (
    <div className={`half f-${c.faction} r-${c.rarity}`} {...bind(h)} onPointerUp={() => { h.onPointerUp(); h.consumed() }}>
      <span className="half-ico">{r ? <ClassIcon c={r.class} size={18} /> : o ? <DoctrineIcon d={o.doctrine} size={18} /> : null}</span>
      <span className="half-name">{r ? c.name : shortName(c.name)}</span>
      <span className="half-cost"><Drop size={13} />{c.cost}</span>
      <button className="x" aria-label="Remove" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={onClear}><Cross size={14} /></button>
    </div>
  )
}

/** Where the builder's decks live: the local save (default) or the online profile on the server. */
export interface DeckBook {
  online: boolean
  decks: SavedDeck[]
  selected: string | null
  owned: Set<string>
  slots: number
  putDeck(d: SavedDeck): void
  deleteDeck(id: string): void
  selectDeck(id: string): void
  back(): void
  backLabel: string
  /** one line under the title: whose decks these are and whether the last edit is stored */
  note?: string
}
export function DeckBuilder({ book }: { book?: DeckBook } = {}) {
  const app = useApp()
  const local: DeckBook = {
    online: false, decks: app.save.decks, selected: app.save.selectedDeck, owned: app.owned, slots: deckSlots(levelInfo(app.save.xp).level),
    putDeck: app.putDeck, deleteDeck: app.deleteDeck, selectDeck: app.selectDeck,
    back: () => app.go(app.save.starter ? 'setup' : 'title'), backLabel: app.save.starter ? 'To launch orders' : 'Back',
  }
  const b = book ?? local
  const { owned, putDeck, deleteDeck, selectDeck } = b
  const save = { decks: b.decks, selectedDeck: b.selected }
  music('deck')
  const [tab, setTab] = useState<CardKind>('rig')
  const [f, setF] = useState<Filters>(NO_FILTERS)
  const [armed, setArmed] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null)
  const [io, setIo] = useState<{ mode: 'export' | 'import'; text: string; msg: string | null } | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const current: SavedDeck | undefined = save.decks.find((d) => d.id === save.selectedDeck) ?? save.decks[0]
  const draft = current?.draft
  const used = useMemo(() => (draft ? inDraft(draft) : new Set<string>()), [draft])
  const ids = useMemo(() => allCardIds().filter((id) => kindOf(id) === tab && matches(id, tab, f) && (!f.owned || owned.has(id))), [tab, f, owned])
  const costs = useMemo(() => [...new Set([...Object.values(db.rigs), ...Object.values(db.operators)].map((c) => c.cost))].sort((a, b) => a - b), [])
  const tagIds = useMemo(() => Object.keys(db.links.tags).sort((a, b) => linkName(a).localeCompare(linkName(b))), [])

  const deck: Deck | null = draft ? deckFromDraft(draft) : null
  const errs = deck ? deckErrors(db, deck) : []
  const known = !!deck && deck.sorties.every((s) => db.rigs[s.rig] && db.operators[s.operator])
  const links = deck && known ? query.links(db, deck) : null
  const missing = draft ? [...used].filter((id) => !owned.has(id)) : []
  const legal = !!deck && errs.length === 0 && missing.length === 0
  // live numbers for a legal deck come from the engine: a throwaway match is created and queried
  const preview = useMemo(() => { if (!deck || errs.length) return null; try { return createMatch({ seed: 1, env: 'orbit', decks: { A: deck, B: deck }, cards: db }) } catch { return null } }, [JSON.stringify(deck), errs.length]) // eslint-disable-line
  const completeIdx: number[] = draft ? draft.sorties.map((s, i) => (s.rig && s.operator ? i : -1)).filter((i) => i >= 0) : []

  const update = (d: DeckDraft | null) => { if (!current) return; if (!d) { cue('ui.deny'); return } cue('ui.drop'); cue('ui.save'); putDeck({ ...current, draft: d }); setArmed(null) }
  const add = (id: string, slot?: number) => { if (!draft) return; update(place(draft, id, slot)) }
  const clear = (slot: number, key: 'rig' | 'operator') => { if (!draft) return; const d: DeckDraft = { sorties: draft.sorties.map((s) => ({ ...s })), tactics: { ...draft.tactics } }; delete d.sorties[slot]![key]; update(d) }
  const clearTac = (k: 'main' | 'sub') => { if (!draft) return; const d: DeckDraft = { sorties: draft.sorties, tactics: { ...draft.tactics } }; delete d.tactics[k]; update(d) }
  const slots = b.slots
  const full = save.decks.length >= slots
  const newDeck = () => { if (full) return; const d = blankDeck(save.decks.length + 1); putDeck(d); selectDeck(d.id) }

  const onDragStart = (id: string, e: React.PointerEvent) => {
    setArmed(id); setDrag({ id, x: e.clientX, y: e.clientY })
    const move = (ev: PointerEvent) => setDrag({ id, x: ev.clientX, y: ev.clientY })
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      setDrag(null)
      const el = document.elementFromPoint(ev.clientX, ev.clientY)
      const slotEl = el?.closest('[data-drop-slot]')
      if (slotEl) { add(id, Number(slotEl.getAttribute('data-drop-slot'))); return }
      if (el?.closest('[data-drop-tactic]') && kindOf(id) === 'tactic') { add(id); return }
      // dropped on a card of the other kind in the grid: pair the two on the first open rail
      const other = el?.closest('[data-card]')?.getAttribute('data-card')
      const ko = other ? kindOf(other) : null, k = kindOf(id)
      if (other && draft && ko && k && ko !== k && ko !== 'tactic' && k !== 'tactic') {
        const i = draft.sorties.findIndex((s) => !s.rig && !s.operator)
        if (i >= 0) { const a = place(draft, id, i); update(a ? place(a, other, i) : null) }
      }
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  const armedCard = armed ? db.rigs[armed] ?? db.operators[armed] ?? db.tactics[armed] : undefined
  const Sel = (p: { k: keyof Filters; label: string; opts: [string, string][] }) => (
    <label className="fsel"><span>{p.label}</span><select value={String(f[p.k])} data-testid={`f-${p.k}`} onChange={(e) => setF({ ...f, [p.k]: e.target.value })}><option value="">All</option>{p.opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
  )
  const doctrineCount = (d: string) => deck?.sorties.filter((s) => db.operators[s.operator]?.doctrine === d).length ?? 0

  return (
    <div className="screen plain builder" data-testid="builder">
      <header className="bar">
        {b.online && <span className="on-badge" data-testid="profile-kind">Online profile</span>}
        <h2>{b.online ? 'Online decks' : 'Deck builder'}</h2>
        <div className="deckpick">
          <select value={current?.id ?? ''} data-testid="deck-select" onChange={(e) => selectDeck(e.target.value)}>{save.decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}{!save.decks.length && <option value="">No deck yet</option>}</select>
          {current && <input value={current.name} maxLength={32} data-testid="deck-name" aria-label="Deck name" onChange={(e) => putDeck({ ...current, name: e.target.value })} />}
          <button className="btn small" data-testid="deck-new" disabled={full} onClick={newDeck}>New deck</button>
          {current && <button className="btn small" data-testid="deck-copy" disabled={full} onClick={() => { const d = { ...current, id: newDeckId(), name: `${current.name} copy`.slice(0, 32) }; putDeck(d); selectDeck(d.id) }}>Copy</button>}
          {current && <button className="btn small" data-testid="deck-export" onClick={() => setIo({ mode: 'export', text: exportDeck(deckFromDraft(current.draft), current.name), msg: null })}>Export code</button>}
          <button className="btn small" data-testid="deck-import" disabled={full} onClick={() => setIo({ mode: 'import', text: '', msg: null })}>Import code</button>
          <span className="muted" data-testid="deck-slots">Decks {save.decks.length}/{slots}{full ? (b.online ? ' · the server keeps no more' : ' · more slots open with Commander level') : ''}</span>
          {b.note && <span className="muted" data-testid="deck-note">{b.note}</span>}
          {current && <button className="btn small danger" data-testid="deck-delete" onClick={() => setConfirmDel(true)}>Delete</button>}
        </div>
        <button className="btn" data-testid="back" onClick={() => { cue('ui.back'); b.back() }}>{b.backLabel}</button>
      </header>
      <div className="builder-body">
        <section className="coll">
          <div className="filters">
            <div className="seg">{(['rig', 'operator', 'tactic'] as CardKind[]).map((k) => <button key={k} className={tab === k ? 'on' : ''} data-testid={`tab-${k}`} onClick={() => setTab(k)}>{k === 'rig' ? 'Rigs' : k === 'operator' ? 'Operators' : 'Tactics'}</button>)}</div>
            <Sel k="faction" label="Faction" opts={FACTIONS.map((x) => [x, FACTION_NAME[x]])} />
            <Sel k="role" label="Role" opts={DOCTRINES.map((x) => [x, cap(x)])} />
            <Sel k="cls" label="Class" opts={CLASSES.map((x) => [x, cap(x)])} />
            <Sel k="rarity" label="Rarity" opts={RARITIES.map((x) => [x, cap(x)])} />
            <Sel k="cost" label="Cost" opts={costs.map((x) => [String(x), String(x)])} />
            <Sel k="link" label="Link" opts={tagIds.map((x) => [x, linkName(x)])} />
            <label className="fsel grow"><span>Search</span><input value={f.text} placeholder="name or rules text" data-testid="f-text" onChange={(e) => setF({ ...f, text: e.target.value })} /></label>
            <button className={'switch mini' + (f.owned ? ' on' : '')} data-testid="f-owned" onClick={() => setF({ ...f, owned: !f.owned })}><i /><span><b>Owned only</b></span></button>
          </div>
          <div className="grid" data-testid="grid">
            {ids.map((id) => <GridCard key={id} id={id} armed={armed === id} state={!owned.has(id) ? 'locked' : used.has(id) ? 'in' : 'free'} onArm={() => { cue('ui.arm'); setArmed(armed === id ? null : id) }} onDragStart={onDragStart} />)}
            {ids.length === 0 && <p className="muted pad">No card matches these filters.</p>}
          </div>
          <div className="gridfoot">
            <span className="muted" data-testid="count">{ids.length} shown · {owned.size} owned of {allCardIds().length}</span>
            <button className="btn stamp" disabled={!armedCard || !draft} data-testid="add-armed" onClick={() => armed && add(armed)}>{armedCard ? `Add ${armedCard.name} to the deck` : 'Click a card to pick it, or drag it onto a rail'}</button>
          </div>
        </section>
        <aside className="deckpanel" data-testid="deckpanel">
          {!current && <div className="pad"><p>No deck yet.</p><button className="btn" onClick={newDeck}>Start a new deck</button></div>}
          {draft && (
            <>
              <div className="rails-list">
                {draft.sorties.slice(0, SLOTS).map((s, i) => {
                  const ci = completeIdx.indexOf(i)
                  const sig = ci >= 0 && links?.sorties[ci]?.signature
                  const st = preview && ci >= 0 ? query.sortieStats(preview, 'A', ci) : null
                  return (
                    <div key={i} className={'railslot' + (armed && kindOf(armed) !== 'tactic' ? ' target' : '')} data-drop-slot={i} data-testid={`slot-${i}`} onClick={() => { if (armed && kindOf(armed) !== 'tactic') add(armed, i) }}>
                      <span className="railno">{i + 1}</span>
                      <SlotHalf id={s.rig} kind="rig" onClear={() => clear(i, 'rig')} />
                      <SlotHalf id={s.operator} kind="operator" onClear={() => clear(i, 'operator')} />
                      <span className="railinfo">{st ? <><Drop size={13} /><b>{st.cost}</b><small>{st.maxHp} hull</small></> : <small>{s.rig && s.operator ? '' : 'open'}</small>}{sig && <em>Signature</em>}</span>
                    </div>
                  )
                })}
                <div className={'tacslots' + (armed && kindOf(armed) === 'tactic' ? ' target' : '')} data-drop-tactic="1" onClick={() => { if (armed && kindOf(armed) === 'tactic') add(armed) }}>
                  {(['main', 'sub'] as const).map((k) => { const id = draft.tactics[k]; const t = id ? db.tactics[id] : undefined; return (
                    <div key={k} className={'tacslot' + (t ? '' : ' empty')} data-testid={`tac-${k}`}><span className="lbl">{k} Tactic</span><b>{t ? t.name : 'open'}</b>{t && <button className="x" aria-label="Remove" onClick={(e) => { e.stopPropagation(); clearTac(k) }}><Cross size={14} /></button>}</div>
                  ) })}
                </div>
              </div>
              <div className={'verdict' + (legal ? ' ok' : '')} data-testid="verdict">
                {legal ? <p><Check size={16} /> Legal deck, ready to fly.</p> : (
                  <>
                    {draft.sorties.map((s, i) => (!s.rig !== !s.operator ? <p key={i}>Rail {i + 1} needs {s.rig ? 'an Operator' : 'a Rig'}.</p> : null))}
                    {errs.map((e) => <p key={e}>{deckProblem(db, e)}</p>)}
                    {missing.length > 0 && <p>Not in your collection: {missing.map((id) => db.rigs[id]?.name ?? db.operators[id]?.name ?? db.tactics[id]?.name ?? id).join(', ')}.</p>}
                  </>
                )}
              </div>
              <div className="readout">
                <div><span className="lbl">Roles</span>{DOCTRINES.map((d) => <span key={d} className="chip"><DoctrineIcon d={d} size={14} /> {doctrineCount(d)} {cap(d)}</span>)}</div>
                <div><span className="lbl">Cost curve</span>{preview ? (() => {
                  const cs = completeIdx.map((_, ci) => query.launchCost(preview, 'A', ci))
                  const max = Math.max(...cs, 1)
                  return <span className="curve">{[...cs].sort((a, b) => a - b).map((c, i) => <i key={i} style={{ height: `${(c / max) * 100}%` }}><b>{c}</b></i>)}</span>
                })() : <small className="muted">shown for a legal deck</small>}</div>
              </div>
              <div className="links" data-testid="linkpanel">
                <span className="lbl">Links</span>
                {links ? (
                  <>
                    {links.tags.map((t) => <div key={t.id} className={'link' + (t.active ? ' on' : t.count === t.threshold - 1 ? ' near' : '')}><b>{t.name}</b><em>{t.count}/{t.threshold}</em><p>{t.active ? db.links.tags[t.id]?.text : t.count === t.threshold - 1 ? `One more ${t.name} card switches this on.` : db.links.tags[t.id]?.text}</p></div>)}
                    {links.counts.map((c) => <div key={c.id} className={'link' + (c.active ? ' on' : c.have === c.min - 1 ? ' near' : '')}><b>{c.name}</b><em>{c.have}/{c.min}</em><p>{!c.active && c.have === c.min - 1 ? 'One more switches this on. ' : ''}{db.links.counts.find((x) => x.id === c.id)?.text}</p></div>)}
                    {links.tags.length === 0 && <p className="muted">Pair a Rig with an Operator to see links.</p>}
                  </>
                ) : <p className="muted">Links appear once the paired cards are known.</p>}
              </div>
            </>
          )}
        </aside>
      </div>
      {drag && <div className="dragcard" style={{ left: drag.x, top: drag.y }}><CardFace id={drag.id} scale={0.5} /></div>}
      {io && (
        <div className="veil"><div className="clipboard wide"><span className="clip" />
          <h2>{io.mode === 'export' ? 'Deck code' : 'Import a deck code'}</h2>
          <textarea readOnly={io.mode === 'export'} value={io.text} data-testid="code-text" rows={4} spellCheck={false} onChange={(e) => setIo({ ...io, text: e.target.value, msg: null })} onFocus={(e) => io.mode === 'export' && e.target.select()} />
          {io.msg && <p className="problems" data-testid="code-msg">{io.msg}</p>}
          <div className="rowbtns">
            {io.mode === 'export' ? <button className="btn stamp" data-testid="code-copy" onClick={() => { void navigator.clipboard?.writeText(io.text).then(() => setIo({ ...io, msg: 'Copied.' }), () => setIo({ ...io, msg: 'Select the code and copy it by hand.' })) }}>Copy the code</button>
              : <button className="btn stamp" data-testid="code-import" onClick={() => {
                const r = importDeck(db, io.text)
                if (!r.deck) { setIo({ ...io, msg: r.problem }); return }
                const d: SavedDeck = { id: newDeckId(), name: r.name || `Imported deck ${save.decks.length + 1}`, draft: draftFromDeck(r.deck) }
                putDeck(d); selectDeck(d.id); setIo(null)
              }}>Import as a new deck</button>}
            <button className="btn" data-testid="code-close" onClick={() => setIo(null)}>Close</button>
          </div>
        </div></div>
      )}
      {confirmDel && current && (
        <div className="veil"><div className="clipboard"><span className="clip" /><h2>Delete {current.name}?</h2><p>The deck is removed. Your cards stay in the collection.</p>
          <div className="col"><button className="btn danger" data-testid="delete-confirm" onClick={() => { deleteDeck(current.id); setConfirmDel(false) }}>Delete {current.name}</button><button className="btn" onClick={() => setConfirmDel(false)}>Keep it</button></div></div></div>
      )}
    </div>
  )
}
