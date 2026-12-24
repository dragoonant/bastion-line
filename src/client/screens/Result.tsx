// After-action report on a clipboard: why the match ended, the key moments from the event log, the numbers,
// the Commander's XP and what it opened, and the card reward. Numbers come from the engine's end event,
// the folded event log and the progression tables.
import { useEffect } from 'react'
import { cue, music } from '../audio'
import { Reveal, RewardPick } from '../components/Reward'
import { levelInfo, RUNGS, comingUnlocks } from '../progress'
import { outcome, type MatchResult } from '../rewards'
import type { Moment } from '../stats'
import { useApp } from '../store'
import { unclaimed } from '../missions'
import { cap, clock } from '../text'

interface Line { tick: number; text: string; tone: 'mine' | 'theirs' | 'plain' }
/** The moments worth telling, in order: Bastions and Carriers, Surge, the heaviest Strikes and the biggest single hit. */
export function timeline(r: Pick<MatchResult, 'stats'>, max = 9): Line[] {
  const ms = r.stats.moments ?? []
  const who = (side: 'A' | 'B', mine: string, theirs: string): string => (side === 'A' ? mine : theirs)
  const out: Line[] = []
  let firstBastion = true
  const strikes = ms.filter((m): m is Extract<Moment, { kind: 'strike' }> => m.kind === 'strike').sort((a, b) => b.amount - a.amount).slice(0, 4)
  for (const m of ms) {
    if (m.kind === 'bastion') {
      out.push({ tick: m.tick, tone: m.side === 'A' ? 'theirs' : 'mine', text: firstBastion ? `First Bastion down: ${who(m.side, 'your', 'the enemy')} lane ${m.lane + 1} Bastion fell` : `${who(m.side, 'Your', 'The enemy')} lane ${m.lane + 1} Bastion fell` })
      firstBastion = false
    } else if (m.kind === 'exposed') out.push({ tick: m.tick, tone: m.side === 'A' ? 'theirs' : 'mine', text: `${cap(who(m.side, 'your', 'the enemy'))} Carrier was exposed` })
    else if (m.kind === 'surge') out.push({ tick: m.tick, tone: 'plain', text: 'Surge began' })
    else if (strikes.includes(m)) {
      const braced = m.brace && m.brace !== 'none' && m.brace !== 'miss' ? `, braced (${m.brace})` : ', no brace'
      out.push({ tick: m.tick, tone: m.side === 'A' ? 'mine' : 'theirs', text: `${who(m.side, 'Your', 'Enemy')} Strike ${m.name} landed for ${m.amount}${m.timing ? ` (${m.timing === 'miss' ? 'mistimed' : `${m.timing} timing`})` : ''}${braced}` })
    }
  }
  const big = r.stats.bigHit
  if (big) out.push({ tick: big.tick, tone: big.side === 'A' ? 'mine' : 'theirs', text: `Biggest single hit: ${big.amount} by ${who(big.side, 'your side', 'the enemy')}` })
  out.sort((a, b) => a.tick - b.tick)
  return out.length > max ? [...out.slice(0, max - 1), out[out.length - 1]!] : out
}

