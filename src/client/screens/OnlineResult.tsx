// The end of a network match: the server's verdict, the rating change, the experience and the card it granted.
// A win's three faces are picked here and the pick is sent to the server; nothing is rolled on this device.
import { timeline } from './Result'
import { AfterActionReport } from './AfterAction'
import { useEffect, useRef, useState } from 'react'
import { cue, music } from '../audio'
import { CardFace } from '../components/CardFace'
import { bind, inspectHandlers } from '../components/Inspect'
import { REVEAL_CUE } from '../components/Reward'
import { cardOf, nameOf } from '../data'
import { useOnline } from '../online/store'
import { useApp } from '../store'
import { clock } from '../text'

function Face({ id, scale }: { id: string; scale: number }) {
  const h = useRef(inspectHandlers(() => ({ kind: 'card', id }))).current
  return <CardFace id={id} scale={scale} {...bind(h)} />
}

/** The three faces the server put on offer for a win. The pick goes to the server; the profile it answers with is the truth. */
export function OnlineRewardPick({ scale = 0.56, picked, onPick }: { scale?: number; /** the chosen face, when the screen around this keeps it (its own buttons then know a card is chosen) */ picked?: string | null; onPick?: (id: string) => void }) {
  const { profile, claim, busy, error } = useOnline()
  const [own, setOwn] = useState<string | null>(null)
  const sel = picked !== undefined ? picked : own
  const setSel = (id: string): void => { setOwn(id); onPick?.(id) }
  const pending = profile?.pendingReward
  if (!profile || !pending) return null
  return (
    <div className="reward" data-testid="online-reward-pick">
      <h3>Spoils of the sortie</h3>
      <p className="muted">You beat {pending.enemy}: keep one of these cards. The server adds it to your online collection. Hold or right-click a card to read it.</p>
      <div className="reward-row">
        {pending.options.map((id, i) => {
          const have = profile.collection[id] ?? 0
          const r = cardOf(id)?.rarity ?? 'line'
          return (
            <div key={id} role="button" tabIndex={0} className={`rw r-${r}` + (sel === id ? ' on' : '')} aria-pressed={sel === id} data-testid={`oreward-${i}`} data-card={id}
              onClick={() => { cue('ui.arm'); setSel(id) }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(id) } }}>
              <Face id={id} scale={scale} />
              <span className={'rw-tag' + (have > 0 ? ' dup' : '')}>{have > 0 ? `Own ${have}` : 'New card'}</span>
            </div>
          )
        })}
      </div>
      {error && <p className="problems" data-testid="online-error">{error}</p>}
      <button className="btn stamp" disabled={!sel || busy} data-testid="oreward-confirm" onClick={() => { if (sel) { cue(REVEAL_CUE[cardOf(sel)?.rarity ?? 'line']); void claim(sel) } }}>{sel ? `Keep ${nameOf(sel)}` : 'Choose a card to keep'}</button>
    </div>
  )
}

const HEAD = { win: 'Victory', loss: 'Defeat', draw: 'Stand-off' } as const
const MODE = { ranked: 'Ranked match', casual: 'Casual match', room: 'Private room', ai: 'Match against the fill-in AI' } as const
function cause(reason: string, o: 'win' | 'loss' | 'draw', foe: string, mine: number, theirs: number): string {
  if (reason === 'carrier') return o === 'win' ? `${foe}'s Carrier was destroyed.` : 'Your Carrier was destroyed.'
  if (reason === 'concede') return o === 'win' ? `${foe} conceded.` : 'You conceded the match.'
  if (reason === 'forfeit') return o === 'win' ? `${foe} lost the connection and did not return in time.` : 'You were away too long and the match was forfeited.'
  if (reason === 'abandoned') return 'Both Commanders left: the match was abandoned.'
  if (reason === 'draw') return 'Both sides finished level.'
  return `Time ran out. Hull left: you ${mine.toFixed(1)}%, ${foe} ${theirs.toFixed(1)}%.`
}

