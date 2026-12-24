// ALBATROSS, "Long Shadow" (Concord brawler: a right wrist gun, a shield arm, a huge spread of rigid swept wings).
// Direction (docs/signatures/albatross.md): the wing-beat wave. It lifts a little off the floor and spreads its wings;
// a low sun rises behind it and its long shadow runs out across the field over the enemy. The wings charge from root
// to tip in three stages, feathers of light standing up along their edges; the wings lift, and one enormous downbeat
// sends a crescent wave of light and wind rolling out across the floor. The wave front crawls the last metres to the
// target in slow motion, the hit lifts and scatters everything it touches, and it settles with its wings folding.
import * as THREE from 'three'
import { R, canvasTex, LANE_W, LANE_Z } from '../util'
import type { Fx } from '../fx'
import { at, comms, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const BU = new THREE.Vector3(), BF = new THREE.Vector3(), BL = new THREE.Vector3(), E = new THREE.Euler()
const UP = new THREE.Vector3(0, 1, 0)
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3()
const NAME = 'Long Shadow'

// the beats (seconds)
const SUN = 0.8, SHADOW = 1.8, CHARGE = 2.6, STAGES = [2.75, 3.35, 3.95] as const, RAISE = 4.45, DOWN = 4.88, WAVE = 5.05
const SLOW = 6.35, SNAP = 7.1, HIT = 7.2, SCATTER = 8.4, END = 9.8
/** the crescent's half-angle (radians) and the wave wall's height, machine-relative */
const ARC = 0.95, WALL = 7
/** wing span (each side) and the charge's feathers per wing */
const SPAN = 8.5, FEATHERS = 9
const SUN_COL: [number, number, number] = [1.9, 1.45, 0.8]
/** the deck (machines hover above it) and its long edges: nothing of the wave is drawn out over the void */
const GY = 0.2, EDGE = LANE_Z + LANE_W / 2 - 0.5
const onDeck = (q: THREE.Vector3): boolean => Math.abs(q.z) < EDGE && Math.abs(q.x) < 100

function worldAt(t: number): number {
  if (t < RAISE) return 1
  if (t < DOWN) return 0.3
  if (t < SLOW) return 1
  if (t < SNAP) return 0.05
  if (t < HIT) return 1
  if (t < HIT + 0.08) return 0.02
  if (t < HIT + 0.6) return 0.3
  return 1
}

/** the wave front's distance from home: a fast roll, the crawl, the snap; past the target it rolls on and thins */
function waveR(c: SigCtx, t: number): number {
  const r0 = 4 * c.k, r1 = c.v('reach').x
  if (t < WAVE) return r0 * eOut(win(t, DOWN, WAVE))
  if (t < SLOW) { const x = win(t, WAVE, SLOW); return r0 + (r1 - r0) * 0.82 * (0.35 * x + 0.65 * eOut(x)) }
  if (t < SNAP) return r0 + (r1 - r0) * (0.82 + 0.14 * win(t, SLOW, SNAP))
  if (t < HIT) return r0 + (r1 - r0) * (0.96 + 0.04 * eIn(win(t, SNAP, HIT)))
  return r1 + c.v('clock').x * 14 * c.k
}

// ---- the long shadow: a dark silhouette laid on the floor (one per Fx, hidden whenever no sequence drives it) ----
interface Shade { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; lit: THREE.Mesh; litMat: THREE.MeshBasicMaterial; last: number }
const SHADES = new WeakMap<Fx, Shade>()
function shade(fx: Fx): Shade {
  let s = SHADES.get(fx)
  if (s) return s
  const tex = canvasTex(512, 256, (g, w, h) => {
    // a winged figure stretched long by a low sun: the feet at the left edge, the head near the right
    g.clearRect(0, 0, w, h)
    g.filter = 'blur(3px)'
    g.fillStyle = '#ffffff'
    const cy = h / 2
    g.beginPath()
    // two legs from the feet, the body, the wings swept back towards the feet, the head
    g.moveTo(6, cy - 22); g.lineTo(150, cy - 26); g.lineTo(250, cy - 34)
    g.lineTo(220, cy - 118); g.lineTo(318, cy - 122); g.lineTo(350, cy - 40)
    g.lineTo(420, cy - 30); g.lineTo(440, cy - 22); g.lineTo(500, cy - 14); g.lineTo(506, cy + 14); g.lineTo(440, cy + 22); g.lineTo(420, cy + 30)
    g.lineTo(350, cy + 40); g.lineTo(318, cy + 122); g.lineTo(220, cy + 118)
    g.lineTo(250, cy + 34); g.lineTo(150, cy + 26); g.lineTo(6, cy + 22)
    g.closePath(); g.fill()
    // feather notches along the wing edges
    g.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(222 + i * 18, cy - 116, 6, 16, 0.2, 0, 6.3); g.fill(); g.beginPath(); g.ellipse(222 + i * 18, cy + 116, 6, 16, -0.2, 0, 6.3); g.fill() }
    // fade towards the far end, as a long shadow does
    g.globalCompositeOperation = 'destination-in'; g.filter = 'none'
    const gr = g.createLinearGradient(0, 0, w, 0)
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.92)'); gr.addColorStop(1, 'rgba(0,0,0,0.6)')
    g.fillStyle = gr; g.fillRect(0, 0, w, h)
  }, false)
  const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2); geo.translate(0.5, 0, 0)
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, map: tex, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: false })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 3
  // the low sun's warm light lying along the floor ahead of it (the shadow is drawn over it, so it reads)
  const litTex = canvasTex(256, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w * 0.35, h / 2, 4, w * 0.35, h / 2, w * 0.62)
    gr.addColorStop(0, 'rgba(255,225,170,1)'); gr.addColorStop(0.5, 'rgba(255,205,140,0.5)'); gr.addColorStop(1, 'rgba(255,190,120,0)')
    g.fillStyle = gr; g.fillRect(0, 0, w, h)
  })
  const litGeo = new THREE.PlaneGeometry(1, 1); litGeo.rotateX(-Math.PI / 2); litGeo.translate(0.5, 0, 0)
  const litMat = new THREE.MeshBasicMaterial({ map: litTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false })
  const lit = new THREE.Mesh(litGeo, litMat)
  lit.visible = false; lit.frustumCulled = false; lit.renderOrder = 2
  s = { mesh, mat, lit, litMat, last: 0 }
  const ss = s
  // a sequence that stops early (a reset, a skipped film) must not leave the shadow lying on the field
  mesh.onBeforeRender = () => { if (performance.now() - ss.last > 400) { mesh.visible = false; lit.visible = false } }
  lit.onBeforeRender = mesh.onBeforeRender
  fx.group.add(lit, mesh)
  SHADES.set(fx, s)
  return s
}

