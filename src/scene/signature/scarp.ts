// SCARP, "Bring It Down" (Dominion raider: rifle in the right hand, blade in the left; the slope comes down on whoever is under it).
// Direction (docs/signatures/scarp.md): a field of loose rock hangs over the lane. Scarp shoots up into it three
// times, each harder (a round, a burst, a charged shot into the keystone) until the whole overhang breaks loose. It
// draws the blade and charges in under the falling rock, weaving between boulders crashing down round it. The last
// and biggest stone and its blade arrive at the target together: the final metres crawl in slow motion with the rock
// right over the target's head, then it lands, more stone piles on, and the target is buried in rock and dust.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win, yawOf } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const NAME = 'Rockfall'

// the beats (seconds)
const SHOT2 = 1.4, CHARGE_UP = 2.3, BREAK = 2.8, BLADE = 3.3, CHARGE = 4.3, SWEEP = 5.3, SLOW = 6.25, SNAP = 6.95, HIT = 7.05
const BURY = 8.2, HOME = 9.0, END = 9.6
const SHOTS = [0.95, 1.85, 1.93, 2.01] as const
/** the stones: 0-7 crash round the charge, 8 the keystone (onto the target), 9-11 pile on after it */
const N = 12, KEY = 8
const CRASH = (i: number): number => 4.45 + 0.24 * i
const PILE = [HIT + 0.1, HIT + 0.2, HIT + 0.33] as const
/** each stone's size (machine units) */
const RAD = [1.6, 2.0, 1.5, 2.2, 1.7, 2.1, 1.6, 2.3, 3.2, 2.3, 2.0, 2.4] as const

const hash = (i: number): number => { const x = Math.sin(i * 91.7 + 47.3) * 43758.5453; return x - Math.floor(x) }

// ---- the stones: meshes this film adds to the scene (pooled; hidden whenever the film is not running) ----
const pool = { fx: null as unknown, list: [] as THREE.Mesh[], at: 0 }
function stones(c: SigCtx): THREE.Mesh[] {
  if (pool.fx !== c.fx) {
    for (const m of pool.list) m.removeFromParent()
    pool.list = []; pool.fx = c.fx
    const mat = new THREE.MeshStandardMaterial({ color: 0x5b5048, roughness: 0.95, metalness: 0.04, flatShading: true })
    const geos = [0, 1, 2].map(v => {
      const g = new THREE.IcosahedronGeometry(1, 1)
      const pos = g.attributes.position!
      // craggy: push each corner in or out (the same corner gets the same push on every face)
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
        const s = 0.78 + 0.4 * hash(Math.round(x * 13) * 7 + Math.round(y * 17) * 3 + Math.round(z * 11) + v * 101)
        pos.setXYZ(i, x * s, y * s * 0.86, z * s)
      }
      g.computeVertexNormals()
      return g
    })
    for (let i = 0; i < N; i++) {
      const m = new THREE.Mesh(geos[i % 3]!, mat); m.visible = false; m.frustumCulled = false
      // a film cut off part way (a reset) must not leave its rocks behind
      m.onBeforeRender = () => { if (performance.now() - pool.at > 400) m.visible = false }
      c.fx.group.add(m); pool.list.push(m)
    }
  }
  pool.at = performance.now()
  return pool.list
}

