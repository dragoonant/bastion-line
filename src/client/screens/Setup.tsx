// Launch orders: the deck, then either the campaign ladder (named Commanders beaten in order, each with their own
// deck, AI level and field) or a free skirmish (pick the AI level and the field), and the links your deck switches on.
import { fitBlocks, useBox, useWindowSize } from '../components/useBox'
import { useEffect, useState } from 'react'
import { deckErrors, ENVS, query } from '../../engine'
import type { Env } from '../../engine'
import { cue, music } from '../audio'
import { linkName } from '../components/CardFace'
import { db, FACTION_NAME } from '../data'
import { tacticsOpen, levelInfo, rungLinks, rungDeck, rungHandicap, RUNGS, rungState, TIERS, PROGRESSION, type Rung } from '../progress'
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

/** What the rung's handicap does, in words (the numbers are the ladder data's own). */
const handicapText = (r: Rung): string => {
  const part = (v: number | null, what: string): string | null => (v == null || v === 100 ? null : `${what} ${v > 100 ? '+' : '−'}${Math.abs(v - 100)}%`)
  return `This Commander's handicap: ${[part(r.handicap.supplyPct, 'Supply income'), part(r.handicap.hullPct, 'hull')].filter(Boolean).join(', ')}`
}

export function Setup() {
  const { save, go, startMatch, selectDeck } = useApp()
  // a first match starts against the easy opponent; afterwards the last level flown is offered
  const [level, setLevel] = useState<AiLevel>(save.history[save.history.length - 1]?.level ?? 'easy')
  const [env, setEnv] = useState<Env>('orbit')
  const [models, setModels] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const lv = levelInfo(save.xp)
  const cleared = save.ladder.cleared
  const [mode, setMode] = useState<'campaign' | 'skirmish'>('campaign')
  const [rungIdx, setRungIdx] = useState(Math.min(cleared, RUNGS.length - 1))
  const rung = RUNGS[rungIdx]
  const rs = rungState(rungIdx, cleared, lv.level)
  const campaign = mode === 'campaign' && !!rung
  music('deck')
  useEffect(() => { let live = true; void loadModels().then(() => { if (live) setModels(true) }); return () => { live = false } }, [])
  const sd = save.decks.find((d) => d.id === save.selectedDeck) ?? save.decks[0]
  const deck = sd ? deckFromDraft(sd.draft) : null
  const errs = deck ? deckErrors(db, deck) : ['No deck']
  const links = deck && !errs.length ? query.links(db, deck) : null
  const [pairsRef, pairsBox] = useBox<HTMLDivElement>()
  const win = useWindowSize()
  const across = win.w <= 1150 // the deck plate runs the width of the window there (see the media query in client.css)
  const fit = across ? fitBlocks(pairsBox.w || win.w - 70, 9999, 5, 2, { perRow: 5, max: 0.45 }) : fitBlocks(pairsBox.w || 400, pairsBox.h || 300, 5, 2, { maxPerRow: 3, max: 0.5 })
  return (
    <div className="screen plain setup" data-testid="setup">
      <header className="bar"><h2>Launch orders</h2><p className="muted">Commander {save.commander} · level {lv.level} {lv.title} · ladder {cleared} of {RUNGS.length} · {save.parts} Parts</p></header>
      <div className="setup-grid">
        <section className="plate">
          <div className="deck-head">
            <h3>Deck</h3>
            <div className="seg wrap">{save.decks.map((d) => <button key={d.id} className={sd?.id === d.id ? 'on' : ''} onClick={() => selectDeck(d.id)}>{d.name}</button>)}</div>
            <button className="btn small" data-testid="edit-deck" onClick={() => go('deck')}>Open the deck builder</button>
          </div>
          {/* the faces are sized to the plate: one row of five pairs when the plate runs the width of the window */}
          <div className="pairs small fit" ref={pairsRef}><div className="pairs" style={{ width: fit.rowWidth }}>{deck && deck.sorties.map((s, i) => <div className="pair" key={i}><Mini id={s.rig} scale={fit.scale} /><Mini id={s.operator} scale={fit.scale} /></div>)}</div></div>
          {!tacticsOpen(lv.level) && <p className="muted" data-testid="tactics-locked">Tactics open at Commander level {PROGRESSION.tacticsUnlock.level}: this deck launches without them.</p>}
          {errs.length > 0 && <div className="problems">{deck ? errs.map((e) => <p key={e}>{deckProblem(db, e)}</p>) : <p>You have no deck yet.</p>}</div>}
        </section>
        <section className="plate">
          <div className="seg"><button className={mode === 'campaign' ? 'on' : ''} data-testid="mode-campaign" onClick={() => setMode('campaign')}>Ladder</button><button className={mode === 'skirmish' ? 'on' : ''} data-testid="mode-skirmish" onClick={() => setMode('skirmish')}>Skirmish</button></div>
          {mode === 'campaign' ? (
            <div className="ladder" data-testid="ladder">
              {TIERS.map((t) => (
                <div key={t.id} className="tier">
                  <h4>{t.name}{lv.level < t.needLevel && <em> · opens at level {t.needLevel}</em>}</h4>
                  {RUNGS.map((r, i) => {
                    if (r.tier !== t.id) return null
                    const st = rungState(i, cleared, lv.level).state
                    return (
                      <button key={r.id} className={`rung ${st}` + (i === rungIdx ? ' on' : '')} data-testid={`rung-${i + 1}`} data-state={st} onClick={() => { cue('ui.click'); setRungIdx(i) }}>
                        <span className="rung-n">{i + 1}</span>
                        <span className="rung-who"><b>{r.commander}</b><small>{FACTION_NAME[r.faction]} · {cap(r.handicap.level)} · {r.plan}</small></span>
                        <span className="rung-st">{st === 'cleared' ? 'Beaten' : st === 'open' ? 'Open' : 'Locked'}</span>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          ) : (
            <>
              <h3>Opposition</h3>
              <div className="choices">{LEVELS.map((l) => <button key={l.id} className={'choice' + (level === l.id ? ' on' : '')} data-testid={`level-${l.id}`} onClick={() => { cue('ui.click'); setLevel(l.id) }}><b>{cap(l.id)}</b><small>{l.note}</small></button>)}</div>
              <h3>Field</h3>
              <div className="choices two">{ENVS.map((e) => <button key={e} className={'choice' + (env === e ? ' on' : '')} data-testid={`env-${e}`} onClick={() => { cue('ui.click'); setEnv(e) }}><b>{cap(e)}</b><small>{ENV_NOTE[e]}</small></button>)}</div>
              <p className="muted">A skirmish is a free match against a starter deck. It still earns XP and a card.</p>
            </>
          )}
        </section>
        <section className="plate">
          {campaign && rung && (
            <div className="dossier" data-testid="dossier">
              <h3>{rung.commander}</h3>
              <span className="muted">{rung.title} · {FACTION_NAME[rung.faction]} · {cap(rung.handicap.level)} · {cap(rung.env)}: {ENV_NOTE[rung.env]}</span>
              {rungHandicap(rung) && <span className="muted" data-testid="rung-handicap">{handicapText(rung)}</span>}
              <p className="quote">{rung.line}</p>
              <p className="plan" data-testid="rung-plan"><b>Their plan:</b> {rung.planText}</p>
              <div className="brief" data-testid="rung-counter"><b>How to beat it</b><ol>{rung.counter.map((line, i) => <li key={i}>{line}</li>)}</ol></div>
              <div className="pairs small">{rungDeck(rung).sorties.map((so, i) => <Mini key={i} id={so.rig} scale={0.3} />)}</div>
              <p className="muted" data-testid="rung-links">Their links: {rungLinks(rung).join(', ') || 'none'}</p>
              {rs.why && <p className="problems" data-testid="rung-locked">{rs.why}</p>}
            </div>
          )}
          <h3>{campaign ? 'Your links' : 'Links switched on'}</h3>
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
        <button className="btn" data-testid="back" onClick={() => { cue('ui.back'); go('title') }}>Back</button>
        <button className="btn stamp" disabled={!sd || errs.length > 0 || !models || (campaign && rs.state === 'locked')} data-testid="launch-match" onClick={() => { if (!sd) return; cue('ui.confirm'); setErr(startMatch(campaign && rung ? { env: rung.env, level: rung.handicap.level, deckId: sd.id, rung: rung.id } : { env, level, deckId: sd.id })) }}>{!models ? 'Loading the machines' : campaign && rung ? `Launch against ${rung.commander}` : `Launch against ${cap(level)} on ${cap(env)}`}</button>
      </footer>
    </div>
  )
}
