// Two team orders on the match HUD: the Joint Strike panel (JOINT-1) and the Overdrive plate (OVERDRIVE-1).
// Every number and every reason shown comes from query.jointStrikes, query.jointPreview and query.overdrive.
import { query } from '../../engine'
import type { State, TargetRef } from '../../engine'
import { ArtSlot } from '../components/ArtSlot'
import { linkName } from '../components/CardFace'
import { Bolt, Drop, ShapeIcon } from '../components/Icons'
import { db } from '../data'
import { strikeShape, whyNot } from '../text'
import { ctl } from './controller'
import { useMatch } from './store'

/** Pairs worth a row: every legal pair first, then linked pairs in one lane that are only short of something. */
const NEAR = new Set(['not enough segments', 'no target', 'too far apart', 'strike already pending', 'stunned', 'recovering'])
const MAX_ROWS = 2
export interface JointRow { a: number; b: number; legal: boolean; reason: string | null; cost: number; shape: string | null; lead: string; links: string[]; perfect: number; good: number; miss: number; targets: number; target: TargetRef | null }
export function jointRows(s: State): JointRow[] {
  const legal = query.jointStrikes(s, 'A')
  const rows: JointRow[] = []
  const add = (a: number, b: number, links: string[]): void => {
    const of = (t: 'perfect' | 'good' | 'miss') => query.jointPreview(s, 'A', a, b, t)
    const p = of('perfect')
    const first = (x: ReturnType<typeof of>): number => x.targets[0]?.damage.none ?? 0
    rows.push({ a, b, legal: p.legal, reason: p.reason, cost: p.cost, shape: p.shape, lead: s.sides.A.sorties[a]?.def.strike.name ?? 'Strike', links, perfect: first(p), good: first(of('good')), miss: first(of('miss')), targets: p.targets.length, target: p.target })
  }
  for (const j of legal) add(j.a, j.b, j.links)
  const n = s.sides.A.sorties.length
  for (let a = 0; a < n && rows.length < MAX_ROWS; a++) for (let b = a + 1; b < n && rows.length < MAX_ROWS; b++) {
    if (rows.some((r) => r.a === a && r.b === b)) continue
    const why = query.jointPreview(s, 'A', a, b, 'perfect').reason
    if (why !== null && NEAR.has(why)) add(a, b, [])
  }
  return rows
}
const targetName = (s: State, t: TargetRef | null): string => {
  if (!t) return ''
  if (t.kind === 'sortie') return s.sides[t.side].sorties[t.slot]?.def.rigName ?? 'machine'
  if (t.kind === 'bastion') return `Bastion ${t.lane + 1}`
  if (t.kind === 'carrier') return 'Carrier'
  return 'drone'
}

function Thumb({ s, slot }: { s: State; slot: number }) {
  const rig = db.rigs[s.sides.A.sorties[slot]?.def.rigId ?? '']
  return <span className="jt-th">{rig && <ArtSlot card={rig} />}<i>{slot + 1}</i></span>
}

export function JointPanel() {
  const s = useMatch((m) => m.state)
  const aim = useMatch((m) => m.aim)
  const lesson = useMatch((m) => m.tutor !== null) // the guided first match keeps to single Strikes
  if (!s || s.ended || lesson) return null
  const all = jointRows(s)
  if (!all.length) return null
  const rows = all.slice(0, MAX_ROWS)
  const ready = all.filter((r) => r.legal).length
  return (
    <div className="joint" data-testid="joint-panel" data-ready={ready}>
      <div className="joint-h"><Bolt size={14} /> Joint Strike<kbd>J</kbd>{all.length > rows.length && <small>+{all.length - rows.length} more</small>}</div>
      {rows.map((r) => {
        const ua = s.sides.A.sorties[r.a], ub = s.sides.A.sorties[r.b]
        if (!ua || !ub) return null
        return (
          <button key={`${r.a}-${r.b}`} className={'jt' + (r.legal ? ' on' : '')} data-testid={`joint-${r.a}-${r.b}`} data-legal={r.legal ? '1' : '0'} disabled={!!aim && !aim.result} onClick={() => ctl()?.beginJoint(r.a, r.b)}>
            <span className="jt-pair"><Thumb s={s} slot={r.a} /><Thumb s={s} slot={r.b} /></span>
            <span className="jt-body">
              <b>{ua.def.rigName} + {ub.def.rigName}</b>
              <span className="jt-line">{r.shape && <ShapeIcon shape={r.shape} size={13} />}{r.lead}{r.shape ? ` · ${strikeShape(r.shape).word}` : ''}<em data-testid={`joint-cost-${r.a}-${r.b}`}><Bolt size={12} />{r.cost}</em></span>
              {r.legal
                ? <span className="jt-prev" data-testid={`joint-preview-${r.a}-${r.b}`}>Perfect <u>{r.perfect}</u> · Good <u>{r.good}</u> · Miss <u>{r.miss}</u></span>
                : <span className="jt-why" data-testid={`joint-why-${r.a}-${r.b}`}>{whyNot(r.reason ?? 'no target')}</span>}
              {r.legal && <span className="jt-sub">{r.targets > 1 ? `${r.targets} targets, first: ` : 'On '}{targetName(s, r.target)}{r.links.length ? ` · ${r.links.map((t) => linkName(t.replace(/^link:/, ''))).join(', ')}` : ''}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** The once-a-match team rush: locked until Surge, then ready, running with its countdown, then spent. */
export function OverdrivePlate() {
  const s = useMatch((m) => m.state)
  if (!s) return null
  const o = query.overdrive(s, 'A'), foe = query.overdrive(s, 'B')
  const phase = o.active ? 'active' : o.used ? 'spent' : !o.unlocked ? 'locked' : o.available ? 'ready' : 'short'
  const does = `Speed ×${o.speedMult}, fire rate ×${o.rateMult} for ${o.seconds} s`
  return (
    <button className={`tac od od-${phase}`} data-testid="overdrive" data-phase={phase} data-available={o.available ? "1" : "0"} onClick={() => ctl()?.overdrive()}>
      <span className="lbl"><Bolt size={14} /> Overdrive · O<em><Drop size={12} />{o.cost}</em></span>
      <b data-testid="overdrive-state">{phase === 'active' ? `Running: ${o.secondsLeft} s` : phase === 'spent' ? 'Spent' : phase === 'locked' ? 'Unlocks at Surge' : phase === 'ready' ? 'Ready: press to call' : `Need ${o.cost} Supply`}</b>
      <small>{phase === 'spent' ? 'Once a match' : does}</small>
      {o.active && <i className="od-bar"><u style={{ width: `${Math.min(100, (o.secondsLeft / o.seconds) * 100)}%` }} /></i>}
      {foe.active && <span className="od-foe" data-testid="overdrive-foe">Enemy Overdrive: {foe.secondsLeft} s</span>}
    </button>
  )
}
