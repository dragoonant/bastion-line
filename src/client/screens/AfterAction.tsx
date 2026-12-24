// After action: the numbers of the match that just ended, side by side, before the debrief and the card reward.
// Every figure is a count or a sum of amounts taken from the engine's event log (stats.ts); nothing here applies a rule.
import type { Deck } from '../../engine'
import { cue, music } from '../audio'
import { ArtSlot } from '../components/ArtSlot'
import { db } from '../data'
import { outcome } from '../rewards'
import { mvp, type MatchStats, type Moment, type SideStats } from '../stats'
import { useApp } from '../store'
import { callsign, clock } from '../text'

export interface AfterActionProps {
  word: 'Victory' | 'Defeat' | 'Draw'
  sub: string
  you: string
  foe: string
  stats: MatchStats
  hz: number
  seconds: number
  /** the decks, when known, to name the machines */
  deckA?: Deck | null
  deckB?: Deck | null
  /** Rig ids by rail, where a deck is not known on this device (the other player's, online) */
  rigsA?: string[] | null
  rigsB?: string[] | null
  continueLabel: string
  onContinue(): void
}

const v = (x: number | undefined): number => x ?? 0
type Row = { id: string; label: string; a: number; b: number; note?: string }
function rows(a: SideStats, b: SideStats): Row[] {
  return [
    { id: 'unit-damage', label: 'Damage to machines', a: v(a.unitDamage), b: v(b.unitDamage) },
    { id: 'structure-damage', label: 'Damage to structures', a: a.structureDamage, b: b.structureDamage },
    { id: 'downs', label: 'Machines shot down', a: a.downs, b: b.downs },
    { id: 'lost', label: 'Machines lost', a: a.lost, b: b.lost },
    { id: 'bastions', label: 'Bastions destroyed', a: b.bastionsLost, b: a.bastionsLost },
    { id: 'launches', label: 'Launches', a: a.launches, b: b.launches },
    { id: 'supply', label: 'Supply spent on launches', a: v(a.launchSupply), b: v(b.launchSupply) },
    { id: 'strike-damage', label: 'Strike damage', a: a.strikeDamage, b: b.strikeDamage },
  ]
}

function Machine({ side, stats, deck, rigs, label }: { side: 'A' | 'B'; stats: MatchStats; deck?: Deck | null; rigs?: string[] | null; label: string }) {
  const best = mvp(stats, side)
  const pair = best && deck ? deck.sorties[best.slot] : undefined
  const rigId = pair?.rig ?? (best ? rigs?.[best.slot] : undefined)
  const rig = rigId ? db.rigs[rigId] : undefined, op = pair ? db.operators[pair.operator] : undefined
  return (
    <div className={`aa-mvp s-${side}`} data-testid={`aa-mvp-${side}`}>
      <span className="aa-k">{label}</span>
      {best ? (
        <div className="aa-mvp-body">
          <div className="aa-mvp-art">{rig ? <ArtSlot card={rig} /> : <span className="aa-slot">{best.slot + 1}</span>}</div>
          <div>
            <b data-testid={`aa-mvp-name-${side}`}>{rig?.name ?? `Rail ${best.slot + 1}`}</b>
            {op && <small>{callsign(op.name)}</small>}
            <ul>
              <li><i>{best.stats.unitDamage}</i> to machines</li>
              <li><i>{best.stats.structureDamage}</i> to structures</li>
              <li><i>{best.stats.downs}</i> shot down · <i>{best.stats.lost}</i> lost</li>
            </ul>
          </div>
        </div>
      ) : <p className="muted">No machine dealt damage.</p>}
    </div>
  )
}

function Timing({ s, label, id }: { s: SideStats; label: string; id: string }) {
  const cells: [string, number, string][] = [['Perfect', s.perfectStrikes, 'p'], ['Good', v(s.goodStrikes), 'g'], ['Mistimed', v(s.missedStrikes), 'm']]
  return (
    <div className="aa-timing" data-testid={`aa-timing-${id}`}>
      <span className="aa-k">{label}: {s.strikes} fired</span>
      <div className="aa-pips">{cells.map(([name, n, c]) => <span key={c} className={`t-${c}${n ? '' : ' zero'}`}><b>{n}</b>{name}</span>)}</div>
      <small>Braces: {s.braces} made, {s.perfectBraces} perfect</small>
    </div>
  )
}

