// Starter pick: three decks shown as card faces, one named confirm (rule 33).
import { useRef, useState } from 'react'
import { query } from '../../engine'
import { cue } from '../audio'
import { CardFace, linkName } from '../components/CardFace'
import { FactionIcon } from '../components/Icons'
import { bind, inspectHandlers } from '../components/Inspect'
import { db, deckFaction, FACTION_NAME, starterIds, starters } from '../data'
import { useApp } from '../store'
import { fitBlocks, useBox, useWindowSize } from '../components/useBox'

/** what a deck's column holds besides its faces: padding, name, two lines of blurb, three lines of links, gaps */
const DECK_CHROME = 196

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
  // the faces are sized to the room a deck's column has: as many pairs side by side as gives the largest faces
  const [ref, box] = useBox<HTMLDivElement>()
  const win = useWindowSize()
  const fit = fitBlocks((box.w || win.w - 36) / 3 - 52, (box.h || win.h - 190) - DECK_CHROME, 6, 2, { maxPerRow: 3 })
  const sc = fit.scale
  return (
    <div className="screen plain starter" data-testid="starter">
      <header className="bar"><h2>Choose your first deck</h2><p className="muted">You keep the cards of all three; this one is the deck you fly first. Right-click or hold a card to read it.</p></header>
      <div className="starters" ref={ref}>
        {starterIds.map((k) => {
          const d = starters[k]!
          const f = deckFaction(d)
          const links = query.links(db, d)
          return (
            <button key={k} className={`starterdeck${sel === k ? ' on' : ''} ${f ? `f-${f}` : ''}`} data-testid={`starter-${k}`} onClick={() => { cue('ui.arm'); setSel(k) }}>
              <h3>{f && <FactionIcon f={f} size={24} />} {f ? FACTION_NAME[f] : k}</h3>
              <p>{(f && BLURB[f]) ?? ''}</p>
              <div className="pairs" style={{ width: fit.rowWidth }}>
                {d.sorties.map((s, i) => <div className="pair" key={i}><Mini id={s.rig} scale={sc} /><Mini id={s.operator} scale={sc} /></div>)}
                <div className="pair">{[d.tactics.main, d.tactics.sub].filter((x): x is string => !!x).map((t) => <Mini key={t} id={t} scale={sc} />)}</div>
              </div>
              <p className="linkline"><b>Links on</b> {links.active.length ? links.active.map(linkName).join(' · ') : 'none'}</p>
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
