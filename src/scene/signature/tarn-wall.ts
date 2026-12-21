// TARN WALL, "Falling Wall" (Dominion brawler, the Warden's own machine: a tower shield on the left forearm, a right
// punch). Direction (docs/signatures/tarn-wall.md): it plants the tower shield and a wall of amber hard light rises
// out of the deck from it, block by block, out to both sides across the lane, in three stages: the footing, the
// courses, the battlements. The wall stands for a held beat between the two machines; then the Warden shoves and it
// topples forward like a fortress wall. Its shadow covers the target in slow motion, the top course lands on it, and
// the whole length of the wall comes down in one line of dust and light. The light runs back into the shield.
import * as THREE from 'three'
import { canvasTex, R } from '../util'
import { at, comms, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), S = new THREE.Vector3(), X = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)
const NAME = 'Last Wall'

// the beats (seconds)
const STAGE1 = 0.9, STAGE2 = 1.9, STAGE3 = 2.9, HOLD = 3.9, SHOVE = 4.72, FALL = 4.9, SLOW = 5.75, SNAP = 7.05, HIT = 7.15
const FLAT = HIT + 0.24, LINE = 8.3, END = 9.8

// ---- the wall: real geometry (instanced blocks of hard light) kept in the effects group while the film plays ----
interface Block { x: number; y: number; w: number; h: number; t0: number; stage: number }
interface Wall {
  group: THREE.Group; tilt: THREE.Group; blocks: THREE.InstancedMesh; mat: THREE.MeshBasicMaterial
  shadow: THREE.Mesh; shadowMat: THREE.MeshBasicMaterial; list: Block[]
  /** renders since the film last drew it: a film cut short hides it after a few */
  stale: number
  len: number; height: number; thick: number
}
let WALL: Wall | null = null
const MAXB = 96
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _col = new THREE.Color()