/** the machine's own axes this frame (from the pose just written): up the body, forward out of the chest, to its right */
function axes(c: SigCtx): void {
  E.set(c.pose.roll, c.pose.yaw, c.pose.pitch, 'YZX')
  BU.set(0, 1, 0).applyEuler(E); BF.set(1, 0, 0).applyEuler(E); BL.set(0, 0, 1).applyEuler(E)
}

interface WingState { raise: number; charge: number; feathers: number; bright: number; spanK: number }
/** the wings of light laid over the real ones: the charged part bright gold-white, feathers standing on the edge.
 * Writes the root and tip of the camera-side wing into c.v('wr') / c.v('wt'). */
function wings(c: SigCtx, w: WingState, life: number): void {
  const k = c.k, p = c.pose.pos
  axes(c)
  const camSide = Math.sign(BL.dot(c.side)) || 1
  for (const s of [-1, 1]) {
    const root = P.copy(p).addScaledVector(BU, 6.2 * k).addScaledVector(BF, -1.2 * k).addScaledVector(BL, s * 1.4 * k).clone()
    const span = SPAN * w.spanK * k
    const dirW = V.copy(BL).multiplyScalar(s * Math.cos(w.raise)).addScaledVector(BU, Math.sin(w.raise))
    const tip = root.clone().addScaledVector(dirW, span).addScaledVector(BU, 0.22 * span).addScaledVector(BF, -0.34 * span)
    const trail = root.clone().addScaledVector(BU, -1.6 * k).addScaledVector(BF, -1.0 * k)
    if (s === camSide) { c.v('wr').copy(root); c.v('wt').copy(tip) }
    if (span < 0.3) continue
    const b = w.bright
    // the uncharged wing: a faint cyan edge
    c.fx.streaks.add({ a0: root, b0: tip, width: 0.7 * k, width1: 0.2 * k, life, r: 0.5 * b, g: 0.9 * b, b: 1.3 * b, alpha: 0.5 })
    c.fx.streaks.add({ a0: trail, b0: tip, width: 0.5 * k, width1: 0.15 * k, life, r: 0.4 * b, g: 0.7 * b, b: 1.1 * b, alpha: 0.4 })
    // the charged part, root out to the charge front
    if (w.charge > 0.01) {
      const front = root.clone().lerp(tip, w.charge)
      c.fx.streaks.add({ a0: root, b0: front, width: 1.8 * k, width1: 0.8 * k, life, r: SUN_COL[0] * b, g: SUN_COL[1] * b, b: SUN_COL[2] * b, alpha: 0.85 })
      c.fx.streaks.add({ a0: root, b0: front, width: 0.45 * k, life, r: 2.2 * b, g: 2.2 * b, b: 2.0 * b })
      c.fx.streaks.add({ a0: trail, b0: trail.clone().lerp(tip, w.charge), width: 1.0 * k, width1: 0.4 * k, life, r: SUN_COL[0] * 0.7 * b, g: SUN_COL[1] * 0.7 * b, b: SUN_COL[2] * 0.8 * b, alpha: 0.6 })
      c.fx.glow(front, (1.6 + 1.6 * w.charge) * k, 2.0 * b, 1.7 * b, 1.1 * b, Math.max(life, 0.02), 1)
    }
    // feathers of light standing up along the edge where the charge has passed
    for (let i = 1; i <= FEATHERS; i++) {
      const f = i / (FEATHERS + 0.5)
      const up = Math.min(1, Math.max(0, (w.charge - f) * 6)) * w.feathers
      if (up <= 0.02) continue
      const base = root.clone().lerp(tip, f)
      const len = (1.4 + 2.6 * Math.sin(Math.PI * (0.25 + 0.6 * f))) * k * up
      const topP = base.clone().addScaledVector(BU, len).addScaledVector(dirW, 0.35 * len).addScaledVector(BF, -0.25 * len)
      c.fx.streaks.add({ a0: base, b0: topP, width: 0.6 * k, width1: 0.08 * k, life, r: SUN_COL[0] * 1.1 * b, g: SUN_COL[1] * 1.15 * b, b: SUN_COL[2] * 1.3 * b, alpha: 0.85, fadeEnds: false })
    }
  }
}