/** When each structure fell, on one line from launch to the end of the match. */
function Falls({ moments, ticks, hz, you, foe }: { moments: Moment[]; ticks: number; hz: number; you: string; foe: string }) {
  const falls = moments.filter((m): m is Extract<Moment, { kind: 'bastion' | 'exposed' }> => m.kind === 'bastion' || m.kind === 'exposed')
  const surge = moments.find((m) => m.kind === 'surge')
  const at = (tick: number): string => `${Math.min(100, Math.max(0, ticks > 0 ? (tick / ticks) * 100 : 0)).toFixed(2)}%`
  const bastions = falls.filter((m) => m.kind === 'bastion')
  return (
    <div className="aa-falls" data-testid="aa-falls">
      <span className="aa-k">Structures</span>
      <div className="aa-track">
        <span className="aa-who a">{you}</span><span className="aa-who b">{foe}</span>
        <i className="aa-line" />
        {surge && <span className="aa-surge" style={{ left: at(surge.tick) }}><em>Surge</em></span>}
        {bastions.map((m, i) => (
          <span key={i} className={`aa-fall s-${m.side}`} style={{ left: at(m.tick) }} data-testid="aa-fall">
            <b /><em>Lane {m.lane + 1} Bastion<br />{clock(Math.round(m.tick / hz))}</em>
          </span>
        ))}
        <span className="aa-end" style={{ left: '100%' }}><em>End {clock(Math.round(ticks / hz))}</em></span>
      </div>
      {bastions.length === 0 && <p className="muted">No Bastion fell.</p>}
    </div>
  )
}

export function AfterActionReport(p: AfterActionProps) {
  const a = p.stats.A, b = p.stats.B
  const ticks = Math.max(p.seconds * p.hz, ...(p.stats.moments ?? []).map((m) => m.tick), 1)
  return (
    <div className={`clipboard report aa ${p.word.toLowerCase()}`} data-testid="after-action"><span className="clip" />
      <div className="aa-head">
        <div><span className="muted">After action · {p.sub}</span><h1 data-testid="aa-word">{p.word}</h1></div>
        <button className="btn stamp" data-testid="aa-continue" onClick={() => { cue('ui.confirm'); p.onContinue() }}>{p.continueLabel}</button>
      </div>
      <div className="aa-grid">
        <table className="aa-table" data-testid="aa-table">
          <thead><tr><th /><th>{p.you}</th><th>{p.foe}</th></tr></thead>
          <tbody>
            {rows(a, b).map((r) => {
              const top = Math.max(r.a, r.b, 1)
              return (
                <tr key={r.id} data-testid={`aa-row-${r.id}`}>
                  <td>{r.label}</td>
                  <td className="a"><b>{r.a}</b><i style={{ width: `${(r.a / top) * 100}%` }} /></td>
                  <td className="b"><b>{r.b}</b><i style={{ width: `${(r.b / top) * 100}%` }} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="aa-side">
          <Machine side="A" stats={p.stats} deck={p.deckA} rigs={p.rigsA} label="Your machine of the match" />
          <Machine side="B" stats={p.stats} deck={p.deckB} rigs={p.rigsB} label="Their best machine" />
          <Timing s={a} label="Your Strikes" id="A" />
          <Timing s={b} label="Their Strikes" id="B" />
        </div>
      </div>
      <Falls moments={p.stats.moments ?? []} ticks={ticks} hz={p.hz} you={p.you} foe={p.foe} />
    </div>
  )
}

/** The offline screen: between the match and the debrief with its reward. */
export function AfterAction() {
  const { result, save, go } = useApp()
  music('result')
  if (!result) return null
  const o = outcome(result)
  return (
    <div className={`screen plain result ${o}`} data-testid="after-action-screen">
      <AfterActionReport
        word={o === 'win' ? 'Victory' : o === 'loss' ? 'Defeat' : 'Draw'}
        sub={`${result.meta.enemyName} · ${clock(result.seconds)}`}
        you={save.commander || 'You'} foe={result.meta.enemyName}
        stats={result.stats} hz={result.hz || 10} seconds={result.seconds}
        deckA={result.meta.deckA} deckB={result.meta.deckB}
        continueLabel={save.pendingReward ? 'To the debrief and your card' : 'To the debrief'}
        onContinue={() => go('result')}
      />
    </div>
  )
}
