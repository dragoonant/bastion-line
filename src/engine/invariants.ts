// INV-1..4 and INV-7..9, checked by sim and fuzz after every tick (INV-5 and INV-6 are checked per match by the tools).
import { launchRange } from './core'
import { tn } from './tuning'
import type { GameEvent, Side, State } from './types'

/** Everything INV-8 says must not change during a Strike hold. */
function frozen(s: State): string {
  const sides = JSON.stringify(s.sides, (k, v) => (k === 'strike' ? 0 : v))
  return sides + '|' + s.clock + '|' + JSON.stringify(s.shells) + '|' + s.surge
}

export function checkInvariants(prev: State | null, s: State, events: GameEvent[] = []): string[] {
  const e: string[] = []
  const len = tn(s, 'field.length')
  const over = tn(s, 'overheal.max')
  for (const side of ['A', 'B'] as Side[]) {
    const sd = s.sides[side]
    if (sd.supply < 0 || sd.supply > tn(s, 'supply.max')) e.push(`INV-9 ${side} supply ${sd.supply}`)
    if (sd.strike < 0 || sd.strike > Math.round(tn(s, 'strike.maxSegments') * 1000)) e.push(`INV-9 ${side} strike gauge ${sd.strike}`)
    for (const u of sd.sorties) {
      const tag = `${side}${u.slot}`
      if (!(u.hp >= 0 && u.hp <= u.def.maxHp * over + 1)) e.push(`INV-1 ${tag} hp ${u.hp}`)
      if (!(u.barrier >= 0)) e.push(`INV-1 ${tag} barrier ${u.barrier}`)
      if (!(u.x >= 0 && u.x <= len) || Number.isNaN(u.x)) e.push(`INV-1 ${tag} x ${u.x}`)
      if (u.status !== 'ready' && u.status !== 'field' && u.status !== 'repair') e.push(`INV-4 ${tag} status ${u.status}`)
      if (u.status === 'field' && u.hp <= 0 && !s.ended) e.push(`INV-4 ${tag} field with 0 hull`)
      if (u.status === 'repair' && u.repairLeft <= 0) e.push(`INV-4 ${tag} repair with no time left`)
    }
    for (const b of sd.bastions) if (!(b.hp >= 0 && b.hp <= b.max)) e.push(`INV-1 ${side} bastion hp ${b.hp}`)
    if (!(sd.carrier.hp >= 0 && sd.carrier.hp <= sd.carrier.max)) e.push(`INV-1 ${side} carrier hp ${sd.carrier.hp}`)
    if (!sd.bastions[0].fallen && !sd.bastions[1].fallen && prev && sd.carrier.hp !== prev.sides[side].carrier.hp) e.push(`INV-2 ${side} carrier changed under cover`)
    if (prev) {
      const p = prev.sides[side]
      for (const i of [0, 1] as const) {
        if (sd.bastions[i].taken < p.bastions[i].taken) e.push(`INV-3 ${side} bastion ${i} damage decreased`)
        if (p.bastions[i].fallen && !sd.bastions[i].fallen) e.push(`INV-3 ${side} bastion ${i} came back`)
      }
      if (sd.carrier.taken < p.carrier.taken) e.push(`INV-3 ${side} carrier damage decreased`)
    }
  }
  if (prev && !(s.tick === prev.tick + 1 || (prev.ended && s.tick === prev.tick))) e.push(`INV-3 tick ${prev.tick} -> ${s.tick}`)
  if (prev && prev.hold && s.hold && prev.hold.id === s.hold.id && frozen(prev) !== frozen(s)) e.push('INV-8 state changed during a Strike hold')
  for (const ev of events) {
    if (ev.type === 'launchInbound' && prev) {
      // INV-1 (LAUNCH-7): a landing is on the grid, inside the lane and the legal range, so never inside or behind an enemy structure
      const side = ev['side'] as Side, lane = ev['lane'] as 0 | 1, pos = ev['pos'] as number
      const r = launchRange(prev, side, lane), g = tn(s, 'launch.grid')
      if (!(pos >= r.min - 1e-9 && pos <= r.max + 1e-9) || Math.abs(pos / g - Math.round(pos / g)) > 1e-6 || !(Math.abs(ev['lat'] as number) <= 1)) e.push(`INV-1 launch landing pos ${pos} outside ${r.min}..${r.max}`)
    }
    if (ev.type === 'structureHit' && ev['guarded'] === true && (ev['amount'] as number) > Math.round((ev['raw'] as number) * tn(s, 'warden.guard'))) e.push(`INV-7 guarded structure took ${ev['amount']} of ${ev['raw']}`)
  }
  return e
}
