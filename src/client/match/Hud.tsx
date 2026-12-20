// The match HUD, laid over the 3D battlefield: Carrier and Bastion hull as deck lamps, the launch countdown,
// Supply as a fuel gauge, the shared Strike gauge, Tactic orders, the callout feed, coach notes and the timing ring.
// Every number shown comes from query.* or the state.
import { useEffect, useRef, useState } from 'react'
import { query, tn } from '../../engine'
import type { Side, State } from '../../engine'
import type { CameraPreset } from '../../scene/types'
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
      <SidePanel s={s} side="A" name={meta?.online?.you ?? (commander || 'Commander')} />
      <div className={'clock' + (query.surge(s) ? ' surge' : '')} data-testid="clock">
        <span className="clock-lbl">{query.surge(s) ? 'Surge' : 'Launch window'}</span>
        <b>{clock(left)}</b>
        <span className="clock-env">{cap(s.env)} · {meta?.online ? `Online ${meta.online.mode === 'ai' ? 'vs AI' : meta.online.mode}` : meta ? cap(meta.level) : ''}</span>
      </div>
      <SidePanel s={s} side="B" name={meta?.enemyName ?? 'Opposing force'} />
      <button className="pausebtn" data-testid="pause" onClick={() => ctl()?.setPaused(true)}><Pause size={22} /><span>{meta?.online ? 'Menu' : 'Pause'}</span></button>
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
/** The fixed camera shots, in the order the V key steps through them. */
export const VIEWS: { preset: CameraPreset; label: string }[] = [
  { preset: 'overview', label: 'Battle' },
  { preset: 'lane0', label: 'Lane 1' },
  { preset: 'lane1', label: 'Lane 2' },
  { preset: 'carrierA', label: 'Carrier' },
  { preset: 'carrierB', label: 'Enemy' },
  { preset: 'follow', label: 'Action' },
]

/** View buttons: pick a fixed shot; the camera is otherwise the player's to drag, turn and zoom, or to keep on a tapped unit. */
export function CameraBar() {
  const cam = useMatch((m) => m.cam)
  const s = useMatch((m) => m.state)
  const tracked = (() => {
    if (cam.preset !== 'track' || !cam.track || !s) return null
    const [side, slot] = cam.track.split('-') as [Side, string]
    const u = s.sides[side]?.sorties[Number(slot)]
    return u ? { name: u.def.rigName, side } : null
  })()
  return (
    <div className="cambar" data-testid="camera-bar">
      <span className="cam-lbl">View{cam.preset === 'free' ? <b data-testid="cam-free"> · Free camera</b> : !tracked ? <i> · drag to move</i> : null}</span>
      {VIEWS.map((v) => (
        <button key={v.preset} className={'cam-btn' + (cam.preset === v.preset ? ' on' : '')} data-testid={`cam-${v.preset}`} aria-pressed={cam.preset === v.preset} onClick={() => ctl()?.camera(v.preset)}>{v.label}</button>
      ))}
      {tracked && <button className={`cam-btn cam-track t-${tracked.side}`} data-testid="cam-track" onClick={() => ctl()?.camera('free')}><span>Tracking {tracked.name}</span><b aria-hidden>✕</b></button>}
    </div>
  )
}

export function Tactics() {
  const s = useMatch((m) => m.state)
  if (!s) return null
  // the view buttons ride in the same left column, under the two orders
  return <div className="tacs"><TacticPlate s={s} slot="main" /><TacticPlate s={s} slot="sub" /><CameraBar /></div>
}

export function Feed() {
  const feed = useMatch((m) => m.feed)
  return <div className="feed" data-testid="feed">{feed.slice(-5).map((f) => <div key={f.id} className={`call${f.big ? ' big' : ''} ${f.side ? `c-${f.side}` : ''}`}>{f.text}</div>)}</div>
}

export function Toasts() {
  const toast = useMatch((m) => m.toast)
  const flash = useMatch((m) => (m.aim ? null : m.flash)) // never under a Strike or brace ring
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
  launch: () => ({ title: 'Launch a Sortie', body: 'Drag a card onto the lit stretch of a lane, or press 1 to 5 and click the field.' }),
  intercept: () => ({ title: 'Answer what is inbound', body: 'An enemy is about to land. Place a unit a little behind that point so it is ready first.' }),
  supply: () => ({ title: 'Watch your Supply', body: 'Launches and abilities spend Supply, the gauge left of your cards. It refills on its own.' }),
  ability: () => ({ title: 'Use an ability', body: 'Press the button riding on your unit, or select its card and press A.' }),
  strike: () => ({ title: 'Strike', body: 'Press Strike on a fielded card (or S), then press again as the ring meets the yellow mark.' }),
  brace: () => ({ title: 'Brace!', body: 'Press Space or click as the ring meets the mark to take less damage.' }),
  guard: (s) => ({ title: 'Guard your Bastions', body: `A Warden at its post guards the Bastion behind it, which then takes ${Math.round(query.guard(s).multiplier * 100)}% damage.` }),
  surge: () => ({ title: 'Surge', body: 'Supply flows faster for both sides until the end. If the clock runs out, more hull left wins.' }),
}
export function Coach() {
  const id = useMatch((m) => m.coach)
  const s = useMatch((m) => m.state)
  if (!id || !s || !COACH[id]) return null
  const c = COACH[id](s)
  return (
    <div className="coach" data-testid="coach" key={id}>
      <div className="coach-life"><i /></div>
      <h4>{c.title}</h4>
      <p>{c.body}</p>
      <div className="coach-btns">
        <button className="btn small" onClick={() => ctl()?.dismissCoach(id)}>Got it</button>
        <button className="btn small ghostbtn" onClick={() => { useApp.getState().coachOff(); ctl()?.dismissCoach(id) }}>No more tips</button>
      </div>
    </div>
  )
}

