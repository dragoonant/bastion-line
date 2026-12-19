// After-action report on a clipboard. Numbers come from the engine's end event and the folded event log.
import { music } from '../audio'
import { outcome } from '../rewards'
import { useApp } from '../store'
import { cap, clock } from '../text'

export function Result() {
  const { result, go, startMatch, save } = useApp()
  music('result')
  if (!result) return null
  const o = outcome(result)
  const e = result.ended
  const cause = result.conceded ? 'You conceded the match.'
    : e.reason === 'carrier' ? (o === 'win' ? 'The enemy Carrier was destroyed.' : 'Your Carrier was destroyed.')
      : e.reason === 'draw' ? 'Both sides finished level.' : `Time ran out. Hull left: you ${e.gauges.A.toFixed(1)}%, enemy ${e.gauges.B.toFixed(1)}%.`
  const a = result.stats.A, b = result.stats.B
  const rows: [string, number | string, number | string][] = [
    ['Sorties launched', a.launches, b.launches], ['Enemy Sorties downed', a.downs, b.downs], ['Bastions lost', a.bastionsLost, b.bastionsLost],
    ['Damage to structures', a.structureDamage, b.structureDamage], ['Strikes (perfect)', `${a.strikes} (${a.perfectStrikes})`, `${b.strikes} (${b.perfectStrikes})`],
    ['Strike damage', a.strikeDamage, b.strikeDamage], ['Braces (perfect)', `${a.braces} (${a.perfectBraces})`, `${b.braces} (${b.perfectBraces})`],
    ['Abilities used', a.abilities, b.abilities], ['Tactics issued', a.tactics, b.tactics], ['Hull left', `${e.gauges.A.toFixed(1)}%`, `${e.gauges.B.toFixed(1)}%`],
  ]
  const wins = save.history.filter((h) => h.result === 'win').length
  return (
    <div className={`screen plain result ${o}`} data-testid="result">
      <div className="clipboard report"><span className="clip" />
        <span className="muted">After-action report · {cap(result.meta.env)} · {cap(result.meta.level)} · {clock(result.seconds)}</span>
        <h1 data-testid="result-word">{o === 'win' ? 'Victory' : o === 'loss' ? 'Defeat' : 'Draw'}</h1>
        <p className="cause" data-testid="result-cause">{cause}</p>
        <table><thead><tr><th /><th>{save.commander || 'You'}</th><th>{result.meta.enemyName}</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r[0]}><td>{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td></tr>)}</tbody></table>
        <p className="muted">Record: {wins} won of {save.history.length} flown. Card rewards arrive with the next milestone.</p>
        <div className="rowbtns">
          <button className="btn stamp" data-testid="rematch" onClick={() => startMatch({ env: result.meta.env, level: result.meta.level, deckId: result.meta.deckId })}>Rematch</button>
          <button className="btn" data-testid="to-deck" onClick={() => go('deck')}>Deck</button>
          <button className="btn" data-testid="to-title" onClick={() => go('title')}>Title</button>
        </div>
      </div>
    </div>
  )
}
