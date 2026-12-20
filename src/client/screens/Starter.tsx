// Starter pick: three decks shown as card faces, one named confirm (rule 33).
import { useEffect, useRef, useState } from 'react'
import { query } from '../../engine'
import { cue } from '../audio'
import { CardFace, linkName } from '../components/CardFace'
import { FactionIcon } from '../components/Icons'
import { bind, inspectHandlers } from '../components/Inspect'
import { db, deckFaction, FACTION_NAME, starterIds, starters } from '../data'
import { useApp } from '../store'

const BLURB: Record<string, string> = {
  concord: 'Fast and precise. Strong Operator skills, thin hulls.',
  dominion: 'Slow and durable. Wins by holding the line and grinding.',
  league: 'Burst damage on structures, tricks and ambushes.',
}
export function Mini({ id, scale }: { id: string; scale: number }) {
  const h = useRef(inspectHandlers(() => ({ kind: 'card', id }))).current
  return <CardFace id={id} scale={scale} {...bind(h)} />
}

export function Starter() {
  const { pickStarter, go } = useApp()
  const [sel, setSel] = useState<string | null>(null)
  const selF = sel ? deckFaction(starters[sel]!) : null
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => { const f = () => setVp({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, [])
  // two pairs a row, three rows of pairs and a row of Tactics: the cards are sized to fit the column
  const sc = Math.max(0.36, Math.min(0.5, (vp.w / 3 - 112) / (4 * 240), (vp.h - 270) / (4 * 336)))
  return (
    <div className="screen plain starter" data-testid="starter">
      <header className="bar"><h2>Choose your first deck</h2><p className="muted">You keep the cards of all three; this one is the deck you fly first. Right-click or hold a card to read it.</p></header>
      <div className="starters">
        {starterIds.map((k) => {
          const d = starters[k]!
          const f = deckFaction(d)
          const links = query.links(db, d)
          return (
            <button key={k} className={`starterdeck${sel === k ? ' on' : ''} ${f ? `f-${f}` : ''}`} data-testid={`starter-${k}`} onClick={() => { cue('ui.arm'); setSel(k) }}>
              <h3>{f && <FactionIcon f={f} size={24} />} {f ? FACTION_NAME[f] : k}</h3>
              <p>{(f && BLURB[f]) ?? ''}</p>
              <div className="pairs">{d.sorties.map((s, i) => <div className="pair" key={i}><Mini id={s.rig} scale={sc} /><Mini id={s.operator} scale={sc} /></div>)}</div>
              <div className="tacrow">{[d.tactics.main, d.tactics.sub].filter((x): x is string => !!x).map((t) => <Mini key={t} id={t} scale={sc} />)}
                <div className="linklist"><b>Links on</b>{links.active.length ? links.active.map((l) => <span key={l}>{linkName(l)}</span>) : <span>None</span>}</div>
              </div>
            </button>
          )
        })}
      </div>
      <footer className="bar foot">
        <button className="btn" onClick={() => go('title')}>Back</button>
        <button className="btn stamp" disabled={!sel} data-testid="starter-confirm" onClick={() => { if (sel) { cue('ui.confirm'); pickStarter(sel) } }}>{sel && selF ? `Take the ${FACTION_NAME[selF]} deck` : 'Pick a deck above'}</button>
      </footer>
    </div>
  )
}
