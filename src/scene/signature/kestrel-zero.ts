// KESTREL ZERO, "Still Frame" (Concord raider, the stolen prototype: long rifle in the right hand, tall back binders).
// Direction (docs/signatures/kestrel-zero.md): the frozen instant. The binders unfold into wings of light in three
// stages, each bigger; then the world drains of colour and stops. Zero alone keeps moving: it crosses the stopped field
// in four hard blinks, leaving a glowing afterimage of itself hanging in the air at every spot it left, until it stands
// at point-blank range with the rifle charged at the target's chest. The shot crawls across the last metre, and on the
// hit the world restarts all at once: colour floods back and every afterimage shatters.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), U = new THREE.Vector3(), V = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
// the drawing helpers' own scratch vectors (callers may pass P, Q, W in)
const hA = new THREE.Vector3(), hB = new THREE.Vector3(), hU = new THREE.Vector3(), hV = new THREE.Vector3(), hW = new THREE.Vector3(), hC = new THREE.Vector3()
const NAME = 'Zero Point'

// the beats (seconds)
const STAGE = [0.7, 1.55, 2.4] as const, FREEZE = 3.3, BLINK = [3.75, 4.2, 4.6, 5.0] as const
const CHARGE = 5.0, FIRE = 6.0, SLOW = 6.1, SNAP = 6.9, HIT = 7.0, AFTER = 8.3, BACK = 8.85, END = 9.6
/** world speed while time is stopped (never quite 0: new particles would never fade in) */
const STOP = 0.02
/** how far into the shoot clip the aim is held (the rifle level at the chest, not still rising) */
const AIM_HOLD = 0.55

/** what the pilot says after the shot, from how it went */
function verdict(o: CommContext): string {
  if (o.kill) return 'Stopped for good.'
  if (o.braced) return 'They saw that?!'
  if (o.timing === 'perfect') return 'Not a second wasted.'
  if (o.timing === 'good') return 'Close to clean.'
  return 'Too slow. Again.'
}

// ---- drawing helpers: everything here is drawn fresh every frame, so it holds in stopped time and leaves on cue ----
/** a streak that lasts exactly this frame, at any world speed */
function seg(c: SigCtx, a: THREE.Vector3, b: THREE.Vector3, w: number, r: number, g: number, bl: number, alpha = 1, wb?: number): void {
  if (a.distanceToSquared(b) < 1e-6) return
  c.fx.streaks.add({ a0: a, b0: b, width: w, widthB: wb ?? w, life: 1.5 * c.dt * Math.max(STOP, c.look.world), r, g, b: bl, alpha, hold: 1 })
}
/** a soft glow for about this frame */
function dot(c: SigCtx, p: THREE.Vector3, size: number, r: number, g: number, b: number, a = 1): void {
  c.fx.add.emit({ x: p.x, y: p.y, z: p.z, life: 3 * c.dt * Math.max(STOP, c.look.world), size0: size, r0: r, g0: g, b0: b, a0: a })
}
/** a lens star drawn this frame (kit's glint would hang forever in stopped time) */
function star(c: SigCtx, p: THREE.Vector3, size: number, r: number, g: number, b: number, a: number): void {
  if (a <= 0.01) return
  hC.copy(p)
  hV.copy(c.cam.target).sub(c.cam.pos).normalize()
  hU.crossVectors(hV, UP).normalize(); hW.crossVectors(hU, hV).normalize()
  for (const [x, y, s] of [[1, 0, 1], [0, 1, 1], [0.7, 0.7, 0.4], [0.7, -0.7, 0.4]] as const) {
    hA.copy(hU).multiplyScalar(x * size * s).addScaledVector(hW, y * size * s)
    hB.copy(hC).add(hA); hA.negate().add(hC)
    seg(c, hA, hB, size * 0.06, r * 2, g * 2, b * 2, a, size * 0.06)
  }
  dot(c, hC, size * 0.8, r * 1.4, g * 1.4, b * 1.4, a)
}
/** a circle of streaks round `p` in the plane across `n` */
function circle(c: SigCtx, p: THREE.Vector3, n: THREE.Vector3, rad: number, w: number, r: number, g: number, b: number, a: number, segs = 20): void {
  if (a <= 0.01) return
  hC.copy(p)
  hU.crossVectors(n, Math.abs(n.y) > 0.9 ? c.dir : UP).normalize(); hW.crossVectors(n, hU).normalize()
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * 6.2832, a1 = ((i + 1) / segs) * 6.2832
    hA.copy(hC).addScaledVector(hU, Math.cos(a0) * rad).addScaledVector(hW, Math.sin(a0) * rad)
    hB.copy(hC).addScaledVector(hU, Math.cos(a1) * rad).addScaledVector(hW, Math.sin(a1) * rad)
    seg(c, hA, hB, w, r, g, b, a)
  }
}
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
/** shake, flash and chroma decay in real time even while the world is stopped (fx decays them in world time) */
function realDecay(c: SigCtx): void {
  const m = 1 - Math.max(STOP, c.look.world), dt = c.dt
  c.fx.shake = Math.max(0, c.fx.shake - dt * 1.8 * m); c.fx.flash = Math.max(0, c.fx.flash - dt * 3.2 * m); c.fx.chroma = Math.max(0, c.fx.chroma - dt * 2 * m)
}

