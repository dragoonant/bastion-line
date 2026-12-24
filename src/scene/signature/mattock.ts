// MATTOCK, "The Hammer Spin" (Vesper League brawler: a hammer block on the right forearm; a mining tool with a grudge
// and a long handle). Direction (docs/signatures/mattock.md): it plants a foot, throws the hammer arm out and spins;
// two full turns and a third, each faster and hotter, the hammer glowing orange to white (the camera overhead, then
// low); it whirls on down the field; in slow motion the hammer swings round into the target; the haymaker sends the
// target flying the length of the field to skid to a stop, and the Mattock stomps back to its line.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, win } from './kit'
import { afterMixer, aimArm, clods, rootPos } from './rig'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), W = new THREE.Vector3()
const NAME = 'Haymaker'

// the beats (seconds)
const PLANT = 0.45, TURN1 = 0.6, TURN2 = 1.9, TURN3 = 2.9, WHIRL = 3.6, SLOW = 5.6, SNAP = 7.0, HIT = 7.1
const FOLLOW = 7.6, BACK = 8.0, HOME = 8.6, END = 9.6
const TAU = Math.PI * 2
/** turns in place, then turns on the move; contact lands a quarter turn on from the last whole one */
const TURNS_PLACE = 3, TURNS_WHIRL = 4

/** heat of the hammer: hazard orange to white */
function heatCol(h: number): [number, number, number] {
  return h < 0.5 ? [1.9, lerp(0.5, 0.9, h * 2), lerp(0.1, 0.25, h * 2)] : [lerp(1.9, 2.1, h * 2 - 1), lerp(0.9, 1.9, h * 2 - 1), lerp(0.25, 1.9, h * 2 - 1)]
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Down the shaft.'
  if (o.braced) return 'Hard rock. Fine.'
  if (o.timing === 'perfect') return 'Clean break.'
  if (o.timing === 'good') return 'Shifted it.'
  return 'Missed the seam.'
}

const WANT = new THREE.Vector3(), TIPAX = new THREE.Vector3(), RH = new THREE.Vector3(), HG = new THREE.Vector3()

/** world direction angle in the yaw convention (model +X = (cos yaw, 0, -sin yaw)) */
function angOf(x: number, z: number): number { return Math.atan2(-z, x) }
function wrap(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)) }

/** world-time pacing for repeated emitters */
function every(c: SigCtx, key: string, period: number): boolean {
  const a = c.v(`ev-${key}`)
  a.x += c.dt * Math.max(0.02, c.look.world)
  if (a.x < period) return false
  a.x = 0
  return true
}

