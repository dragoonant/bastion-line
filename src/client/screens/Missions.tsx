// The mission board (PROG-5): beginner missions that teach the game, and this week's seven. A finished mission is
// paid when the Commander presses its named button. Progress is counted from finished matches (missions.ts).
import { useEffect, useRef, useState } from 'react'
import { cue, music } from '../audio'
import { CardFace } from '../components/CardFace'
import { bind, inspectHandlers } from '../components/Inspect'
import { nameOf } from '../data'
import { board, rewardText, weekEnds, type MissionReward, type MissionRow, type MissionsState } from '../missions'
import { useApp } from '../store'

function left(ms: number): string {
  const h = Math.max(0, Math.floor(ms / 3600000))
  return h >= 48 ? `${Math.floor(h / 24)} days` : h >= 1 ? `${h} h` : 'under an hour'
}

export function MissionLine({ row, onClaim }: { row: MissionRow; onClaim?: (id: string) => void }) {
  const d = row.def
  return (
    <div className={'ms' + (row.done ? ' done' : '') + (row.claimed ? ' claimed' : '')} data-testid={`mission-${d.id}`} data-done={row.done ? '1' : '0'} data-claimed={row.claimed ? '1' : '0'}>
      <div className="ms-main">
        <b>{d.title}</b>{d.teaches && <em>Teaches {d.teaches}</em>}
        <p>{d.text}</p>
        <div className="ms-bar"><i style={{ width: `${(row.n / d.goal) * 100}%` }} /><span data-testid={`mission-n-${d.id}`}>{row.n} / {d.goal}</span></div>
      </div>
      <div className="ms-pay">
        <span className="ms-reward">{rewardText(d.reward)}</span>
        {row.claimed ? <span className="ms-stamp">Paid</span>
          : onClaim ? <button className="btn small stamp" disabled={!row.done} data-testid={`claim-${d.id}`} onClick={() => { cue('ui.confirm'); onClaim(d.id) }}>{row.done ? `Collect ${rewardText(d.reward)}` : 'In progress'}</button>
            : <span className="ms-stamp open">{row.done ? 'Done: collect it on the mission board' : 'In progress'}</span>}
      </div>
    </div>
  )
}

function PaidCard({ id }: { id: string }) {
  const h = useRef(inspectHandlers(() => ({ kind: 'card', id }))).current
  return <CardFace id={id} scale={0.5} {...bind(h)} />
}

/** Where the board's progress lives: the local save, or the online profile the match server keeps. */
export interface MissionBook {
  online?: boolean
  state: MissionsState
  parts: number
  paid: { title: string; reward: MissionReward; card: string | null; converted: number } | null
  claim(id: string): void
  back(): void
  backLabel: string
  note?: string | null
  onTitle?: (() => void) | null
}

export function Missions({ book: given }: { book?: MissionBook }) {
  const app = useApp()
  music('deck')
  const book: MissionBook = given ?? { state: app.save.missions, parts: app.save.parts, paid: app.missionPaid, claim: app.claimMission, back: () => app.go(app.save.decks.length ? 'setup' : 'title'), backLabel: 'Launch orders', onTitle: () => app.go('title') }
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60000); return () => window.clearInterval(t) }, [])
  const rows = board(book.state, now)
  const beginner = rows.filter((r) => r.group === 'beginner'), weekly = rows.filter((r) => r.group === 'weekly')
  const doneB = beginner.filter((r) => r.done).length, doneW = weekly.filter((r) => r.done).length
  const missionPaid = book.paid
  return (
    <div className="screen plain missions" data-testid="missions" data-online={book.online ? '1' : '0'}>
      <header className="bar">
        {book.online && <span className="on-badge">Online profile</span>}
        <h2>{book.online ? 'Online mission board' : 'Mission board'}</h2>
        <span className="muted">Parts in store: <b data-testid="missions-parts">{book.parts}</b> · rewards come from playing only{book.online ? ' · counted and paid by the match server' : ''}</span>
        {book.note && <span className="problems" data-testid="missions-note">{book.note}</span>}
        <span className="grow" />
        <button className="btn small" data-testid="missions-back" onClick={() => { cue('ui.back'); book.back() }}>{book.backLabel}</button>
        {book.onTitle && <button className="btn small" data-testid="missions-title" onClick={() => { cue('ui.back'); book.onTitle?.() }}>Title</button>}
      </header>
      {missionPaid && (
        <div className="ms-paid" data-testid="mission-paid">
          {missionPaid.card && <PaidCard id={missionPaid.card} />}
          <div>
            <b>{missionPaid.title}: collected</b>
            <p>{missionPaid.reward.parts ? `+${missionPaid.reward.parts} Parts. ` : ''}{missionPaid.card ? `${nameOf(missionPaid.card)} ${missionPaid.converted > 0 ? `was a copy over the limit and became ${missionPaid.converted} Parts.` : 'joins your collection.'}` : ''}</p>
          </div>
        </div>
      )}
      <div className="ms-cols">
        <section data-testid="missions-beginner">
          <h3>Flight school <small>{doneB} of {beginner.length} done · once each</small></h3>
          <div className="ms-list">{beginner.map((r) => <MissionLine key={r.def.id} row={r} onClaim={book.claim} />)}</div>
        </section>
        <section data-testid="missions-weekly">
          <h3>This week's orders <small>{doneW} of {weekly.length} done · new orders in {left(weekEnds(now) - now)}</small></h3>
          <div className="ms-list">{weekly.map((r) => <MissionLine key={r.def.id} row={r} onClaim={book.claim} />)}</div>
        </section>
      </div>
    </div>
  )
}