/** rock chunks thrown up (dark, falling back) */
function grit(c: SigCtx, p: THREE.Vector3, count: number, spread: number, up: number, size = 0.8): void {
  if (!c.fx.q.smoke) return
  const n = c.fx.n(count)
  for (let i = 0; i < n; i++) c.fx.smoke.emit({ x: p.x + R.sym(spread * 0.3), y: p.y + R.next() * 0.5, z: p.z + R.sym(spread * 0.3), vx: R.sym(spread), vy: R.range(up * 0.45, up), vz: R.sym(spread), life: R.range(0.9, 1.6), size0: size * (0.5 + R.next()), size1: size * 0.45, r0: 0.22, g0: 0.19, b0: 0.17, a0: 0.95, gravity: 26, drag: 0.25, spin: R.sym(5) })
}
/** a rock dust cloud rolling out from p */
function cloud(c: SigCtx, p: THREE.Vector3, count: number, speed: number, size: number): void {
  if (!c.fx.q.smoke) return
  const n = c.fx.n(count)
  for (let i = 0; i < n; i++) {
    const th = R.next() * 6.283, sp = speed * R.range(0.4, 1)
    c.fx.smoke.emit({ x: p.x + Math.cos(th) * 1.5, y: p.y + R.next() * 2, z: p.z + Math.sin(th) * 1.5, vx: Math.cos(th) * sp, vy: R.range(1, 5), vz: Math.sin(th) * sp, life: R.range(1.6, 2.6), size0: size, size1: size * 3, r0: 0.46, g0: 0.41, b0: 0.36, r1: 0.34, g1: 0.31, b1: 0.28, a0: 0.55, drag: 1.8, spin: R.sym(1) })
  }
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Buried. Mark it.'
  if (o.braced) return 'Dug in? Fair.'
  if (o.timing === 'perfect') return 'Right on the clock.'
  if (o.timing === 'good') return 'Close to the clock.'
  return 'Early. Reset.'
}