function makeWall(): Wall {
  const tex = canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    g.fillStyle = 'rgba(255,255,255,0.09)'; g.fillRect(0, 0, w, h)
    for (let y = 4; y < h; y += 8) { g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, y, w, 2) }
    g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6)
    g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 2; g.strokeRect(14, 14, w - 28, h - 28)
  })
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false })
  const blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, MAXB)
  blocks.frustumCulled = false; blocks.renderOrder = 19
  blocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  blocks.setColorAt(0, new THREE.Color(1, 1, 1))
  const shTex = canvasTex(64, 64, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h)
    gr.addColorStop(0, 'rgba(0,0,0,0.9)'); gr.addColorStop(0.8, 'rgba(0,0,0,0.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = gr; g.fillRect(0, 0, w, h)
    const gx = g.createLinearGradient(0, 0, w, 0)
    gx.addColorStop(0, 'rgba(0,0,0,1)'); gx.addColorStop(0.08, 'rgba(0,0,0,0)'); gx.addColorStop(0.92, 'rgba(0,0,0,0)'); gx.addColorStop(1, 'rgba(0,0,0,1)')
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = gx; g.fillRect(0, 0, w, h)
  })
  const shadowMat = new THREE.MeshBasicMaterial({ map: shTex, color: 0x000000, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  const shGeo = new THREE.PlaneGeometry(1, 1); shGeo.rotateX(-Math.PI / 2); shGeo.translate(0, 0, 0.5)
  const shadow = new THREE.Mesh(shGeo, shadowMat); shadow.renderOrder = 3; shadow.frustumCulled = false
  const group = new THREE.Group(), tilt = new THREE.Group()
  tilt.add(blocks); group.add(tilt, shadow)
  const w: Wall = { group, tilt, blocks, mat, shadow, shadowMat, list: [], stale: 0, len: 1, height: 1, thick: 1 }
  // a film that stops early (a reset, a forfeit) stops drawing it: hide it rather than leave it standing
  blocks.onBeforeRender = () => { if (++w.stale > 30) group.visible = false }
  return w
}

/** lay the courses out for this run: the footing and lower courses, the upper courses, the battlements */
function layout(w: Wall, len: number, height: number, thick: number): void {
  w.len = len; w.height = height; w.thick = thick; w.list.length = 0
  const courses = 6, mh = height * 0.13, ch = (height - mh) / courses, bl = len / 7
  for (let r = 0; r < courses; r++) {
    const stage = r < 2 ? 0 : r < 4 ? 1 : 2
    const off = r % 2 ? bl / 2 : 0
    const cuts: number[] = [-len / 2]
    for (let x = -len / 2 + off + (off ? 0 : bl); x < len / 2 - 0.01; x += bl) if (x > -len / 2 + 0.01) cuts.push(x)
    cuts.push(len / 2)
    const t0 = [STAGE1, STAGE2, STAGE3][stage]! + 0.08 + (r % 2) * 0.36
    for (let j = 0; j < cuts.length - 1; j++) {
      const a = cuts[j]!, b = cuts[j + 1]!, x = (a + b) / 2
      w.list.push({ x, y: r * ch + ch / 2, w: (b - a) - 0.06 * bl, h: ch * 0.92, t0: t0 + (Math.abs(x) / (len / 2)) * 0.32, stage })
    }
  }
  // battlements: merlons on every other slot of the top
  for (let j = 0; j < 7; j += 2) {
    const x = -len / 2 + bl * (j + 0.5)
    w.list.push({ x, y: height - mh / 2, w: bl * 0.8, h: mh, t0: STAGE3 + 0.78 + Math.abs(x) / (len / 2) * 0.1, stage: 2 })
  }
}

/** a blast with no smoke cloud: fireballs, sparks and a ground ring (fx.explosion's glow and smoke stacked on the
 * wall's light into a white frame) */
function blast(c: SigCtx, p: THREE.Vector3, s: number): void {
  const n = c.fx.n(Math.round(12 + 12 * s))
  for (let i = 0; i < n; i++) {
    const th = R.next() * 6.283, ph = R.next() * 3.1416, sp = s * R.range(3, 10)
    c.fx.add.emit({ x: p.x + R.sym(0.4 * s), y: p.y + R.sym(0.3 * s), z: p.z + R.sym(0.4 * s), vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp * 0.7 + s * 2, vz: Math.sin(ph) * Math.sin(th) * sp, life: R.range(0.35, 0.7), size0: s * R.range(0.8, 1.5), size1: s * R.range(1.8, 2.6), r0: 0.85, g0: 0.38, b0: 0.1, r1: 0.3, g1: 0.04, b1: 0.02, a0: 0.45, drag: 2.4, spin: R.sym(2) })
  }
  c.fx.sparks(p, 14 + 8 * s, 1.6, 0.8, 0.25, 8 + 7 * s, 0.8, 0.2)
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Nothing gets past.'
  if (o.braced) return 'Stubborn. So am I.'
  if (o.timing === 'perfect') return 'The wall holds.'
  if (o.timing === 'good') return 'Held. As always.'
  return 'Sloppy. Rebuild it.'
}

export const tarnWall: SignatureDef = {
  chassis: 'tarn-wall',
  label: 'Falling Wall',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.3, text: 'Not one step.', side: 'r', pos: 'bottom' },
    { at: STAGE2 + 0.4, text: 'Raise it. All of it.', side: 'l', pos: 'top' },
    { at: HOLD + 0.55, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: LINE - 0.5, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)
    c.node('shield_L', S)
    // the wall's own frame: X along its length (across the lane), up, F towards the target
    X.set(F.z, 0, -F.x)

    // ---- the wall for this run ----
    if (!WALL) WALL = makeWall()
    const w = WALL
    if (w.group.parent !== c.fx.group) c.fx.group.add(w.group)
    const pivot = c.v('pivot')
    const geo = c.v('geo')
    if (geo.x === 0) {
      pivot.copy(H).addScaledVector(F, 3.4 * c.k).setY(0)
      const D = Math.hypot(Tg.x - pivot.x, Tg.z - pivot.z)
      const height = D * 1.12 + 2 * c.k
      layout(w, Math.max(height * 1.7, 40 * c.k), height, 2.4 * c.k)
      // the angle at which the top course meets the target's head
      const top = T.y + 2.6 * c.k
      geo.set(D, height, Math.atan2(D - 2 * c.k, top))
      w.group.position.copy(pivot)
      w.group.quaternion.setFromRotationMatrix(_m.makeBasis(X, UP, F))
    }
    const D = geo.x, HW = geo.y, TH_HIT = geo.z
    w.stale = 0; w.group.visible = t < LINE + 1.2

    // the topple: a slow lean that gathers, a crawl in the slow motion with its shadow over the target, the snap,
    // then the rest of the way down
    const ths = TH_HIT - 0.4
    let th = 0
    if (t < FALL) th = 0
    else if (t < SLOW) th = ths * eIn(win(t, FALL, SLOW))
    else if (t < SNAP) th = lerp(ths, TH_HIT - 0.05, win(t, SLOW, SNAP))
    else if (t < HIT) th = lerp(TH_HIT - 0.05, TH_HIT, win(t, SNAP, HIT))
    else th = lerp(TH_HIT, Math.PI / 2, eIn(win(t, HIT, FLAT)))
    // the hum while it stands, a shudder as it is shoved
    th += 0.012 * Math.sin(Math.PI * win(t, SHOVE, FALL))
    w.tilt.quaternion.setFromAxisAngle(_p.set(1, 0, 0), th)

    // the blocks: each appears with a flash where it rises; the light dims as it falls and goes out after it lands
    const fade = t < HIT ? 1 : 1 - 0.55 * win(t, HIT, FLAT) - 0.45 * eOut(win(t, FLAT, HIT + 0.9))
    w.mat.opacity = fade * (t < FALL ? 0.85 + 0.15 * Math.sin(t * 9) : 0.95)
    let n = 0
    for (const b of w.list) {
      const a = eOut3(win(t, b.t0, b.t0 + 0.14))
      if (a <= 0) continue
      const hh = b.h * Math.max(0.04, a)
      _p.set(b.x, b.y - b.h / 2 + hh / 2, -w.thick / 2)
      _s.set(b.w, hh, w.thick)
      _q.identity()
      w.blocks.setMatrixAt(n, _m.compose(_p, _q, _s))
      // (no flare on the hit itself: the wall fills the frame there and every block flaring at once whited it out)
      const fl = 1.1 + 2.2 * kick(t, b.t0, 0.22) + (t >= HIT ? 0.25 * kick(t, HIT, 0.12) : 0) + (b.stage === 2 && t > HOLD && t < FALL ? 0.25 * Math.sin(t * 14 + b.x) : 0)
      w.blocks.setColorAt(n, _col.setRGB(1.0 * fl, 0.64 * fl, 0.18 * fl))
      n++
    }
    w.blocks.count = n
    w.blocks.instanceMatrix.needsUpdate = true
    if (w.blocks.instanceColor) w.blocks.instanceColor.needsUpdate = true
    // the shadow it throws forward as it leans (a low light from behind the Warden)
    const shLen = t < FALL ? 1.5 * c.k : (HW * Math.sin(th) * 1.3 + 1.5 * c.k)
    w.shadow.scale.set(w.len * 0.98, 1, Math.max(0.01, shLen))
    w.shadow.position.set(0, 0.06, 0)
    w.shadowMat.opacity = (t < FALL ? 0.25 * win(t, STAGE1, STAGE3) : 0.62) * (1 - win(t, FLAT, FLAT + 0.3))
    w.group.updateMatrixWorld(true)

    /** a world point on the wall: along its length (-1..1), up its height (0..1) */
    const onWall = (out: THREE.Vector3, along: number, up: number): THREE.Vector3 => {
      _p.set(along * w.len / 2, up * HW, 0)
      return out.copy(_p).applyMatrix4(w.tilt.matrixWorld)
    }

    c.title.text = c.name || NAME; c.title.sub = 'TARN WALL'; c.title.style = 'siege'; c.title.color = '#f2b81c'
    c.title.k = eOut3(win(t, 0.2, 0.36)); c.title.a = 1 - win(t, 1.6, 1.8)
    comms(c, tarnWall.lines(c))

    // ---- the Warden: planted behind its shield the whole film; one shove sends the wall over ----
    p.copy(H)
    p.y -= 0.45 * Math.sin(Math.PI * win(t, 0.26, 0.42)) + 0.45 * eIO(win(t, 0.36, 0.8))
    const shove = Math.sin(Math.PI * win(t, SHOVE, SHOVE + 0.5))
    p.addScaledVector(F, 1.0 * c.k * shove)
    c.pose.pitch = -0.05 - 0.14 * shove
    p.y -= 0.1 * (kick(t, STAGE1 + 0.08, 0.25) + kick(t, STAGE2 + 0.08, 0.25) + 1.4 * kick(t, STAGE3 + 0.08, 0.25))

    // ---- the shots ----
    if (t < STAGE1) {
      // 1 PLANT: low on the front flank; the tower shield comes across and slams into the deck
      at(c.cam.pos, c, H, 13, 14, 1.0); at(c.cam.target, c, H, 1.5, 0, lerp(3.4, 4.4, eIO(win(t, 0.3, 0.9))))
      c.cam.fov = 40; c.cam.roll = -0.07
      c.once('guard0', 0.06, () => c.play('guard'))
      c.once('plant', 0.4, () => {
        P.copy(pivot).setY(0.4)
        dust(c, P, 14, 1.1); c.fx.scorch(P, 5); c.fx.sparks(P, 30, 1.8, 1.0, 0.35, 11, 0.5, 0.2); c.fx.debrisSpray(P, 12, 0.7)
        c.fx.ring(Q.set(pivot.x, 0.25, pivot.z), 0xf2b81c, 2, 18, 0.55, 1)
        c.fx.shake = Math.max(c.fx.shake, 0.6); c.sound('launch.land')
      })
    } else if (t < STAGE2) {
      // 2 THE FOOTING: far out on the target's side, wide; the first course races out of the deck both ways
      const k = win(t, STAGE1, STAGE2)
      c.cam.pos.copy(pivot).addScaledVector(F, lerp(30, 27, k) * c.k).addScaledVector(c.side, 15 * c.k); c.cam.pos.y = H.y + 3 * c.k
      c.cam.target.copy(pivot).addScaledVector(F, 2 * c.k); c.cam.target.y = H.y + 4.5 * c.k
      c.cam.fov = 48; c.cam.roll = 0.02
      c.look.tint = [1.06, 0.99, 0.9]
    } else if (t < STAGE3) {
      // 3 THE COURSES: low behind the Warden, the machine dark against the wall climbing in front of it
      const k = win(t, STAGE2, STAGE3)
      at(c.cam.pos, c, H, -10, 8, 1.8); c.cam.target.copy(pivot).addScaledVector(c.side, -2 * c.k); c.cam.target.y = lerp(5, 9, eIO(k)) * c.k
      c.cam.fov = lerp(46, 50, k); c.cam.roll = -0.04
      c.look.tint = [1.08, 0.98, 0.88]
    } else if (t < HOLD) {
      // 4 THE BATTLEMENTS: at the foot of the wall on the far side, looking up its face as the top course and the
      // merlons slam in
      const k = win(t, STAGE3, HOLD)
      c.cam.pos.copy(pivot).addScaledVector(F, 10 * c.k).addScaledVector(c.side, 7 * c.k); c.cam.pos.y = 1.3 * c.k
      c.cam.target.copy(pivot).addScaledVector(c.side, -1 * c.k); c.cam.target.y = lerp(0.45, 0.8, eIO(k)) * HW
      c.cam.fov = 56; c.cam.roll = 0.06 + Math.sin(t * 60) * 0.003 * k
      c.look.tint = [1.1, 0.97, 0.86]; c.look.lines = 0.3 * k
    } else if (t < FALL) {
      // 5 THE HELD BEAT: wide on the flank, the whole wall standing between the two machines; the call, the shove
      const k = win(t, HOLD, FALL)
      // from out in front, past the target: the wall's whole face, the target small at its foot, the Warden behind it
      c.cam.pos.copy(pivot).addScaledVector(F, HW * lerp(1.8, 1.7, k)).addScaledVector(c.side, 12 * c.k); c.cam.pos.y = H.y + 4.5 * c.k
      c.cam.target.copy(pivot).addScaledVector(F, D * 0.3); c.cam.target.y = HW * 0.42
      c.cam.fov = 52; c.cam.roll = -0.03
      c.look.tint = [1.1, 0.97, 0.86]
      c.look.world = lerp(1, 0.5, win(t, SHOVE - 0.3, SHOVE - 0.2))
      c.once('shove', SHOVE, () => {
        c.play('shoot')
        c.fx.sparks(S, 30, 1.8, 1.0, 0.35, 12, 0.5, 0.2); c.fx.glow(S, 6 * c.k, 2.0, 1.3, 0.4, 0.25, 1)
        c.fx.pulse(S, 0xffb040, 30, 0.4)
        c.fx.shake = Math.max(c.fx.shake, 0.6); c.sound('weapon.shield')
      })
    } else if (t < SLOW) {
      // 6 THE FALL: low beside the target looking back and up; the top of the wall leans out over it
      const k = win(t, FALL, SLOW)
      c.cam.pos.copy(Tg).addScaledVector(F, 8 * c.k).addScaledVector(c.side, 10 * c.k); c.cam.pos.y = 1.6 * c.k
      onWall(P, 0, 1)
      c.cam.target.copy(T).lerp(P, lerp(0.35, 0.55, k))
      c.cam.fov = 54; c.cam.roll = 0.05
      c.look.lines = 0.5 + 0.5 * k; c.look.tint = [1.1, 0.97, 0.86]
    } else if (t < HIT) {
      // 7 THE SHADOW: bullet time round the target, its shadow over it, the battlements coming down on it
      const k = win(t, SLOW, SNAP)
      const a = lerp(0.95, 0.35, eIO(k)), rad = 15 * c.k
      c.cam.pos.copy(Tg).addScaledVector(c.side, Math.cos(a) * rad).addScaledVector(F, Math.sin(a) * rad); c.cam.pos.y = 1.4 * c.k
      onWall(P, 0, 1)
      c.cam.target.copy(T).lerp(P, 0.4)
      c.cam.fov = t < SNAP ? lerp(56, 48, k) : lerp(48, 40, win(t, SNAP, HIT)); c.cam.roll = lerp(0.06, -0.02, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.4; c.look.tint = [1.12, 0.96, 0.86]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.45, 0.22) + 0.9 * kick(t, SLOW + 0.85, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat + 0.1 * k
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard-t', SLOW + 0.35, () => c.playTarget('guard'))
      for (const [i, a2] of [SLOW + 0.3, SLOW + 0.65, SNAP - 0.12].entries()) {
        // (each glint's life, in world time, runs out at the snap: a 0.3 s glint at world 0.05 hung on as a star over the
        // whole release)
        c.once(`glint${i}`, a2, () => { onWall(P, [-0.45, 0.4, 0][i]!, 1); glint(c, P, i === 2 ? 6 : 4, 2.0, 1.6, 0.9, (SNAP - a2) * 0.05 + 0.004); if (i === 2) c.fx.flash = Math.max(c.fx.flash, 0.03) })
      }
      if (t >= SNAP) { c.look.desat = 0.2; c.look.lines = 1 }
    } else if (t < LINE) {
      // 8 THE LINE: low off one end of the wall, looking down its length as it comes down in one line of dust and light
      const k = win(t, HIT, LINE)
      P.copy(pivot).addScaledVector(F, HW * 0.85)
      const sx = c.side.dot(X) >= 0 ? 1 : -1
      c.cam.pos.copy(P).addScaledVector(X, sx * (w.len / 2 + lerp(12, 18, eOut(k)) * c.k)).addScaledVector(F, 12 * c.k); c.cam.pos.y = lerp(4.5, 6, k) * c.k
      c.cam.target.copy(P).addScaledVector(X, -sx * w.len * 0.05).setY(H.y + 1.5 * c.k)
      c.cam.fov = 44; c.cam.roll = 0.03
      c.look.world = t < HIT + 0.07 ? 0.02 : t < HIT + 0.6 ? 0.3 : 1
      c.look.invert = t < HIT + 0.06 ? 1 : 0
      c.look.tint = [1.1, 0.97, 0.86]
    } else {
      // 9 BACK INTO THE SHIELD: on the front flank of the Warden; the light runs home along the deck into the shield
      const k = win(t, LINE, END)
      at(c.cam.pos, c, H, lerp(17, 15, k), 14, 2.6); at(c.cam.target, c, H, 3, 0, 4.2)
      c.cam.fov = 40; c.cam.roll = -0.03
      c.look.tint = [1.06, 0.98, 0.9]
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      if (t < END - 0.6) {
        const nn = c.fx.n(4)
        for (let i = 0; i < nn; i++) {
          // ribbons of light running home along the deck from where the wall lay
          P.copy(pivot).addScaledVector(X, R.sym(w.len / 2) * (1 - 0.6 * k)).addScaledVector(F, (0.2 + R.next() * 0.8) * HW * (1 - 0.6 * k)).setY(0.5 + R.next() * 1.2)
          const life = 0.5 + R.next() * 0.3
          Q.copy(S).sub(P).normalize()
          c.fx.streaks.add({ a0: P.clone(), b0: P.clone().addScaledVector(Q, 2.5 * c.k), a1: S.clone().addScaledVector(Q, -2.5 * c.k), b1: S.clone(), width: 0.32 * c.k, width1: 0.1 * c.k, life, r: 1.7, g: 1.1, b: 0.32, alpha: 0.85, fadeEnds: true, hold: 0.7 })
          c.fx.add.emit({ x: P.x, y: P.y, z: P.z, vx: (S.x - P.x) / life, vy: (S.y - P.y) / life, vz: (S.z - P.z) / life, life, size0: 0.8, size1: 0.3, r0: 1.6, g0: 1.0, b0: 0.3, a0: 0.8, drag: 0 })
        }
        c.fx.glow(S, (1.2 + 2.4 * k) * c.k, 1.8, 1.1, 0.35, 0.07 * c.look.world + 0.001, 1)
      }
      c.once('home-flare', END - 0.6, () => { c.fx.glow(S, 7 * c.k, 2.0, 1.5, 0.6, 0.3, 1); c.fx.ring(Q.set(H.x, 0.25, H.z), 0xf2b81c, 2, 16, 0.5, 0.9); glint(c, S, 4, 2.0, 1.6, 0.9, 0.4); c.sound('barrier.down') })
    }

    // ---- the three stages, the battlements, the stand ----
    for (const [i, a] of [STAGE1 + 0.08, STAGE2 + 0.08, STAGE3 + 0.08].entries()) {
      c.once(`stage${i}`, a, () => {
        c.fx.glow(S, (3 + 1.5 * i) * c.k, 2.0, 1.2 + 0.2 * i, 0.35 + 0.3 * i, 0.25, 1)
        c.fx.ring(Q.set(pivot.x, 0.25, pivot.z), 0xf2b81c, 2, (14 + 10 * i) * c.k, 0.6, 0.9)
        dust(c, P.copy(pivot), 10 + 6 * i, 0.6 + 0.3 * i)
        c.fx.pulse(onWall(P, 0, 0.15 + 0.3 * i), 0xffb040, 16 + 14 * i, 0.4)
        c.fx.shake = Math.max(c.fx.shake, 0.25 + 0.17 * i); c.fx.flash = Math.max(c.fx.flash, 0.04 + 0.03 * i)
        c.sound(i === 0 ? 'barrier.up' : 'strike.segment')
      })
    }
    // each course: grit kicked up along the deck as it rises (the footing tears out of the ground)
    for (const b of w.list) {
      if (b.stage !== 0 || b.y > HW * 0.2) continue
      c.once(`rise${b.x.toFixed(1)}`, b.t0, () => { P.set(b.x, 0, 0).applyMatrix4(w.group.matrixWorld).setY(0.5); c.fx.debrisSpray(P, 3, 0.5); c.fx.sparks(P, 5, 1.8, 1.0, 0.35, 7, 0.4, 0.18) })
    }
    c.once('battlements', STAGE3 + 0.8, () => {
      for (const a of [-0.75, -0.25, 0.25, 0.75]) { onWall(P, a, 1); c.fx.sparks(P, 10, 1.8, 1.2, 0.4, 9, 0.5, 0.18); c.fx.glow(P, 3 * c.k, 2.0, 1.4, 0.5, 0.2, 1) }
      c.fx.shake = Math.max(c.fx.shake, 0.55); c.fx.flash = Math.max(c.fx.flash, 0.08); c.sound('launch.land')
    })
    c.once('fall', FALL, () => c.sound('launch.whoosh'))
    if (t >= FALL && t < HIT) {
      // light shed off the top course as it comes over
      onWall(P, R.sym(0.9), 1)
      if (t < SLOW || R.next() < 0.3) c.fx.sparks(P, 1, 1.8, 1.1, 0.35, 3, 0.8, 0.18)
    }

    // ---- the hit: the top course lands on the target, the length of the wall comes down ----
    c.once('hit', HIT, () => {
      c.land(S)
      const s = c.power
      blast(c, T, 1.2 * s)
      c.fx.glow(T, 4 * c.k, 2.2, 1.7, 1.0, 0.05, 1)
      c.fx.ring(Q.set(T.x, 0.3, T.z), 0xffffff, 2, 36 * s, 0.5, 1)
      c.fx.pulse(T, 0xffc060, 20 * s, 0.3)
      c.fx.flash = Math.max(c.fx.flash, 0.18); c.fx.shake = Math.max(c.fx.shake, 1.3 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
    })
    c.once('flat', FLAT, () => {
      const s = c.power
      // one line of dust and light along the whole wall where its top lands
      const a0 = P.copy(pivot).addScaledVector(F, HW * 0.95).addScaledVector(X, -w.len / 2).setY(0.6).clone()
      const b0 = P.copy(pivot).addScaledVector(F, HW * 0.95).addScaledVector(X, w.len / 2).setY(0.6).clone()
      c.fx.streaks.add({ a0, b0, width: 1.6 * c.k, width1: 0.4, life: 0.7, r: 1.9, g: 1.3, b: 0.45, alpha: 0.9, hold: 0.25 })
      c.fx.streaks.add({ a0: a0.clone().setY(1.0), b0: b0.clone().setY(1.0), width: 0.45 * c.k, life: 0.5, r: 2.2, g: 2.0, b: 1.6, alpha: 1, hold: 0.2 })
      for (let i = 0; i < 9; i++) {
        const al = -0.9 + (1.8 * i) / 8
        const q = new THREE.Vector3().copy(pivot).addScaledVector(F, HW * (0.55 + 0.4 * R.next())).addScaledVector(X, al * w.len / 2).setY(0.5)
        c.fx.after(Math.abs(al) * 0.08, () => {
          dust(c, q, 14 * s, 1.2); c.fx.debrisSpray(q, 10, 0.9)
          c.fx.ring(q.clone().setY(0.3), 0xffb040, 1, 13 * s, 0.6, 0.9)
          c.fx.glow(q.clone().setY(2), 3 * c.k, 1.8, 1.2, 0.4, 0.2, 0.9)
          if (i % 2 === 0) c.fx.explosion(q.clone().setY(2), 1.1 * s, 0.85)
        })
      }
      c.fx.scorch(P.copy(Tg).setY(0), 12)
      c.fx.flash = Math.max(c.fx.flash, 0.12); c.fx.shake = Math.max(c.fx.shake, 1.5 * s); c.fx.chroma = 0.8
      c.sound('weapon.howitzer.impact')
    })
    if (t >= FLAT && t < HIT + 0.9) {
      // the wall breaks up into light as it goes out (shed at the world's rate, or they pile up while it is slowed)
      const nn = R.next() < c.look.world ? c.fx.n(5) : 0
      for (let i = 0; i < nn; i++) {
        P.copy(pivot).addScaledVector(X, R.sym(w.len / 2)).addScaledVector(F, R.next() * HW).setY(0.4 + R.next() * w.thick)
        c.fx.add.emit({ x: P.x, y: P.y, z: P.z, vx: R.sym(2), vy: R.range(2, 7), vz: R.sym(2), life: 0.9, size0: 0.6, size1: 0.2, r0: 1.8, g0: 1.1, b0: 0.3, a0: 0.9, drag: 1 })
      }
    }
    if (t >= HIT && t < LINE + 0.6) motes(c, P.copy(Tg).setY(H.y + 3 * c.k), 1, 6 * c.k, 1.6, 0.8, 0.25, { vy: 3, life: 1.4, size: 0.3, drift: 3, gravity: 2 })
    // the white flash decays in world time and the release runs at world 0.3: held to the impact frames and the wall
    // landing, and brought back within about 0.15 s of each
    if (t >= HIT) {
      const cap = t < HIT + 0.07 ? 1 : t < FLAT ? lerp(0.12, 0.03, win(t, HIT + 0.07, HIT + 0.2)) : lerp(0.12, 0.02, win(t, FLAT + 0.04, FLAT + 0.18))
      c.fx.flash = Math.min(c.fx.flash, cap)
    }
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, LINE - 0.65, LINE - 0.5))
    c.push.copy(F).multiplyScalar(2.2 * c.k * c.power * (t >= HIT ? 1 - kick(t, HIT, 0.5) : 0) * (1 - eIO(win(t, LINE, LINE + 0.8))))
    c.push.y = -1.2 * c.k * (t >= HIT ? 1 - kick(t, HIT, 0.3) : 0) * (1 - eIO(win(t, LINE, LINE + 0.8)))
    void D
  },
}
