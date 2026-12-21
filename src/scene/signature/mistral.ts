// MISTRAL, "Wind Read" (Concord marksman: rifle in the right hand, a sniper who reads the wind before the target).
// Direction (docs/signatures/mistral.md): it kneels, and frost creeps up the rifle in three stages until the muzzle
// wears a crown of ice. The air currents show themselves as streamers curling across the field to the target; the
// scope settles on the wind. The shot is an ice-blue bolt that rides the wind in a long corkscrew bend; slow motion
// follows it round the last curve into the target, which blooms into frost, freezes and shatters into glitter.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, eIn, eIO, eOut, eOut3, kick, lerp, motes, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const hA = new THREE.Vector3(), hB = new THREE.Vector3(), hU = new THREE.Vector3(), hV = new THREE.Vector3(), hW = new THREE.Vector3(), hC = new THREE.Vector3()
const cA = new THREE.Vector3(), cB = new THREE.Vector3(), cC = new THREE.Vector3(), cE = new THREE.Vector3(), cF = new THREE.Vector3()
const pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3()
const NAME = 'Cold Front'

// the beats (seconds)
const FROST = [0.85, 1.65, 2.45] as const, WIND = 3.3, SCOPE = 4.5, FIRE = 5.25, SLOW = 6.15, SNAP = 7.0, HIT = 7.1
const SHATTER = 7.75, AFTER = 8.45, END = 9.7

function verdict(o: CommContext): string {
  if (o.kill) return 'Count them after.'
  if (o.braced) return 'Braced. Noted.'
  if (o.timing === 'perfect') return 'Right on the wind.'
  if (o.timing === 'good') return 'Good enough. Hold.'
  return 'Wind lied to me.'
}

