// The scene always draws a field 100 units long: frames and events from a longer field are scaled on the way in.
import { describe, expect, it } from 'vitest'
import { scaleEvent, scaleFrame } from '../../src/scene/fieldscale'
import type { SceneFrame } from '../../src/scene/types'

const frame = (): SceneFrame => ({
  time: 0, env: 'orbit', surge: false, fieldLength: 130,
  sorties: [{ id: 'A-0', side: 'A', lane: 0, x: 65, hullPct: 100, shieldPct: 0, gaugePct: 0, class: 'brawler', doctrine: 'hunter', faction: 'concord', chassis: 'kestrel', state: 'moving' }],
  structures: [{ id: 'A-bastion-0', side: 'A', kind: 'bastion', lane: 0, x: 28.6, range: 13, hullPct: 100, fallen: false }],
  deployables: [{ id: 'd', owner: 'A-0', side: 'A', lane: 0, x: 26, kind: 'drone', hullPct: 100 }],
})

describe('scene field scale', () => {
  it('130-unit field: x values land on the scene\'s 0..100', () => {
    const f = scaleFrame(frame(), 100 / 130)
    expect(f.sorties[0]!.x).toBeCloseTo(50)
    expect(f.structures[0]!.x).toBeCloseTo(22)
    expect(f.structures[0]!.range).toBeCloseTo(10)
    expect(f.deployables![0]!.x).toBeCloseTo(20)
  })
  it('a 100-unit field is untouched', () => { const f = frame(); expect(scaleFrame(f, 1)).toBe(f) })
  it('event points and leap targets are scaled, other events pass through', () => {
    const e = scaleEvent({ t: 0, type: 'ability', source: 'A-0', name: 'x', kind: 'leap', point: 65, to: 91, toLane: 0 }, 100 / 130)
    expect(e.type === 'ability' && e.point).toBeCloseTo(50); expect(e.type === 'ability' && e.to).toBeCloseTo(70)
    const h = { t: 0, type: 'bastionFallen', id: 'A-bastion-0' } as const
    expect(scaleEvent(h, 0.5)).toBe(h)
  })
})