// ---- the afterimages: a glass-light copy of the machine in the pose it blinked out of, hung in the stopped air ----
// Each is the machine's skinned mesh baked to world space at that instant, drawn as additive light with a bright rim.
// On the hit every triangle flies off as a shard (the vertex shader pushes it out along its own direction).
const ghostVert = `attribute vec3 aCen; attribute vec3 aDir; uniform float uT;
varying float vRim;
void main(){
  float t = uT;
  vec3 p = aCen + (position - aCen) * (1.0 - 0.75 * clamp(t, 0.0, 1.0)) + aDir * t + vec3(0.0, -9.0 * t * t, 0.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vRim = 1.0 - abs(dot(n, normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`
const ghostFrag = `uniform vec3 uCol; uniform float uA; varying float vRim;
void main(){ float a = uA * (0.3 + 1.6 * vRim * vRim); gl_FragColor = vec4(uCol * a, a); }`
interface Ghost { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; born: number; burst: number }
/** the afterimages alive now (one signature plays at a time); `seen` lets a mesh hide itself if the run was cut off */
const live: { ghosts: Ghost[]; seen: number; run: object | null } = { ghosts: [], seen: 0, run: null }
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())
function dropGhosts(): void {
  for (const g of live.ghosts) { g.mesh.removeFromParent(); g.mesh.geometry.dispose(); g.mat.dispose() }
  live.ghosts.length = 0
}
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3()
/** bake the machine's pose as it is now (last frame's) into an afterimage */
function capture(c: SigCtx): Ghost | null {
  let skin: THREE.Mesh | null = null
  c.src.model.root.traverse(o => { if (!skin && (o as THREE.Mesh).isMesh) skin = o as THREE.Mesh })
  const sm = skin as THREE.Mesh | null
  if (!sm) return null
  sm.updateWorldMatrix(true, false)
  const src = sm.geometry, pos = src.getAttribute('position'), idx = src.getIndex()
  const nv = pos.count
  const world = new Float32Array(nv * 3)
  for (let i = 0; i < nv; i++) { sm.getVertexPosition(i, _v); _v.applyMatrix4(sm.matrixWorld); world[i * 3] = _v.x; world[i * 3 + 1] = _v.y; world[i * 3 + 2] = _v.z }
  const tris = idx ? idx.count / 3 : nv / 3
  const P3 = new Float32Array(tris * 9), N3 = new Float32Array(tris * 9), C3 = new Float32Array(tris * 9), D3 = new Float32Array(tris * 9)
  c.node('chest', _f)
  const vi = (t: number, j: number): number => (idx ? idx.getX(t * 3 + j) : t * 3 + j)
  for (let t = 0; t < tris; t++) {
    const a = vi(t, 0) * 3, b = vi(t, 1) * 3, d = vi(t, 2) * 3
    const cx = (world[a]! + world[b]! + world[d]!) / 3, cy = (world[a + 1]! + world[b + 1]! + world[d + 1]!) / 3, cz = (world[a + 2]! + world[b + 2]! + world[d + 2]!) / 3
    _e.set(world[b]! - world[a]!, world[b + 1]! - world[a + 1]!, world[b + 2]! - world[a + 2]!)
    _n.set(world[d]! - world[a]!, world[d + 1]! - world[a + 1]!, world[d + 2]! - world[a + 2]!)
    _n.crossVectors(_e, _n).normalize()
    // each shard flies out from the chest, scattered, at its own speed
    _v.set(cx - _f.x, cy - _f.y + 2, cz - _f.z).normalize().multiplyScalar(R.range(8, 26)).add(_e.set(R.sym(6), R.sym(6), R.sym(6)))
    for (let j = 0; j < 3; j++) {
      const o = t * 9 + j * 3, s = [a, b, d][j]!
      P3[o] = world[s]!; P3[o + 1] = world[s + 1]!; P3[o + 2] = world[s + 2]!
      N3[o] = _n.x; N3[o + 1] = _n.y; N3[o + 2] = _n.z
      C3[o] = cx; C3[o + 1] = cy; C3[o + 2] = cz
      D3[o] = _v.x; D3[o + 1] = _v.y; D3[o + 2] = _v.z
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(P3, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N3, 3))
  geo.setAttribute('aCen', new THREE.BufferAttribute(C3, 3)); geo.setAttribute('aDir', new THREE.BufferAttribute(D3, 3))
  const mat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: 0 }, uCol: { value: new THREE.Color(0.45, 0.95, 1.6) } },
    vertexShader: ghostVert, fragmentShader: ghostFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false; mesh.renderOrder = 19
  mesh.onBeforeRender = () => { if (now() - live.seen > 400) mesh.visible = false }
  c.fx.group.add(mesh)
  const g: Ghost = { mesh, mat, born: c.t, burst: -1 }
  live.ghosts.push(g)
  return g
}
/** every afterimage: hanging (flickering a little) until it bursts, then the shards fly and fade; `dim` scales the
 * hanging ones (they recede behind the point-blank shot) */
