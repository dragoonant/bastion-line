// Callouts that ride on the machines: every fielded unit shows its hull as a number; the player's own units
// carry a small ability pip (lit when ready) that opens into the full ability button when the pointer is near
// the unit or the unit is selected. Placement is done by tagLayout: tags never overlap or leave the field area.
import { useEffect, useRef } from 'react'
import { query, tn } from '../../engine'
import type { Side } from '../../engine'
import type { BattlefieldHandle } from '../../scene/Battlefield'
import { Drop } from '../components/Icons'
import { sortieId } from '../sceneAdapter'
import { ctl } from './controller'
import { useMatch } from './store'
import { registerTag } from './tagLayout'

const SIDES: Side[] = ['A', 'B']

function Tag({ id, handle, className, children }: { id: string; handle: BattlefieldHandle; className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const el = ref.current; if (!el) return; return registerTag(`unit:${id}`, el, () => handle.projectEntity(id, 'top'), 1) }, [id, handle])
  return <div ref={ref} className={className} data-testid={`utag-${id}`} style={{ visibility: 'hidden' }}>{children}</div>
}

export function UnitTags({ handle }: { handle: BattlefieldHandle | null }) {
  const s = useMatch((m) => m.state)
  const held = useMatch((m) => m.held || m.aim !== null || m.over || m.killCam)
  const selected = useMatch((m) => m.selected)
  const following = useMatch((m) => m.following)
  const followSide = useMatch((m) => m.followSide)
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
        const why = manual && c ? c.driver.check(ab.targeting === 'self' || ab.targeting === 'lock' ? { type: 'ability', slot: u.slot } : { type: 'ability', slot: u.slot, point: Math.round(u.x), lane: u.lane }) : null
        const ready = why === null || why === 'point out of range'
        return (
          <Tag key={id} id={id} handle={handle} className={`utag ut-${side}${side === 'A' && selected === u.slot ? ' sel' : ''}${side === followSide && following === u.slot ? ' fol' : ''}`}>
            {manual && (
              <button className={'ut-ab' + (ready ? ' on' : '')} data-testid={`field-ability-${u.slot}`} aria-label={ab.name} onPointerDown={stop} onPointerUp={stop} onClick={(e) => { e.stopPropagation(); c?.ability(u.slot) }}>
                <span>{ab.name}</span>
                <b>{st.abilityCooldownTicks > 0 ? `${Math.ceil(st.abilityCooldownTicks / hz)} s` : <><Drop size={12} />{st.abilityCost}</>}</b>
              </button>
            )}
            <span className="ut-row">
              <span className="ut-hp">{st.hp}</span>
              {manual && <i className={'ut-pip' + (ready ? ' on' : '')} />}
            </span>
          </Tag>
        )
      }))}
    </div>
  )
}
