// What each Strike looks like in the body: one shape per chassis (see AnimeLayer's heroPose). The wind-up is a held coil that
// builds towards the hit; the hero pose is the held frame as the Strike lands, kept through the hit-stop.
import * as THREE from 'three'
import type { SigCtx, SignatureDef } from './types'
import type { HeroShape } from '../rigs/anime'

export const HERO_SHAPE: Record<string, HeroShape> = {
  // lances, drills, claws: the whole body thrusts through one arm
  gimlet: 'thrust', auger: 'thrust', deepbore: 'thrust', rivet: 'thrust', rampart: 'thrust', redoubt: 'thrust', 'tarn-wall': 'thrust', flint: 'thrust',
  // beams and aimed shots: planted, both arms levelled
  mistral: 'beam', tern: 'beam', 'kestrel-zero': 'beam', zephyr: 'beam', weasel: 'beam',
  // volleys and barrages: arched back, arms thrown up
  cutworm: 'volley', barbican: 'volley', jackal: 'volley', scarp: 'volley',
  // blades and wings: crossed in, then flung wide
  gannet: 'blades', harrier: 'blades', kestrel: 'blades', albatross: 'blades',
  // fists and hammers: raised overhead, dropped
  basalt: 'smash', granite: 'smash', mattock: 'smash',
}
const sm = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))
const win = (t: number, a: number, b: number): number => sm((t - a) / (b - a))

/** call every frame of a film: sets the attacker's wind-up and hero pose from the time to the hit */
export function heroFrame(c: SigCtx, def: SignatureDef): void {
  const shape = HERO_SHAPE[def.chassis]; if (!shape) return
  const hit = def.hitAt, t = c.t
  const fade = 1 - win(t, hit + 0.5, hit + 1.2)
  const w = win(t, hit - 1.9, hit - 0.3) * fade
  const h = win(t, hit - 0.14, hit - 0.02) * fade
  c.src.model.setHero?.(shape, w, h)
  // the impact frames are a photographic negative: keep them readable through the hit-stop
  c.look.invert = Math.min(c.look.invert, 0.4)
  if (HERO_CAM_EXEMPT.has(def.chassis)) return
  // push in on the machine for the wind-up and the held hero pose (about half the frame), low and heroic, then let the film's own
  // camera have the impact
  const cw = win(t, hit - 1.9, hit - 1.35) * (1 - win(t, hit - 0.02, hit + 0.2)) * (c.k > 0 ? 1 : 0)
  if (cw <= 0.001) return
  c.node('chest', HC)
  const dist = (8 * c.k * 0.62) / Math.tan((c.cam.fov * Math.PI) / 360)
  HP.copy(HC).addScaledVector(c.dir, dist * 0.5).addScaledVector(c.side, dist * 0.8); HP.y = Math.max(0.6, HC.y - 2.6 * c.k)
  HT.copy(HC); HT.y += 0.4 * c.k
  c.cam.pos.lerp(HP, cw); c.cam.target.lerp(HT, cw)
  c.cam.roll *= 1 - cw
}
const HC = new THREE.Vector3(), HP = new THREE.Vector3(), HT = new THREE.Vector3()
/** films where the attacker leaves the frame (dives, boosts away, cloaks, splits into decoys): no hero push-in */
const HERO_CAM_EXEMPT = new Set(['auger', 'deepbore', 'gannet', 'kestrel', 'kestrel-zero', 'weasel', 'harrier', 'jackal'])
