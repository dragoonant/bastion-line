// The binder: every card in the game as a card face, owned ones lit, with filters and set completion; and the
// workshop, where Parts (from duplicate cards and first ladder wins) build any missing card. Nothing is sold.
import { useMemo, useRef, useState } from 'react'
import { FACTIONS, RARITIES } from '../../engine'
import type { Rarity } from '../../engine'
import { cue, music } from '../audio'
import { CardFace } from '../components/CardFace'
import { bind, inspectHandlers, useInspect } from '../components/Inspect'
import { Reveal } from '../components/Reward'
import { allCardIds, cardOf, FACTION_NAME, kindOf, nameOf, type CardKind } from '../data'
import { completion, craftCost, craftProblem, rarityOf, REWARDS, spareValue, type Completion } from '../progress'
import { useApp } from '../store'
import { cap } from '../text'

type Have = 'all' | 'owned' | 'missing'
const KINDS: [CardKind, string][] = [['rig', 'Rigs'], ['operator', 'Operators'], ['tactic', 'Tactics']]

function BinderCard({ id, owned, count, cost, sel, onPick }: { id: string; owned: boolean; count: number; cost: number | null; sel: boolean; onPick(): void }) {
  const h = useRef(inspectHandlers(() => ({ kind: 'card', id }))).current
  return (
    <div className={'gc bc ' + (owned ? 'free' : 'locked') + (sel ? ' armed' : '')} data-testid={`bc-${id}`} data-owned={owned ? '1' : '0'} role="button" tabIndex={0}
      onClick={() => { if (!h.consumed()) onPick() }} onKeyDown={(e) => { if (e.key === 'Enter') onPick() }}>
      <CardFace id={id} scale={0.62} {...bind(h)} />
      {owned ? <span className="bc-n">Owned{count > 1 ? ` ×${count}` : ''}</span> : <span className="bc-n miss">{cost !== null ? `Build: ${cost} Parts` : 'Not owned'}</span>}
    </div>
  )
}
const Bar = ({ label, c }: { label: string; c: Completion }) => (
  <div className="cbar"><span>{label}</span><i><u style={{ width: c.of ? `${(c.have / c.of) * 100}%` : '0%' }} /></i><b>{c.have}/{c.of}</b></div>
)

