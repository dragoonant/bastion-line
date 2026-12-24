// The match HUD, laid over the 3D battlefield: Carrier and Bastion hull as deck lamps, the launch countdown,
// Supply as a fuel gauge, the shared Strike gauge, Tactic orders, the callout feed, coach notes and the timing ring.
// Every number shown comes from query.* or the state.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { query, tn } from '../../engine'
import type { Side, State } from '../../engine'
import type { CameraPreset } from '../../scene/types'
import { useWindowSize } from '../components/useBox'
import { Bolt, Clip, Cross, Drop, Pause, Shield } from '../components/Icons'
import { bind, inspectHandlers } from '../components/Inspect'
import { db } from '../data'
import { useApp } from '../store'
import { cap, clock } from '../text'
import { ctl, RING } from './controller'
import { hintText } from './hints'
import { cue } from '../audio'
import { OverdrivePlate } from './Orders'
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
export function Tactics() {
  const s = useMatch((m) => m.state)
  const tutor = useMatch((m) => m.tutor !== null)
  if (!s) return null
  // the View buttons ride in the same left column, under the two orders
  // the guided first match leaves the orders out: its lesson plate takes their place
  if (tutor) return <div className="tacs"><CameraBar /></div>
  return <div className="tacs"><TacticPlate s={s} slot="main" /><TacticPlate s={s} slot="sub" /><OverdrivePlate /><CameraBar /></div>
}

/** The View buttons, in the order the V key steps through them: the player's own commander view, then the fixed shots. */
export const VIEWS: { preset: CameraPreset; label: string }[] = [
  { preset: 'commander', label: 'Commander' },
  { preset: 'overview', label: 'Battle' },
  { preset: 'lane0', label: 'Lane 1' },
  { preset: 'lane1', label: 'Lane 2' },
  { preset: 'carrierOwn', label: 'Carrier' },
  { preset: 'carrierEnemy', label: 'Enemy' },
  { preset: 'follow', label: 'Action' },
]

/** Pick a shot. Any drag, zoom or turn of the field (or a tap on a machine) goes back to the commander view. */
export function CameraBar() {
  const cam = useMatch((m) => m.cam)
  return (
    <div className="cambar" data-testid="camera-bar">
      <span className="cam-lbl">View{cam !== 'commander' && <i> · drag to take over</i>}</span>
      {VIEWS.map((v) => (
        <button key={v.preset} className={'cam-btn' + (cam === v.preset ? ' on' : '') + (v.preset === 'commander' ? ' cam-cmd' : '')} data-testid={`cam-${v.preset}`} aria-pressed={cam === v.preset} onClick={() => ctl()?.camera(v.preset)}>{v.label}</button>
      ))}
    </div>
  )
}

/**
 * The callout feed hangs from the top right; the Joint Strike panel, a gauge or the hand can stand below it. It shows
 * as many of the latest callouts as fit above whatever is below, never fewer than one (the rest are measured but not drawn).
 */
export function Feed() {
  const feed = useMatch((m) => m.feed)
  useMatch((m) => Math.floor((m.state?.tick ?? 0) / 5)) // the panel below comes and goes with the match: look again twice a second
  useWindowSize()
  const ref = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(5)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const me = el.getBoundingClientRect()
    let limit = window.innerHeight
    for (const sel of ['[data-testid="joint-panel"]', '[data-testid="strike-gauge"]', '[data-testid="hand"]']) {
      const o = document.querySelector(sel)?.getBoundingClientRect()
      if (o && o.height > 0 && o.right > me.left && o.left < me.right && o.top > me.top) limit = Math.min(limit, o.top)
    }
    const kids = [...el.children] as HTMLElement[]
    let h = 0, n = 0
    for (let i = kids.length - 1; i >= 0; i--) { h += kids[i]!.offsetHeight + (n ? 4 : 0); if (h > limit - 8 - me.top) break; n++ }
    n = Math.max(1, n)
    if (n !== room && (n < room || kids.length > room)) setRoom(n)
  })
  const shown = feed.slice(-5)
  return <div className="feed" data-testid="feed" ref={ref}>{shown.map((f, i) => <div key={f.id} className={`call${f.big ? ' big' : ''} ${f.side ? `c-${f.side}` : ''}${shown.length - i > room ? ' over' : ''}`}>{f.text}</div>)}</div>
}