function ghosts(c: SigCtx, dim = 1): void {
  live.seen = now()
  for (let i = live.ghosts.length - 1; i >= 0; i--) {
    const g = live.ghosts[i]!
    if (g.burst < 0) {
      const fresh = kick(c.t, g.born, 0.3)
      g.mat.uniforms.uA!.value = dim * (0.85 + 1.1 * fresh) * (0.92 + 0.08 * Math.sin(c.t * 23 + i * 2)); g.mat.uniforms.uT!.value = 0
    } else {
      const k = (c.t - g.burst) / 0.75
      if (k >= 1) { g.mesh.removeFromParent(); g.mesh.geometry.dispose(); g.mat.dispose(); live.ghosts.splice(i, 1); continue }
      g.mat.uniforms.uT!.value = eOut(k) * 0.9 + 0.1 * k; g.mat.uniforms.uA!.value = 1.6 * (1 - k) * (1 - k)
    }
  }
}
/** a burst without smoke: fireballs, sparks, a glow, a ring and a light (fx.explosion's smoke would hang over the
 * target through the ending) */
function pop(c: SigCtx, p: THREE.Vector3, s: number): void {
  const fx = c.fx
  for (let i = 0; i < fx.n(Math.round(10 + 10 * s)); i++) {
    const th = R.next() * 6.283, ph = R.next() * 3.1416, sp = s * (3 + R.next() * 8)
    fx.add.emit({ x: p.x + R.sym(0.4 * s), y: p.y + R.sym(0.3 * s), z: p.z + R.sym(0.4 * s), vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp * 0.7 + s * 2, vz: Math.sin(ph) * Math.sin(th) * sp, life: 0.35 + R.next() * 0.4, size0: s * (0.8 + R.next() * 0.8), size1: s * (1.8 + R.next()), r0: 0.7, g0: 0.75, b0: 0.95, r1: 0.12, g1: 0.16, b1: 0.3, a0: 0.5, drag: 2.4, spin: R.sym(2) })
  }
  fx.sparks(p, 14 + 8 * s, 1.0, 1.3, 1.8, 8 + 8 * s, 0.8, 0.2)
  fx.glow(p, s * 2.6, 0.9, 1.2, 1.7, 0.12, 0.9)
  fx.pulse(p, 0xcfe8ff, 12 * s * s + 6, 0.35)
  fx.ring(p, 0xdff8ff, s * 0.8, s * 8, 0.5, 0.8)
  fx.shake = Math.max(fx.shake, Math.min(1.2, 0.12 * s))
}
function burst(c: SigCtx, g: Ghost | undefined): void {
  if (!g || g.burst >= 0) return
  g.burst = c.t
  _v.set(0, 0, 0)
  const ps = g.mesh.geometry.getAttribute('position')
  for (let n = 0; n < c.fx.n(20); n++) {
    const i = (R.next() * ps.count) | 0
    c.fx.add.emit({ x: ps.getX(i), y: ps.getY(i), z: ps.getZ(i), vx: R.sym(10), vy: R.range(-2, 9), vz: R.sym(10), life: R.range(0.5, 1.1), size0: R.range(0.4, 0.9), size1: 0.1, r0: 0.9, g0: 1.4, b0: 2.0, r1: 0.3, g1: 0.6, b1: 1.0, a0: 1, drag: 1.4, gravity: 6, spin: R.sym(6) })
  }
}

/** the wings of light on the machine itself: `n` blades a side, `len` long (machine units), `a` bright */
function wings(c: SigCtx, n: number, len: number, a: number, rootGlow = 1): void {
  if (n <= 0 || len <= 0.05 || a <= 0.01) return
  const k = c.k
  const root = c.v('wroot')
  for (const s of [1, -1]) for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0 : i / (n - 1)
    // the blades root down the binder and fan from high and outward to low and level, swept back
    const th = lerp(0.55, 1.7, f), L = len * (1 - 0.38 * f) * (0.95 + 0.05 * Math.sin(c.t * 9 + i * 1.7))
    hA.copy(root).addScaledVector(c.side, s * (0.8 + 0.9 * f) * k).addScaledVector(UP, (0.9 - 1.8 * f) * k)
    hB.copy(hA).addScaledVector(UP, Math.cos(th) * L * k).addScaledVector(c.side, s * Math.sin(th) * L * k).addScaledVector(c.dir, -(0.6 + 1.6 * f) * k)
    seg(c, hA, hB, 1.25 * k, 0.4, 0.9, 1.6, a * 0.7, 0.12 * k)
    seg(c, hA, hB, 0.3 * k, 1.7, 2.0, 2.3, a, 0.04 * k)
  }
  dot(c, root, 3.6 * k * rootGlow, 0.6, 1.1, 1.7, a * 0.7 * rootGlow)
}