export const scarp: SignatureDef = {
  chassis: 'scarp',
  label: 'Bring It Down',
  duration: END,
  hitAt: HIT,
  duel: { gap: 26 },
  // a fuse-setter's calm: two short lines, the call, the verdict
  lines: o => [
    { at: 0.3, text: "Overhang's loose.", side: 'r', pos: 'bottom' },
    { at: 2.3, text: 'Keystone. Now.', side: 'l', pos: 'top' },
    { at: CHARGE - 0.05, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.55, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, k = c.k
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    const prev = c.v('prev')
    if (t === c.dt || prev.lengthSq() === 0) prev.copy(H)
    else prev.copy(p)
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)
    const M = c.src.muzzleWorld(c.v('M'))

    c.title.text = c.name || NAME; c.title.sub = 'SCARP'; c.title.style = 'siege'; c.title.color = '#f2b81c'
    c.title.k = eOut3(win(t, 0.12, 0.3)); c.title.a = 1 - win(t, 1.5, 1.7)
    comms(c, scarp.lines(c))

    // ---- fixed marks ----
    const topK = Math.max(5, ((T.y - H.y) / k) * 1.35)
    const hang = c.v('hang'); hang.copy(H).lerp(Tg, 0.5); hang.y = H.y + 24 * k
    const end = c.v('end'); end.copy(Tg).addScaledVector(F, -5.2 * k).addScaledVector(S, 1.6 * k); end.y = H.y
    const back = c.v('back'); back.copy(Tg).addScaledVector(F, -15 * k).addScaledVector(S, 3 * k); back.y = H.y
    /** the charge: along the line from home to beside the target, weaving off each stone as it comes down */
    const weave = (u: number): number => 2.6 * k * Math.sin(u * Math.PI * 4.2) * (1 - u * 0.6)
    const runU = (u: number): number => {
      if (u < SLOW) return 0.86 * (0.35 * eIn(win(u, CHARGE, SLOW)) + 0.65 * win(u, CHARGE, SLOW))
      if (u < SNAP) return 0.86 + 0.12 * win(u, SLOW, SNAP)
      return 0.98 + 0.02 * eIn(win(u, SNAP, HIT))
    }
    const runAt = (u: number, out: THREE.Vector3): THREE.Vector3 => { const r = runU(u); out.lerpVectors(H, end, r); return out.addScaledVector(S, weave(r)) }

    // ---- the stones ----
    const st = stones(c)
    const spot = c.v('spot')
    for (let i = 0; i < N; i++) {
      const m = st[i]!, rad = RAD[i]! * k
      // where it hangs: a loose cloud of rock over the middle of the lane, drifting and turning
      const a = hash(i) * 6.283, d = (i === KEY ? 0 : 3 + 6 * hash(i + 20)) * k
      W.copy(hang).addScaledVector(S, Math.cos(a) * d).addScaledVector(F, Math.sin(a) * d * 1.4)
      W.y += (hash(i + 40) - 0.5) * 7 * k + Math.sin(t * 0.8 + i) * 0.4 * k
      // the shots jolt the stones they hit
      const jolt = (i === 2 ? kick(t, SHOTS[0] + 0.06, 0.3) : 0) + ([5, 9, 1].includes(i) ? kick(t, 1.93, 0.3) : 0) + kick(t, BREAK, 0.4) * 0.6
      W.y += jolt * 0.6 * k
      const release = BREAK + 0.03 * (i % 5)
      // where and when it lands
      let land: number, ly: number
      if (i < KEY) {
        land = CRASH(i)
        runAt(land, spot); const side = -Math.sign(weave(runU(land))) || (i % 2 ? 1 : -1)
        spot.addScaledVector(F, (3 + 1.5 * hash(i + 60)) * k).addScaledVector(S, side * (4.5 + 1.5 * hash(i + 80)) * k)
        ly = H.y + rad * 0.65
      } else if (i === KEY) {
        land = HIT; spot.copy(Tg).addScaledVector(F, 0.6 * k); ly = H.y + topK * k * 0.62 + rad * 0.25
      } else {
        land = PILE[i - KEY - 1]!
        const pa = (i - KEY) * 2.1 + 0.4, j = i - KEY - 1
        if (c.kill) {
          // a kill: the last stones come down on top of it, a mound over where it stood
          spot.copy(Tg).addScaledVector(S, Math.cos(pa) * 1.3 * k).addScaledVector(F, Math.sin(pa) * 1.1 * k)
          ly = H.y + rad * (0.75 + 0.55 * j) + (j === 2 ? 1.2 * k : 0)
        } else {
          spot.copy(Tg).addScaledVector(S, Math.cos(pa) * 2.3 * k).addScaledVector(F, Math.sin(pa) * 1.9 * k)
          ly = H.y + rad * (0.7 + 0.3 * j)
        }
      }
      const crumble = win(t, HOME + 0.05 * (i % 4), HOME + 0.45 + 0.05 * (i % 4))
      if (crumble >= 1 || t >= END - 0.02) { m.visible = false; continue }
      m.visible = true
      if (t < release) m.position.copy(W)
      else if (t < land) {
        // the fall: slow off the shelf, faster all the way down (the keystone's last metres crawl)
        let u: number
        if (i === KEY) u = t < SLOW ? 0.82 * eIn(win(t, release, SLOW)) : t < SNAP ? 0.82 + 0.15 * win(t, SLOW, SNAP) : 0.97 + 0.03 * eIn(win(t, SNAP, HIT))
        else u = eIn(win(t, release, land))
        m.position.lerpVectors(W, spot, Math.min(1, u * 1.15)); m.position.y = lerp(W.y, ly, u)
      } else { m.position.copy(spot); m.position.y = ly - rad * 0.4 * eIn(crumble) }
      const spin = t < release ? t * 0.3 : t < land ? release * 0.3 + (t - release) * (i === KEY && t > SLOW && t < SNAP ? 0.15 : 2.2) : land * 0.6
      m.rotation.set(hash(i + 3) * 6 + spin * (hash(i + 5) - 0.5) * 2, hash(i + 4) * 6 + spin, hash(i + 6) * 6)
      const sh = (1 - 0.35 * crumble) * (c.kill && i > KEY ? 1.3 : 1)
      m.scale.set(rad * (0.9 + 0.3 * hash(i + 7)) * sh, rad * (0.75 + 0.3 * hash(i + 8)) * sh, rad * (0.9 + 0.3 * hash(i + 9)) * sh)
      // falling: a trail of dust and grit
      if (t > release && t < land && R.next() < (i === KEY && t > SLOW ? 0.05 : 0.35)) { if (c.fx.q.smoke) c.fx.smoke.emit({ x: m.position.x + R.sym(rad), y: m.position.y + rad * 0.5, z: m.position.z + R.sym(rad), vx: R.sym(0.5), vy: R.range(0.5, 2), vz: R.sym(0.5), life: 1.2, size0: rad * 0.7, size1: rad * 1.8, r0: 0.4, g0: 0.36, b0: 0.32, a0: 0.3, drag: 1.2 }) }
      // the landing
      if (i !== KEY) c.once(`land${i}`, land, () => {
        Q.copy(spot).setY(H.y)
        dust(c, Q, (i > KEY ? 14 : 9) + rad, i > KEY ? 1.3 : 0.9)
        grit(c, Q.clone().setY(H.y + 0.5), i > KEY ? 26 : 16, 6, 12, 0.9)
        cloud(c, Q, i > KEY ? 10 : 5, 9, 3)
        c.fx.sparks(Q.clone().setY(H.y + 0.6), 10, 1.5, 1.2, 0.9, 8, 0.4, 0.16)
        c.fx.scorch(Q, rad * 1.5)
        c.fx.shake = Math.max(c.fx.shake, i > KEY ? 0.9 : 0.45)
        c.sound('launch.land')
      })
      if (i === KEY) c.v('key').copy(m.position)
    }
    const key = c.v('key')

    // ---- the body ----
    p.copy(H)
    if (t < BLADE) {
      // leaning back to fire up into the overhang; each shot a jolt, the charged one a shove
      const lean = eIO(win(t, 0.6, 0.9)) * (1 - eIO(win(t, BREAK + 0.1, BLADE)))
      c.pose.pitch = (0.32 + 0.1 * eIO(win(t, CHARGE_UP, BREAK))) * lean
      for (const s of SHOTS) c.pose.pitch += 0.05 * kick(t, s, 0.15)
      const shove = kick(t, BREAK, 0.4)
      p.addScaledVector(F, -1.2 * k * shove); c.pose.pitch += 0.15 * shove
      p.y -= 0.4 * k * eIO(win(t, CHARGE_UP, BREAK)) * lean
    } else if (t < CHARGE) {
      // blade out, crouched to run
      p.y -= 0.7 * k * eIO(win(t, BLADE, BLADE + 0.4)); c.pose.pitch = -0.12 * eIO(win(t, BLADE, CHARGE))
    } else if (t < HIT) {
      runAt(t, p)
      runAt(Math.min(HIT, t + 0.05), Q); V.copy(Q).sub(p)
      if (V.lengthSq() > 1e-6) c.pose.yaw = yawOf(V.lerp(W.copy(Tg).sub(p).normalize().multiplyScalar(V.length()), 0.4))
      c.pose.pitch = -0.22; c.pose.roll = 0.25 * Math.cos(runU(t) * Math.PI * 4.2) * Math.sign(S.z || 1)
      p.y += Math.abs(Math.sin(t * 15)) * 0.3 * k * (t < SLOW ? 1 : 0)
    } else if (t < BURY) {
      // thrown back out of the dust as the rock comes down
      const kk = win(t, HIT + 0.08, HIT + 0.75)
      p.lerpVectors(end, back, eOut(kk)); p.y += 4 * k * kk * (1 - kk) * 4 * 0.5
      c.pose.pitch = 0.25 * Math.sin(Math.PI * kk)
      if (kk >= 1) { p.y -= 0.8 * k * eOut(win(t, HIT + 0.75, HIT + 0.95)) * (1 - eIO(win(t, BURY - 0.4, BURY))) }
    } else if (t < HOME) {
      p.copy(back)
    } else {
      // a thruster dash home
      const kk = eIO(win(t, HOME + 0.05, END - 0.1))
      p.lerpVectors(back, H, kk); p.y += 2 * k * Math.sin(Math.PI * kk)
      c.pose.pitch = -0.2 * Math.sin(Math.PI * kk)
    }
    c.once('loco-on', CHARGE, () => c.src.model.setLocomotion?.(true))
    c.once('loco-off', HIT + 0.08, () => c.src.model.setLocomotion?.(false))
    c.once('clip-swing', SLOW - 0.13, () => c.play('melee'))
    c.once('clip-land', HIT + 0.7, () => c.play('jump'))

    // ---- shots ----
    if (t < SHOT2) {
      // 1 THE OVERHANG: low behind it, looking up past it at the loose rock over the lane; the first round goes up
      const kk = win(t, 0, SHOT2)
      at(c.cam.pos, c, H, lerp(-10, -9, kk), 6, 1.2); c.cam.target.copy(H).setY(H.y + 6 * k).lerp(hang, lerp(0.45, 0.55, kk))
      c.cam.fov = 54; c.cam.roll = -0.05
    } else if (t < CHARGE_UP) {
      // 2 THE BURST: up among the rocks looking down at it; the rounds come up past the lens
      const kk = win(t, SHOT2, CHARGE_UP)
      c.cam.pos.copy(hang).addScaledVector(F, -7 * k).addScaledVector(S, lerp(9, 8, kk) * k); c.cam.pos.y = hang.y - 3 * k
      c.cam.target.copy(H).setY(H.y + 3 * k).lerp(hang, 0.35)
      c.cam.fov = 50; c.cam.roll = 0.06
      c.look.tint = [1.04, 0.99, 0.94]
    } else if (t < BREAK) {
      // 3 THE CHARGE-UP: tight on the rifle, the round building in the muzzle
      const kk = win(t, CHARGE_UP, BREAK)
      c.cam.pos.copy(M).addScaledVector(S, 7 * k).addScaledVector(F, 2.5 * k); c.cam.pos.y = M.y - 1.2 * k
      c.cam.target.copy(M).addScaledVector(F, -1 * k); c.cam.target.y = M.y + 0.6 * k
      c.cam.fov = lerp(34, 24, eIO(kk)); c.cam.roll = -0.06 + Math.sin(t * 60) * 0.004 * kk
      c.look.tint = [1.08, 0.98, 0.88]; c.look.lines = 0.5 * kk
      if (t > BREAK - 0.25) { c.look.world = 0.4 }
    } else if (t < BLADE) {
      // 4 THE BREAK: wide and low; the keystone bursts and the whole overhang comes loose
      const kk = win(t, BREAK, BLADE)
      at(c.cam.pos, c, H, -6, lerp(20, 22, kk), 2.0); c.cam.target.copy(H).lerp(hang, 0.6).setY(lerp(hang.y - 6 * k, hang.y - 8 * k, kk))
      c.cam.fov = 56; c.cam.roll = 0.04
      c.look.tint = [1.1, 0.97, 0.86]
    } else if (t < CHARGE) {
      // 5 THE BLADE: low in front of it, crouched with the blade waking; the first stones come down behind it
      const kk = win(t, BLADE, CHARGE)
      at(c.cam.pos, c, H, lerp(11, 10, kk), 8, 2.2); at(c.cam.target, c, H, 0.5, 0, lerp(4.6, 4.0, kk))
      c.cam.fov = lerp(42, 36, eIO(kk)); c.cam.roll = -0.05
      c.look.tint = [1.05, 0.98, 0.92]
    } else if (t < SWEEP) {
      // 6 THE CHARGE: low in front of it, falling back as it runs at the lens; stone crashes down on both sides
      const kk = win(t, CHARGE, SWEEP)
      c.cam.pos.copy(p).addScaledVector(F, lerp(12, 13, kk) * k).addScaledVector(S, 9 * k); c.cam.pos.y = H.y + 3.4 * k
      c.cam.target.copy(p).addScaledVector(F, 1.5 * k).setY(H.y + lerp(5, 7, kk) * k)
      c.cam.fov = 46; c.cam.roll = 0.05 * Math.sin(t * 3)
      c.look.lines = 0.55; c.look.tint = [1.06, 0.98, 0.9]
    } else if (t < SLOW) {
      // 7 UNDER THE FALL: tracking on its flank, the target ahead and the last stone coming down over it
      const kk = win(t, SWEEP, SLOW)
      c.cam.pos.copy(p).addScaledVector(S, lerp(17, 19, kk) * k).addScaledVector(F, lerp(1, 4, kk) * k); c.cam.pos.y = H.y + 3 * k
      c.cam.target.copy(p).lerp(Tg, 0.55).setY(H.y + lerp(6, 9, kk) * k)
      c.cam.fov = 50; c.cam.roll = -0.04
      c.look.lines = 0.7; c.look.tint = [1.06, 0.98, 0.9]
    } else if (t < HIT) {
      // 8 THE LAST METRES: low at the target's flank, looking up; the stone over its head, the blade coming in, a crawl
      const kk = win(t, SLOW, SNAP)
      orbit(c.cam.pos, c, Tg, lerp(-0.15, 0.3, eIO(kk)), 21, 1.6); c.cam.target.copy(Tg).lerp(key, 0.42); c.cam.target.addScaledVector(F, -1.5 * k)
      c.cam.fov = t < SNAP ? lerp(48, 42, kk) : lerp(42, 37, win(t, SNAP, HIT)); c.cam.roll = lerp(-0.07, 0.04, kk)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.45; c.look.tint = [1.1, 0.98, 0.86]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.3, 0.2) + 0.9 * kick(t, SLOW + 0.6, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard', SLOW + 0.2, () => c.playTarget('guard'))
      c.node('weapon_L', W); c.fx.glow(W, 3.4, 2.0, 1.5, 0.6, Math.max(0.004, 0.07 * c.look.world), 1)
      for (const a of [SLOW + 0.15, SLOW + 0.45]) c.once(`ripple${a}`, a, () => c.fx.ring(P.copy(key).setY(key.y - RAD[KEY] * k), 0xffe0b0, 1, 9 * k, 0.6, 0.6))
      c.once('last-glint', SNAP - 0.1, () => { c.node('weapon_L', Q); glint(c, Q, 5, 2.0, 1.6, 0.8, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
      if (t >= SNAP) c.look.lines = 1
    } else if (t < BURY) {
      // 9 BURIED: wide and low, pulling back as stone piles on and the dust rolls out
      const kk = win(t, HIT, BURY)
      at(c.cam.pos, c, Tg, lerp(-14, -18, eOut(kk)), lerp(28, 35, eOut(kk)), lerp(4, 6, kk)); c.cam.target.copy(Tg).addScaledVector(F, -4 * k).setY(H.y + 4 * k)
      c.cam.fov = 44; c.cam.roll = 0.03
      c.look.world = t < HIT + 0.07 ? 0.02 : t < HIT + 0.55 ? 0.35 : 1
      c.look.invert = t < HIT + 0.06 ? 1 : 0
      c.look.tint = [1.08, 0.98, 0.88]
    } else if (t < HOME) {
      // 10 THE PILE: low and side-on, well out on the flank: Scarp steadying at one edge of the frame, the rock pile
      // and the settling dust the subject
      const kk = win(t, BURY, HOME)
      const mid = W.copy(back).lerp(Tg, 0.62)
      at(c.cam.pos, c, mid, lerp(-5, -3, eIO(kk)), 30, 3.2); c.cam.target.copy(mid).setY(H.y + 3.4 * k)
      c.cam.fov = lerp(40, 37, eIO(kk)); c.cam.roll = -0.02
      c.look.tint = [1.05, 0.98, 0.92]
    } else {
      // 11 HOME: the stones crumble to dust, it dashes back to its spot
      const kk = win(t, HOME, END)
      at(c.cam.pos, c, H, 3, 24, 5); c.cam.target.lerpVectors(back, H, eIO(kk)); c.cam.target.y = H.y + 4 * k
      c.cam.fov = 44; c.cam.roll = 0
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      for (const n of c.src.model.nozzles) { n.getWorldPosition(W); c.fx.glow(W, 2.6, 1.9, 0.9, 0.3, 0.08, 0.9) }
      if (kk > 0.05 && kk < 0.9) ribbon(c, prev.clone().setY(prev.y + 4 * k), P.copy(p).setY(p.y + 4 * k), 0.9, 1.2, 0.7, 0.3, 0.12, false)
      c.once('crumble', HOME + 0.05, () => { for (let i = 0; i < N; i++) { const m = st[i]!; cloud(c, m.position, 3, 3, 2.5); grit(c, m.position, 6, 3, 5, 0.7) } c.sound('launch.land') })
    }

    // ---- the shots up into the overhang ----
    const targets = [2, 5, 9, 1] as const
    for (const [i, s] of SHOTS.entries()) {
      c.once(`clip-shot${i}`, s - 0.1, () => { if (i < 2) c.play('shoot') })
      c.once(`shot${i}`, s, () => {
        const m = st[targets[i]!]!
        c.fx.tracer(M, m.position, 2.0, 1.6, 0.8, 300, 4, 0.3)
        c.fx.glow(M, 3, 2.0, 1.5, 0.7, 0.12, 1); c.fx.sparks(M, 8, 2.0, 1.4, 0.6, 8, 0.3, 0.16)
        c.fx.shake = Math.max(c.fx.shake, 0.12 + 0.06 * i)
        c.sound('weapon.autocannon')
      })
      c.once(`impact${i}`, s + 0.07, () => {
        const m = st[targets[i]!]!
        c.fx.sparks(m.position, 16 + 6 * i, 2.0, 1.4, 0.6, 10, 0.5, 0.2); c.fx.glow(m.position, 4 + i, 2.0, 1.3, 0.6, 0.2, 1)
        grit(c, m.position, 10, 4, 3, 0.7)
        if (i === 0) c.sound('strike.segment')
        if (i === 3) { glint(c, st[KEY]!.position, 5, 2.0, 1.5, 0.7, 0.4); c.fx.flash = Math.max(c.fx.flash, 0.06); c.fx.shake = Math.max(c.fx.shake, 0.4); c.sound('strike.segment') }
      })
    }
    // the charged round: heat in the muzzle, then one shot into the keystone
    if (t > CHARGE_UP && t < BREAK) {
      const kk = win(t, CHARGE_UP, BREAK)
      c.fx.glow(M, 1.4 + 4 * eIO(kk), 2.0, 1.4 + 0.4 * kk, 0.6 + 0.8 * kk, 0.07, 1)
      converge(c, M, 3, 5 - 2.5 * kk, 2.0, 1.5, 0.8, 0.3, 0.3)
      c.once('charge-a', CHARGE_UP + 0.15, () => { c.fx.glow(M, 6, 2.0, 1.6, 0.9, 0.25, 1); c.fx.shake = Math.max(c.fx.shake, 0.25); c.sound('strike.segment') })
      c.once('charge-b', CHARGE_UP + 0.32, () => { c.fx.glow(M, 8, 2.2, 1.9, 1.3, 0.25, 1); c.fx.shake = Math.max(c.fx.shake, 0.35); c.fx.flash = Math.max(c.fx.flash, 0.05); c.sound('strike.segment') })
    }
    c.once('clip-break', BREAK - 0.1, () => c.play('shoot'))
    c.once('break', BREAK, () => {
      const kp = st[KEY]!.position
      c.fx.beam(M, kp, 2.0, 1.6, 0.9, 2.6, 0.35)
      c.fx.explosion(Q.copy(kp).addScaledVector(F, -1.5 * k), 3.6, 1.1)
      c.fx.ring(kp.clone(), 0xffe0b0, 2, 30 * k, 0.6, 1)
      for (let i = 0; i < N; i++) if (i !== KEY && R.next() < 0.6) c.fx.after(0.03 * i, () => grit(c, st[i]!.position, 8, 5, 4, 0.8))
      c.fx.sparks(kp, 50, 2.0, 1.4, 0.6, 16, 0.8, 0.24)
      c.fx.flash = Math.max(c.fx.flash, 0.28); c.fx.shake = Math.max(c.fx.shake, 1.1); c.fx.chroma = 0.9
      c.fx.explosion(Q.copy(M).addScaledVector(F, 1.2 * k), 1.2)
      c.sound('weapon.beam'); c.sound('weapon.howitzer')
    })
    // the blade wakes: three pulses up the edge
    if (t > BLADE && t < HIT) {
      c.node('weapon_L', W)
      c.fx.glow(W, 1.6 + 1.4 * win(t, BLADE, CHARGE), 2.0, 1.5, 0.6, Math.max(0.004, 0.07 * c.look.world), 0.9)
      for (const [i, a] of [BLADE + 0.15, BLADE + 0.45, BLADE + 0.75].entries()) c.once(`edge${i}`, a, () => {
        c.node('weapon_L', Q)
        c.fx.glow(Q, 4 + 1.5 * i, 2.0, 1.6, 0.8, 0.22, 1); c.fx.sparks(Q, 10 + 6 * i, 2.0, 1.5, 0.7, 8, 0.4, 0.16)
        c.fx.streaks.add({ a0: Q.clone().setY(Q.y - 1.2 * k), b0: Q.clone().setY(Q.y + 1.6 * k), width: 0.45, width1: 0.1, life: 0.3, r: 2.4, g: 2.0, b: 1.2, fadeEnds: true })
        c.fx.shake = Math.max(c.fx.shake, 0.12 + 0.1 * i); c.sound(i === 2 ? 'weapon.blade.swing' : 'strike.segment')
      })
      if (t > CHARGE && t < SLOW) { if (R.next() < 0.7) ribbon(c, Q.copy(prev).setY(W.y), W, 1.2, 1.8, 1.3, 0.5, 0.25, false); if (R.next() < 0.5) dust(c, P.copy(p), 4, 0.3) }
    }
    c.once('go', CHARGE, () => { dust(c, H, 16, 1.0); c.fx.ring(P.set(H.x, H.y + 0.25, H.z), 0xffc070, 2, 14, 0.4, 0.8); c.sound('launch.whoosh'); c.fx.shake = Math.max(c.fx.shake, 0.4) })

    // ---- the hit: the stone and the blade together, then the pile ----
    c.once('hit', HIT, () => {
      c.land(st[KEY]!.position.clone())
      const s = c.power
      c.fx.slash(P.copy(T), F.x, F.z, 9 * s, 2.0, 1.6, 0.7, 0.15, 0.5, 1.0)
      c.fx.ring(P.copy(T), 0xffffff, 1, 22 * s, 0.5, 1)
      c.fx.explosion(P.copy(T).setY(T.y + 2 * k), 2.0 * s)
      dust(c, Tg, 40 * s, 2.0); cloud(c, Tg, 30, 16, 4.5)
      grit(c, P.copy(Tg).setY(H.y + topK * k * 0.7), 60, 14, 18, 1.3)
      c.fx.ring(P.copy(Tg).setY(H.y + 0.3), 0xffe0b0, 2, 40 * s, 0.6, 1)
      c.fx.after(0.12, () => c.fx.ring(P.copy(Tg).setY(H.y + 0.3), 0xd8ccb0, 2, 32 * s, 0.8, 0.9))
      c.fx.scorch(Tg, 12)
      c.fx.flash = Math.max(c.fx.flash, 0.32); c.fx.shake = Math.max(c.fx.shake, 1.5 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('weapon.blade.swing'); c.sound('launch.land')
      if (c.timing === 'perfect' || c.kill) c.fx.after(0.4, () => { cloud(c, Tg, 24, 20, 5); c.fx.shake = Math.max(c.fx.shake, 0.9); c.sound('launch.land') })
    })
    if (t > HIT && t < BURY + 0.4 && c.fx.q.smoke && R.next() < 0.8) {
      // the dust keeps rolling off the pile
      const kk = win(t, HIT, BURY + 0.4), a = R.next() * 6.283
      c.fx.smoke.emit({ x: Tg.x + Math.cos(a) * 3, y: H.y + 1 + R.next() * 4, z: Tg.z + Math.sin(a) * 3, vx: Math.cos(a) * R.range(3, 9), vy: R.range(1, 3), vz: Math.sin(a) * R.range(3, 9), life: 2.4, size0: 4, size1: 11, r0: 0.46, g0: 0.41, b0: 0.36, a0: 0.45 * (1 - kk), drag: 1.4, spin: R.sym(0.8) })
    }
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, BURY - 0.15, BURY))
    // the target is driven down under the stone; on a kill it goes under for good: the last stone lands on it in a
    // burst of dust and it is gone (its wreck stays under the pile; the death plays on out of sight)
    if (t >= HIT && !c.kill) c.push.set(0, -2.4 * k * eOut(win(t, HIT, HIT + 0.25)) * (1 - eIO(win(t, HOME, HOME + 0.45))), 0)
    if (t >= HIT && c.kill) c.push.set(0, -3.2 * k * eOut(win(t, HIT, HIT + 0.3)), 0)
    const GONE = PILE[2] + 0.03
    if (c.kill && c.tgt) {
      c.once('buried', GONE, () => {
        cloud(c, Tg, 26, 12, 5); dust(c, Tg, 30, 1.6); grit(c, P.copy(Tg).setY(H.y + 2 * k), 30, 10, 14, 1.1)
        c.fx.shake = Math.max(c.fx.shake, 1.0); c.sound('launch.land')
      })
      if (t >= GONE) { c.tgt.root.visible = false; c.tgt.blob.visible = false; c.killShown = true }
    }
    if (t > HIT && t < HIT + 0.4) motes(c, P.copy(Tg).setY(H.y + 3), 1, 6, 1.6, 1.3, 0.8, { vy: 6, life: 1.0, size: 0.3, drift: 5, gravity: 8 })
  },
}
