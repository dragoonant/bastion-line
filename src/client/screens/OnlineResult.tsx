// The end of a network match: the server's verdict, the rating change, the experience and the card it granted.
// A win's three faces are picked here and the pick is sent to the server; nothing is rolled on this device.
import { useEffect, useRef, useState } from 'react'
import { cue, music } from '../audio'
import { CardFace } from '../components/CardFace'
import { bind, inspectHandlers } from '../components/Inspect'
import { REVEAL_CUE } from '../components/Reward'
import { cardOf, nameOf } from '../data'
import { useOnline } from '../online/store'
import { clock } from '../text'

function Face({ id, scale }: { id: string; scale: number }) {
  const h = useRef(inspectHandlers(() => ({ kind: 'card', id }))).current
  return <CardFace id={id} scale={scale} {...bind(h)} />
}

/** The three faces the server put on offer for a win. The pick goes to the server; the profile it answers with is the truth. */
export function OnlineRewardPick({ scale = 0.56 }: { scale?: number }) {
  const { profile, claim, busy, error } = useOnline()
  const [sel, setSel] = useState<string | null>(null)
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
            <div key={id} role="button" tabIndex={0} className={`rw r-${r}` + (sel === id ? ' on' : '')} data-testid={`oreward-${i}`} data-card={id}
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

export function OnlineResult() {
  const { last, profile, toLobby, createRoom, leave } = useOnline()
  music('result')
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
  return (
    <div className={`screen plain result online-result ${o}`} data-testid="online-result" data-outcome={o}>
      <div className={'clipboard report' + (pending ? ' two' : '')}>
        <span className="clip" />
        <div className="col">
          <span className="on-badge dark" data-testid="profile-kind">Online profile · {profile?.name}</span>
          <h1 data-testid="online-outcome">{HEAD[o]}</h1>
          <p>{MODE[mode]} against <b>{opponent.name}</b>{opponent.ai ? ' (AI)' : ''} · {clock(end.result.seconds)}</p>
          <p data-testid="online-cause">{cause(end.result.reason, o, opponent.name, mine, theirs)}</p>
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
          {rw.granted && <div className="on-granted"><Face id={rw.granted.id} scale={0.5} /></div>}
          {last.claimed && <div className="on-granted" data-testid="claimed-card"><Face id={last.claimed} scale={0.5} /></div>}
          <div className="bar foot">
            <button className="btn" data-testid="online-title" onClick={() => { cue('ui.back'); leave() }}>Title</button>
            {mode === 'room' && !pending && <button className="btn" disabled={!!pending} data-testid="online-rematch" onClick={() => { cue('ui.confirm'); toLobby(); void createRoom() }}>Rematch: open a new room</button>}
            <button className="btn stamp" disabled={!!pending} data-testid="online-lobby" onClick={() => { cue('ui.confirm'); toLobby() }}>{pending ? 'Pick your card first' : 'Back to the lobby'}</button>
          </div>
        </div>
        {pending && <OnlineRewardPick />}
      </div>
    </div>
  )
}
