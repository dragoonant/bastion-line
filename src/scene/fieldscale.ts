// The scene draws a field of 100 field units whatever length the rules use: frames and events that come from a longer
// (or shorter) field are scaled to 0..100 on the way in, so changing the rules' field length needs no scene edit.
import type { SceneEvent, SceneFrame } from './types'

export function scaleFrame(f: SceneFrame, k: number): SceneFrame {
  if (k === 1) return f
  return {
    ...f,
    sorties: f.sorties.map((s) => ({ ...s, x: s.x * k })),
    structures: f.structures.map((s) => ({ ...s, ...(s.x !== undefined ? { x: s.x * k } : {}), ...(s.range !== undefined ? { range: s.range * k } : {}) })),
    ...(f.deployables ? { deployables: f.deployables.map((d) => ({ ...d, x: d.x * k })) } : {}),
  }
}
export function scaleEvent(e: SceneEvent, k: number): SceneEvent {
  if (k === 1) return e
  switch (e.type) {
    case 'ability': return { ...e, ...(e.point !== undefined ? { point: e.point * k } : {}), ...(e.to !== undefined ? { to: e.to * k } : {}) }
    case 'tactic': return e.point !== undefined ? { ...e, point: e.point * k } : e
    default: return e
  }
}