export const kestrelZero: SignatureDef = {
  chassis: 'kestrel-zero',
  label: 'Still Frame',
  duration: END,
  hitAt: HIT,
  // two short lines before the shout (the queue in ./comms keeps each up long enough to read)
  lines: o => [
    { at: 0.3, text: 'Run it clean, Zero.', side: 'l', pos: 'bottom' },
    { at: 2.4, text: 'Binders open. Wider...', side: 'r', pos: 'bottom' },
    { at: CHARGE, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: HIT + 0.5, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, k = c.k
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const D = Math.hypot(Tg.x - H.x, Tg.z - H.z) / k
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.22; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)
    // the wings' root on the back, between the binders (last frame's pose)
    c.node('chest', c.v('wroot')).addScaledVector(F, -1.1 * k).addScaledVector(UP, 1.2 * k)

    // the blink marks: three spots on a zigzag across the field, then point-blank in front of the target
    const close = D - 8.5
    const B = [0, 1, 2, 3].map(i => c.v(`B${i}`))
    at(B[0]!, c, H, close * 0.3, 10, 0); at(B[1]!, c, H, close * 0.5, -7, 5.5); at(B[2]!, c, H, close * 0.76, 5, 1.5); at(B[3]!, c, H, close, 0, 0)
    // which blink it is on (-1 before the first)
    let bi = -1
    for (let i = 0; i < BLINK.length; i++) if (t >= BLINK[i]!) bi = i
    const homeBack = t >= BACK + 0.05

    // ---- title card and comms ----
    c.title.text = c.name || NAME; c.title.sub = 'KESTREL ZERO'; c.title.style = 'sky'; c.title.color = '#8fe6ff'
    c.title.k = eOut3(win(t, 0.1, 0.32)); c.title.a = 1 - win(t, 1.35, 1.55)
    comms(c, kestrelZero.lines(c))

    // ---- the stopped world: drains and freezes after the third stage, restarts on the hit ----
    const drain = t < HIT ? eIO(win(t, FREEZE, FREEZE + 0.35)) : 0
    // the world speed is set first: everything drawn this frame takes its life from it
    if (t >= HIT && t < BACK) c.look.world = t < HIT + 0.07 ? STOP : t < HIT + 0.55 ? 0.35 : 1
    if (t < HIT) {
      c.look.world = lerp(1, STOP, drain)
      c.look.desat = 0.78 * drain; c.look.tint = drain > 0 ? [lerp(1, 0.9, drain), lerp(1, 0.99, drain), lerp(1, 1.16, drain)] : null
      c.look.dim = 0.22 + 0.1 * drain
    }
    const stopped = drain > 0.5 && t < HIT
    // Zero alone keeps its own time: its clips run at real speed while the world stands still
    if (stopped && t < FIRE + 0.2) {
      const hold = c.v('clip')
      if (t >= CHARGE && hold.x >= AIM_HOLD) { /* the aim is held: the rifle stays levelled at the chest */ }
      else { c.src.model.update?.(c.dt * (1 - c.look.world)); if (t >= CHARGE) hold.x += c.dt }
    }
    if (t >= FIRE && t < FIRE + 0.12) c.src.model.update?.(c.dt * 0.8)

    // ---- where Zero is ----
    const lift = t < FREEZE ? 0.5 * eOut(win(t, STAGE[0], STAGE[0] + 0.3)) + 0.5 * eOut(win(t, STAGE[1], STAGE[1] + 0.3)) + 0.6 * eOut(win(t, STAGE[2], STAGE[2] + 0.3)) : 1.6 * (1 - eIO(win(t, FREEZE, BLINK[0])))
    if (bi < 0) p.copy(H).setY(H.y + lift * k)
    else if (!homeBack) p.copy(B[bi]!)
    else p.copy(H)
    if (bi === 1 && !homeBack) { c.pose.pitch = -0.12; c.pose.roll = 0.18 }
    if (bi === 2 && !homeBack) c.pose.pitch = -0.06

    // a new run clears any afterimages a cut-off run left behind
    if (live.run !== c.src || t <= c.dt + 1e-6) { if (t <= c.dt + 1e-6 || live.run !== c.src) dropGhosts(); live.run = c.src }
    // the blinks: the pose it leaves hangs in the air as an afterimage
    BLINK.forEach((b, i) => c.once(`blink${i}`, b, () => {
      capture(c)
      c.fx.flash = Math.max(c.fx.flash, 0.14 + 0.03 * i); c.fx.chroma = 0.7; c.fx.shake = Math.max(c.fx.shake, 0.25 + 0.05 * i)
      c.sound(i === 3 ? 'status.stealth' : 'launch.whoosh')
      if (i === 3) c.play('shoot')
    }))
    c.once('blink-home', BACK, () => { c.fx.flash = Math.max(c.fx.flash, 0.12); c.fx.chroma = 0.5; c.sound('launch.whoosh') })
    // at point-blank the shot is the subject: the afterimages recede and the wings fold down to a glow on the binders
    const fold = eIO(win(t, CHARGE, CHARGE + 0.35))
    ghosts(c, 1 - 0.6 * fold)
    if (t >= END - c.dt * 1.5) dropGhosts()

    // the wings: three stages of unfolding, held wide through the blinks, folded at point-blank, gone in shards on the hit
    const st = (i: number): number => eOut3(win(t, STAGE[i]! + 0.05, STAGE[i]! + 0.35))
    const wn = st(0) > 0 ? (st(2) > 0 ? 6 : st(1) > 0 ? 4 : 2) : 0
    const wl = (5 * st(0) + 4 * st(1) + 4.5 * st(2)) * (1 - 0.82 * fold)
    const lastStage = wn === 6 ? 2 : wn === 4 ? 1 : 0
    if (t < HIT && !homeBack) wings(c, wn, wl, (0.75 + 0.35 * kick(t, STAGE[lastStage]! + 0.05, 0.4)) * (t > FREEZE ? 0.8 : 1) * (1 - 0.7 * fold), 1 - 0.75 * fold)

    if (t < STAGE[0]) {
      // 1 OPENING: low on the front flank, a slow push in; a cold ring at its feet under the title
      at(c.cam.pos, c, H, 13, 14, 1.8); at(c.cam.target, c, H, 1, 0, 5)
      c.cam.fov = lerp(40, 36, eIO(win(t, 0, STAGE[0]))); c.cam.roll = 0.06
      c.look.lines = 0.3
      c.once('open', 0.04, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0x9fe8ff, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
      motes(c, P.copy(H).setY(H.y + 1), 1, 6, 1.0, 1.3, 1.6, { vy: 2.5, life: 1.1, size: 0.4 })
    } else if (t < FREEZE) {
      // 2-4 THE BINDERS, THREE STAGES: wings of light open off its back, each stage wider, brighter and louder
      const si = t < STAGE[1] ? 0 : t < STAGE[2] ? 1 : 2
      const k2 = win(t, STAGE[si]!, si < 2 ? STAGE[si + 1]! : FREEZE)
      if (si === 0) {
        // behind the shoulder, so the binders read as they open
        orbit(c.cam.pos, c, H, lerp(-2.35, -2.0, eIO(k2)), 15, 7.5); at(c.cam.target, c, H, -0.5, 0, 6.2)
        c.cam.fov = 42; c.cam.roll = -0.05
      } else if (si === 1) {
        orbit(c.cam.pos, c, H, lerp(-1.1, -0.2, eIO(k2)), 21, 4); at(c.cam.target, c, H, 0, 0, 6.8)
        c.cam.fov = 44; c.cam.roll = lerp(-0.04, 0.04, k2)
      } else {
        // low in front, looking up: the full span against the sky
        at(c.cam.pos, c, H, 21, 6, 0.8); at(c.cam.target, c, H, 0, 0, lerp(7.2, 8, k2))
        c.cam.fov = lerp(50, 44, eIO(k2)); c.cam.roll = 0.05 + Math.sin(t * 48) * 0.004 * k2
      }
      c.look.lines = 0.2 + 0.25 * si + 0.2 * k2
      c.look.tint = [0.96, 1.0, 1.06 + 0.03 * si]
      for (const n of c.src.model.nozzles) { n.getWorldPosition(Q); c.fx.glow(Q, 2 + si * 1.2, 0.7, 1.2, 1.8, 0.08, 0.9) }
      STAGE.forEach((a, i) => c.once(`stage${i}`, a + 0.05, () => {
        c.fx.ring(P.set(H.x, 0.25, H.z), 0x9fe8ff, 2, 12 + i * 9, 0.5, 0.9)
        dust(c, H, 8 + i * 6, 0.5 + i * 0.35)
        const wr = c.v('wroot')
        glint(c, wr, 5 + i * 3, 0.8, 1.2, 1.6, 0.45)
        c.fx.sparks(wr, 14 + i * 10, 0.8, 1.3, 1.8, 9 + i * 3, 0.5, 0.2)
        c.fx.shake = Math.max(c.fx.shake, 0.18 + i * 0.17); c.fx.flash = Math.max(c.fx.flash, 0.05 + i * 0.05); c.fx.chroma = 0.3 + 0.25 * i
        c.sound(i === 0 ? 'ability' : 'strike.segment')
      }))
      // light shed from the feathers
      motes(c, P.copy(c.v('wroot')).setY(c.v('wroot').y + 3 * k), 1 + si, 4 + si * 3, 0.8, 1.3, 1.8, { vy: -0.8, life: 1.4, size: 0.5, drift: 2 })
    } else if (bi < 0) {
      // 5 THE FREEZE: wide from the flank over both machines; colour drains, a shock ring stops mid-air, dust hangs
      // centred between the two and far enough out that the target stands in frame too
      const mid = Q.copy(H).lerp(Tg, 0.5)
      orbit(c.cam.pos, c, mid, lerp(0.02, 0.12, win(t, FREEZE, BLINK[0])), 0.82 * D + 8, 5); c.cam.target.copy(mid).setY(H.y + 4 * k)
      c.cam.fov = 42; c.cam.roll = 0.02
      c.once('freeze', FREEZE, () => {
        c.fx.ring(P.set(H.x, 0.4, H.z), 0xdff8ff, 2, 60 * k, 0.7, 0.95)
        c.fx.ring(P.set(H.x, 0.4, H.z), 0x9fe8ff, 1, 38 * k, 0.5, 0.8)
        dust(c, H, 26, 1.2); c.fx.debrisSpray(P.set(H.x, 0.6, H.z), 18, 0.8)
        c.fx.flash = Math.max(c.fx.flash, 0.22); c.fx.shake = Math.max(c.fx.shake, 0.6); c.fx.chroma = 0.9
        c.sound('strike.windup')
      })
      c.look.lines = 0.5 * (1 - drain)
    } else if (bi < 3) {
      // 6 THE BLINKS: a hard cut with every blink; Zero alone in the stopped world, its afterimages hanging behind
      const k2 = win(t, BLINK[bi]!, BLINK[bi + 1]!)
      const b = B[bi]!
      if (bi === 0) {
        // ahead and to the side: Zero close, its afterimage at the start spot behind it
        at(c.cam.pos, c, b, 7, lerp(15, 13, k2), 2.6); c.cam.target.copy(b).lerp(H, 0.35).setY(H.y + 4.4 * k); c.cam.fov = 48; c.cam.roll = 0.05
      } else if (bi === 1) {
        // up in the stopped air; looking back down the path at the two afterimages
        at(c.cam.pos, c, b, 16, lerp(-13, -11, k2), 0.5); c.cam.target.copy(b).lerp(H, 0.3).setY(b.y + 2.6 * k); c.cam.fov = 50; c.cam.roll = -0.08
      } else {
        // wide from the far flank: the whole trail of afterimages hanging over the field
        const mid = Q.copy(H).lerp(b, 0.55)
        at(c.cam.pos, c, mid, lerp(3, 5, k2), -0.55 * D - 8, 7); c.cam.target.copy(mid).setY(H.y + 4 * k); c.cam.fov = 44; c.cam.roll = -0.03
      }
      c.look.lines = 0.35 * kick(t, BLINK[bi]!, 0.3)
      star(c, P.copy(p).setY(p.y + 4.6 * k), 7 * k, 0.8, 1.2, 1.6, 1 - win(t, BLINK[bi]!, BLINK[bi]! + 0.2))
    } else if (t < HIT) {
      // 7 POINT-BLANK: the rifle at the chest; light drawn in to the muzzle in three pulses while the name is shouted
      const M = c.src.muzzleWorld(c.v('M'))
      const aim = c.v('aim').copy(T).sub(M).normalize()
      if (t < SLOW) {
        // side-on, both machines and the rifle between them; the afterimages recede behind
        const mid = Q.copy(p).lerp(Tg, 0.5)
        orbit(c.cam.pos, c, mid, lerp(0.2, -0.05, eIO(win(t, CHARGE, SLOW))), 21, 1.6); c.cam.target.copy(mid).setY(H.y + 4.2 * k)
        c.cam.fov = lerp(40, 35, eIO(win(t, CHARGE, SLOW))); c.cam.roll = -0.04
        star(c, P.copy(p).setY(p.y + 4.6 * k), 7 * k, 0.8, 1.2, 1.6, 1 - win(t, CHARGE, CHARGE + 0.2))
        const ck = win(t, CHARGE + 0.15, FIRE)
        dot(c, M, (1.2 + 3.2 * eIn(ck)) * k, 0.8, 1.3, 2.0, 1)
        // small rings closing on the muzzle and threads of light pulled in from the stopped air: kept tight round the
        // muzzle, so the rifle and the chest it is levelled at stay the subject
        for (let i = 0; i < 3; i++) {
          const ph = (t * 1.6 + i / 3) % 1
          circle(c, P.copy(M).addScaledVector(aim, (0.3 + 1.1 * (1 - ph)) * k), aim, (0.35 + 1.9 * (1 - ph)) * k, 0.11 * k, 0.6, 1.1, 1.8, ph * (0.35 + 0.6 * ck), 32)
        }
        for (let i = 0; i < 6; i++) {
          const th = i * 1.047 + t * 0.7, ph = (t * 2.2 + i * 0.37) % 1
          P.copy(M).addScaledVector(S, Math.cos(th) * 4 * k * (1 - ph)).addScaledVector(UP, Math.sin(th) * 4 * k * (1 - ph)).addScaledVector(aim, -1.2 * k * (1 - ph))
          Q.copy(P).lerp(M, 0.35)
          seg(c, P, Q, 0.12 * k, 0.7, 1.2, 1.9, ph * (0.35 + 0.6 * ck))
        }
        for (const [i, a] of [5.3, 5.58, 5.82].entries()) {
          const kk = kick(t, a, 0.25)
          if (kk > 0) { dot(c, M, (2.6 + i * 1.3) * k * kk, 1.4, 1.8, 2.2, kk); circle(c, M, aim, (0.7 + 0.4 * i) * k * (1 + (1 - kk) * 1.4), 0.09 * k, 0.9, 1.4, 2.0, kk, 32) }
          c.once(`pulse${i}`, a, () => { c.fx.shake = Math.max(c.fx.shake, 0.18 + i * 0.1); c.fx.flash = Math.max(c.fx.flash, 0.04 + i * 0.03); c.sound('strike.segment') })
        }
      } else {
        // 8 THE CRAWL: close on the gap between muzzle and chest; the bolt creeps across the last metre
        const M0 = c.v('M0')
        const k2 = win(t, SLOW, SNAP)
        const mid = Q.copy(M0).lerp(T, 0.5)
        orbit(c.cam.pos, c, mid, lerp(-0.32, 0.28, eIO(k2)), 15, 0.6); c.cam.target.copy(mid)
        c.cam.fov = t < SNAP ? lerp(40, 33, k2) : lerp(33, 27, win(t, SNAP, HIT)); c.cam.roll = lerp(0.06, -0.04, k2)
        const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.4, 0.22) + 0.9 * kick(t, SLOW + 0.72, 0.18)
        c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
        c.once('slow', SLOW, () => c.sound('strike.windup'))
        if (c.braced) {
          c.once('guard', SLOW + 0.3, () => c.playTarget('guard'))
          if (t > SLOW + 0.3) c.tgt?.model.update?.(c.dt * 0.6)
        }
      }
      // the shot: off the muzzle fast, then the crawl, then the snap
      c.once('fire', FIRE, () => {
        c.v('M0').copy(M)
        c.fx.flash = Math.max(c.fx.flash, 0.2); c.fx.shake = Math.max(c.fx.shake, 0.7); c.fx.chroma = 1
        c.sound('weapon.beam')
      })
      if (t >= FIRE) {
        const M0 = c.v('M0')
        const bd = U.copy(T).sub(M0).normalize()
        const bk = t < SLOW ? 0.55 * eOut(win(t, FIRE, SLOW)) : t < SNAP ? 0.55 + 0.4 * win(t, SLOW, SNAP) : 0.95 + 0.05 * eIn(win(t, SNAP, HIT))
        const head = P.copy(M0).lerp(T, bk)
        const kf = kick(t, FIRE, 0.3)
        // the muzzle flash dies off; only a faint glow stays on the muzzle through the crawl
        dot(c, M0, (1.6 + 5 * kf) * k, 1.0, 1.5, 2.2, 0.2 + 0.8 * kf)
        circle(c, M0, bd, (0.8 + 2.2 * (1 - kf)) * k, 0.1 * k, 0.9, 1.4, 2.0, kf, 32)
        // the bolt: a short, hard dart of light, its tail a few lengths long and tapering to nothing (a bolt in flight,
        // not a beam tied to the muzzle)
        const tl = Math.min(M0.distanceTo(head), (t < SLOW ? 2.6 : 2.0) * k)
        V.copy(head).addScaledVector(bd, -tl)
        seg(c, V, head, 0.04 * k, 0.5, 1.0, 1.9, 0.75, 0.75 * k)
        seg(c, V, head, 0.015 * k, 1.9, 2.1, 2.4, 1, 0.24 * k)
        dot(c, head, 1.4 * k, 1.0, 1.5, 2.2, 0.9); dot(c, head, 0.5 * k, 2.0, 2.2, 2.4, 1)
        if (t >= SLOW) {
          // ripples in the air ahead of the bolt, and the last glint
          for (const a of [SLOW + 0.15, SLOW + 0.5]) {
            const rk = win(t, a, a + 0.45)
            if (rk > 0 && rk < 1) circle(c, Q.copy(head).addScaledVector(bd, 0.6 * k), bd, (0.4 + 2.2 * rk) * k, 0.07 * k, 0.7, 1.2, 1.8, 1 - rk, 32)
          }
          star(c, head, 5 * k, 1, 1, 1, kick(t, SNAP - 0.1, 0.12))
        }
      }
    }

    // ---- the hit: the world restarts at once ----
    if (t >= HIT && t < BACK) {
      if (t < AFTER) {
        // 9 RESTART: a slow orbit round the pair while colour floods back and the afterimages burst
        const mid = Q.copy(p).lerp(Tg, 0.5)
        const a = lerp(-0.35, 0.3, eOut(win(t, HIT, AFTER)))
        orbit(c.cam.pos, c, mid, a, 26, 2); c.cam.target.copy(mid).setY(H.y + 4 * k)
        c.cam.fov = 38; c.cam.roll = 0.03
      } else {
        // 10 STILL STANDING: low in front of Zero, rifle still levelled, the target burning behind the shards
        const k2 = win(t, AFTER, BACK)
        at(c.cam.pos, c, p, -5, 17, 2.2); c.cam.target.copy(p).lerp(Tg, 0.45).setY(H.y + 4.4 * k)
        c.cam.fov = lerp(40, 36, eIO(k2)); c.cam.roll = -0.03
      }
      c.look.world = t < HIT + 0.07 ? STOP : t < HIT + 0.55 ? 0.35 : 1
      c.look.invert = t < HIT + 0.05 ? 1 : 0
      // colour floods back at once (no warm cast: with the flash on top it read beige)
      c.look.desat = 0.78 * (1 - win(t, HIT + 0.03, HIT + 0.1)); c.look.tint = null
    } else if (t >= BACK) {
      // 11 HOME: one last blink back to its spot; the afterimage at the target breaks a beat later
      const k2 = win(t, BACK, END)
      at(c.cam.pos, c, H, 14, 9, 1.6); at(c.cam.target, c, H, 0, 0, 4.4)
      c.cam.fov = lerp(40, 37, eIO(k2)); c.cam.roll = 0.04
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      // the arrival star, smaller and quicker than mid-film: this camera is close, and a full one would cover the machine
      star(c, P.copy(H).setY(H.y + 4.6 * k), 4 * k, 0.8, 1.2, 1.6, 0.7 * (1 - win(t, BACK + 0.03, BACK + 0.22)))
      motes(c, P.copy(H).setY(H.y + 6 * k), 1, 5, 0.8, 1.2, 1.7, { vy: -1, life: 1.2, size: 0.4 })
    }
    c.once('hit', HIT, () => {
      const M0 = c.v('M0')
      c.land(M0)
      const s = c.power
      for (const g of live.ghosts) burst(c, g)
      // the wings and the stopped air go in one burst
      const wr = c.v('wroot')
      for (let i = 0; i < c.fx.n(24); i++) c.fx.add.emit({ x: wr.x + R.sym(10 * k), y: wr.y + R.range(0, 10 * k), z: wr.z + R.sym(3 * k), vx: R.sym(12), vy: R.range(-3, 9), vz: R.sym(12), life: R.range(0.7, 1.4), size0: 0.7, size1: 0.1, r0: 0.8, g0: 1.3, b0: 2.0, a0: 1, drag: 1.2, gravity: 5, spin: R.sym(5) })
      // the bolt goes through and out the back
      c.fx.beam(M0, P.copy(T).addScaledVector(F, 60 * k).setY(T.y + 1.5 * k), 0.7, 1.3, 2.0, 1.2 * s, 0.12)
      pop(c, T, 1.5 * s)
      c.fx.ring(P.set(T.x, 0.3, T.z), 0xdff8ff, 2, 40 * s, 0.7, 1)
      c.fx.ring(P.set(T.x, 0.3, T.z), 0x9fe8ff, 1, 24 * s, 0.5, 0.9)
      c.fx.ring(P.set(H.x, 0.3, H.z).lerp(Tg, 0.5), 0xdff8ff, 4, 70 * k, 0.8, 0.6)
      c.fx.sparks(T, 50, 0.9, 1.4, 2.0, 18, 0.9, 0.26)
      if (c.timing === 'perfect') c.fx.after(0.12, () => { c.fx.ring(P.set(T.x, T.y, T.z), 0xffe6a0, 2, 18 * s, 0.4, 1, T.y); c.fx.glow(T, 7, 1.6, 1.4, 0.8, 0.14, 1) })
      c.fx.flash = Math.max(c.fx.flash, 0.2); c.fx.shake = Math.max(c.fx.shake, 1.4 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
    })
    c.once('late', HIT + 0.45, () => {
      // a kill still blows up with smoke; otherwise a clean burst, so the target is clear for the ending shot
      if (c.kill) c.fx.explosion(T, 3.2); else pop(c, T, 1.1 * c.power)
      c.fx.debrisSpray(T, c.kill ? 40 : 18, 1.1)
      c.fx.shake = Math.max(c.fx.shake, c.kill ? 1.1 : 0.5); c.fx.flash = Math.max(c.fx.flash, c.kill ? 0.2 : 0.06)
    })
    // shards of light settle over both (paced to the world speed, so the slow motion does not pile them up)
    if (t >= HIT && R.next() < c.look.world) motes(c, Q.copy(H).lerp(Tg, 0.6).setY(H.y + 14 * k), 1, 14, 0.8, 1.2, 1.8, { vy: -2, life: 2, size: 0.5, drift: 1.4 })
    c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, AFTER + 0.1, AFTER + 0.25))
    c.push.copy(F).multiplyScalar(3.4 * c.power * (t >= HIT ? 1 : 0) * (1 - kick(t, HIT, 0.5)) * (1 - win(t, HIT + 0.8, HIT + 1.2)))
    realDecay(c)
    // after the impact frame the flash dies in real time: the picture is back within about 0.15 s
    if (t - HIT >= c.dt && t < AFTER) { c.fx.flash *= Math.exp(-c.dt * 14); c.fx.chroma *= Math.exp(-c.dt * 6); unflash(c) }
    pin(c)
  },
}
