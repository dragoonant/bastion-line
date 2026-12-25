// What each Strike looks like in the body: one shape per chassis (see AnimeLayer's heroPose). The wind-up is a held coil that
// builds towards the hit; the hero pose is the held frame as the Strike lands, kept through the hit-stop.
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
}