export const mattock: SignatureDef = {
  chassis: 'mattock',
  label: 'The Hammer Spin',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.25, text: 'Hold still, you.', side: 'l', pos: 'bottom' },
    { at: 2.22, text: 'Round she goes.', side: 'r', pos: 'top' },
    { at: 4.2, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.6, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, F = c.dir, S = c.side, G = H.y
    const p = c.pose.pos
    c.pose.on = true; c.pose.pitch = 0; c.pose.roll = 0
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)
    c.title.text = c.name || NAME; c.title.sub = 'MATTOCK'; c.title.style = 'forge'; c.title.color = '#ff8a1f'
    c.title.k = eOut3(win(t, 0.12, 0.42)); c.title.a = 1 - win(t, 1.6, 1.8)
    comms(c, mattock.lines(c))

    const Tg = c.v('Tg'); if (c.tgt) Tg.copy(c.tgt.pos).setY(G); else Tg.copy(c.hit).setY(G)
    // the hammer (the right hand, the block sits on it) and the arm held straight out to the side from the plant
    const hand = c.src.model.root.getObjectByName('hand_R')
    const Hm = c.v('Hm'); if (hand) hand.getWorldPosition(Hm); else c.src.muzzleWorld(Hm)
    // the hammer head itself sits out past the hand (the block runs on beyond the wrist): the glow, the trail, the sparks
    // and the steam come from there (measured from the frames: its middle is about one shoulder-to-hand length further out)
    const Hh = c.v('Hh').copy(Hm).sub(c.node('upperarm_R', W)).multiplyScalar(1.0).add(Hm)
    const armK = eIO(win(t, 0.2, PLANT + 0.1)) * (1 - eIO(win(t, FOLLOW, BACK + 0.2)))
    const rs = c.v('rs')
    afterMixer(c, () => {
      const root = c.src.model.root
      if (rs.x === 0) { const sh = root.getObjectByName('upperarm_R'); rs.x = sh && rootPos(sh, root, RH).z < 0 ? -1 : 1 }
      const hd = root.getObjectByName('hand_R')
      TIPAX.copy(hd ? hd.position : RH.set(0, 1, 0)).normalize()
      WANT.set(0.12, 0.08, rs.x).normalize()
      aimArm(c, 'upperarm_R', 'forearm_R', TIPAX, WANT, armK)
    })
    // the hammer's angle off the facing, measured once the arm is out; the spin runs the way that brings it forward
    const ph = c.v('ph')
    if (t > PLANT + 0.05 && t < TURN1 && ph.y === 0) {
      const a = wrap(angOf(Hm.x - p.x, Hm.z - p.z) - c.pose.yaw)
      if (Math.abs(a) > 0.6) { ph.x = a; ph.y = 1; ph.z = Math.hypot(Hm.x - p.x, Hm.z - p.z) }
    }
    const phi = ph.y ? ph.x : -Math.PI / 2 * (rs.x || 1)
    const reach = ph.y ? ph.z : 4 * c.k
    const ds = -Math.sign(phi) || 1
    const total = Math.abs(phi) + TAU * (TURNS_PLACE + TURNS_WHIRL)
    const sweep = 0.95 // the last stretch, crawled through in slow motion
    // the spin: turn one slow, two faster, three faster still, then the whirl down the field, the crawl, the snap
    let th: number
    if (t < TURN1) th = 0
    else if (t < TURN2) th = TAU * eIn(win(t, TURN1, TURN2)) ** 0.8
    else if (t < TURN3) th = TAU * (1 + win(t, TURN2, TURN3))
    else if (t < WHIRL) th = TAU * (2 + win(t, TURN3, WHIRL))
    else if (t < SLOW) th = TAU * 3 + (total - sweep - TAU * 3) * (0.35 * win(t, WHIRL, SLOW) + 0.65 * eOut(win(t, WHIRL, SLOW)) ** 0.9)
    else if (t < SNAP) th = total - sweep + (sweep - 0.06) * win(t, SLOW, SNAP)
    else if (t < HIT) th = total - 0.06 + 0.06 * win(t, SNAP, HIT)
    else th = total + 1.3 * eOut(win(t, HIT, FOLLOW)) + (TAU - 1.3 - Math.abs(phi)) * eIO(win(t, BACK, HOME))
    c.pose.yaw = c.yaw + ds * th
    // the body: planted at home for the turns in place, carried down the field in the whirl, stomps home after
    const Bc = c.v('Bc').copy(Tg).addScaledVector(F, -(reach + 1.1 * c.k)).setY(G)
    p.copy(H)
    if (t >= WHIRL && t < BACK) p.lerpVectors(H, Bc, t < SLOW ? 0.92 * eIO(win(t, WHIRL, SLOW)) : t < HIT ? lerp(0.92, 1, win(t, SLOW, HIT)) : 1)
    else if (t >= BACK) { p.lerpVectors(Bc, H, eIO(win(t, BACK, HOME))); p.y += 4 * c.k * Math.sin(Math.PI * win(t, BACK, HOME)) }
    p.y = (t >= BACK ? p.y : G) - 0.45 * c.k * armK * (t < WHIRL ? 1 : 0.6)
    c.pose.roll = -0.12 * ds * armK * (t > TURN1 && t < HIT ? Math.min(1, (t - TURN1) / 2) : 0)
    c.pose.pitch = t >= BACK ? -0.15 * Math.sin(Math.PI * win(t, BACK, HOME)) : 0

    // heat: orange to white over the three turns, white through the whirl
    const heat = t < TURN1 ? 0 : t < WHIRL ? 0.3 + 0.7 * win(t, TURN1, WHIRL) : t < FOLLOW ? 1 : 1 - win(t, FOLLOW, END)
    const hc = heatCol(heat)

    if (t < TURN1) {
      // 1 THE PLANT: low front three-quarter; a foot stamps down, the hammer arm swings out to the side
      const k = win(t, 0, TURN1)
      at(c.cam.pos, c, H, 9, 11, 2.0); at(c.cam.target, c, H, 1, 0, lerp(3.4, 3.8, eIO(k)))
      c.cam.fov = lerp(42, 38, eIO(k)); c.cam.roll = -0.04
      c.look.lines = 0.25
      c.once('open', 0.05, () => { c.fx.ring(P.copy(H).setY(G + 0.2), 0xff8a1f, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
      c.once('stamp', PLANT, () => { dust(c, H, 12 * c.k, 1.2); clods(c, P.copy(H).setY(G + 0.4), 16, 6, 8, 1.1); c.fx.shake = Math.max(c.fx.shake, 0.5); c.sound('launch.land') })
    } else if (t < TURN3) {
      // 2-3 TURNS ONE AND TWO: overhead, looking straight down on the circle; the camera sinks as the second turn comes round
      const k = win(t, TURN1, TURN3), k2 = win(t, TURN2, TURN3)
      c.cam.pos.copy(H).addScaledVector(F, -lerp(2, 9, eIO(k2)) * c.k).addScaledVector(S, lerp(1, 6, eIO(k2)) * c.k).setY(G + lerp(30, 17, eIO(k2)) * c.k)
      c.cam.target.copy(H).setY(G + 1 * c.k)
      c.cam.fov = lerp(44, 46, k); c.cam.roll = 0.4 * (1 - k2) + 0.03 * k2
      c.look.tint = [1.06, 0.98, 0.92]
    } else if (t < WHIRL) {
      // 4 TURN THREE: low on the deck, out past the hammer's reach, looking up at it whipping round over the lens
      const k = win(t, TURN3, WHIRL)
      c.cam.pos.copy(H).addScaledVector(S, lerp(15, 13, k) * c.k).addScaledVector(F, 3 * c.k).setY(G + 0.9 * c.k)
      c.cam.target.copy(H).setY(G + 3.4 * c.k)
      c.cam.fov = lerp(48, 44, k); c.cam.roll = -0.06 + Math.sin(t * 60) * 0.005
      c.look.tint = [1.1, 1.0, 0.94]; c.look.lines = 0.3 + 0.4 * k
      c.fx.shake = Math.max(c.fx.shake, 0.15 + 0.2 * k)
    } else if (t < SLOW) {
      // 5 THE WHIRL: tracking from the flank as it spins on down the field, a dust wake behind it
      const k = win(t, WHIRL, SLOW)
      c.cam.pos.copy(p).addScaledVector(S, lerp(17, 20, k) * c.k).addScaledVector(F, lerp(4, 7, k) * c.k).setY(G + lerp(3.5, 4.5, k) * c.k)
      c.cam.target.lerpVectors(p, Tg, lerp(0.25, 0.5, eIO(k))).setY(G + 3.2 * c.k)
      c.cam.fov = lerp(46, 42, k); c.cam.roll = 0.03
      c.look.tint = [1.08, 0.98, 0.94]; c.look.lines = 0.5 * (1 - k)
      c.fx.shake = Math.max(c.fx.shake, 0.18)
      if (every(c, 'wake', 0.06)) { dust(c, p, 5 * c.k, 0.35); clods(c, P.copy(p).setY(G + 0.4), 3, 4, 6, 0.9) }
    } else if (t < HIT) {
      // 6 THE CONTACT: bullet time, low between them from the flank; the white-hot hammer crawls round into the target
      const k = win(t, SLOW, SNAP)
      W.lerpVectors(p, Tg, 0.6)
      c.cam.pos.copy(W).addScaledVector(S, lerp(25, 21, eIO(k)) * c.k).addScaledVector(F, -lerp(1, 2.5, k) * c.k).setY(G + lerp(3.2, 4.2, k) * c.k)
      c.cam.target.copy(W).setY(G + 4.6 * c.k)
      c.cam.fov = t < SNAP ? lerp(42, 36, k) : lerp(36, 33, win(t, SNAP, HIT)); c.cam.roll = lerp(-0.07, 0.02, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.5; c.look.tint = [1.1, 1.0, 0.92]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.45, 0.22) + 0.9 * kick(t, SLOW + 0.88, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      if (c.braced) c.once('guard', SLOW + 0.25, () => c.playTarget('guard'))
      c.once('last-glint', SNAP - 0.12, () => { glint(c, Hh, 8, 2.1, 1.9, 1.6, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
      if (t >= SNAP) { c.look.lines = 1; c.look.desat = 0.2 }
      c.push.set(R.sym(0.03), 0, R.sym(0.03))
    } else if (t < HOME) {
      // 7 THE FLIGHT: wide from the flank, panning with the target as it flies the field and skids to a stop
      const k = win(t, HIT, HOME)
      const fly = c.v('fly')
      W.copy(Tg).addScaledVector(F, fly.x).setY(G)
      const kk = eOut(win(t, HIT, HIT + 0.9))
      c.cam.pos.copy(Tg).lerp(W, lerp(0.15, 0.85, kk)).addScaledVector(S, lerp(22, 28, eOut(k)) * c.k).addScaledVector(F, -4 * c.k).setY(G + lerp(4, 5.5, k) * c.k)
      c.cam.target.copy(Tg).lerp(W, lerp(0.3, 1, kk)).setY(G + 3 * c.k)
      c.cam.fov = lerp(44, 46, k); c.cam.roll = -0.03
      c.look.world = t < HIT + 0.08 ? 0.02 : t < HIT + 0.55 ? 0.3 : 1
      c.look.invert = t < HIT + 0.06 ? 1 : 0
      c.look.tint = [1.06, 0.98, 0.94]
    } else {
      // 8 BACK ON THE LINE: in front of it, the target far behind the lens; it lands home, the hammer cooling
      const k = win(t, HOME, END)
      at(c.cam.pos, c, H, 12, 8, 3.4); at(c.cam.target, c, H, 0, 0, 3.9)
      c.cam.fov = lerp(40, 36, eIO(k)); c.cam.roll = -0.03
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      c.once('home', HOME, () => { dust(c, H, 12 * c.k, 1.1); c.fx.shake = Math.max(c.fx.shake, 0.5); c.sound('launch.land') })
      if (c.fx.q.smoke && every(c, 'steam', 0.07) && t < END - 0.3) c.fx.smoke.emit({ x: Hh.x, y: Hh.y, z: Hh.z, vx: R.sym(0.5), vy: R.range(1.5, 3), vz: R.sym(0.5), life: 1.1, size0: 0.5, size1: 1.6, r0: 0.7, g0: 0.68, b0: 0.66, a0: 0.4, drag: 1.2 })
    }

    // ---- the hammer: its glow and its trail while it is out ----
    const last = c.v('lastHh')
    if (armK > 0.3 && t > TURN1 - 0.1 && t < FOLLOW + 0.3) {
      const slowK = Math.min(1, c.look.world * 3 + 0.08)
      // the head of the hammer glows like a forge: a wide soft halo round a hot core (paced, so it does not stack);
      // big enough to read from the overhead camera 30 units up
      // (drawn a little out along the arm and towards the lens: at the hand itself the block hides most of it)
      const turning = t < WHIRL ? 1 : 0.7
      // the bone positions are a frame old, so the glow is led on by the hammer's last step to sit on the block
      HG.copy(Hh).addScaledVector(P.copy(c.cam.pos).sub(Hh).normalize(), 3.2 * c.k)
      if (last.lengthSq() > 0 && last.distanceTo(Hh) < 4 * c.k) HG.add(P.copy(Hh).sub(last))
      if (every(c, 'hglow', 0.03)) {
        // the core kept below white so the block reads forge orange (bloom turns anything hotter to white)
        c.fx.glow(HG, (5 + 3 * heat) * turning * c.k, hc[0] * 0.6, hc[1] * 0.55, hc[2] * 0.5, 0.1, (0.4 + 0.2 * heat) * slowK)
        c.fx.glow(HG, (3.2 + 1.0 * heat) * c.k, hc[0] * 0.75, hc[1] * 0.7, hc[2] * 0.7, 0.09, 1.0 * slowK)
      }
      if (last.lengthSq() > 0 && last.distanceTo(Hh) > 0.05) {
        // the trail: a ring of light drawn round the circle, wider and longer-lived each turn, a white core once it is hot
        const w = (0.8 + 1.1 * heat) * c.k
        c.fx.streaks.add({ a0: last.clone(), b0: Hh.clone(), width: w, width1: w * 0.3, life: 0.24 + 0.3 * heat, r: hc[0] * 0.9, g: hc[1] * 0.9, b: hc[2] * 0.9, alpha: 0.85, hold: 0.25 })
        if (heat > 0.35) c.fx.streaks.add({ a0: last.clone(), b0: Hh.clone(), width: w * 0.3, life: 0.14, r: 2.2, g: 2.0, b: 1.7, alpha: 0.9 * Math.min(1, (heat - 0.35) * 3) })
      }
      // embers flung off the head along its path
      if (t < WHIRL && heat > 0.2 && every(c, 'ember', 0.04)) {
        W.copy(Hh).sub(last)
        const sp = W.length() / Math.max(1e-3, c.dt)
        if (sp > 1) for (let i = 0; i < c.fx.n(2 + Math.round(3 * heat)); i++) c.fx.add.emit({ x: Hh.x, y: Hh.y, z: Hh.z, vx: W.x / c.dt * 0.35 + R.sym(3), vy: R.range(1, 4), vz: W.z / c.dt * 0.35 + R.sym(3), life: 0.5 + R.next() * 0.3, size0: 0.32, size1: 0.08, r0: hc[0], g0: hc[1], b0: hc[2], r1: hc[0] * 0.6, g1: hc[1] * 0.3, b1: hc[2] * 0.2, a0: 0.9, drag: 1.4, gravity: 6 })
      }
      if (heat > 0.3 && every(c, 'spit', 0.05)) c.fx.sparks(Hh, 2 + Math.round(4 * heat), hc[0], hc[1], hc[2], 6, 0.35, 0.14)
      // a light just in front of the block: its faces towards the lens light up forge orange, then white
      c.fx.pulse(HG, heat < 0.5 ? 0xff7a18 : 0xffd0a0, (22 + 40 * heat) * slowK, 0.06)
    }
    last.copy(Hh)
    // each turn passes over the planted foot: a stage beat (flash, shake, sound) and a dust ring that grows with the speed
    for (const [i, s0] of [TURN1, TURN2, TURN3].entries()) {
      c.once(`turn${i}`, s0 + 0.02, () => {
        const col = heatCol(0.15 + 0.4 * i)
        c.fx.glow(Hh, (3 + 1.5 * i) * c.k, col[0], col[1], col[2], 0.25, 1)
        c.fx.sparks(Hh, 20 + 15 * i, col[0], col[1], col[2], 10 + 4 * i, 0.45, 0.16)
        c.fx.ring(P.copy(H).setY(G + 0.2), i === 2 ? 0xffffff : 0xff8a1f, 2, (10 + 5 * i) * c.k, 0.45, 0.8)
        dust(c, H, (8 + 3 * i) * c.k, 0.6 + 0.3 * i)
        c.fx.flash = Math.max(c.fx.flash, 0.05 + 0.04 * i); c.fx.shake = Math.max(c.fx.shake, 0.3 + 0.2 * i); c.fx.chroma = 0.3 * i
        c.sound('strike.segment'); c.sound('weapon.blade.swing')
      })
    }
    // the swish of each later turn
    const turnNo = Math.floor(th / TAU)
    const tn = c.v('tn')
    if (t > TURN2 && t < SLOW && turnNo > tn.x) { tn.x = turnNo; c.sound('weapon.blade.swing'); if (t > WHIRL) motes(c, P.copy(p).setY(G + 0.5), 6, reach, hc[0], hc[1], hc[2], { vy: 2, life: 0.6, size: 0.3, drift: 1.5 }) }
    if (t > TURN3 && t < SLOW && every(c, 'ring', 0.22)) c.fx.ring(P.copy(p).setY(G + 0.2), 0xd8ccb0, reach * 0.6, reach * 1.5, 0.35, 0.5)

    // ---- the hit: the haymaker ----
    c.once('hit', HIT, () => {
      c.land(P.copy(p))
      const s = c.power
      W.copy(Hm).lerp(P.copy(Tg).setY(Hm.y), 0.5)
      c.fx.glow(W, 7 * c.k * s, 2.1, 1.8, 1.4, 0.22, 1)
      c.fx.sparks(W, 90, 2.0, 1.2, 0.4, 24, 0.8, 0.22)
      c.fx.debrisSpray(W, 40, 1.3)
      c.fx.explosion(W, 1.2 * s)
      c.fx.ring(P.copy(Tg).setY(G + 0.3), 0xffffff, 2, 30 * s, 0.5, 0.9); c.fx.after(0.08, () => c.fx.ring(P.copy(Tg).setY(G + 0.3), 0xff8a1f, 2, 24 * s, 0.7, 0.9))
      dust(c, Tg, 18 * c.k, 1.4)
      if (c.kill) c.fx.after(0.5, () => { const f = c.v('fly'); c.fx.explosion(P.copy(Tg).addScaledVector(F, f.x).setY(G + 2), 2.8) })
      c.fx.flash = Math.max(c.fx.flash, 0.3); c.fx.shake = Math.max(c.fx.shake, 1.6 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('weapon.howitzer.impact'); c.sound('weapon.blade.swing')
    })
    // the target: launched down the field in a low arc, a skid with a dust and spark trail, then back to its mark
    // (that last part only while the camera is turned away, on the Mattock)
    if (t >= HIT) {
      const dist = (c.braced ? 6 : 15) * Math.min(1.35, c.power) * c.k
      const fly = c.v('fly')
      fly.x = dist * (0.55 * eOut(win(t, HIT, HIT + 0.55)) + 0.45 * eOut3(win(t, HIT + 0.5, HIT + 1.4))) * (1 - eIO(win(t, HOME + 0.1, HOME + 0.5)))
      const air = Math.sin(Math.PI * win(t, HIT, HIT + 0.55)) * (c.braced ? 0.8 : 3.5) * c.k
      c.push.copy(F).multiplyScalar(fly.x); c.push.y = air * (1 - win(t, HOME + 0.1, HOME + 0.5))
      if (t > HIT + 0.5 && t < HIT + 1.4 && every(c, 'skid', 0.04)) {
        P.copy(Tg).addScaledVector(F, fly.x).setY(G)
        dust(c, P, 4 * c.k, 0.5); c.fx.sparks(P.setY(G + 0.3), 4, 1.9, 0.8, 0.2, 7, 0.4, 0.14)
        c.fx.streaks.add({ a0: P.clone().setY(G + 0.05), b0: P.clone().addScaledVector(F, -2.2 * c.k).setY(G + 0.05), width: 0.5, life: 1.6, r: 0.9, g: 0.35, b: 0.1, alpha: 0.6, hold: 0.5 })
      }
      c.once('target-lands', HIT + 0.55, () => { P.copy(Tg).addScaledVector(F, c.v('fly').x).setY(G); dust(c, P, 12 * c.k, 1.2); clods(c, P.setY(G + 0.4), 20, 6, 8, 1.2); c.sound('launch.land') })
    }
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, HOME - 0.25, HOME - 0.1))
  },
}
