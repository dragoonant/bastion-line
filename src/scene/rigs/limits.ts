// Joint limits for the 24 rigged chassis (all share one bone naming: thigh_L/R, shin_L/R, foot_L/R, upperarm, forearm, chest, head).
// Model frame: +X forward, +Y up, +Z lateral. Everything that poses bones after the mixer (the anime layer, the signature
// films' hand-posed legs) runs BEFORE `enforceLimits`, so no joint can leave a plausible range whatever was layered on it.
import * as THREE from 'three'

const D = Math.PI / 180
/** hinge ranges in radians; the hip and knee are the ones that read as broken when exceeded */
export const LIMITS = {
  /** thigh swing about the lateral axis relative to the pelvis, + forward (the rest pose hangs straight down) */
  hip: [-62 * D, 78 * D] as const,
  /** thigh sideways swing (any direction off the hinge plane) */
  hipSide: 14 * D,
  /** shin against the thigh: knee flexion, + = the shin folds back; one way only */
  knee: [-3 * D, 125 * D] as const,
  kneeSide: 6 * D,
  /** foot against the shin */
  ankle: [-45 * D, 50 * D] as const,
  /** shoulder swing about the lateral axis */
  shoulder: [-100 * D, 150 * D] as const,
  /** elbow flexion, one way */
  elbow: [-3 * D, 150 * D] as const,
}

const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _qd = new THREE.Quaternion()
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3()
const ZAX = new THREE.Vector3(0, 0, 1)

/** orientation of `o` in the model root's frame */
export function rootQ(o: THREE.Object3D, root: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  out.identity()
  for (let n: THREE.Object3D | null = o; n && n !== root; n = n.parent) out.premultiply(n.quaternion)
  return out
}
/** position of `o` in the model root's frame */
export function rootPos(o: THREE.Object3D, root: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0)
  for (let n: THREE.Object3D | null = o; n && n !== root; n = n.parent) out.multiply(n.scale).applyQuaternion(n.quaternion).add(n.position)
  return out
}

export interface LegReading { hip: number; hipSide: number; knee: number; ankle: number }
/** how far one leg is bent, from the bone positions (model frame): + hip = thigh forward, + knee = shin folded back */
export function measureLeg(root: THREE.Object3D, side: 'L' | 'R', out: LegReading = { hip: 0, hipSide: 0, knee: 0, ankle: 0 }): LegReading | null {
  const th = root.getObjectByName(`thigh_${side}`), sh = root.getObjectByName(`shin_${side}`), ft = root.getObjectByName(`foot_${side}`)
  if (!th || !sh || !ft) return null
  const a = rootPos(th, root, _v).clone(), b = rootPos(sh, root, _v2).clone(), c = rootPos(ft, root, _v).clone()
  const d1 = b.sub(a), d2 = c.sub(rootPos(sh, root, _v2))
  const outward = side === 'L' ? 1 : -1 // the left hip sits on +Z in every export
  out.hip = Math.atan2(d1.x, -d1.y)
  out.hipSide = Math.atan2(d1.z * outward, -d1.y)
  out.knee = out.hip - Math.atan2(d2.x, -d2.y)
  out.ankle = 0
  return out
}

/** rest-pose local quaternions, captured once per instance */
export interface RestPose { q: Map<string, THREE.Quaternion> }
const BONES = ['thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R', 'upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R']
export function captureRest(root: THREE.Object3D): RestPose {
  const q = new Map<string, THREE.Quaternion>()
  // the mixer has not run yet: the bind pose is the node rotations as loaded
  for (const n of BONES) { const b = root.getObjectByName(n); if (b) q.set(n, b.quaternion.clone()) }
  return { q }
}

/** bone's deviation from its rest orientation, in the model frame: dq = Q_cur * Q_rest^-1 with the parent's current orientation */
function delta(root: THREE.Object3D, bone: THREE.Object3D, rest: THREE.Quaternion, out: THREE.Quaternion): THREE.Quaternion {
  rootQ(bone.parent!, root, _qa)
  _qb.copy(_qa).multiply(bone.quaternion).multiply(_qc.copy(rest).invert()).multiply(_qd.copy(_qa).invert())
  return out.copy(_qb)
}
/** split a model-frame rotation into a twist about +Z (the hinge) and a swing off it; clamp both; return the new rotation */
function clampHinge(dq: THREE.Quaternion, lo: number, hi: number, maxSwing: number, out: THREE.Quaternion): boolean {
  // twist about Z: project the quaternion's vector part on Z
  const tw = Math.atan2(dq.z, dq.w) * 2
  const t = Math.atan2(Math.sin(tw), Math.cos(tw))
  // swing = dq * twist^-1
  const qt = new THREE.Quaternion().setFromAxisAngle(ZAX, t)
  const sw = dq.clone().multiply(qt.clone().invert())
  const sa = 2 * Math.acos(Math.min(1, Math.abs(sw.w)))
  const t2 = Math.min(hi, Math.max(lo, t)), sa2 = Math.min(sa, maxSwing)
  if (t2 === t && sa2 >= sa - 1e-6) return false
  if (sa > 1e-6 && sa2 < sa) { const k = sa2 / sa, sgn = sw.w < 0 ? -1 : 1; sw.set(sw.x * sgn, sw.y * sgn, sw.z * sgn, Math.abs(sw.w)); const ax = new THREE.Vector3(sw.x, sw.y, sw.z).normalize(); sw.setFromAxisAngle(ax, sa * k) }
  out.copy(sw).multiply(_qd.setFromAxisAngle(ZAX, t2))
  return true
}

/** apply the joint limits to the current pose (call after the mixer and every layer that poses bones) */
export function enforceLimits(root: THREE.Object3D, rest: RestPose): void {
  const dq = new THREE.Quaternion(), nq = new THREE.Quaternion()
  const one = (name: string, lo: number, hi: number, swing: number): void => {
    const b = root.getObjectByName(name), r = rest.q.get(name)
    if (!b || !b.parent || !r) return
    delta(root, b, r, dq)
    if (!clampHinge(dq, lo, hi, swing, nq)) return
    // back to a local quaternion: local = parent^-1 * nq * parent * rest
    rootQ(b.parent, root, _qa)
    b.quaternion.copy(_qb.copy(_qa).invert().multiply(nq).multiply(_qa).multiply(r))
  }
  for (const s of ['L', 'R'] as const) {
    // the hinge sign: with the hip at rest hanging down, a positive turn about +Z swings the foot forward
    one(`thigh_${s}`, LIMITS.hip[0], LIMITS.hip[1], LIMITS.hipSide)
    // a knee folds the shin back: a negative turn about +Z (the thigh's own hinge sign flipped)
    one(`shin_${s}`, -LIMITS.knee[1], -LIMITS.knee[0], LIMITS.kneeSide)
    one(`foot_${s}`, LIMITS.ankle[0], LIMITS.ankle[1], 12 * D)
    one(`upperarm_${s}`, LIMITS.shoulder[0], LIMITS.shoulder[1], 90 * D)
    one(`forearm_${s}`, -LIMITS.elbow[1], -LIMITS.elbow[0], 20 * D)
  }
}
