// The hand: five Sortie cards on the catapult rails. A ready card launches by drag onto a lane or by
// click-to-arm then a lane; a fielded card becomes that unit's control plate (ability, Strike, relocate).
import { useRef, useSyncExternalStore, type CSSProperties } from 'react'
import { frameOf, framesVersion, onFrames } from '../art'
import { create } from 'zustand'
import { query, tn } from '../../engine'
import type { State } from '../../engine'
import { ArtSlot } from '../components/ArtSlot'
import { Bolt, ClassIcon, DoctrineIcon, Drop, ShapeIcon, StatIcon, Swap, Wrench } from '../components/Icons'
import { inspectHandlers, useInspect } from '../components/Inspect'
import { db } from '../data'
import { callsign, strikeShape } from '../text'
import { ctl } from './controller'
import { useMatch } from './store'

/** A card being dragged from the hand (client coordinates). */
export const useDrag = create<{ drag: { slot: number; x: number; y: number; touch: boolean } | null }>(() => ({ drag: null }))

function HandCard({ s, slot, onDrop }: { s: State; slot: number; onDrop: (slot: number, x: number, y: number, touch: boolean) => void }) {
  const u = s.sides.A.sorties[slot]!
  const st = query.sortieStats(s, 'A', slot)
  const hz = tn(s, 'tick.hz')
  const targeting = useMatch((m) => m.targeting)
  const selected = useMatch((m) => m.selected === slot)
  const following = useMatch((m) => m.following === slot && m.followSide === 'A')
  const armed = targeting?.kind === 'launch' && targeting.slot === slot
  // the guided first match points at the card to launch and at the Strike to press
  const tpick = useMatch((m) => !!m.tutor?.waiting && m.tutor.target.cards.includes(slot))
  const tstrike = useMatch((m) => !!m.tutor && m.tutor.target.strike === slot)
  const rig = db.rigs[u.def.rigId]
  const press = useRef({ x: 0, y: 0, id: -1, moved: false, touch: false })
  const insp = useRef(inspectHandlers(() => ({ kind: 'sortie', side: 'A', slot }))).current
  const c = ctl()
  const cant = st.status === 'ready' && c ? c.launchBlock(slot) : null
  const ab = u.def.ability
  const abWhy = st.status === 'field' && ab?.mode === 'manual' && c ? c.driver.check(ab.targeting === 'self' || ab.targeting === 'lock' ? { type: 'ability', slot } : { type: 'ability', slot, point: Math.round(u.x), lane: u.lane }) : null
  const abReady = abWhy === null || abWhy === 'point out of range'
  const strikeOk = st.status === 'field' && !!c && c.driver.check({ type: 'strike', slot }) === null
  const gauge = query.strikeGauge(s, 'A')

  const down = (e: React.PointerEvent) => {
    insp.onPointerDown(e)
    if (e.button !== 0) return
    press.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, touch: e.pointerType !== 'mouse' }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: React.PointerEvent) => {
    insp.onPointerMove(e)
    const p = press.current
    if (p.id !== e.pointerId) return
    const far = Math.hypot(e.clientX - p.x, e.clientY - p.y) > (p.touch ? 10 : 6)
    if (!p.moved && far && st.status === 'ready' && !useInspect.getState().target) {
      p.moved = true
      if (!armed) c?.arm(slot)
    }
    if (p.moved && useMatch.getState().targeting?.kind === 'launch') useDrag.setState({ drag: { slot, x: e.clientX, y: e.clientY, touch: p.touch } })
  }
  const up = (e: React.PointerEvent) => {
    insp.onPointerUp()
    const p = press.current
    if (p.id !== e.pointerId) return
    press.current.id = -1
    if (p.moved) { useDrag.setState({ drag: null }); onDrop(slot, e.clientX, e.clientY, p.touch); return }
    if (insp.consumed()) return
    if (st.status === 'field') c?.follow(slot); else c?.arm(slot)
  }
  const cancel = (e: React.PointerEvent) => { insp.onPointerCancel(); if (press.current.id === e.pointerId) { press.current.id = -1; useDrag.setState({ drag: null }) } }
  const stop = (e: React.PointerEvent) => e.stopPropagation()

  // the painted frame of the Rig's rarity edges the card (the drawn plate stays when its image is missing)
  useSyncExternalStore(onFrames, framesVersion, framesVersion)
  const frame = rig ? frameOf(rig.rarity) : null
  return (
    <div
      className={`hc s-${st.status}${armed ? ' armed' : ''}${selected ? ' selected' : ''}${following ? ' following' : ''}${cant ? ' cant' : ''}${tpick ? ' tpick' : ''} f-${rig?.faction ?? 'none'} r-${rig?.rarity ?? 'line'}${frame ? ' framed' : ''}`}
      style={frame ? ({ '--frame': `url("${new URL(frame.url, document.baseURI).href}")` } as CSSProperties) : undefined}
      data-slot={slot} data-status={st.status} data-following={following ? '1' : '0'} data-testid={`hand-${slot}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onContextMenu={insp.onContextMenu}
    >
      <span className="hc-key">{slot + 1}</span>
      <div className="hc-cost"><Drop size={34} /><b>{st.cost}</b></div>
      <div className="hc-icons"><DoctrineIcon d={st.doctrine} size={18} /><ClassIcon c={st.class} size={18} /></div>
      <div className="hc-art">{rig && <ArtSlot card={rig} />}<span className="hc-call">{callsign(u.def.opName)}</span></div>
      <div className="hc-name">{u.def.rigName}</div>
      <div className="hc-stats">
        <span><StatIcon s="hp" size={13} />{st.status === 'field' ? st.hp : st.maxHp}</span>
        <span><StatIcon s="melee" size={13} />{st.meleeNow}</span>
        <span><StatIcon s="ranged" size={13} />{st.rangedNow}</span>
        <span><StatIcon s="speed" size={13} />{st.speed}</span>
      </div>
      {st.status === 'field' ? (
        <div className="hc-ctl">
          <div className="hc-hull"><i style={{ width: `${(st.hp / st.maxHp) * 100}%` }} /></div>
          <div className="hc-btns">
            {ab?.mode === 'manual' && (
              <button className={'hb ab' + (abReady ? ' on' : '')} data-testid={`ability-${slot}`} onPointerDown={stop} onPointerUp={stop} onClick={() => c?.ability(slot)}>
                <span>{ab.name}</span>
                <b>{st.abilityCooldownTicks > 0 ? `${Math.ceil(st.abilityCooldownTicks / hz)} s` : <><Drop size={12} />{st.abilityCost}</>}</b>
              </button>
            )}
            <button className={'hb sk' + (strikeOk ? ' on' : '') + (tstrike ? ' tpick' : '')} data-testid={`strike-${slot}`} onPointerDown={stop} onPointerUp={stop} onClick={() => c?.beginStrike(slot)}>
              <span data-testid={`strike-name-${slot}`}>{u.def.strike.name}</span>
              <b><i className="hb-shape"><ShapeIcon shape={u.def.strike.shape} size={13} />{strikeShape(u.def.strike.shape).word} {u.def.strike.power}</i><Bolt size={12} />{u.def.strike.cost}<small>/{gauge.whole}</small></b>
            </button>
            {st.doctrine === 'warden' && (
              <button className="hb rl on" data-testid={`relocate-${slot}`} onPointerDown={stop} onPointerUp={stop} onClick={() => c?.relocate(slot)}>
                <span><Swap size={13} /> Lane</span><b><Drop size={12} />{tn(s, 'warden.relocateCost')}</b>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="hc-lines">
          <div className="ln"><Drop size={12} /><span>{ab ? ab.name : 'No ability'}</span>{ab && <b>{ab.mode === 'manual' ? ab.cost : 'auto'}</b>}</div>
          <div className="ln strike"><Bolt size={12} /><span>{u.def.strike.name}</span><i className="ln-shape"><ShapeIcon shape={u.def.strike.shape} size={12} />{u.def.strike.power}</i><b>{u.def.strike.cost}</b></div>
        </div>
      )}
      {st.status === 'repair' && <div className="hc-repair"><Wrench size={26} /><b>{Math.ceil(st.repairTicks / hz)}</b><span>Repairing</span></div>}
      {st.status === 'ready' && cant === 'not enough supply' && <div className="hc-need">Need {st.cost} Supply</div>}
      {st.status === 'field' && <div className="hc-tag">{following ? 'Following · ' : ''}Lane {st.lane + 1}{st.stunned ? ' · stunned' : ''}</div>}
      {st.signature && <span className="hc-sig">Signature</span>}
    </div>
  )
}

export function Hand({ onDrop }: { onDrop: (slot: number, x: number, y: number, touch: boolean) => void }) {
  const s = useMatch((m) => m.state)
  if (!s) return null
  return (
    <div className="hand" data-testid="hand">
      <div className="rails" />
      {s.sides.A.sorties.map((u) => <HandCard key={u.slot} s={s} slot={u.slot} onDrop={onDrop} />)}
    </div>
  )
}

export function DragGhost() {
  const drag = useDrag((d) => d.drag)
  const s = useMatch((m) => m.state)
  if (!drag || !s) return null
  const u = s.sides.A.sorties[drag.slot]
  const rig = u ? db.rigs[u.def.rigId] : undefined
  return <div className="ghost" style={{ left: drag.x, top: drag.y + (drag.touch ? 0 : 0) }}>{rig && <ArtSlot card={rig} />}<b>{u?.def.rigName}</b></div>
}
