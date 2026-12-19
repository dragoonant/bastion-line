// Match setup: deck, AI level, environment, and the links your deck has switched on.
import { useEffect, useState } from 'react'
import { deckErrors, ENVS, query } from '../../engine'
import type { Env } from '../../engine'
import { cue, music } from '../audio'
import { linkName } from '../components/CardFace'
import { db } from '../data'
import { loadModels } from '../match/models'
import { deckFromDraft, type AiLevel } from '../save'
import { useApp } from '../store'
import { cap, deckProblem } from '../text'
import { Mini } from './Starter'

const LEVELS: { id: AiLevel; note: string }[] = [
  { id: 'easy', note: 'Slow to react, often mistimes Strikes' },
  { id: 'normal', note: 'A fair opponent' },
  { id: 'hard', note: 'Quick, and rarely misses the ring' },
]
const ENV_NOTE: Record<Env, string> = { orbit: 'Open space over Halcyon', ground: 'The scarred plain at dusk', storm: 'Dunes under a lightning front', deep: 'The undersea trench' }

export function Setup() {
  const { save, go, startMatch, selectDeck } = useApp()
  // a first match starts against the easy opponent; afterwards the last level flown is offered
  const [level, setLevel] = useState<AiLevel>(save.history[save.history.length - 1]?.level ?? 'easy')
  const [env, setEnv] = useState<Env>('orbit')
  const [models, setModels] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  music('deck')
  useEffect(() => { let live = true; void loadModels().then(() => { if (live) setModels(true) }); return () => { live = false } }, [])
  const sd = save.decks.find((d) => d.id === save.selectedDeck) ?? save.decks[0]
  const deck = sd ? deckFromDraft(sd.draft) : null
  const errs = deck ? deckErrors(db, deck) : ['No deck']
  const links = deck && !errs.length ? query.links(db, deck) : null
  return (
    <div className="screen plain setup" data-testid="setup">
      <header className="bar"><h2>Launch orders</h2><p className="muted">Commander {save.commander}. Choose the deck, the opposition and the field.</p></header>
      <div className="setup-grid">
        <section className="plate">
          <h3>Deck</h3>
          <div className="seg wrap">{save.decks.map((d) => <button key={d.id} className={sd?.id === d.id ? 'on' : ''} onClick={() => selectDeck(d.id)}>{d.name}</button>)}</div>
          {deck && <div className="pairs small">{deck.sorties.map((s, i) => <div className="pair" key={i}><Mini id={s.rig} scale={0.45} /><Mini id={s.operator} scale={0.45} /></div>)}</div>}
          {errs.length > 0 && <div className="problems">{deck ? errs.map((e) => <p key={e}>{deckProblem(db, e)}</p>) : <p>You have no deck yet.</p>}</div>}
          <button className="btn small" data-testid="edit-deck" onClick={() => go('deck')}>Open the deck builder</button>
        </section>
        <section className="plate">
          <h3>Opposition</h3>
          <div className="choices">{LEVELS.map((l) => <button key={l.id} className={'choice' + (level === l.id ? ' on' : '')} data-testid={`level-${l.id}`} onClick={() => { cue('ui.click'); setLevel(l.id) }}><b>{cap(l.id)}</b><small>{l.note}</small></button>)}</div>
          <h3>Field</h3>
          <div className="choices two">{ENVS.map((e) => <button key={e} className={'choice' + (env === e ? ' on' : '')} data-testid={`env-${e}`} onClick={() => { cue('ui.click'); setEnv(e) }}><b>{cap(e)}</b><small>{ENV_NOTE[e]}</small></button>)}</div>
          <p className="muted">Each Rig has an aptitude for each field: it changes its damage and speed a little. Inspect a Rig to see its grades.</p>
        </section>
        <section className="plate">
          <h3>Links switched on</h3>
          {links ? (
            <div className="links">
              {links.tags.filter((t) => t.active).map((t) => <div key={t.id} className="link on"><b>{t.name}</b><em>{t.count}/{t.threshold}</em><p>{db.links.tags[t.id]?.text}</p></div>)}
              {links.counts.filter((c) => c.active).map((c) => <div key={c.id} className="link on"><b>{c.name}</b><em>{c.have}/{c.min}</em><p>{db.links.counts.find((x) => x.id === c.id)?.text}</p></div>)}
              {links.active.length === 0 && <p className="muted">No link is active for this deck. Links switch on when enough cards share a banner or a trait.</p>}
              {links.sorties.some((s) => s.signature) && <div className="link on"><b>Signature pair</b><p>An Operator is flying the Rig built for them: their skill works one tier higher.</p></div>}
              <p className="muted">Active: {links.active.map(linkName).join(', ') || 'none'}</p>
            </div>
          ) : <p className="muted">Fix the deck to see its links.</p>}
        </section>
      </div>
      {err && <p className="problems" data-testid="setup-error">{err}</p>}
      <footer className="bar foot">
        <button className="btn" data-testid="back" onClick={() => go('title')}>Back</button>
        <button className="btn stamp" disabled={!sd || errs.length > 0 || !models} data-testid="launch-match" onClick={() => { if (!sd) return; cue('ui.confirm'); setErr(startMatch({ env, level, deckId: sd.id })) }}>{models ? `Launch against ${cap(level)} on ${cap(env)}` : 'Loading the machines'}</button>
      </footer>
    </div>
  )
}
