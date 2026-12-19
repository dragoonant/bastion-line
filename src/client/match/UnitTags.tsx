// Callouts that ride on the machines: every fielded unit shows its hull as a number, and the player's own units
// carry their ability button (with cost or cooldown) right on the field. Positions come from the scene's
// `projectEntity` each frame and are written straight to the elements, never through React state.
import { useEffect, useRef } from 'react'
import { query, tn } from '../../engine'
import type { Side } from '../../engine'
import type { BattlefieldHandle } from '../../scene/Battlefield'
import { Drop } from '../components/Icons'
import { sortieId } from '../sceneAdapter'
import { ctl } from './controller'
import { useMatch } from './store'

const SIDES: Side[] = ['A', 'B']

export function UnitTags({ handle }: { handle: BattlefieldHandle | null }) {
  const s = useMatch((m) => m.state)
  const held = useMatch((m) => m.held)
  const selected = useMatch((m) => m.selected)
  const els = useRef(new Map<string, HTMLDivElement>())
  useEffect(() => {
    if (!handle) return
    let raf = 0
    const place = () => {
      raf = requestAnimationFrame(place)
      for (const [id, el] of els.current) {
        const p = handle.projectEntity(id, 'top')
        if (!p || !p.visible) { el.style.visibility = 'hidden'; continue }
        el.style.visibility = 'visible'
        el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%)`
      }
    }
    raf = requestAnimationFrame(place)
    return () => cancelAnimationFrame(raf)
  }, [handle])
  if (!handle || !s || held || s.ended) return null
  const hz = tn(s, 'tick.hz')
  const c = ctl()
  const stop = (e: React.PointerEvent) => e.stopPropagation()
  return (
    <div className="utags" data-testid="unit-tags">
      {SIDES.flatMap((side) => s.sides[side].sorties.filter((u) => u.status === 'field' && u.transit === 0).map((u) => {
        const id = sortieId(side, u.slot)
        const st = query.sortieStats(s, side, u.slot)
        const ab = u.def.ability
        const manual = side === 'A' && ab?.mode === 'manual'
        const why = manual && c ? c.sim.check(ab.targeting === 'self' || ab.targeting === 'lock' ? { type: 'ability', slot: u.slot } : { type: 'ability', slot: u.slot, point: Math.round(u.x), lane: u.lane }) : null
        const ready = why === null || why === 'point out of range'
        return (
          <div key={id} className={`utag ut-${side}${side === 'A' && selected === u.slot ? ' sel' : ''}`} data-testid={`utag-${id}`} style={{ visibility: 'hidden' }}
            ref={(el) => { if (el) els.current.set(id, el); else els.current.delete(id) }}>
            <span className="ut-hp">{st.hp}</span>
            {manual && (
              <button className={'ut-ab' + (ready ? ' on' : '')} data-testid={`field-ability-${u.slot}`} aria-label={ab.name} onPointerDown={stop} onPointerUp={stop} onClick={(e) => { e.stopPropagation(); c?.ability(u.slot) }}>
                <span>{ab.name}</span>
                <b>{st.abilityCooldownTicks > 0 ? `${Math.ceil(st.abilityCooldownTicks / hz)} s` : <><Drop size={12} />{st.abilityCost}</>}</b>
              </button>
            )}
          </div>
        )
      }))}
    </div>
  )
}