export function Collection() {
  const { owned, save, go, craft, scrap, granted, clearGranted } = useApp()
  const [tab, setTab] = useState<CardKind>('rig')
  const [view, setView] = useState<'binder' | 'workshop'>('binder')
  const [faction, setFaction] = useState('')
  const [rarity, setRarity] = useState('')
  const [have, setHave] = useState<Have>('all')
  const [text, setText] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  music('deck')
  const comp = useMemo(() => completion(owned), [owned])
  const ids = useMemo(() => {
    const q = text.trim().toLowerCase()
    const list = allCardIds().filter((id) => {
      const c = cardOf(id)!
      if (kindOf(id) !== tab) return false
      if (rarity && c.rarity !== rarity) return false
      if (faction && (!('faction' in c) || c.faction !== faction)) return false
      if (view === 'workshop' ? owned.has(id) : have === 'owned' ? !owned.has(id) : have === 'missing' ? owned.has(id) : false) return false
      return !q || c.name.toLowerCase().includes(q)
    })
    // the workshop lists the cheapest builds first
    if (view === 'workshop') list.sort((a, b) => (craftCost(a) ?? 0) - (craftCost(b) ?? 0))
    return list
  }, [tab, rarity, faction, have, text, view, owned])
  const selCard = sel ? cardOf(sel) : undefined
  const selOwned = sel ? owned.has(sel) : false
  const problem = sel && !selOwned ? craftProblem(save.collection, save.parts, sel) : null
  const cost = sel ? craftCost(sel) : null
  const build = () => { if (!sel) return; const why = craft(sel); setConfirm(false); if (why) { cue('ui.deny'); setMsg(why) } else { cue('progress.craft'); setMsg(null) } }
  return (
    <div className="screen plain builder binder" data-testid="collection">
      <header className="bar"><h2>Collection</h2>
        <div className="seg"><button className={view === 'binder' ? 'on' : ''} data-testid="view-binder" onClick={() => setView('binder')}>Binder</button><button className={view === 'workshop' ? 'on' : ''} data-testid="view-workshop" onClick={() => setView('workshop')}>Workshop</button></div>
        <span className="partsbox" data-testid="parts"><b>{save.parts}</b> Parts</span>
        <span className="muted" data-testid="owned-count">{comp.total.have} of {comp.total.of} cards owned</span>
        <button className="btn" data-testid="back" onClick={() => { cue('ui.back'); go('title') }}>Back</button>
        <button className="btn" data-testid="to-deck" onClick={() => go('deck')}>Deck builder</button>
      </header>
      <div className="builder-body">
        <section className="coll">
          <div className="filters">
            <div className="seg">{KINDS.map(([k, label]) => <button key={k} className={tab === k ? 'on' : ''} data-testid={`ctab-${k}`} onClick={() => setTab(k)}>{label}</button>)}</div>
            <label className="fsel"><span>Faction</span><select value={faction} data-testid="cf-faction" onChange={(e) => setFaction(e.target.value)}><option value="">All</option>{FACTIONS.map((f) => <option key={f} value={f}>{FACTION_NAME[f]}</option>)}</select></label>
            <label className="fsel"><span>Rarity</span><select value={rarity} data-testid="cf-rarity" onChange={(e) => setRarity(e.target.value)}><option value="">All</option>{RARITIES.map((r) => <option key={r} value={r}>{cap(r)}</option>)}</select></label>
            {view === 'binder' && <label className="fsel"><span>Show</span><select value={have} data-testid="cf-have" onChange={(e) => setHave(e.target.value as Have)}><option value="all">All cards</option><option value="owned">Owned</option><option value="missing">Missing</option></select></label>}
            <label className="fsel grow"><span>Search</span><input value={text} placeholder="card name" data-testid="cf-text" onChange={(e) => setText(e.target.value)} /></label>
          </div>
          <div className="grid wide" data-testid="binder-grid">
            {ids.map((id) => <BinderCard key={id} id={id} owned={owned.has(id)} count={save.collection[id] ?? 0} cost={craftCost(id)} sel={sel === id} onPick={() => { cue('ui.arm'); setSel(sel === id ? null : id); setMsg(null); clearGranted() }} />)}
            {ids.length === 0 && <p className="muted pad">{view === 'workshop' ? 'Nothing left to build here: you own every card that matches.' : 'No card matches these filters.'}</p>}
          </div>
        </section>
        <aside className="plate binder-side">
          {granted && !sel ? <Reveal scale={0.62} title="Built in the workshop" /> : selCard && sel ? (
            <div className="craft" data-testid="craft-panel">
              <h3>{nameOf(sel)}</h3>
              <span className="muted">{cap(selCard.rarity)}{'faction' in selCard ? ` · ${FACTION_NAME[selCard.faction]}` : ' · Tactic'}</span>
              {selOwned ? (
                <>
                  <p className="ok" data-testid="craft-owned">In your collection{(save.collection[sel] ?? 0) > 1 ? `: ${save.collection[sel]} copies` : ''}. A deck fields a card once.</p>
                  {spareValue(save.collection, sel) !== null && <button className="btn" data-testid="scrap-spare" onClick={() => { cue('progress.parts'); scrap(sel) }}>Break down a spare {nameOf(sel)} for {spareValue(save.collection, sel)} Parts</button>}
                </>
              ) : (
                <>
                  <p>Build cost: <b>{cost}</b> Parts. You have <b>{save.parts}</b>.</p>
                  {problem && <p className="problems" data-testid="craft-problem">{problem}</p>}
                  <button className="btn stamp" disabled={!!problem} data-testid="craft-build" onClick={() => setConfirm(true)}>Build {nameOf(sel)}</button>
                </>
              )}
              <button className="btn small" data-testid="craft-inspect" onClick={(e) => useInspect.getState().open({ kind: 'card', id: sel }, { x: e.clientX, y: e.clientY }, true)}>Read the card</button>
              {msg && <p className="problems">{msg}</p>}
            </div>
          ) : (
            <p className="muted">Pick a card to see it here. Hold or right-click any card to read it in full.</p>
          )}
          <h3>Set completion</h3>
          <div className="cbars" data-testid="completion">
            <Bar label="All cards" c={comp.total} />
            {FACTIONS.map((f) => <Bar key={f} label={FACTION_NAME[f]} c={comp.faction[f] ?? { have: 0, of: 0 }} />)}
            {comp.faction.tactics && <Bar label="Tactics" c={comp.faction.tactics} />}
            {RARITIES.map((r: Rarity) => <Bar key={r} label={cap(r)} c={comp.rarity[r]} />)}
          </div>
          <p className="muted small">Every match gives a card: a win lets you keep one of {REWARDS.winChoices}. A copy beyond {REWARDS.copyCap} becomes Parts ({RARITIES.map((r) => `${cap(r)} ${REWARDS.partsForDuplicate[r]}`).join(', ')}). Nothing here can be bought.</p>
        </aside>
      </div>
      {confirm && sel && cost !== null && (
        <div className="veil"><div className="clipboard"><span className="clip" /><h2>Workshop order</h2>
          <p>Build <b>{nameOf(sel)}</b> ({cap(rarityOf(sel) ?? '')}) for <b>{cost}</b> Parts? You will have {save.parts - cost} Parts left.</p>
          <div className="col"><button className="btn stamp" data-testid="craft-confirm" onClick={() => { build(); setSel(null) }}>Build {nameOf(sel)} for {cost} Parts</button><button className="btn" onClick={() => setConfirm(false)}>Not now</button></div>
        </div></div>
      )}
    </div>
  )
}
