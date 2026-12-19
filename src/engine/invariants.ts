// INV-1..4, checked by sim and fuzz after every tick (INV-5 and INV-6 are checked per match by the tools).
import { tn } from './tuning'
import type { Side, State } from './types'

export function checkInvariants(prev: State | null, s: State): string[] {
  const e: string[] = []
  const len = tn(s, 'field.length')
  for (const side of ['A', 'B'] as Side[]) {
    const sd = s.sides[side]
    if (sd.supply < 0 || sd.supply > tn(s, 'supply.max')) e.push(`INV-1 ${side} supply ${sd.supply}`)
    for (const u of sd.sorties) {
      const tag = `${side}${u.slot}`
      if (!(u.hp >= 0 && u.hp <= u.def.maxHp)) e.push(`INV-1 ${tag} hp ${u.hp}`)
      if (!(u.shield >= 0)) e.push(`INV-1 ${tag} shield ${u.shield}`)
      if (!(u.gauge >= 0 && u.gauge <= 100)) e.push(`INV-1 ${tag} gauge ${u.gauge}`)
      if (!(u.x >= 0 && u.x <= len) || Number.isNaN(u.x)) e.push(`INV-1 ${tag} x ${u.x}`)
      if (u.status !== 'ready' && u.status !== 'field' && u.status !== 'repair') e.push(`INV-4 ${tag} status ${u.status}`)
      if (u.status === 'field' && u.hp <= 0 && !s.ended) { /* downed at step 7 of the same tick; must not persist */ e.push(`INV-4 ${tag} field with 0 hull`) }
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
  return e
}
