// The match HUD, laid over the 3D battlefield: Carrier and Bastion hull as deck lamps, the launch countdown,
// Supply as a fuel gauge, the shared Strike gauge, Tactic orders, the callout feed, coach notes and the timing ring.
// Every number shown comes from query.* or the state.
import { useEffect, useRef, useState } from 'react'
import { query, tn } from '../../engine'
import type { Side, State } from '../../engine'
import { Bolt, Clip, Drop, Pause, Shield } from '../components/Icons'
import { bind, inspectHandlers } from '../components/Inspect'
import { db } from '../data'
import { useApp } from '../store'
import { cap, clock } from '../text'
import { ctl, RING } from './controller'
import { useMatch } from './store'

const LAMPS = 12
function SidePanel({ s, side, name }: { s: State; side: Side; name: string }) {
  const sd = s.sides[side]
  const g = query.guard(s)[side]
  const lit = Math.ceil((sd.carrier.hp / sd.carrier.max) * LAMPS)
  const exposed = sd.bastions.some((b) => b.fallen)
  return (
    <div className={`side side-${side}`} data-testid={`side-${side}`}>
      <div className="side-head"><span className="side-mark">{side === 'A' ? '▲' : '◆'}</span><b>{name}</b><em>{query.gauge(s, side).toFixed(1)}%</em></div>
      <div className={'carrier' + (exposed ? ' exposed' : '') + (g.carrier ? ' guarded' : '')}>
        <span className="lbl">Carrier{exposed ? ' · exposed' : ''}</span>
        <div className="lamps">{Array.from({ length: LAMPS }, (_, i) => <i key={i} className={i < lit ? 'on' : ''} />)}</div>
        <span className="num">{sd.carrier.hp}</span>
        {g.carrier && <Shield size={16} className="guard" />}
      </div>
      <div className="bastions">
        {sd.bastions.map((b, lane) => (
          <div key={lane} className={'bastion' + (b.fallen ? ' fallen' : '') + (g.bastions[lane] ? ' guarded' : '')} data-testid={`bastion-${side}-${lane}`}>
            <span className="lbl">Bastion {lane + 1}</span>
            <div className="hbar"><i style={{ width: `${(b.hp / b.max) * 100}%` }} /></div>
            <span className="num">{b.fallen ? 'Fallen' : b.hp}</span>
            {g.bastions[lane] && <Shield size={15} className="guard" />}
          </div>
        ))}
      </div>
    </div>
  )
}

export function TopBar() {
  const s = useMatch((m) => m.state)
  const commander = useApp((a) => a.save.commander)
  const meta = useApp((a) => a.meta)
  if (!s) return null
  const left = query.timeLeft(s)
  return (
    <div className="top">
      <SidePanel s={s} side="A" name={commander || 'Commander'} />
      <div className={'clock' + (query.surge(s) ? ' surge' : '')} data-testid="clock">
        <span className="clock-lbl">{query.surge(s) ? 'Surge' : 'Launch window'}</span>
        <b>{clock(left)}</b>
        <span className="clock-env">{cap(s.env)} · {meta ? cap(meta.level) : ''}</span>
      </div>
      <SidePanel s={s} side="B" name={meta?.enemyName ?? 'Opposing force'} />
      <button className="pausebtn" data-testid="pause" onClick={() => ctl()?.setPaused(true)}><Pause size={22} /><span>Pause</span></button>
    </div>
  )
}

export function SupplyGauge() {
  const s = useMatch((m) => m.state)
  if (!s) return null
  const have = query.supply(s, 'A'), max = tn(s, 'supply.max')
  const need = (query.surge(s) ? tn(s, 'supply.surgeInterval') : tn(s, 'supply.interval')) * tn(s, 'tick.hz')
  const regen = have >= max ? 0 : Math.min(1, s.sides.A.supplyAcc / need)
  return (
    <div className="supply" data-testid="supply">
      <span className="lbl"><Drop size={16} /> Supply</span>
      <div className="tube"><i style={{ height: `${(have / max) * 100}%` }} />{Array.from({ length: 4 }, (_, i) => <u key={i} style={{ bottom: `${(i + 1) * 20}%` }} />)}</div>
      <b data-testid="supply-num">{have}</b><small>of {max}</small>
      <div className="regen"><i style={{ width: `${regen * 100}%` }} /></div>
    </div>
  )
}

export function StrikeGauge() {
  const s = useMatch((m) => m.state)
  if (!s) return null
  const g = query.strikeGauge(s, 'A'), e = query.strikeGauge(s, 'B')
  return (
    <div className="sgauge" data-testid="strike-gauge">
      <span className="lbl"><Bolt size={16} /> Strike</span>
      <div className="segs">{Array.from({ length: g.max }, (_, i) => <i key={i} className={i < g.whole ? 'full' : ''}><u style={{ height: `${i < g.whole ? 100 : i === g.whole ? g.next * 100 : 0}%` }} /></i>)}</div>
      <b>{g.whole}</b><small>of {g.max}</small>
      <span className="foe">Enemy {e.whole}</span>
    </div>
  )
}