// ---- drawing helpers (drawn fresh every frame) ----
function seg(c: SigCtx, a: THREE.Vector3, b: THREE.Vector3, w: number, r: number, g: number, bl: number, alpha = 1, wb?: number): void {
  if (alpha <= 0.01 || a.distanceToSquared(b) < 1e-6) return
  c.fx.streaks.add({ a0: a, b0: b, width: w, widthB: wb ?? w, life: 1.5 * c.dt * Math.max(0.02, c.look.world), r, g, b: bl, alpha, hold: 1 })
}
function dot(c: SigCtx, p: THREE.Vector3, size: number, r: number, g: number, b: number, a = 1): void {
  if (a <= 0.01) return
  c.fx.add.emit({ x: p.x, y: p.y, z: p.z, life: 3 * c.dt * Math.max(0.02, c.look.world), size0: size, r0: r, g0: g, b0: b, a0: a })
}
// ---- the scope's glass: one clean circle drawn in screen space (a full-screen quad, so it never tears or patches) ----
// Black outside the glass with a soft edge, the glass darkening a little towards its rim, and a thin cold rim line.
// Radius in units of the screen's half-height, sized to sit whole inside the letterbox.
const SCOPE_R = 0.78
const scopeMat = new THREE.ShaderMaterial({
  uniforms: { uA: { value: 0 }, uAspect: { value: 16 / 9 }, uR: { value: SCOPE_R } },
  vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform float uA; uniform float uAspect; uniform float uR; varying vec2 vP;
void main(){
  float r = length(vec2(vP.x * uAspect, vP.y));
  float outside = smoothstep(uR - 0.004, uR + 0.022, r);
  float falloff = smoothstep(uR * 0.62, uR, r) * 0.42;
  float a = max(outside, falloff) * uA;
  float rim = exp(-pow((r - uR + 0.006) / 0.0055, 2.0)) * uA;
  gl_FragColor = vec4(vec3(0.42, 0.72, 1.05) * rim, a);
}`,
  transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, fog: false,
})
const scopeMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), scopeMat)
scopeMesh.frustumCulled = false; scopeMesh.renderOrder = 1000; scopeMesh.visible = false
scopeMesh.onBeforeRender = (_r, _s, cam) => { const pc = cam as THREE.PerspectiveCamera; if (pc.isPerspectiveCamera) scopeMat.uniforms.uAspect!.value = pc.aspect }
/** show the glass this frame at opacity `a` (0 hides it) */
function scope(c: SigCtx, a: number): void {
  if (scopeMesh.parent !== c.fx.group) c.fx.group.add(scopeMesh)
  scopeMesh.visible = a > 0.01; scopeMat.uniforms.uA!.value = a
}
/** the fx clock runs at world speed, so a flash fired into a hit-stop would hang for a third of a second: let it die
 * in real time instead, so the picture is back within about 0.15 s */
function settle(c: SigCtx): void { c.fx.flash *= Math.exp(-c.dt * 14); c.fx.chroma *= Math.exp(-c.dt * 6); unflash(c) }
/** the target's own hit flash (its white-out) also counts down on world time and would hang milky through the
 * hit-stop: take it down in real time as well, so the machine is back within about 0.15 s */
function unflash(c: SigCtx): void { if (c.tgt) c.tgt.flashV = Math.max(0, c.tgt.flashV - c.dt * 7) }
/** the field keeps the target moving through the film (strafing, on world time), which walks it off the hit point
 * the film aims at: hold it where the film began, by taking its drift on the ground back out through the push */
function pin(c: SigCtx): void {
  const tu = c.tgt; if (!tu) return
  const p0 = c.v('pin0'), on = c.v('pinOn')
  if (on.x === 0) { p0.copy(tu.pos); on.x = 1 }
  c.push.x += p0.x - tu.pos.x; c.push.z += p0.z - tu.pos.z
}
/** the camera's own frame this frame: right, up, forward */
function camFrame(c: SigCtx): void {
  hW.copy(c.cam.target).sub(c.cam.pos).normalize()
  hU.crossVectors(hW, UP).normalize(); hV.crossVectors(hU, hW).normalize()
}
/** a point on the screen plane `d` in front of the camera; x, y in units of the half-height there */
function scr(c: SigCtx, out: THREE.Vector3, x: number, y: number, d: number): THREE.Vector3 {
  const h = d * Math.tan((c.cam.fov * Math.PI) / 360)
  return out.copy(c.cam.pos).addScaledVector(hW, d).addScaledVector(hU, x * h).addScaledVector(hV, y * h)
}
/** a circle of streaks round p across n */
function circle(c: SigCtx, p: THREE.Vector3, n: THREE.Vector3, rad: number, w: number, r: number, g: number, b: number, a: number, segs = 20): void {
  if (a <= 0.01) return
  cC.copy(p)
  const e1 = cE.crossVectors(n, Math.abs(n.y) > 0.9 ? c.dir : UP).normalize(), e2 = cF.crossVectors(n, e1).normalize()
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * 6.2832, a1 = ((i + 1) / segs) * 6.2832
    cA.copy(cC).addScaledVector(e1, Math.cos(a0) * rad).addScaledVector(e2, Math.sin(a0) * rad)
    cB.copy(cC).addScaledVector(e1, Math.cos(a1) * rad).addScaledVector(e2, Math.sin(a1) * rad)
    seg(c, cA, cB, w, r, g, b, a)
  }
}
/** a lens star drawn this frame */
function star(c: SigCtx, p: THREE.Vector3, size: number, r: number, g: number, b: number, a: number): void {
  if (a <= 0.01) return
  camFrame(c); cC.copy(p)
  for (const [x, y, s] of [[1, 0, 1], [0, 1, 1], [0.7, 0.7, 0.4], [0.7, -0.7, 0.4]] as const) {
    cA.copy(hU).multiplyScalar(x * size * s).addScaledVector(hV, y * size * s)
    cB.copy(cC).add(cA); cA.negate().add(cC)
    seg(c, cA, cB, size * 0.05, r * 2, g * 2, b * 2, a, size * 0.05)
  }
  dot(c, cC, size * 0.6, r * 1.3, g * 1.3, b * 1.3, a)
}
/** hold the rifle levelled: the shoot clip is run to its aim (half way, as the wind-up does) and kept there, whatever
 * the world speed (the field steps the clip by world time after this; the difference is made up here) */
const AIM = 0.35
function aim(c: SigCtx, hold: boolean): void {
  const s = c.v('aimT')
  if (!hold) { s.y = 0; return }
  if (s.y === 0) { c.play('shoot'); s.set(0, 1, 0) }
  const want = Math.min(AIM - s.x, c.dt)
  s.x += want
  c.src.model.update?.(want - c.dt * c.look.world)
}
/** a small stable random table (crystals, spikes, streamers): the same every frame of a run */
const TAB = Array.from({ length: 64 }, (_, i) => {
  const h = (n: number): number => { const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return x - Math.floor(x) }
  return [h(1), h(2), h(3), h(4), h(5)] as const
})

/** the bolt's path, u 0..1: a long bend out over the flank and in to the target, with a corkscrew round it */
function path(c: SigCtx, u: number, out: THREE.Vector3, helix = 1): THREE.Vector3 {
  const M0 = c.v('M0'), T = c.hit, C = c.v('C')
  const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), d = u * u
  out.set(M0.x * a + C.x * b + T.x * d, M0.y * a + C.y * b + T.y * d, M0.z * a + C.z * b + T.z * d)
  if (helix > 0) {
    // tangent and a frame round it
    pA.set(2 * (1 - u) * (C.x - M0.x) + 2 * u * (T.x - C.x), 2 * (1 - u) * (C.y - M0.y) + 2 * u * (T.y - C.y), 2 * (1 - u) * (C.z - M0.z) + 2 * u * (T.z - C.z)).normalize()
    pB.crossVectors(pA, UP).normalize(); pC.crossVectors(pB, pA).normalize()
    const r = 1.7 * c.k * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.08)), 0.7) * helix, th = u * 6.2832 * 6.5
    out.addScaledVector(pB, Math.cos(th) * r).addScaledVector(pC, Math.sin(th) * r)
  }
  return out
}
/** the bolt's progress: most of the bend at speed, the last curve in slow motion, then the snap */
function boltK(t: number): number {
  if (t < SLOW) { const k = win(t, FIRE + 0.04, SLOW); return 0.84 * (0.3 * eIn(k) + 0.7 * k) }
  if (t < SNAP) return 0.84 + 0.14 * win(t, SLOW, SNAP)
  return 0.98 + 0.02 * eIn(win(t, SNAP, HIT))
}

export const mistral: SignatureDef = {
  chassis: 'mistral',
  label: 'Wind Read',
  duration: END,
  hitAt: HIT,
  duel: { gap: 26 },
  lines: o => [
    { at: 0.3, text: 'Let the air settle.', side: 'l', pos: 'bottom' },
    { at: 2.4, text: "Wind's turning. Hold.", side: 'r', pos: 'top' },
    { at: 4.95, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: HIT + 0.5, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  end() { scopeMesh.visible = false; scopeMesh.removeFromParent() },
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, k = c.k
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.22; c.look.desat = 0; c.look.tint = [0.95, 1.0, 1.08]; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0
    // the world speed is set first: everything drawn this frame takes its life from it
    c.look.world = t >= SCOPE && t < FIRE ? 0.3 : t >= SLOW && t < SNAP ? 0.05 : t >= HIT && t < AFTER ? (t < HIT + 0.07 ? 0.02 : t < HIT + 0.6 ? 0.3 : 1) : 1
    c.push.set(0, 0, 0)
    // the glass is shown only by the scope shot below
    scope(c, 0)
    const M = c.src.muzzleWorld(c.v('M'))
    c.node('weapon_R', W)
    // the rifle as a line: from behind the grip to the muzzle
    const ax = c.v('ax').copy(M).sub(W)
    const rifleLen = ax.length(); ax.normalize()
    const R0 = c.v('R0').copy(W).addScaledVector(ax, -0.25 * rifleLen)

    c.title.text = c.name || NAME; c.title.sub = 'MISTRAL'; c.title.style = 'sky'; c.title.color = '#8fe6ff'
    c.title.k = eOut3(win(t, 0.12, 0.34)); c.title.a = 1 - win(t, 1.4, 1.6)
    comms(c, mistral.lines(c))

    // it kneels for the shot and rises at the end
    const kneel = eIO(win(t, 0.1, 0.6)) * (1 - eIO(win(t, END - 1.1, END - 0.35)))
    p.copy(H); p.y -= 0.85 * k * kneel
    c.pose.pitch = -0.05 * kneel
    if (t > FIRE) p.addScaledVector(F, -0.9 * k * kick(t, FIRE, 0.35))

    // the frost front along the rifle (0 at the stock, 1 at the muzzle) and the crown of ice at the muzzle
    const st = (i: number): number => eOut(win(t, FROST[i]!, FROST[i]! + 0.45))
    const front = t < HIT + 1.2 ? 0.36 * st(0) + 0.34 * st(1) + 0.3 * st(2) : 0
    const crown = eOut3(win(t, FROST[2]! + 0.3, FROST[2]! + 0.55)) * (t < FIRE ? 1 : 1 - win(t, FIRE, FIRE + 0.1))
    const frostA = t < FIRE + 1.5 ? 1 : 1 - win(t, FIRE + 1.5, FIRE + 2.5)
    if (front > 0.01 && frostA > 0) {
      hA.copy(R0); hB.copy(R0).addScaledVector(ax, rifleLen * 1.25 * front)
      seg(c, hA, hB, 0.6 * k, 0.45, 0.8, 1.3, 0.55 * frostA, 0.45 * k)
      // crystals: each grows as the front passes it
      const e1 = V.crossVectors(ax, UP).normalize(), e2 = P.crossVectors(e1, ax).normalize()
      for (let i = 0; i < 40; i++) {
        const [u, ph, ln, , sp] = TAB[i]!
        const g = eOut(Math.min(1, Math.max(0, (front - u) * 6)))
        if (g <= 0) continue
        const th = ph * 6.2832
        hA.copy(R0).addScaledVector(ax, rifleLen * 1.25 * u)
        hB.copy(e1).multiplyScalar(Math.cos(th)).addScaledVector(e2, Math.sin(th)).multiplyScalar(0.85).addScaledVector(ax, 0.55).normalize()
        hB.multiplyScalar((0.5 + 1.1 * ln) * k * g).add(hA)
        // the crystals overlap more and more towards the muzzle: they fade there, so the stacked light does not burn white
        const ca = frostA * (1 - 0.45 * win(u, 0.55, 1))
        seg(c, hA, hB, 0.3 * k, 0.45, 0.85, 1.5, 0.5 * ca, 0.04 * k)
        seg(c, hA, hB, 0.09 * k, 1.0, 1.35, 1.8, 0.7 * ca, 0.02 * k)
        // a few crystal tips catch the light (small, and fewer near the muzzle, where the crown already glows)
        if (sp > 0.55 && u < 0.85) dot(c, hB, 0.6 * k * (0.6 + 0.4 * Math.sin(t * 11 + i)), 1.0, 1.4, 2.0, 0.6 * frostA)
      }
      if (crown > 0.01) {
        // the crown at the muzzle: spikes forward and out
        for (let i = 0; i < 9; i++) {
          const th = (i / 9) * 6.2832 + 0.3
          hB.copy(e1).multiplyScalar(Math.cos(th)).addScaledVector(e2, Math.sin(th)).addScaledVector(ax, 0.9).normalize().multiplyScalar((1.4 + 0.9 * TAB[40 + i]![0]) * k * crown).add(M)
          // each spike a thin cold blade with a bright edge: nine read as nine, not one white blot
          seg(c, M, hB, 0.16 * k, 0.32, 0.62, 1.1, 0.38, 0.03 * k)
          seg(c, M, hB, 0.05 * k, 0.75, 1.05, 1.4, 0.65, 0.015 * k)
        }
        dot(c, M, 0.7 * k * crown, 0.5, 0.85, 1.4, 0.4)
      }
      // cold air pours off the rifle and sinks
      if (t < FIRE + 1 && c.fx.q.smoke && R.next() < 0.5 * front) {
        hA.copy(R0).addScaledVector(ax, rifleLen * 1.25 * front * R.next())
        c.fx.smoke.emit({ x: hA.x, y: hA.y, z: hA.z, vx: R.sym(0.6), vy: -R.range(0.8, 2.0), vz: R.sym(0.6), life: 1.2, size0: 0.6, size1: 2.8, r0: 0.75, g0: 0.85, b0: 0.95, a0: 0.3, drag: 1.2 })
      }
    }

    if (t < FROST[0]) {
      // 1 OPENING: low on the front flank as it drops to one knee; frost mist at its feet
      at(c.cam.pos, c, H, 12, 13, 1.2); at(c.cam.target, c, H, 1, 0, lerp(5, 4.2, kneel))
      c.cam.fov = lerp(40, 36, eIO(win(t, 0, FROST[0]))); c.cam.roll = -0.05
      c.once('open', 0.05, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0xdff4ff, 2, 13, 0.6, 0.8); c.sound('strike.windup') })
      c.once('knee', 0.5, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0xbfe6ff, 1, 8, 0.4, 0.7); c.fx.shake = Math.max(c.fx.shake, 0.2); c.sound('launch.land') })
      if (c.fx.q.smoke && R.next() < 0.6) c.fx.smoke.emit({ x: H.x + R.sym(6), y: H.y + 0.4, z: H.z + R.sym(6), vx: R.sym(1.5), vy: 0.2, vz: R.sym(1.5), life: 1.6, size0: 2, size1: 5, r0: 0.7, g0: 0.8, b0: 0.9, a0: 0.25, drag: 1 })
    } else if (t < WIND) {
      // 2-4 FROST, THREE STAGES: tight along the rifle, sliding from the stock to the muzzle as the frost climbs it
      const si = t < FROST[1] ? 0 : t < FROST[2] ? 1 : 2
      const k2 = win(t, FROST[si]!, si < 2 ? FROST[si + 1]! : WIND)
      const along = [0.25, 0.6, 0.98][si]! + 0.08 * k2
      const foc = hC.copy(R0).addScaledVector(ax, rifleLen * 1.25 * along)
      if (si < 2) {
        // beside the levelled rifle, close, sliding up it with the frost
        c.cam.pos.copy(foc).addScaledVector(S, (9 - si) * k).addScaledVector(F, (-1.5 + si * 1.5) * k).setY(foc.y + (1.8 + si * 0.6) * k)
        c.cam.target.copy(foc).setY(foc.y + 0.3 * k)
        c.cam.fov = lerp(34, 30, k2); c.cam.roll = 0.05 - 0.1 * si
      } else {
        // a little ahead of the muzzle and well out to the side, looking back at the frozen rifle almost side-on: the
        // barrel reads in its length with the crown on its tip (closer to end-on, every crystal stacked into one white
        // star over the muzzle)
        c.cam.pos.copy(M).addScaledVector(F, 3 * k).addScaledVector(S, 11 * k).setY(M.y + 2.6 * k)
        c.cam.target.copy(M).lerp(W, 0.5).setY(M.y + 0.6 * k)
        c.cam.fov = lerp(38, 32, eIO(k2)); c.cam.roll = 0.04 + Math.sin(t * 50) * 0.003 * k2
      }
      c.look.tint = [0.92, 1.0, 1.1 + 0.03 * si]; c.look.lines = 0.15 + 0.12 * si
      FROST.forEach((a, i) => c.once(`frost${i}`, a, () => {
        const fp = hA.copy(R0).addScaledVector(ax, rifleLen * 1.25 * [0.3, 0.65, 1][i]!)
        c.fx.sparks(fp, 14 + i * 4, 0.7, 1.1, 1.6, 6 + i * 2, 0.5, 0.16)
        c.fx.glow(fp, 2.5 + 0.6 * i, 0.8, 1.3, 2.0, 0.16, 0.7)
        c.fx.ring(P.set(H.x, 0.2, H.z), 0xdff4ff, 2, 10 + i * 8, 0.55, 0.85)
        c.fx.shake = Math.max(c.fx.shake, 0.14 + i * 0.12); c.fx.flash = Math.max(c.fx.flash, 0.03 + i * 0.04); c.fx.chroma = 0.2 + 0.2 * i
        c.sound(i === 0 ? 'status.slow' : 'strike.segment')
      }))
      // the crown catches the light as a soft cold bloom on the muzzle (a cross glint this close covered the forearm)
      c.once('crown', FROST[2] + 0.45, () => { c.fx.glow(M, 3, 0.8, 1.2, 1.8, 0.25, 0.6); c.fx.flash = Math.max(c.fx.flash, 0.04); c.sound('status.slow') })
    } else if (t < SCOPE) {
      // 5 THE WIND: high over the shoulder; streamers of air curl across the field and draw the line the shot will ride
      const k2 = win(t, WIND, SCOPE)
      at(c.cam.pos, c, H, lerp(-15, -12, eIO(k2)), lerp(13, 10, eIO(k2)), lerp(10, 12, eIO(k2)))
      c.cam.target.copy(H).lerp(Tg, 0.42).setY(H.y + 2.5 * k)
      c.cam.fov = 52; c.cam.roll = -0.04
      c.once('wind', WIND, () => c.sound('launch.whoosh'))
      c.once('wind2', WIND + 0.6, () => c.sound('launch.whoosh'))
      // the streamers: faint full curves, with brighter gusts running along them
      for (let s = 0; s < 7; s++) {
        const [a1, a2, a3, a4] = TAB[50 + s]!
        const amp = (6 + 10 * a1) * k * (a2 > 0.5 ? 1 : -1), hgt = (1 + 6 * a3) * k, curl = 0.8 + 1.2 * a4
        const pt = (u: number, out: THREE.Vector3): THREE.Vector3 => {
          out.copy(H).lerp(Tg, u).addScaledVector(S, Math.sin(u * Math.PI) * amp + Math.cos(u * curl * 6.28 + t * 2 + s) * 1.6 * k * Math.sin(u * Math.PI))
          out.y = H.y + hgt * (1 - u) + T.y * 0 + (T.y - H.y) * u * 0.9 + Math.sin(u * curl * 6.28 + t * 2 + s) * 1.6 * k * Math.sin(u * Math.PI) + 2 * k * Math.sin(u * Math.PI)
          return out
        }
        const fade = win(t, WIND + s * 0.08, WIND + 0.4 + s * 0.08)
        for (let j = 0; j < 16; j++) { pt(j / 16, hA); pt((j + 1) / 16, hB); seg(c, hA, hB, 0.22 * k, 0.6, 0.85, 1.25, 0.35 * fade) }
        const uc = ((t - WIND) * 0.55 + s * 0.21) % 1
        for (let j = 0; j < 8; j++) {
          const u0 = uc - 0.16 + j * 0.02, u1 = u0 + 0.02
          if (u0 < 0 || u1 > 1) continue
          pt(u0, hA); pt(u1, hB); seg(c, hA, hB, 0.55 * k, 0.9, 1.3, 1.8, fade * Math.sin(((j + 0.5) / 8) * Math.PI))
        }
      }
      // the read: the bend the shot will ride, sketched in for a moment
      c.v('M0').copy(M); c.v('C').copy(M).lerp(T, 0.5).addScaledVector(S, 0.42 * M.distanceTo(T)).setY(lerp(M.y, T.y, 0.5) + 0.06 * M.distanceTo(T))
      const read = win(t, SCOPE - 0.55, SCOPE - 0.35) * (1 - win(t, SCOPE - 0.15, SCOPE))
      if (read > 0) for (let j = 0; j < 30; j++) { path(c, j / 30, P, 0.6); path(c, (j + 1) / 30, Q, 0.6); seg(c, P, Q, 0.18 * k, 0.8, 1.3, 1.9, 0.8 * read) }
      c.once('read', SCOPE - 0.55, () => c.sound('strike.segment'))
    } else if (t < FIRE) {
      // 6 THE SCOPE: through the glass at the target; the reticle sways, the wind ticks slide, it settles
      const k2 = win(t, SCOPE, FIRE)
      c.node('head', V)
      c.cam.pos.copy(V).addScaledVector(F, 2.2 * k).addScaledVector(S, 0.5 * k); c.cam.pos.y = V.y + 0.2 * k
      c.cam.target.copy(T)
      c.cam.fov = lerp(24, 15, eOut(win(t, SCOPE, SCOPE + 0.5))); c.cam.roll = 0.03 * (1 - eOut(k2)) * Math.sin(t * 6)
      c.look.world = 0.3; c.look.desat = 0.25; c.look.tint = [0.88, 1.0, 1.12]; c.look.dim = 0.3
      c.once('scope', SCOPE, () => c.sound('ui.arm'))
      camFrame(c)
      const d = 6, settle = eOut(win(t, SCOPE + 0.1, FIRE - 0.15))
      // the round glass: one clean circle, black outside it, with a cold rim (a screen-space quad, see scope())
      const h = d * Math.tan((c.cam.fov * Math.PI) / 360)
      scope(c, eOut(win(t, SCOPE, SCOPE + 0.08)))
      // the crosshair sways onto the hold point, the wind ticks slide in under it (all inside the glass)
      const sx = (1 - settle) * (0.12 * Math.sin(t * 5.3) - 0.18), sy = (1 - settle) * 0.08 * Math.cos(t * 4.1)
      const cr = SCOPE_R - 0.03
      for (const [x0, y0, x1, y1] of [[-cr, 0, -0.08, 0], [0.08, 0, cr, 0], [0, -cr, 0, -0.08], [0, 0.08, 0, 0.46]] as const) seg(c, scr(c, P, x0 + sx, y0 + sy, d), scr(c, Q, x1 + sx, y1 + sy, d), 0.008 * h, 0.7, 1.0, 1.4, 0.9)
      for (let i = 1; i <= 5; i++) {
        const x = sx + (0.1 + 0.1 * i) * (2 - settle) * 0.5
        seg(c, scr(c, P, x, sy - 0.03, d), scr(c, Q, x, sy - 0.07 - (i % 2) * 0.03, d), 0.007 * h, 0.7, 1.0, 1.4, 0.8)
        seg(c, scr(c, P, -x + 2 * sx, sy - 0.03, d), scr(c, Q, -x + 2 * sx, sy - 0.07 - (i % 2) * 0.03, d), 0.007 * h, 0.7, 1.0, 1.4, 0.8)
      }
      // the hold-off mark: where the wind says to aim, a chevron left of the target
      const lock = win(t, FIRE - 0.35, FIRE - 0.2)
      seg(c, scr(c, P, sx - 0.05, sy + 0.05, d), scr(c, Q, sx, sy, d), 0.01 * h, 1.2, 1.5, 2.0, 0.3 + 0.7 * lock)
      seg(c, scr(c, P, sx + 0.05, sy + 0.05, d), scr(c, Q, sx, sy, d), 0.01 * h, 1.2, 1.5, 2.0, 0.3 + 0.7 * lock)
      c.once('lock', FIRE - 0.35, () => { c.sound('strike.segment'); c.fx.flash = Math.max(c.fx.flash, 0.04) })
      c.v('M0').copy(M); c.v('C').copy(M).lerp(T, 0.5).addScaledVector(S, 0.42 * M.distanceTo(T)).setY(lerp(M.y, T.y, 0.5) + 0.06 * M.distanceTo(T))
    } else if (t < SLOW) {
      // 7 THE RIDE: wide from the outer flank, panning with the bolt as it corkscrews round the bend
      const C = c.v('C')
      const k2 = win(t, FIRE, SLOW)
      const mid = hC.copy(H).lerp(Tg, 0.5)
      c.cam.pos.copy(mid).addScaledVector(S, M.distanceTo(T) * 0.68).addScaledVector(F, -0.08 * M.distanceTo(T)).setY(H.y + 8 * k)
      path(c, boltK(t), P)
      c.cam.target.copy(C).setY(lerp(C.y, H.y + 3 * k, 0.5)).lerp(P, 0.55)
      c.cam.fov = lerp(50, 44, k2); c.cam.roll = 0.04
      c.look.lines = 0.5
    } else if (t < HIT) {
      // 8 THE LAST CURVE: beside the target, looking back up the bend; the bolt crawls round it, colour drains
      const k2 = win(t, SLOW, SNAP)
      const bp = path(c, boltK(t), P)
      // side-on to the last stretch of the bend, on the target's front: the bolt curls in across the frame
      path(c, 0.9, Q, 0); V.copy(T).sub(Q).normalize()
      hC.crossVectors(V, UP).normalize()
      if (hC.dot(F) > 0) hC.negate()
      c.cam.pos.copy(T).addScaledVector(hC, lerp(17, 14, eIO(k2)) * k).addScaledVector(V, -lerp(7, 5, k2) * k).setY(T.y + lerp(1.6, 0.9, k2) * k)
      c.cam.target.copy(bp).lerp(T, 0.55)
      c.cam.fov = t < SNAP ? lerp(46, 38, k2) : lerp(38, 30, win(t, SNAP, HIT)); c.cam.roll = lerp(-0.06, 0.04, k2)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.5; c.look.tint = [0.86, 0.99, 1.16]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.4, 0.22) + 0.9 * kick(t, SLOW + 0.72, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard', SLOW + 0.3, () => c.playTarget('guard'))
      for (const a of [SLOW + 0.2, SLOW + 0.55]) { const rk = win(t, a, a + 0.45); if (rk > 0 && rk < 1) { path(c, Math.min(1, boltK(t) + 0.012), Q); circle(c, Q, hA.copy(Q).sub(bp).normalize(), (0.5 + 3.5 * rk) * k, 0.12 * k, 0.8, 1.2, 1.8, 1 - rk, 20) } }
      star(c, bp, 5 * k, 0.9, 1.2, 1.6, kick(t, SNAP - 0.1, 0.12))
    } else if (t < AFTER) {
      // 9 FROST BLOOM: low and wide on the target; spikes of ice burst out, hold, and shatter into glitter
      const k2 = win(t, HIT, AFTER)
      at(c.cam.pos, c, Tg, -10, lerp(24, 30, eOut(k2)), lerp(2.5, 4, eOut(k2))); c.cam.target.copy(Tg).setY(H.y + 4.5 * k)
      c.cam.fov = 42; c.cam.roll = 0.03
      c.look.world = t < HIT + 0.07 ? 0.02 : t < HIT + 0.6 ? 0.3 : 1
      c.look.invert = t < HIT + 0.05 ? 1 : 0
      c.look.desat = t < SHATTER ? 0.3 : 0; c.look.tint = t < SHATTER ? [0.86, 1.0, 1.18] : [0.95, 1.0, 1.06]
    } else {
      // 10 RISE: behind the kneeling marksman, the glitter still falling far off; it stands, cold air off the rifle
      const k2 = win(t, AFTER, END)
      at(c.cam.pos, c, H, -13, 9, 4.2); c.cam.target.copy(H).lerp(Tg, 0.6).setY(H.y + 4 * k)
      c.cam.fov = lerp(40, 36, eIO(k2)); c.cam.roll = -0.03
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      if (c.fx.q.smoke && R.next() < 0.5) c.fx.smoke.emit({ x: M.x, y: M.y, z: M.z, vx: R.sym(0.5), vy: -R.range(0.5, 1.5), vz: R.sym(0.5), life: 1.4, size0: 0.6, size1: 2.6, r0: 0.8, g0: 0.88, b0: 0.95, a0: 0.3, drag: 1.2 })
    }

    // ---- the shot ----
    c.once('fire', FIRE, () => {
      c.v('M0').copy(M)
      c.fx.sparks(M, 36, 1.0, 1.5, 2.0, 14, 0.6, 0.22)
      c.fx.glow(M, 10, 0.8, 1.3, 2.0, 0.2, 1)
      c.fx.ring(P.copy(M), 0xdff4ff, 1, 12 * k, 0.4, 0.9, M.y)
      c.fx.ring(P.set(H.x, 0.25, H.z), 0xbfe6ff, 3, 30, 0.6, 0.9)
      if (c.fx.q.smoke) for (let i = 0; i < c.fx.n(14); i++) c.fx.smoke.emit({ x: M.x, y: M.y, z: M.z, vx: F.x * R.range(3, 10) + R.sym(3), vy: R.range(-1, 2), vz: F.z * R.range(3, 10) + R.sym(3), life: R.range(1.2, 2), size0: 1.6, size1: 6, r0: 0.75, g0: 0.85, b0: 0.95, a0: 0.4, drag: 2.2 })
      c.fx.flash = Math.max(c.fx.flash, 0.18); c.fx.shake = Math.max(c.fx.shake, 0.8); c.fx.chroma = 0.8
      c.sound('weapon.beam')
    })
    if (t >= FIRE && t < HIT) {
      const bk = boltK(t), slow = t >= SLOW && t < SNAP
      const bp = path(c, bk, P)
      dot(c, bp, 4.2 * k, 0.7, 1.2, 2.0, 1); dot(c, bp, 1.6 * k, 2, 2.2, 2.4, 1)
      // the ice trail: the corkscrew behind it, and the wind line it rides
      const back = slow ? 0.12 : 0.3
      for (let j = 0; j < 22; j++) {
        const u0 = bk - (j / 22) * back, u1 = bk - ((j + 1) / 22) * back
        if (u1 < 0) break
        path(c, u0, hA); path(c, u1, hB)
        const f = 1 - j / 22
        seg(c, hA, hB, (0.3 + 0.6 * f) * k, 0.7, 1.2, 1.9, f)
      }
      for (let j = 0; j < 10; j++) {
        const u0 = bk - (j / 10) * back * 1.6, u1 = bk - ((j + 1) / 10) * back * 1.6
        if (u1 < 0) break
        path(c, u0, hA, 0); path(c, u1, hB, 0)
        seg(c, hA, hB, 0.5 * k, 0.4, 0.7, 1.2, 0.35 * (1 - j / 10))
      }
      if (!slow || R.next() < 0.3) motes(c, bp, slow ? 1 : 2, 0.5, 1.0, 1.4, 2.0, { vy: -0.5, life: 1.6, size: 0.35, drift: 1, gravity: 1 })
    }

    // ---- the hit: frost blooms, freezes, shatters ----
    c.once('hit', HIT, () => {
      c.land(c.v('M0'))
      const s = c.power
      c.fx.ring(P.set(T.x, 0.3, T.z), 0xffffff, 2, 40 * s, 0.6, 1)
      c.fx.ring(P.set(T.x, 0.3, T.z), 0xbfe6ff, 1, 26 * s, 0.8, 1)
      c.fx.sparks(T, 40, 1.0, 1.5, 2.0, 16, 0.7, 0.24)
      c.fx.glow(T, 9, 0.8, 1.3, 2.0, 0.18, 1)
      c.fx.flash = Math.max(c.fx.flash, 0.24); c.fx.shake = Math.max(c.fx.shake, 1.2 * s); c.fx.chroma = 1
      c.sound('status.slow')
      c.playTarget(c.braced ? 'guard' : 'hit')
    })
    const spikes = c.braced ? 12 : c.kill ? 26 : 20
    if (t >= HIT && t < SHATTER) {
      const g = eOut3(win(t, HIT + 0.02, HIT + 0.3))
      for (let i = 0; i < spikes; i++) {
        const [a1, a2, a3] = TAB[i]!
        const th = a1 * 6.2832, ph = (a2 - 0.35) * 2.2
        hA.set(Math.cos(th) * Math.cos(ph), Math.sin(ph) + 0.25, Math.sin(th) * Math.cos(ph)).normalize()
        const L = (2.5 + 5 * a3) * k * g * c.power * (c.braced ? 0.6 : 1)
        hB.copy(T).addScaledVector(hA, L + 1.2 * k); hC.copy(T).addScaledVector(hA, 1.2 * k)
        seg(c, hC, hB, (0.8 + 0.4 * a3) * k, 0.3, 0.6, 1.1, 0.55, 0.06 * k)
        seg(c, hC, hB, 0.14 * k, 0.7, 1.0, 1.4, 0.8, 0.02 * k)
      }
      dot(c, T, 4 * k * g, 0.4, 0.7, 1.2, 0.35)
    }
    c.once('shatter', SHATTER, () => {
      for (let i = 0; i < spikes; i++) {
        const [a1, a2, a3] = TAB[i]!
        const th = a1 * 6.2832, ph = (a2 - 0.35) * 2.2
        hA.set(Math.cos(th) * Math.cos(ph), Math.sin(ph) + 0.25, Math.sin(th) * Math.cos(ph)).normalize()
        for (let n = 0; n < c.fx.n(9); n++) {
          hB.copy(T).addScaledVector(hA, (2.5 + 5 * a3) * k * R.next())
          c.fx.add.emit({ x: hB.x, y: hB.y, z: hB.z, vx: hA.x * R.range(4, 14) + R.sym(3), vy: hA.y * R.range(4, 12) + R.range(0, 4), vz: hA.z * R.range(4, 14) + R.sym(3), life: R.range(1.2, 2.4), size0: R.range(0.5, 1.1), size1: 0.15, r0: 1.1, g0: 1.5, b0: 2.0, r1: 0.5, g1: 0.8, b1: 1.3, a0: 1, drag: 1.6, gravity: 3, spin: R.sym(8) })
        }
      }
      c.fx.ring(P.set(T.x, 0.3, T.z), 0xdff4ff, 2, 30 * c.power, 0.6, 1)
      c.fx.glow(T, 9, 1.0, 1.4, 2.0, 0.2, 1)
      // ice, not fire: no fireball or smoke on the shatter (smoke would hang over the target through the ending); a kill
      // still gets its blast
      if (c.kill) c.fx.explosion(T, 2.6, 0.7)
      c.fx.pulse(T, 0xbfe6ff, 10 + 6 * c.power, 0.35)
      c.fx.flash = Math.max(c.fx.flash, 0.12); c.fx.shake = Math.max(c.fx.shake, c.kill ? 1.1 : 0.6)
      c.sound('barrier.down')
    })
    // glitter settles over the target after the shatter
    if (t > SHATTER && t < END - 0.3) motes(c, P.copy(Tg).setY(H.y + 12 * k), 2, 10, 1.0, 1.4, 1.9, { vy: -1.6, life: 2, size: 0.35, drift: 1.2 })
    aim(c, t >= 0.45 && t < FIRE)
    if (t - HIT >= c.dt && t < AFTER) settle(c)
    c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, AFTER, AFTER + 0.15))
    c.push.copy(F).multiplyScalar(2.2 * c.power * (t >= HIT ? 1 : 0) * (1 - kick(t, HIT, 0.5)) * (1 - win(t, HIT + 0.8, HIT + 1.2)))
    pin(c)
  },
}