/** the low sun behind it, as a glare rather than a point: a wide warm veil over the sky, a soft halo, a hot white
 * core, a soft anamorphic band with a bright line through it, and slow rays that taper from the core. `world` is the
 * fx time scale: the glows live two or three frames so they overlap smoothly. A billboard's alpha counts twice under
 * additive blending, so a faint wide glow is made with full alpha and dim colour (low alpha makes it vanish), and
 * the sun's strength `a` scales the colour. Depth-tested, so the machine's body cuts into the glare. */
function sun(c: SigCtx, p: THREE.Vector3, a: number, world: number): void {
  if (a < 0.01) return
  const fx = c.fx, k = c.k
  const z = 0.6 + 0.4 * a, gl = 0.12 * Math.max(0.02, world), sl = 0.06 * Math.max(0.02, world)
  fx.glow(p, 210 * k * z, 1.25 * a, 0.72 * a, 0.3 * a, gl, 1)
  fx.glow(p, 86 * k * z, 2.6 * a, 1.7 * a, 0.75 * a, gl, 1)
  fx.glow(p, 32 * k * z, 4.0 * a, 3.0 * a, 1.8 * a, gl, 1)
  fx.glow(p, 12 * k * z, 6.0 * a, 5.6 * a, 4.8 * a, gl, 1)
  fx.glow(p, 5 * k * z, 6.0 * a, 6.0 * a, 6.0 * a, gl, 1)
  _f.copy(c.cam.target).sub(c.cam.pos).normalize()
  _r.crossVectors(_f, UP)
  if (_r.lengthSq() < 1e-3) _r.copy(c.side)
  _r.normalize(); _u.crossVectors(_r, _f).normalize()
  // the anamorphic band: a wide soft wash and a bright line through the core
  fx.streaks.add({ a0: p.clone().addScaledVector(_r, -80 * k * a), b0: p.clone().addScaledVector(_r, 80 * k * a), width: 5 * k * a, width1: 1.2 * k, life: sl, r: 1.1 * a, g: 0.7 * a, b: 0.32 * a, alpha: 0.3, fadeEnds: true })
  fx.streaks.add({ a0: p.clone().addScaledVector(_r, -55 * k * a), b0: p.clone().addScaledVector(_r, 55 * k * a), width: 0.9 * k * a, width1: 0.25 * k, life: sl, r: 2.0 * a, g: 1.6 * a, b: 1.0 * a, alpha: 0.8, fadeEnds: true })
  // rays from the core out, wide at the root and tapering, turning slowly
  for (let i = 0; i < 8; i++) {
    const th = c.t * 0.18 + (i * Math.PI) / 4 + 0.2
    const len = (i % 2 === 0 ? 30 : 18) * k * a
    W.copy(_r).multiplyScalar(Math.cos(th)).addScaledVector(_u, Math.sin(th)).multiplyScalar(len)
    fx.streaks.add({ a0: p.clone().addScaledVector(W, 0.05), b0: p.clone().add(W), width: 2.2 * k * a, width1: 0.1 * k, life: sl, r: 1.5 * a, g: 1.1 * a, b: 0.55 * a, alpha: 0.32, fadeEnds: false })
  }
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Line holds.'
  if (o.braced) return 'Still up? Fine.'
  if (o.timing === 'perfect') return 'Swept clean.'
  if (o.timing === 'good') return 'They felt that.'
  return 'Hm. Again, slower.'
}