function TacticPlate({ s, slot }: { s: State; slot: 'main' | 'sub' }) {
  const t = s.sides.A.tactics.find((x) => x.slot === slot)
  const targeting = useMatch((m) => m.targeting)
  const insp = useRef(inspectHandlers(() => (t ? { kind: 'card', id: t.id } : null))).current
  if (!t) return <div className="tac empty"><span className="lbl">{slot} Tactic</span><b>None slotted</b></div>
  const card = db.tactics[t.id]
  const on = targeting?.kind === 'tactic' && targeting.slot === slot
  return (
    <button className={'tac' + (t.used ? ' used' : '') + (on ? ' armed' : '')} data-testid={`tactic-${slot}`} {...bind(insp)} onClick={() => { if (!insp.consumed()) ctl()?.tactic(slot) }}>
      <span className="lbl"><Clip size={14} /> {slot} Tactic · {slot === 'main' ? 'Z' : 'X'}</span>
      <b>{card?.name ?? t.id}</b>
      <small>{t.used ? 'Used' : t.target === 'none' ? 'Ready: press to issue' : `Ready: pick a ${t.target}`}</small>
    </button>
  )
}
export function Tactics() {
  const s = useMatch((m) => m.state)
  if (!s) return null
  return <div className="tacs"><TacticPlate s={s} slot="main" /><TacticPlate s={s} slot="sub" /></div>
}

export function Feed() {
  const feed = useMatch((m) => m.feed)
  return <div className="feed" data-testid="feed">{feed.slice(-5).map((f) => <div key={f.id} className={`call${f.big ? ' big' : ''} ${f.side ? `c-${f.side}` : ''}`}>{f.text}</div>)}</div>
}

export function Toasts() {
  const toast = useMatch((m) => m.toast)
  const flash = useMatch((m) => m.flash)
  const [shown, setShown] = useState<number | null>(null)
  const [fshown, setF] = useState<number | null>(null)
  useEffect(() => { if (!toast) return; setShown(toast.id); const t = window.setTimeout(() => setShown(null), 2400); return () => window.clearTimeout(t) }, [toast])
  useEffect(() => { if (!flash) return; setF(flash.id); const t = window.setTimeout(() => setF(null), 2200); return () => window.clearTimeout(t) }, [flash])
  return (
    <>
      {toast && shown === toast.id && <div className="toast" key={toast.id} data-testid="toast">{toast.text}</div>}
      {flash && fshown === flash.id && <div className={`flash ${flash.tone}`} key={flash.id}>{flash.text}</div>}
    </>
  )
}

const COACH: Record<string, (s: State) => { title: string; body: string }> = {
  launch: () => ({ title: 'Launch a Sortie', body: 'Drag a card from the rails onto the field, or press 1 to 5 and then click the field. You can place a unit anywhere on the lit stretch of either lane: the marker shows where it lands and how long the flight takes.' }),
  intercept: () => ({ title: 'Answer what is inbound', body: 'A red marker shows where an enemy unit is about to land. Place a unit a little behind that point rather than on it: it will be down and ready when the enemy reaches it, close to your Bastion\'s guns.' }),
  supply: () => ({ title: 'Watch your Supply', body: 'Launches, abilities and relocating a Warden spend Supply, the fuel gauge left of your cards. It refills on its own, and faster once Surge begins.' }),
  ability: () => ({ title: 'Use an ability', body: 'A fielded card turns into that unit\'s control plate. Press its ability button (or select the card and press A). Some abilities ask you to click a point on a lane.' }),
  strike: () => ({ title: 'Strike', body: 'Your Strike gauge has enough segments. Press Strike on a fielded card (or S), then press again (Space or click) as the ring closes on the yellow mark for a harder hit.' }),
  brace: () => ({ title: 'Brace!', body: 'The enemy is striking. Press Space or click as the ring meets the mark to brace and take less damage.' }),
  guard: (s) => ({ title: 'Guard your Bastions', body: `A Warden standing at its post guards the Bastion behind it, which then takes ${Math.round(query.guard(s).multiplier * 100)}% damage. Hunters beat Wardens, Wardens beat Breachers, and Breachers wreck structures. Lose both Bastions' cover and your Carrier is open.` }),
  surge: () => ({ title: 'Surge', body: 'The last stretch: Supply flows faster for both sides until the end. If the clock runs out, the side with more hull left wins.' }),
}
export function Coach() {
  const id = useMatch((m) => m.coach)
  const s = useMatch((m) => m.state)
  if (!id || !s || !COACH[id]) return null
  const c = COACH[id](s)
  return (
    <div className="coach" data-testid="coach">
      <span className="coach-pin" />
      <h4>{c.title}</h4>
      <p>{c.body}</p>
      <div className="coach-btns">
        <button className="btn small" onClick={() => ctl()?.dismissCoach(id)}>Got it</button>
        <button className="btn small ghostbtn" onClick={() => { useApp.getState().coachOff(); ctl()?.dismissCoach(id) }}>Stop the briefing</button>
      </div>
    </div>
  )
}

