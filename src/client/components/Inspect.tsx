// Inspect (rule 32): press and hold, or right-click, any card or unit and it enlarges where it is, with the full
// rules text from the engine and, for a Sortie on the field, its live numbers. Opening never picks anything.
import { useEffect } from 'react'
import { create } from 'zustand'
import { cardText, query } from '../../engine'
import type { Side } from '../../engine'
import { cue } from '../audio'
import { db } from '../data'
import { useMatch } from '../match/store'
import { cap, strikeLine } from '../text'
import { CardFace, CARD_H, CARD_W, linkName } from './CardFace'
import { ShapeIcon } from './Icons'

export type InspectTarget = { kind: 'card'; id: string } | { kind: 'sortie'; side: Side; slot: number } | { kind: 'pair'; rig?: string; operator?: string }
interface InspectState { target: InspectTarget | null; at: { x: number; y: number }; sticky: boolean; open(t: InspectTarget, at: { x: number; y: number }, sticky: boolean): void; close(): void }
export const useInspect = create<InspectState>((set) => ({
  target: null, at: { x: 0, y: 0 }, sticky: false,
  open: (target, at, sticky) => { cue('ui.inspect'); set({ target, at, sticky }) },
  close: () => set({ target: null }),
}))

const HOLD_MS = 400
/** Pointer handlers for anything inspectable. `onTap` fires for a plain click or tap that did not open the inspector. */
export function inspectHandlers(target: () => InspectTarget | null) {
  let timer = 0, sx = 0, sy = 0, opened = false
  const centre = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }
  return {
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); const t = target(); if (t) useInspect.getState().open(t, centre(e.currentTarget), true) },
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return
      sx = e.clientX; sy = e.clientY; opened = false
      const el = e.currentTarget
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { const t = target(); if (t) { opened = true; useInspect.getState().open(t, centre(el), false) } }, HOLD_MS)
    },
    onPointerMove: (e: React.PointerEvent) => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) window.clearTimeout(timer) },
    onPointerUp: () => { window.clearTimeout(timer); if (opened && !useInspect.getState().sticky) useInspect.getState().close() },
    onPointerLeave: () => { window.clearTimeout(timer) },
    onPointerCancel: () => { window.clearTimeout(timer); if (opened) useInspect.getState().close() },
    /** true when the press that just ended opened the inspector (so the click should not also act) */
    consumed: () => { const o = opened; opened = false; return o },
  }
}

const pctText = (m: number): string => `${m > 1 ? '+' : ''}${Math.round((m - 1) * 100)}%`

function SortieLive({ side, slot }: { side: Side; slot: number }) {
  const s = useMatch((m) => m.state)
  if (!s) return null
  const u = s.sides[side].sorties[slot]
  if (!u) return null
  const st = query.sortieStats(s, side, slot)
  const hz = s.tuning['tick.hz'] ?? 10
  const status = st.status === 'field' ? `On the field, lane ${st.lane + 1}` : st.status === 'repair' ? `Under repair, ${Math.ceil(st.repairTicks / hz)} s` : 'Ready on the rail'
  return (
    <div className="insp-text">
      <h3>{u.def.rigName} <small>with</small> {u.def.opName}</h3>
      <p className="insp-status">{side === 'A' ? 'Your Sortie' : 'Enemy Sortie'} · {status}{st.signature ? ' · Signature pair' : ''}</p>
      <div className="insp-grid">
        <span>Hull</span><b>{st.hp} / {st.maxHp}{st.barrier > 0 ? ` (+${st.barrier} barrier)` : ''}</b>
        <span>Melee</span><b>{st.meleeNow}{st.meleeNow !== st.melee ? ` (base ${st.melee})` : ''}</b>
        <span>Ranged</span><b>{st.rangedNow}{st.rangedNow !== st.ranged ? ` (base ${st.ranged})` : ''}</b>
        <span>Speed</span><b>{st.speed}{st.speedMult !== 1 ? ` (${pctText(st.speedMult)})` : ''}</b>
        <span>Reach</span><b>{st.reach}</b>
        <span>Launch cost</span><b>{st.cost} Supply</b>
        <span>Role</span><b>{cap(st.doctrine)} · {cap(st.class)}</b>
        <span>Aptitude here</span><b>{st.aptitude} ({pctText(st.aptMult)})</b>
        {st.damageTaken !== 1 && <><span>Damage taken</span><b>{pctText(st.damageTaken)}</b></>}
        {st.stunned && <><span>State</span><b>Stunned</b></>}
        {st.stealthed && <><span>State</span><b>Stealthed</b></>}
      </div>
      {st.buffs.length > 0 && <p className="insp-buffs">{st.buffs.map((b, i) => <span key={i} className={b.kind}>{cap(b.stat)} {pctText(b.mult)}</span>)}</p>}
      {st.links.length > 0 && <p className="insp-links">Active links: {st.links.map(linkName).join(', ')}</p>}
      <pre>{query.cardText(s, u.def.rigId)}</pre>
      <pre>{query.cardText(s, u.def.opId)}</pre>
    </div>
  )
}

