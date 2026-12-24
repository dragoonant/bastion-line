// Signature attacks: a directed sequence per chassis that plays after the Strike's timing window closes.
// A signature is presentation only. The engine has already resolved the Strike; the sequence decides when the
// hit is seen (`hitAt`), and the scene holds the target's death and any queued Strike until then.
import type * as THREE from 'three'
import type { Fx } from '../fx'
import type { UnitView } from '../units'
import type { CommCue } from './comms'

/** title card styles: sky (Concord: slides in, letters close up), siege (Dominion: stamps down on a hazard band),
 * forge (League: a riveted plate slams in from the side and glitches) */
export type TitleStyle = 'sky' | 'siege' | 'forge'

export type SigClip = 'shoot' | 'melee' | 'hit' | 'jump' | 'guard'

export interface SigCtx {
  /** seconds since the sequence began, and this frame's step (real time, not world time) */
  t: number; dt: number
  src: UnitView
  /** the defending machine, or null when the Strike hit a structure */
  tgt: UnitView | null
  /** world point the hit lands on (the target's chest, or the structure's aim point) */
  hit: THREE.Vector3
  /** the attacker's own ground point when the sequence began: it must be back there by the end */
  home: THREE.Vector3
  /** unit vector along the ground from the attacker to the target */
  dir: THREE.Vector3
  /** unit vector along the ground towards the camera's flank (the side the wind-up close-up was shot from) */
  side: THREE.Vector3
  /** the attacker's facing (rotation about Y) towards the target */
  yaw: number
  /** shot scale: the attacker's measured height over 8 world units (shot offsets in `at` are multiplied by it) */
  k: number
  /** the attacker's distinct glow colour (faction) */
  col: THREE.Color
  fx: Fx
  name: string
  timing: 'perfect' | 'good' | 'miss'
  /** the defender braced (good or perfect); `perfectBrace` for a perfect one */
  braced: boolean; perfectBrace: boolean
  amount: number; kill: boolean
  /** set by a film that shows the target's end itself (buried, vaporised): the target is removed when the film ends,
   *  and no kill-cam picks it up afterwards */
  killShown: boolean
  /** 0 small, 1 medium, 2 large, from the damage */
  size: 0 | 1 | 2
  /** how hard the hit should read, from timing, brace and size (about 0.5 to 1.9) */
  power: number

  // ---- written by the sequence every frame ----
  cam: { pos: THREE.Vector3; target: THREE.Vector3; fov: number; roll: number }
  look: {
    /** world time scale: 1 real time, near 0 frozen (particles, clips and the background) */
    world: number
    dim: number; desat: number
    tint: [number, number, number] | null
    letterbox: number; lines: number
    /** 0..1 photographic negative (impact frames) */
    invert: number
  }
  /** the attacker's pose this frame; `on` false leaves it where the field puts it */
  pose: { on: boolean; pos: THREE.Vector3; yaw: number; pitch: number; roll: number }
  /** a push on the target (knockback), added to where the field puts it */
  push: THREE.Vector3
  /** `k` drives the entrance (0..1), `a` the fade-out (1 shown, 0 gone) */
  title: { text: string; sub: string; k: number; a: number; style: TitleStyle; color: string }
  badge: { k: number }
  /** the pilot's comms box: a line the Operator calls out (empty text: none). `k` entrance, `a` fade, `reveal` 0..1 of the
   * letters typed, `shout` 0..1 (a shouted line: bigger type, a burst edge, a shake) */
  call: { text: string; k: number; a: number; reveal: number; shout: number; side: 'l' | 'r'; pos: 'top' | 'bottom' }

  // ---- helpers ----
  /** run `fn` once, on the first frame at or after `at` seconds */
  once(key: string, at: number, fn: () => void): void
  /** a vector kept for the length of this run */
  v(key: string): THREE.Vector3
  /** the Strike lands: damage number, target reaction, structure damage, other targets, verdict badge text */
  land(from: THREE.Vector3): void
  /** start a one-shot clip on the attacker / the target */
  play(clip: SigClip): void
  playTarget(clip: SigClip): void
  /** world position of a named node on the attacker (falls back to its chest) */
  node(name: string, out: THREE.Vector3): THREE.Vector3
  /** a sound cue on this beat (a client cue name; the host decides whether it plays) */
  sound(cue: string): void
}

/** what a signature's pilot lines depend on */
export interface CommContext { name: string; timing: 'perfect' | 'good' | 'miss'; braced: boolean; kill: boolean }

export interface SignatureDef {
  chassis: string
  /** what the sequence is called in the direction notes */
  label: string
  duration: number
  /** when the hit is seen */
  hitAt: number
  /** the pilot's lines for this run, in order (played as a queue: ./comms) */
  lines(o: CommContext): CommCue[]
  /** the showcase duel (battlefield.html?sig=<chassis>): the target chassis and the gap between them, if not the default */
  duel?: { target?: string; gap?: number }
  update(c: SigCtx): void
  /** called once when the film ends or is cut off (a reset or a resumed snapshot): drop anything the film made */
  end?(c: SigCtx): void
}