/** The converging ring. The moving ring is driven straight from the clock each frame, not from React state. */
export function TimingRing() {
  const aim = useMatch((m) => m.aim)
  const ring = useRef<SVGCircleElement>(null)
  useEffect(() => {
    if (!aim || aim.result) return
    let raf = 0
    const tick = () => {
      const p = Math.min(1.15, (performance.now() - aim.startedAt) / aim.duration)
      ring.current?.setAttribute('r', String(radius(p)))
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [aim])
  if (!aim) return null
  const brace = aim.kind === 'brace'
  const frozenP = aim.result ? Math.min(1.15, (performance.now() - aim.startedAt) / aim.duration) : 0
  return (
    <div className={`ringwrap ${aim.kind}${aim.result ? ` done ${aim.result}` : ''}`} data-testid="timing-ring" onPointerDown={(e) => { e.stopPropagation(); ctl()?.press() }}>
      <div className="ring-title">{brace ? 'Brace!' : 'Strike'}<small>{aim.name}</small></div>
      <svg viewBox="-130 -130 260 260" width="260" height="260">
        <circle r={(radius(RING.sweet - RING.good) + radius(RING.sweet + RING.good)) / 2} className="band good" strokeWidth={radius(RING.sweet - RING.good) - radius(RING.sweet + RING.good)} />
        <circle r={(radius(RING.sweet - RING.perfect) + radius(RING.sweet + RING.perfect)) / 2} className="band perfect" strokeWidth={radius(RING.sweet - RING.perfect) - radius(RING.sweet + RING.perfect)} />
        <circle r={radius(RING.sweet)} className="mark" />
        <circle ref={ring} r={aim.result ? radius(frozenP) : radius(0)} className="mover" />
      </svg>
      <div className="ring-foot">{aim.result ? aim.result.toUpperCase() : <>Press <kbd>Space</kbd> or tap on the mark</>}</div>
    </div>
  )
}
const R_OUT = 122, R_MARK = 52
const radius = (p: number): number => Math.max(6, R_OUT + (R_MARK - R_OUT) * (p / RING.sweet))

export function PauseMenu({ onSettings }: { onSettings: () => void }) {
  const paused = useMatch((m) => m.paused)
  const [sure, setSure] = useState(false)
  useEffect(() => { if (!paused) setSure(false) }, [paused])
  if (!paused) return null
  return (
    <div className="veil" data-testid="pause-menu">
      <div className="clipboard">
        <span className="clip" />
        <h2>Match held</h2>
        <p className="muted">The field waits. Your match is saved and can be continued from the title screen.</p>
        <div className="col">
          <button className="btn" data-testid="resume" onClick={() => ctl()?.setPaused(false)}>Resume</button>
          <button className="btn" onClick={onSettings}>Settings</button>
          {!sure ? <button className="btn danger" onClick={() => setSure(true)}>Concede</button>
            : <button className="btn danger" data-testid="concede" onClick={() => ctl()?.concede()}>Concede the match: confirm</button>}
        </div>
        <div className="keys">
          <span><kbd>1</kbd>-<kbd>5</kbd> arm or select a card</span><span><kbd>Q</kbd> <kbd>E</kbd> or <kbd>←</kbd> <kbd>→</kbd> lane</span>
          <span><kbd>←</kbd> <kbd>→</kbd> move the launch point</span><span><kbd>Space</kbd> confirm, press the ring, brace</span>
          <span><kbd>S</kbd> Strike</span><span><kbd>A</kbd> ability, <kbd>R</kbd> relocate (selected card)</span>
          <span><kbd>Z</kbd> <kbd>X</kbd> main and sub Tactic</span><span><kbd>Esc</kbd> cancel or pause</span>
          <span>Right-click or hold: inspect a card or unit</span>
        </div>
      </div>
    </div>
  )
}

export function EndBanner() {
  const over = useMatch((m) => m.over)
  const ended = useMatch((m) => m.state?.ended)
  if (!over || !ended) return null
  const word = ended.winner === 'draw' ? 'Draw' : ended.winner === 'A' ? 'Victory' : 'Defeat'
  return <button className={`endbanner ${word.toLowerCase()}`} data-testid="end-banner" onClick={() => ctl()?.skipEnd()}><b>{word}</b><span>Continue to the after-action report</span></button>
}