export function OnlineResult({ start = 'numbers' }: { /** which sheet is up first: the after-action numbers, or the verdict with the reward */ start?: 'numbers' | 'verdict' }) {
  const { last, profile, toLobby, rematch, canRematch, rematchState, answerRematch, leave, claim, busy } = useOnline()
  music('result')
  const [debrief, setDebrief] = useState(start === 'verdict')
  const [pick, setPick] = useState<string | null>(null)
  const myDeck = useApp((a) => a.meta?.deckA ?? null)
  const o = last?.end.outcome
  useEffect(() => { if (last && last.end.reward.levelAfter > last.end.reward.levelBefore) cue('progress.levelup') }, [last])
  if (!last || !o) return null
  const { end, opponent, mode } = last
  const rw = end.reward
  // the gauges are by seat; the winner tells which seat was ours
  const g = end.result as unknown as { gauges: { A: number; B: number }; winner: string }
  const mineSeat = o === 'draw' ? null : (o === 'win') === (g.winner === 'A') ? 'A' : 'B'
  const mine = mineSeat === 'B' ? g.gauges.B : g.gauges.A, theirs = mineSeat === 'B' ? g.gauges.A : g.gauges.B
  const pending = profile?.pendingReward
  // the timeline and the table read the match statistics in our own terms (we are side A there)
  const st = last.stats
  const hz = last.hz || 10
  const lines = st ? timeline({ stats: st }, 7) : []
  const rows: [string, number | string, number | string][] = st ? [
    ['Sorties launched', st.A.launches, st.B.launches], ['Enemy Sorties downed', st.A.downs, st.B.downs], ['Bastions lost', st.A.bastionsLost, st.B.bastionsLost],
    ['Damage to structures', st.A.structureDamage, st.B.structureDamage], ['Strikes (perfect)', `${st.A.strikes} (${st.A.perfectStrikes})`, `${st.B.strikes} (${st.B.perfectStrikes})`],
    ['Braces (perfect)', `${st.A.braces} (${st.A.perfectBraces})`, `${st.B.braces} (${st.B.perfectBraces})`], ['Hull left', `${mine.toFixed(1)}%`, `${theirs.toFixed(1)}%`],
  ] : []
  if (st && !debrief && rematchState?.state !== 'offered') {
    // the numbers first (the same after-action sheet as an offline match), then the server's verdict and the card
    return (
      <div className={`screen plain result ${o}`} data-testid="online-after-action">
        <AfterActionReport word={o === 'win' ? 'Victory' : o === 'loss' ? 'Defeat' : 'Draw'} sub={`${MODE[mode]} · ${opponent.name} · ${clock(end.result.seconds)}`}
          you={last.you.name} foe={opponent.name} stats={st} hz={hz} seconds={end.result.seconds} deckA={myDeck} deckB={null} rigsA={last.rigs?.A} rigsB={last.rigs?.B}
          continueLabel={pending ? 'To the result and your card' : 'To the result'} onContinue={() => setDebrief(true)} />
      </div>
    )
  }
  return (
    <div className={`screen plain result online-result ${o}`} data-testid="online-result" data-outcome={o}>
      <div className={'clipboard report' + (pending ? ' two' : '')}>
        <span className="clip" />
        <div className="col">
          <span className="on-badge dark" data-testid="profile-kind">Online profile · {profile?.name}</span>
          <h1 data-testid="online-outcome">{HEAD[o]}</h1>
          <p>{MODE[mode]} against <b>{opponent.name}</b>{opponent.ai ? ' (AI)' : ''} · {clock(end.result.seconds)}</p>
          <p data-testid="online-cause">{cause(end.result.reason, o, opponent.name, mine, theirs)}</p>
          {st && (
            <div className="on-report" data-testid="online-report">
              <ol className="tl" data-testid="online-timeline">
                {lines.map((l, i) => <li key={i} className={`tl-${l.tone}`}><time>{clock(Math.round(l.tick / hz))}</time><span>{l.text}</span></li>)}
                {lines.length === 0 && <li className="tl-plain"><time>{clock(0)}</time><span>No Bastion fell and no Strike landed.</span></li>}
              </ol>
              <table data-testid="online-stats"><thead><tr><th /><th>{profile?.name ?? 'You'}</th><th>{opponent.name}</th></tr></thead>
                <tbody>{rows.map((r) => <tr key={r[0]}><td>{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td></tr>)}</tbody></table>
            </div>
          )}
          <div className="on-gains">
            {end.rating ? (
              <div className="on-gain" data-testid="rating-change"><small>Rating</small><b>{end.rating.before} → {end.rating.after}</b><span className={end.rating.after >= end.rating.before ? 'up' : 'down'}>{end.rating.after >= end.rating.before ? '+' : ''}{end.rating.after - end.rating.before} · {end.rating.tier} {end.rating.step}</span></div>
            ) : <div className="on-gain" data-testid="rating-change"><small>Rating</small><b>Unchanged</b><span>{mode === 'ranked' ? 'No rating was at stake' : 'Unrated match'}</span></div>}
            <div className="on-gain" data-testid="xp-gain"><small>Experience</small><b>+{rw.xp}</b><span>{rw.levelAfter > rw.levelBefore ? `Level ${rw.levelBefore} → ${rw.levelAfter}` : `Level ${rw.levelAfter}`}</span></div>
            <div className="on-gain" data-testid="card-gain"><small>Card</small>
              {rw.granted ? <><b>{nameOf(rw.granted.id)}</b><span>{rw.granted.converted > 0 ? `Already owned: +${rw.granted.converted} Parts` : 'Added to your online collection'}</span></>
                : rw.options ? <><b>{last.claimed ? nameOf(last.claimed) : 'Your pick'}</b><span>{last.claimed ? 'Added to your online collection' : 'Choose one of three'}</span></>
                  : <><b>None</b><span>{rw.noCard ?? 'No card this time'}</span></>}
            </div>
          </div>
          {end.missions && end.missions.length > 0 && (
            <p className="on-missions" data-testid="online-missions-moved"><b>Missions:</b> {end.missions.slice(0, 4).map((m) => `${m.title} ${m.after}/${m.goal}${m.done ? ' (done)' : ''}`).join(' · ')}{end.missions.length > 4 ? ` · and ${end.missions.length - 4} more` : ''}</p>
          )}
          {rw.granted && !rematchState && <div className="on-granted"><Face id={rw.granted.id} scale={0.5} /></div>}
          {last.claimed && !rematchState && <div className="on-granted" data-testid="claimed-card"><Face id={last.claimed} scale={0.5} /></div>}
          {rematchState && (
            <p className="on-rematch" data-testid="rematch-state" data-state={rematchState.state}>
              {rematchState.state === 'offered' ? <>{rematchState.by} asks for a rematch. <button className="btn small" data-testid="rematch-accept" onClick={() => { cue('ui.confirm'); answerRematch(true) }}>Accept</button> <button className="btn small" data-testid="rematch-decline" onClick={() => { cue('ui.back'); answerRematch(false) }}>Decline</button></>
                : rematchState.state === 'waiting' ? `Rematch asked: waiting for ${opponent.name}.` : rematchState.state === 'declined' ? `${opponent.name} declined the rematch.` : 'The rematch offer ran out.'}
            </p>
          )}
          <div className="bar foot">
            <button className="btn" data-testid="online-title" onClick={() => { cue('ui.back'); leave() }}>Title</button>
            {mode === 'room' && !pending && <button className="btn" disabled={!!pending} data-testid="online-rematch" onClick={() => { cue('ui.confirm'); void rematch() }}>{canRematch && end.rematch !== false ? 'Rematch in this room' : 'Rematch: open a new room'}</button>}
            <button className="btn stamp" disabled={!!pending && (!pick || busy)} data-testid="online-lobby" data-step={pending ? (pick ? 'keep' : 'choose') : 'go'}
              onClick={() => { cue('ui.confirm'); if (pending && pick) void claim(pick).then(() => { if (!useOnline.getState().profile?.pendingReward) toLobby() }); else toLobby() }}>
              {pending ? (pick ? `Keep ${nameOf(pick)} and go to the lobby` : 'Choose a card above first') : 'Back to the lobby'}</button>
          </div>
        </div>
        {pending && <OnlineRewardPick picked={pick} onPick={setPick} />}
      </div>
    </div>
  )
}