export const albatross: SignatureDef = {
  chassis: 'albatross',
  label: 'Wing-Beat Wave',
  duration: END,
  hitAt: HIT,
  duel: { gap: 30 },
  lines: o => [
    { at: 0.3, text: 'Wings open. Hold here.', side: 'l', pos: 'bottom' },
    { at: 2.5, text: 'Nothing gets past.', side: 'r', pos: 'bottom' },
    { at: RAISE + 0.15, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.55, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, k = c.k
    const world = worldAt(t)
    const fl = (x: number): number => x * Math.max(0.02, world)
    const Tg = c.v('Tg').set(T.x, H.y, T.z)
    const dist = Math.hypot(Tg.x - H.x, Tg.z - H.z)
    c.v('reach').x = Math.max(6 * k, dist - 1.8 * k)
    const clock = c.v('clock')
    if (t >= HIT) clock.x += c.dt * Math.max(world, 0.02)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = [1.08, 1.0, 0.9]; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = world
    c.push.set(0, 0, 0)

    c.title.text = c.name || NAME; c.title.sub = 'ALBATROSS'; c.title.style = 'sky'; c.title.color = '#8fe6ff'
    c.title.k = eOut3(win(t, 0.12, 0.34)); c.title.a = 1 - win(t, 1.6, 1.8)
    comms(c, albatross.lines(c))

    // ---- the body: a low hover, the lift before the beat, the dip of the downbeat, the settle ----
    const hover = 1.4 * eIO(win(t, 0.1, SUN)) * (1 - eIO(win(t, SCATTER + 0.2, SCATTER + 1.0)))
    const lift = 1.8 * eIO(win(t, RAISE, DOWN)) * (1 - eIO(win(t, DOWN, DOWN + 0.12)))
    const dip = 1.3 * kick(t, DOWN + 0.05, 0.5)
    p.copy(H); p.y += (hover + lift - dip) * k + Math.sin(t * 2.2) * 0.12 * k * win(t, 0.3, 1)
    c.pose.pitch = 0.1 * eIO(win(t, RAISE, DOWN)) * (1 - win(t, DOWN, DOWN + 0.1)) - 0.18 * kick(t, DOWN + 0.03, 0.5)
    c.once('land', SCATTER + 1.0, () => { dust(c, H, 12, 0.7); c.sound('launch.land') })

    // ---- the wings of light ----
    const stageN = STAGES.filter(a => t >= a).length
    let charge = 0
    for (const [i, a] of STAGES.entries()) if (t >= a) charge = Math.max(charge, (i + eOut(win(t, a, a + 0.22))) / 3)
    const fold = eIO(win(t, SCATTER + 0.5, END - 0.2))
    const raise = t < RAISE ? 0.12 * eIO(win(t, 0.2, SUN)) : t < DOWN ? lerp(0.12, 0.85, eOut(win(t, RAISE, DOWN))) : lerp(0.85, -0.55, eIn(win(t, DOWN, DOWN + 0.1))) * (1 - eIO(win(t, DOWN + 0.3, DOWN + 1.0))) + 0.12 * eIO(win(t, DOWN + 0.3, DOWN + 1.0)) * (1 - fold)
    const spread = eOut(win(t, 0.15, SUN + 0.2)) * (1 - 0.85 * fold)
    const spent = t > DOWN + 0.1 ? 1 - 0.75 * win(t, DOWN + 0.1, DOWN + 0.8) : 1
    const bright = (0.9 + 0.25 * stageN + 0.6 * kick(t, STAGES[0], 0.3) + 0.8 * kick(t, STAGES[1], 0.3) + 1.0 * kick(t, STAGES[2], 0.3) + 1.2 * kick(t, DOWN, 0.4)) * spent
    wings(c, { raise, charge: charge * spent, feathers: t < SCATTER ? 1 : 1 - fold, bright, spanK: Math.max(0.02, spread) }, fl(0.06))
    const wr = c.v('wr'), wt = c.v('wt')

    // ---- the low sun behind it, and the long shadow it throws over the enemy ----
    const sunA = eOut(win(t, SUN, SHADOW)) * (1 - 0.5 * win(t, DOWN, WAVE)) * (1 - eIO(win(t, SCATTER, END - 0.3)))
    const glare = t < SHADOW ? 1 : 0.6
    // low behind it, on the line from the sun shot's lens past its head (out over the deck edge, in front of the
    // carriers), so from in front it climbs up out from behind its shoulders and it stands dark against it
    at(Q, c, H, 20, 6, 1.0)
    const sunP = c.v('sun').copy(H).setY(H.y + lerp(3.5, 10.5, eOut(win(t, SUN, SHADOW + 0.4))) * k).sub(Q).multiplyScalar(2.3).add(Q).addScaledVector(S, -3 * k)
    sun(c, sunP, sunA * glare, world)
    if (sunA > 0.02) { P.copy(H).addScaledVector(F, -9 * k).setY(H.y + 8 * k); c.fx.pulse(P, 0xffcf8a, 22 * sunA, 0.12) }
    {
      const sh = shade(c.fx)
      // the head of the shadow falls just past the target
      const len = (dist / 0.86) * eOut(win(t, SUN + 0.3, SHADOW + 0.6)) * (1 - 0.6 * eIO(win(t, SCATTER, END - 0.2)))
      const a = 0.95 * win(t, SUN + 0.2, SUN + 0.6) * (1 - win(t, END - 0.6, END - 0.15))
      sh.last = performance.now()
      sh.mesh.visible = len > 0.5 && a > 0.01
      sh.mesh.position.set(H.x, 0.12, H.z)
      sh.mesh.rotation.set(0, c.yaw, 0)
      sh.mesh.scale.set(Math.max(0.01, len), 1, (20 + 2 * Math.sin(t * 1.3)) * k * Math.max(0.3, spread))
      sh.mat.opacity = a
      sh.lit.visible = sh.mesh.visible
      sh.lit.position.set(H.x, 0.1, H.z).addScaledVector(F, -6 * k)
      sh.lit.rotation.set(0, c.yaw, 0)
      sh.lit.scale.set(dist + 30 * k, 1, 46 * k)
      sh.litMat.opacity = 0.2 * sunA * (t < DOWN ? 1 : 1 - 0.5 * win(t, DOWN, WAVE))
    }

    // ---- the wave: a crescent wall of light and wind rolling out from it across the floor ----
    if (t >= DOWN) {
      const r = waveR(c, t)
      const after = t >= HIT ? clock.x : 0
      // after the hit it drops to half at once (so the frame comes back from the flash), then thins as it rolls on
      const fade = (t < WAVE ? win(t, DOWN, WAVE) : 1) * (1 - eIn(Math.min(1, after / 1.1))) * (1 - 0.55 * win(t, HIT, HIT + 0.15))
      if (fade > 0.01) {
        // a sheet of light: bands from a bright foot line to a crest that leans forward, segment by segment along the arc
        const ss = Math.sqrt(c.power), M = 28, L = 6
        const grow = t < WAVE ? eOut(win(t, DOWN, WAVE)) : 1
        const base: THREE.Vector3[] = [], dirs: THREE.Vector3[] = [], hs: number[] = [], ok: boolean[] = []
        for (let i = 0; i <= M; i++) {
          const th = -ARC + (2 * ARC * i) / M, e = th / ARC
          const d = new THREE.Vector3().copy(F).multiplyScalar(Math.cos(th)).addScaledVector(S, Math.sin(th))
          const b0 = H.clone().addScaledVector(d, r).setY(GY)
          dirs.push(d); base.push(b0); ok.push(onDeck(b0))
          hs.push(WALL * k * ss * grow * Math.pow(Math.max(0, 1 - e * e), 0.6) * (0.94 + 0.06 * Math.sin(t * 5 + i * 0.6)))
        }
        const at2 = (i: number, f: number): THREE.Vector3 => base[i]!.clone().addScaledVector(dirs[i]!, 1.9 * k * f * f).setY(GY + hs[i]! * f)
        for (let i = 0; i < M; i++) {
          if (!ok[i] || !ok[i + 1]) continue
          const mid = 1 - Math.abs((i + 0.5) / M * 2 - 1)
          for (let j = 0; j <= L; j++) {
            const f = j / L, crest = j === L
            const w = crest ? 0.8 * k : j === 0 ? 1.2 * k : ((hs[i]! + hs[i + 1]!) / 2 / L) * 1.4
            const br = crest ? 2.1 * fade : j === 0 ? 1.4 * fade : (0.3 + 0.3 * f) * fade
            c.fx.streaks.add({ a0: at2(i, f), b0: at2(i + 1, f), width: Math.max(0.2, w), life: fl(0.06), r: (crest ? 1.05 : SUN_COL[0]) * br, g: (crest ? 1.0 : SUN_COL[1]) * br, b: (crest ? 0.9 : SUN_COL[2] + 0.4 * mid) * br, alpha: crest || j === 0 ? 1 : 0.65 })
          }
          // spray torn off the crest, and the wind running out along the floor behind the front
          if (R.next() < 0.18) {
            const a0 = at2(i, 1)
            c.fx.streaks.add({ a0, b0: a0.clone().addScaledVector(dirs[i]!, 1.5 * k).setY(a0.y + 1.2 * k), a1: a0.clone().addScaledVector(dirs[i]!, 3 * k).setY(a0.y + 2.5 * k), b1: a0.clone().addScaledVector(dirs[i]!, 5 * k).setY(a0.y + 3 * k), width: 0.35 * k, life: fl(0.3), r: 1.8 * fade, g: 1.6 * fade, b: 1.3 * fade, alpha: 0.7, fadeEnds: true })
          }
          if (R.next() < 0.3) {
            const a0 = H.clone().addScaledVector(dirs[i]!, r - (3 + R.next() * 6) * k).setY(GY + 0.3 + R.next() * 1.2 * k)
            if (onDeck(a0)) c.fx.streaks.add({ a0, b0: a0.clone().addScaledVector(dirs[i]!, 3 * k), a1: a0.clone().addScaledVector(dirs[i]!, 4 * k), b1: a0.clone().addScaledVector(dirs[i]!, 8 * k), width: 0.3 * k, life: fl(0.25), r: 1.3 * fade, g: 1.4 * fade, b: 1.6 * fade, alpha: 0.6, fadeEnds: true })
          }
        }
        // dust torn up along the foot of the wave
        if (c.fx.q.smoke && t < HIT + 0.8) for (let i = 0; i < c.fx.n(3); i++) {
          const th = R.sym(ARC); V.copy(F).multiplyScalar(Math.cos(th)).addScaledVector(S, Math.sin(th))
          P.copy(H).addScaledVector(V, r).setY(GY + 0.4)
          if (onDeck(P)) c.fx.smoke.emit({ x: P.x, y: P.y, z: P.z, vx: V.x * 8 + R.sym(2), vy: R.range(2, 6), vz: V.z * 8 + R.sym(2), life: R.range(0.9, 1.5), size0: 2.2, size1: 6, r0: 0.5, g0: 0.45, b0: 0.38, a0: 0.45, drag: 2.0, spin: R.sym(1) })
        }
        motes(c, P.copy(H).addScaledVector(F, r).setY(GY + 4 * k), 1, 8 * k, 1.8, 1.4, 0.8, { vy: 3, life: 1.0, size: 0.5, drift: 4 })
      }
    }

    // ---- the beats and the cameras ----
    if (t < SUN) {
      // 1 OPENING: low behind its shoulder, the enemy far off past its wing; it lifts off the floor and the wings open
      const kk = win(t, 0, SUN)
      at(c.cam.pos, c, H, -15, 11, 1.4); at(c.cam.target, c, H, 9, 0, 5.2)
      c.cam.fov = lerp(44, 40, eIO(kk)); c.cam.roll = -0.05
      c.once('open', 0.04, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0xffd8a0, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
      c.once('lift', 0.15, () => { dust(c, H, 16, 0.9); c.sound('launch.whoosh') })
      if (R.next() < 0.5) dust(c, H, 6, 0.15)
    } else if (t < SHADOW) {
      // 2 THE SUN: low in front of it, looking back; the sun climbs behind it and it stands black against the glare
      const kk = win(t, SUN, SHADOW)
      at(c.cam.pos, c, H, 20, 6, 1.0); at(c.cam.target, c, H, 0, 0, lerp(5, 6.5, eIO(kk)))
      c.cam.fov = lerp(42, 38, eIO(kk)); c.cam.roll = 0.03
      c.look.tint = [1.16, 1.0, 0.82]; c.look.lines = 0.2 * kk
      c.once('sunrise', SUN + 0.25, () => { c.fx.flash = Math.max(c.fx.flash, 0.06); c.sound('ability') })
    } else if (t < CHARGE) {
      // 3 THE SHADOW: high over its shoulder, down the field; the shadow runs out across the floor and over the enemy
      const kk = win(t, SHADOW, CHARGE)
      at(c.cam.pos, c, H, lerp(-15, -12, kk), 6, lerp(12, 14, kk)); c.cam.target.copy(H).lerp(Tg, 0.42).setY(2 * k)
      c.cam.fov = 50; c.cam.roll = -0.04
      c.look.tint = [1.12, 1.0, 0.86]
      c.once('shadow-reach', SHADOW + 0.5, () => { c.fx.ring(P.set(T.x, GY, T.z), 0x302010, 2, 8 * k, 0.5, 0.3); c.sound('status.mark') })
    } else if (t < RAISE) {
      // 4 THE CHARGE, THREE STAGES: root, middle, tip; each a burst of light at the charge front and feathers rising
      const kk = win(t, CHARGE, RAISE)
      axes(c)
      if (t < 3.2) {
        // tight on the camera-side wing root, from behind and above
        c.cam.pos.copy(wr).addScaledVector(BF, -10 * k).addScaledVector(BU, 3 * k).addScaledVector(c.side, 3 * k)
        c.cam.target.copy(wr).lerp(wt, 0.3)
        c.cam.fov = 40; c.cam.roll = 0.06
      } else if (t < 3.8) {
        // pulling out along the wing as the charge runs to the middle
        const u = eIO(win(t, 3.2, 3.8))
        c.cam.pos.copy(wr).lerp(wt, 0.15 + 0.55 * u).addScaledVector(BF, -12 * k).addScaledVector(BU, 4 * k).addScaledVector(c.side, 4 * k)
        c.cam.target.copy(wr).lerp(wt, 0.45 + 0.4 * u)
        c.cam.fov = 42; c.cam.roll = -0.04
      } else {
        // wide and low in front: the whole spread alight against the sun
        at(c.cam.pos, c, H, 24, 7, 1.2); at(c.cam.target, c, H, 0, 0, 7.5)
        c.cam.fov = lerp(52, 48, win(t, 3.8, RAISE)); c.cam.roll = 0.02
      }
      c.look.tint = [1.12, 1.0, 0.85]; c.look.lines = 0.2 + 0.4 * kk
      for (const [i, a] of STAGES.entries()) {
        c.once(`stage${i}`, a, () => {
          const f = (i + 1) / 3
          P.copy(wr).lerp(wt, f)
          c.fx.glow(P, (2 + i) * k, 2.2, 1.8, 1.1, 0.3, 1)
          c.fx.sparks(P, 16 + i * 10, 1.9, 1.5, 0.8, 10, 0.5, 0.18)
          glint(c, P, 1.6 + i * 0.8, 1.4, 1.2, 0.8, 0.35)
          c.fx.ring(Q.set(H.x, GY + 0.1, H.z), 0xffd8a0, 3, (12 + i * 8) * k, 0.55, 0.8)
          dust(c, H, 10 + i * 6, 0.5 + i * 0.3)
          c.fx.flash = Math.max(c.fx.flash, 0.05 + i * 0.04); c.fx.shake = Math.max(c.fx.shake, 0.25 + i * 0.18)
          c.sound(i === 2 ? 'barrier.up' : 'strike.segment')
        })
      }
    } else if (t < WAVE) {
      // 5 THE LIFT and 6 THE DOWNBEAT: low in front looking up as the wings rise; wide from the flank as they come down
      if (t < DOWN) {
        const kk = win(t, RAISE, DOWN)
        at(c.cam.pos, c, H, 17, 9, 0.6); at(c.cam.target, c, H, 0, 0, lerp(7, 8.5, eIO(kk)))
        c.cam.fov = lerp(50, 44, eIO(kk)); c.cam.roll = 0.05
        c.look.desat = 0.2; c.look.tint = [1.15, 1.0, 0.82]; c.look.lines = 0.4 + 0.5 * kk
        c.once('lift-beat', RAISE + 0.05, () => { c.fx.glow(P.copy(H).setY(H.y + 7 * k), 10 * k, 2, 1.7, 1.1, 0.3, 1); c.sound('weapon.shield') })
      } else {
        at(c.cam.pos, c, H, 8, 34, 4); at(c.cam.target, c, H, 9, 0, 4)
        c.cam.fov = 44; c.cam.roll = 0
        c.look.tint = [1.12, 1.0, 0.86]; c.look.lines = 1
      }
      c.once('beat', DOWN, () => {
        dust(c, H, 44, 1.8); c.fx.ring(P.set(H.x, GY, H.z), 0xffffff, 3, 46 * k, 0.7, 1); c.fx.ring(P, 0xffc070, 2, 30 * k, 0.9, 0.9)
        c.fx.debrisSpray(P.copy(H).setY(GY + 0.4), 26, 1.0)
        c.fx.glow(P.copy(H).setY(H.y + 6 * k), 18 * k, 2.2, 1.9, 1.3, 0.25, 1)
        c.fx.flash = Math.max(c.fx.flash, 0.35); c.fx.shake = Math.max(c.fx.shake, 1.4); c.fx.chroma = 1
        c.play('melee')
        c.sound('weapon.howitzer')
      })
    } else if (t < HIT) {
      const r = waveR(c, t)
      if (t < SLOW) {
        // 7 THE WAVE
        const kk = win(t, WAVE, SLOW)
        // high behind it and well up, following: it opens with the whole machine small at the bottom middle of the frame
        // (clear of the wings, and a little right of centre, clear of the shout box at the lower left), then sinks and
        // pushes on over it as the crescent rolls away over the floor towards the target
        c.cam.pos.copy(H).addScaledVector(F, -15 * k + 0.6 * r).addScaledVector(S, -1.5 * k); c.cam.pos.y = lerp(19, 10, eIO(kk)) * k
        c.cam.target.copy(H).addScaledVector(F, r + 6 * k).setY(1.5 * k)
        c.cam.fov = lerp(54, 48, kk); c.cam.roll = -0.03
        c.look.lines = 0.9; c.look.tint = [1.12, 1.0, 0.86]
        c.fx.shake = Math.max(c.fx.shake, 0.2)
        c.once('roll', WAVE, () => c.sound('launch.whoosh'))
      } else {
        // 8 THE CRAWL: on the floor beside the target; the front inches up to it, the dust it threw hanging in the air
        const k2 = win(t, SLOW, HIT)
        const mid = P.copy(Tg).addScaledVector(F, -4 * k)
        c.cam.pos.copy(mid).addScaledVector(S, lerp(26, 23, k2) * k).addScaledVector(F, lerp(-6, 1, eIO(k2)) * k); c.cam.pos.y = H.y + 1.6 * k
        c.cam.target.copy(mid).setY(H.y + 4.5 * k)
        c.cam.fov = t < SNAP ? lerp(44, 38, win(t, SLOW, SNAP)) : lerp(38, 32, win(t, SNAP, HIT)); c.cam.roll = lerp(0.05, -0.03, k2)
        c.look.desat = 0.45; c.look.tint = [1.1, 0.98, 0.88]
        const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.4, 0.22) + 0.9 * kick(t, SLOW + 0.75, 0.18)
        c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.24 + 0.12 * beat
        c.once('slow', SLOW, () => c.sound('strike.windup'))
        for (const a of [SLOW + 0.25, SLOW + 0.55]) c.once(`ripple${a}`, a, () => c.fx.ring(P.copy(H).addScaledVector(F, waveR(c, a) + 1 * k).setY(GY + 0.1), 0xffe0b0, 0.5, 6 * k, 0.6, 0.5))
        c.once('last-glint', SNAP - 0.12, () => { glint(c, P.copy(H).addScaledVector(F, r + 1.6 * k).setY(H.y + WALL * k * 0.9), 7, 1.4, 1.2, 0.9, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
        if (c.braced) c.once('guard', SLOW + 0.3, () => c.playTarget('guard'))
        if (t >= SNAP) c.look.lines = 1
      }
    } else {
      // 9 THE SCATTER: the wave goes through; the target and the floor round it are lifted and thrown
      if (t < SCATTER) {
        const kk = win(t, HIT, SCATTER)
        const mid = P.copy(Tg).addScaledVector(F, -3 * k)
        c.cam.pos.copy(mid).addScaledVector(S, lerp(28, 36, eOut(kk)) * k).addScaledVector(F, lerp(-2, -10, eOut(kk)) * k); c.cam.pos.y = H.y + lerp(2, 4, kk) * k
        c.cam.target.copy(mid).setY(H.y + lerp(5, 6, kk) * k)
        c.cam.fov = 40; c.cam.roll = 0.03
      } else {
        // 10 THE SETTLE: in front of it again; it sinks back to the floor and the wings fold, the sun going down behind
        const kk = win(t, SCATTER, END)
        at(c.cam.pos, c, H, 21, 9, 2.0); at(c.cam.target, c, H, 0, 0, lerp(6, 4.8, eIO(kk)))
        c.cam.fov = lerp(42, 36, eIO(kk)); c.cam.roll = -0.02
        c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
        if (t < SCATTER + 1) motes(c, P.copy(wt).lerp(wr, R.next()), 1, 1.5, 1.9, 1.5, 0.9, { vy: -2, life: 1.4, size: 0.45, gravity: 3 })
      }
      c.look.invert = t < HIT + 0.05 ? 1 : 0
      c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, SCATTER + 0.1, SCATTER + 0.25))
      c.once('hit', HIT, () => {
        c.land(P.copy(H).setY(H.y + 6 * k))
        const s = c.power
        c.fx.explosion(T, 1.5 * s)
        c.fx.ring(P.set(T.x, GY + 0.1, T.z), 0xffffff, 2, 30 * s, 0.6, 1)
        c.fx.ring(P.set(T.x, GY + 0.1, T.z), 0xffc070, 1, 18 * s, 0.7, 0.9)
        c.fx.glow(T, 8 * k, 2.2, 1.9, 1.3, 0.25, 1)
        c.fx.flash = Math.max(c.fx.flash, 0.24); c.fx.shake = Math.max(c.fx.shake, 1.35 * s); c.fx.chroma = 1
        // everything the wave touched is lifted: grit, chunks of the floor and dust all along the crescent
        const rr = c.v('reach').x
        for (let i = 0; i < 9; i++) {
          const th = -ARC + (2 * ARC * i) / 8
          const q = H.clone().addScaledVector(V.copy(F).multiplyScalar(Math.cos(th)).addScaledVector(S, Math.sin(th)), rr + R.sym(1.5 * k)).setY(GY + 0.2)
          c.fx.after(0.02 + Math.abs(th) * 0.12, () => {
            c.fx.debrisSpray(q, 10, 0.9)
            if (c.fx.q.smoke) for (let j = 0; j < c.fx.n(5); j++) c.fx.smoke.emit({ x: q.x + R.sym(1.5), y: q.y, z: q.z + R.sym(1.5), vx: F.x * R.range(3, 9) + R.sym(2), vy: R.range(6, 14), vz: F.z * R.range(3, 9) + R.sym(2), life: R.range(1.2, 2.0), size0: 0.7, size1: 0.5, r0: 0.22, g0: 0.2, b0: 0.18, a0: 0.95, drag: 0.5, gravity: 20, spin: R.sym(4) })
            dust(c, q, 7, 0.6)
          })
        }
        c.playTarget(c.braced ? 'guard' : 'hit')
        c.sound('weapon.howitzer.impact')
      })
      if (c.kill) c.once('kill-burst', HIT + 0.5, () => { c.fx.explosion(T, 3.6); c.fx.shake = Math.max(c.fx.shake, 1.0); c.fx.flash = Math.max(c.fx.flash, 0.15) })
      if (c.timing === 'perfect') c.once('perfect-gust', HIT + 0.25, () => {
        // a perfect beat: the wind behind the wave catches up, a second, golden crest through the target
        c.fx.ring(P.set(T.x, GY + 0.2, T.z), 0xffd060, 2, 36 * c.power, 0.8, 1)
        glint(c, P.copy(T).setY(T.y + 2 * k), 9, 1.8, 1.5, 0.8, 0.4)
      })
      // the target is lifted off the floor and thrown back, and comes down again
      const tau = clock.x
      const up = c.braced ? 0.35 : 1
      c.push.copy(F).multiplyScalar(4.2 * c.power * Math.min(1, tau / 0.5) * (1 - win(t, HIT + 1.2, HIT + 1.6)))
      c.push.y = 3.2 * k * c.power * up * Math.sin(Math.PI * Math.min(1, tau / 0.9))
    }
  },
}