export function Result() {
  const { result, gains, granted, go, startMatch, save, missionGains } = useApp()
  music('result')
  const levelled = !!gains && gains.levelAfter > gains.levelBefore, firstParts = gains?.firstClear?.parts ?? 0
  useEffect(() => { if (levelled) cue('progress.levelup'); if (firstParts > 0) cue('progress.parts') }, [levelled, firstParts])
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
    ['Braces (perfect)', `${a.braces} (${a.perfectBraces})`, `${b.braces} (${b.perfectBraces})`], ['Hull left', `${e.gauges.A.toFixed(1)}%`, `${e.gauges.B.toFixed(1)}%`],
  ]
  const lines = timeline(result)
  const hz = result.hz || 10
  const lv = levelInfo(save.xp)
  const pending = save.pendingReward
  const next = comingUnlocks(lv.level, 1)[0]
  const nextRung = RUNGS[save.ladder.cleared]
  return (
    <div className={`screen plain result ${o}`} data-testid="result">
      <div className="clipboard report two"><span className="clip" />
        <div className="rep-col">
          <span className="muted">After-action report · {result.meta.enemyName} · {cap(result.meta.env)} · {cap(result.meta.level)} · {clock(result.seconds)}</span>
          <h1 data-testid="result-word">{o === 'win' ? 'Victory' : o === 'loss' ? 'Defeat' : 'Draw'}</h1>
          <p className="cause" data-testid="result-cause">{cause}</p>
          <h3>How it went</h3>
          <ol className="tl" data-testid="timeline">
            {lines.map((l, i) => <li key={i} className={`tl-${l.tone}`}><time>{clock(Math.round(l.tick / hz))}</time><span>{l.text}</span></li>)}
            {lines.length === 0 && <li className="tl-plain"><time>{clock(0)}</time><span>No Bastion fell and no Strike landed.</span></li>}
          </ol>
          <table><thead><tr><th /><th>{save.commander || 'You'}</th><th>{result.meta.enemyName}</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r[0]}><td>{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td></tr>)}</tbody></table>
        </div>
        <div className="rep-col">
          {gains && (
            <div className="xp" data-testid="xp">
              <div className="xp-head"><b>Commander level {lv.level}</b><span>{lv.title}</span><em data-testid="xp-gain">+{gains.xp} XP</em></div>
              <div className="xp-bar"><i style={{ width: lv.need ? `${(lv.into / lv.need) * 100}%` : '100%' }} /></div>
              <p className="muted">{lv.need ? `${lv.into} of ${lv.need} XP to level ${lv.level + 1}` : 'Top level reached'}{next ? ` · level ${next.level} opens: ${next.what.join(', ').toLowerCase()}` : ''}</p>
              {gains.levelAfter > gains.levelBefore && <p className="xp-up" data-testid="level-up">Level up! {gains.unlocked.length ? `Opened: ${gains.unlocked.join(' · ')}` : `You are now level ${gains.levelAfter}.`}</p>}
              {gains.firstClear && <p className="xp-up" data-testid="first-clear">{gains.firstClear.commander} beaten for the first time: +{gains.firstClear.parts} Parts, +{gains.firstClear.xp} XP{nextRung ? `. Next on the ladder: ${nextRung.commander}.` : '. The ladder is clear.'}</p>}
            </div>
          )}
          {pending ? <RewardPick scale={0.64} /> : granted ? <Reveal scale={0.7} title={o === 'win' ? 'Your pick' : 'Salvage from the field'} /> : <p className="muted" data-testid="no-card">{gains?.noCard ?? 'No card this time.'}</p>}
          <div className="rep-missions" data-testid="result-missions">
            <h3>Missions <small>{unclaimed(save.missions, Date.now()) > 0 ? `${unclaimed(save.missions, Date.now())} ready to collect` : ''}</small></h3>
            {missionGains.length === 0 && <p className="muted">No mission moved this match.</p>}
            {missionGains.slice(0, 5).map((m) => (
              <div key={m.id} className={'rm-line' + (m.done ? ' done' : '')} data-testid={`result-mission-${m.id}`}>
                <b>{m.title}</b><div className="ms-bar"><i style={{ width: `${(m.after / m.goal) * 100}%` }} /><span>{m.after} / {m.goal}{m.done ? ' · done' : ` (+${m.after - m.before})`}</span></div>
              </div>
            ))}
            {missionGains.length > 5 && <p className="muted">and {missionGains.length - 5} more on the mission board.</p>}
          </div>
          <p className="muted">Parts in store: <b data-testid="parts">{save.parts}</b>. Cards and Parts come from playing only.</p>
        </div>
        {/* the way on stays at the foot of the sheet however far it is scrolled */}
        <div className="rowbtns rep-foot">
          <button className="btn small stamp" disabled={!!pending} data-testid="rematch" onClick={() => startMatch({ env: result.meta.env, level: result.meta.level, deckId: result.meta.deckId, ...(result.meta.rung ? { rung: result.meta.rung } : {}) })}>Rematch</button>
          <button className="btn small" disabled={!!pending} data-testid="to-ladder" onClick={() => go('setup')}>Launch orders</button>
          <button className="btn small" disabled={!!pending} data-testid="to-missions" onClick={() => go('missions')}>Missions</button>
          <button className="btn small" disabled={!!pending} data-testid="to-collection" onClick={() => go('collection')}>Collection</button>
          <button className="btn small" disabled={!!pending} data-testid="to-deck" onClick={() => go('deck')}>Deck</button>
          <button className="btn small" disabled={!!pending} data-testid="to-title" onClick={() => { cue('ui.back'); go('title') }}>Title</button>
        </div>
      </div>
    </div>
  )
}

/** A won card that was not picked before the page closed: shown on Continue, before anything else. */
export function RewardScreen() {
  const { save, granted, go } = useApp()
  const pending = save.pendingReward
  return (
    <div className="screen plain result" data-testid="reward-screen">
      <div className="clipboard report"><span className="clip" />
        <span className="muted">{pending ? `Unclaimed from your win against ${pending.enemy}` : 'Reward'}</span>
        {pending ? <RewardPick scale={0.7} /> : granted ? <Reveal scale={0.74} title="Your pick" /> : <p className="muted">Nothing is waiting.</p>}
        <div className="rowbtns">
          <button className="btn stamp" disabled={!!pending} data-testid="reward-done" onClick={() => go('setup')}>To launch orders</button>
          <button className="btn" disabled={!!pending} data-testid="to-collection" onClick={() => go('collection')}>Collection</button>
        </div>
      </div>
    </div>
  )
}