/** The converging ring. The moving ring is driven straight from the clock each frame, not from React state. */
export function TimingRing() {
  const aim = useMatch((m) => m.aim)
  const anchors = useMatch((m) => m.anchors)
  const ring = useRef<SVGCircleElement>(null)
  useEffect(() => {
    if (!aim || aim.result) return
    let raf = 0
    const tick = () => {
      const p = ctl()?.ringP(aim) ?? 0
      ring.current?.setAttribute('r', String(radius(p)))
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [aim])
  if (!aim) return null
  const brace = aim.kind === 'brace'
  // the scene's cut-in names a clear spot for each ring; without one the ring sits over the field's centre
  const at = anchors ? (brace ? anchors.brace : anchors.strike) : null
  const size = at ? Math.max(170, Math.min(300, (at.r * 2 * 260) / (2 * R_OUT))) : 260
  const frozenP = aim.result ? ctl()?.ringP(aim) ?? 0 : 0
  return (
    <div className={`ringwrap ${aim.kind}${aim.result ? ` done ${aim.result}` : ''}`} data-testid="timing-ring" data-anchored={at ? '1' : '0'} data-stage={anchors?.stage ?? ''} style={at ? { left: at.x, top: at.y } : undefined} onPointerDown={(e) => { e.stopPropagation(); ctl()?.press() }}>
      <div className="ring-title">{brace ? 'Brace!' : 'Strike'}<small>{aim.name}</small></div>
      <svg viewBox="-130 -130 260 260" width={size} height={size}>
        <circle r={(radius(RING.sweet - RING.good) + radius(RING.sweet + RING.good)) / 2} className="band good" strokeWidth={radius(RING.sweet - RING.good) - radius(RING.sweet + RING.good)} />
        <circle r={(radius(RING.sweet - RING.perfect) + radius(RING.sweet + RING.perfect)) / 2} className="band perfect" strokeWidth={radius(RING.sweet - RING.perfect) - radius(RING.sweet + RING.perfect)} />
        <circle r={radius(RING.sweet)} className="mark" />
        <circle ref={ring} r={aim.result ? radius(frozenP) : radius(0)} className="mover" />
      </svg>
      <div className="ring-foot">{aim.result ? aim.result.toUpperCase() : aim.pressed ? 'Sent' : <>Press <kbd>Space</kbd> or tap on the mark</>}</div>
    </div>
  )
}
const R_OUT = 122, R_MARK = 52
const radius = (p: number): number => Math.max(6, R_OUT + (R_MARK - R_OUT) * (p / RING.sweet))

export function PauseMenu({ onSettings }: { onSettings: () => void }) {
  const paused = useMatch((m) => m.paused)
  const [sure, setSure] = useState(false)
  const remote = useMatch((m) => m.remote)
  useEffect(() => { if (!paused) setSure(false) }, [paused])
  if (!paused) return null
  return (
    <div className="veil" data-testid="pause-menu">
      <div className="clipboard">
        <span className="clip" />
        <h2>{remote ? 'Match menu' : 'Match held'}</h2>
        <p className="muted" data-testid="pause-note">{remote ? 'An online match cannot be paused: the field is still live behind this menu.' : 'The field waits. Your match is saved and can be continued from the title screen.'}</p>
        <div className="col">
          <button className="btn" data-testid="resume" onClick={() => ctl()?.setPaused(false)}>{remote ? 'Back to the match' : 'Resume'}</button>
          <button className="btn" onClick={onSettings}>Settings</button>
          {!sure ? <button className="btn danger" onClick={() => setSure(true)}>Concede</button>
            : <button className="btn danger" data-testid="concede" onClick={() => ctl()?.concede()}>{remote ? 'Concede: this counts as a loss' : 'Concede the match: confirm'}</button>}
        </div>
        <div className="keys">
          <span><kbd>1</kbd>-<kbd>5</kbd> arm or select a card</span><span><kbd>Q</kbd> <kbd>E</kbd> or <kbd>←</kbd> <kbd>→</kbd> lane</span>
          <span><kbd>←</kbd> <kbd>→</kbd> move the launch point</span><span><kbd>Space</kbd> confirm, press the ring, brace</span>
          <span><kbd>S</kbd> Strike</span><span><kbd>A</kbd> ability, <kbd>R</kbd> relocate (selected card)</span>
          <span><kbd>Z</kbd> <kbd>X</kbd> main and sub Tactic</span><span><kbd>Esc</kbd> cancel or pause</span>
          <span>Right-click or hold: inspect a card or unit</span>
          <span>Drag the field: move the camera</span><span>Right-drag or <kbd>[</kbd> <kbd>]</kbd>: turn it</span>
          <span>Wheel, pinch or <kbd>-</kbd> <kbd>=</kbd>: zoom</span><span>Tap a unit: track it</span>
          <span><kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> move the camera (not aiming)</span><span><kbd>V</kbd> next fixed view</span>
        </div>
      </div>
    </div>
  )
}

export function EndBanner() {
  const over = useMatch((m) => m.over)
  const ended = useMatch((m) => m.state?.ended)
  const verdict = useMatch((m) => m.verdict)
  if (!over || (!ended && !verdict)) return null
  const word = verdict ? (verdict === 'draw' ? 'Draw' : verdict === 'win' ? 'Victory' : 'Defeat') : ended!.winner === 'draw' ? 'Draw' : ended!.winner === 'A' ? 'Victory' : 'Defeat'
  return <button className={`endbanner ${word.toLowerCase()}`} data-testid="end-banner" onClick={() => ctl()?.skipEnd()}><b>{word}</b><span>Continue to the after-action report</span></button>
}