export function Toasts() {
  const toast = useMatch((m) => m.toast)
  const flash = useMatch((m) => (m.aim ? null : m.flash)) // never under a Strike or brace ring
  // which toast and which flash have run out. Nothing is set from an effect's body, and the timers commit at once
  // (see useTicker.ts: a deferred update left waiting under the match's stream of store updates trips React's
  // nested-update guard)
  const [gone, setGone] = useState<number | null>(null)
  const [fgone, setFGone] = useState<number | null>(null)
  const tid = toast?.id ?? null, fid = flash?.id ?? null
  useEffect(() => { if (tid === null) return; const t = window.setTimeout(() => flushSync(() => setGone(tid)), 2400); return () => window.clearTimeout(t) }, [tid])
  useEffect(() => { if (fid === null) return; const t = window.setTimeout(() => flushSync(() => setFGone(fid)), 2200); return () => window.clearTimeout(t) }, [fid])
  return (
    <>
      {toast && gone !== toast.id && <div className="toast" key={toast.id} data-testid="toast">{toast.text}</div>}
      {flash && fgone !== flash.id && <div className={`flash ${flash.tone}`} key={flash.id}>{flash.text}</div>}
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

/** A live coach tip: one line of advice on a strip under the clock, dismissible, gone by itself after a few seconds. */
export function HintStrip() {
  const h = useMatch((m) => m.hint)
  const coach = useMatch((m) => m.coach)
  if (!h || coach) return null
  const t = hintText(h.id, h.lane)
  return (
    <div className="hintstrip" data-testid="hint" data-hint={h.id} key={`${h.id}-${h.at}`} role="status">
      <span className="hint-tag">Coach</span>
      <p><b>{t.title}.</b> {t.body}</p>
      <button className="hint-x" data-testid="hint-dismiss" aria-label="Dismiss this tip" onClick={() => { cue('ui.click'); ctl()?.dismissHint() }}><Cross size={18} /></button>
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
  const partner = aim.joint && aim.partner !== undefined ? useMatch.getState().state?.sides.A.sorties[aim.partner]?.def.rigName : undefined
  // the scene's cut-in names a clear spot for each ring; without one the ring sits over the field's centre
  const at = anchors ? (brace ? anchors.brace : anchors.strike) : null
  const size = at ? Math.max(170, Math.min(300, (at.r * 2 * 260) / (2 * R_OUT))) : 260
  const frozenP = aim.result ? ctl()?.ringP(aim) ?? 0 : 0
  return (
    <div className={`ringwrap ${aim.kind}${aim.joint ? ' jointring' : ''}${aim.result ? ` done ${aim.result}` : ''}`} data-testid="timing-ring" data-joint={aim.joint ? '1' : '0'} data-anchored={at ? '1' : '0'} data-stage={anchors?.stage ?? ''} style={at ? { left: at.x, top: at.y } : undefined} onPointerDown={(e) => { e.stopPropagation(); ctl()?.press() }}>
      <div className="ring-title" data-testid="ring-title">{brace ? 'Brace!' : aim.joint ? 'Joint Strike' : 'Strike'}<small>{brace && aim.joint ? 'Joint Strike: ' : ''}{aim.name}{!brace && aim.joint && partner ? ` with ${partner}` : ''}</small></div>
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

export function PauseMenu({ onSettings, onHowTo }: { onSettings: () => void; onHowTo: () => void }) {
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
          <button className="btn" data-testid="menu-howto" onClick={onHowTo}>How to play</button>
          <button className="btn" onClick={onSettings}>Settings</button>
          {!sure ? <button className="btn danger" onClick={() => setSure(true)}>Concede</button>
            : <button className="btn danger" data-testid="concede" onClick={() => ctl()?.concede()}>{remote ? 'Concede: this counts as a loss' : 'Concede the match: confirm'}</button>}
        </div>
        <div className="keys">
          <span><kbd>1</kbd>-<kbd>5</kbd> arm or select a card</span><span><kbd>Q</kbd> <kbd>E</kbd> or <kbd>←</kbd> <kbd>→</kbd> lane</span>
          <span><kbd>←</kbd> <kbd>→</kbd> move the launch point</span><span><kbd>Space</kbd> confirm, press the ring, brace</span>
          <span><kbd>S</kbd> Strike</span><span><kbd>A</kbd> ability, <kbd>R</kbd> relocate (selected card)</span>
          <span><kbd>Z</kbd> <kbd>X</kbd> main and sub Tactic</span><span><kbd>Esc</kbd> cancel what is armed; with nothing armed, this menu</span>
          <span>Right-click or hold: inspect a card or unit</span>
          <span>Drag the field (left or right button): move the camera</span><span>Middle- or Shift+drag, <kbd>[</kbd> <kbd>]</kbd>: turn it</span>
          <span>Wheel, pinch or <kbd>-</kbd> <kbd>=</kbd>: zoom; <kbd>C</kbd> resets</span><span>Tap a machine: follow it</span>
          <span><kbd>V</kbd> next view (Shift: back)</span>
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