function CardText({ id }: { id: string }) {
  const c = db.rigs[id] ?? db.operators[id] ?? db.tactics[id]
  if (!c) return null
  return (
    <div className="insp-text">
      <h3>{c.name}</h3>
      <pre>{cardText(db, id)}</pre>
      {'strike' in c && <p className="insp-strike" data-testid="insp-strike"><ShapeIcon shape={c.strike.shape} size={18} /><b>Strike</b> {strikeLine(c.strike)}.</p>}
      {'aptitude' in c && <p className="insp-links">Aptitude: {Object.entries(c.aptitude).map(([e, a]) => `${cap(e)} ${a}`).join(' · ')}</p>}
      {'skill' in c && c.signature && <p className="insp-links">Signature Rig: {cap(c.signature.replace(/-/g, ' '))}</p>}
      {'chassis' in c && c.signature && <p className="insp-links">Signature Operator: {Object.values(db.operators).find((o) => o.character === c.signature)?.name ?? c.signature}</p>}
      {'links' in c ? c.links.map((l) => <p key={l} className="insp-links"><b>{linkName(l)}:</b> {db.links.tags[l]?.text ?? ''}</p>) : null}
      {c.flavor && <p className="insp-flavor">{c.flavor}</p>}
    </div>
  )
}

export function InspectLayer() {
  const { target, at, sticky, close } = useInspect()
  const live = useMatch((m) => (target?.kind === 'sortie' ? m.state?.sides[target.side].sorties[target.slot]?.def : undefined))
  useEffect(() => {
    if (!target) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [target, close])
  if (!target) return null
  const ids: string[] = target.kind === 'card' ? [target.id] : target.kind === 'pair' ? [target.rig, target.operator].filter((x): x is string => !!x) : live ? [live.rigId, live.opId] : []
  const vw = window.innerWidth, vh = window.innerHeight
  const k = Math.min(1.5, (vh - 60) / CARD_H, ids.length > 1 ? 1.05 : 1.5)
  const w = Math.min(vw - 24, ids.length * (CARD_W * k + 12) + 380), h = Math.min(vh - 24, Math.max(CARD_H * k + 28, 380))
  const left = Math.max(12, Math.min(vw - w - 12, at.x - w / 2)), top = Math.max(12, Math.min(vh - h - 12, at.y - h / 2))
  return (
    <div className={'insp-veil' + (sticky ? ' sticky' : '')} onPointerDown={sticky ? close : undefined} data-testid="inspect">
      <div className="insp" style={{ left, top, width: w, maxHeight: h, transformOrigin: `${at.x - left}px ${at.y - top}px` }}>
        <div className="insp-cards">{ids.map((id) => <CardFace key={id} id={id} scale={k} />)}</div>
        {target.kind === 'sortie' ? <SortieLive side={target.side} slot={target.slot} /> : <div className="insp-col">{ids.map((id) => <CardText key={id} id={id} />)}</div>}
        {sticky && <span className="insp-hint">Click anywhere to close</span>}
      </div>
    </div>
  )
}

/** The DOM handlers of inspectHandlers() without its `consumed` helper, safe to spread on an element. */
export function bind<T extends { consumed: () => boolean }>(h: T): Omit<T, 'consumed'> { const { consumed: _c, ...rest } = h; void _c; return rest }
