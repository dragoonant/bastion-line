import * as THREE from 'three'
import type { Faction, RigClass } from '../types'
import { hashStr } from '../util'
import type { ModelProvider, RigModel } from './modelProvider'

interface Palette { primary: number; secondary: number; trim: number; dark: number; glow: number }
export const PALETTES: Record<Faction, Palette> = {
  concord: { primary: 0xc4cfde, secondary: 0x2650c4, trim: 0xd8b45e, dark: 0x2a3140, glow: 0x35e6ff },
  dominion: { primary: 0x34523a, secondary: 0xd6cfb2, trim: 0xb48a36, dark: 0x1b231c, glow: 0xffa21a },
  league: { primary: 0xb3262e, secondary: 0x4d535c, trim: 0xf0701c, dark: 0x22252a, glow: 0xff2fb4 },
}
export const GLOW_COLORS: Record<Faction, number> = { concord: 0x35e6ff, dominion: 0xffa21a, league: 0xff2fb4 }

const flameVert = `varying float vY; varying vec3 vN;
void main(){ vY = position.y; vN = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`
const flameFrag = `uniform vec3 uColor; uniform float uT; uniform float uI; varying float vY; varying vec3 vN;
void main(){
  float f = clamp(vY,0.0,1.0);
  float flick = 0.85 + 0.15*sin(uT*47.0 + vY*9.0);
  float a = pow(1.0-f, 1.4) * flick * uI;
  vec3 c = mix(vec3(1.0,0.95,0.85)*1.4, uColor*1.6, smoothstep(0.0,0.55,f));
  gl_FragColor = vec4(c*a, a);
}`

/** Helpers (all geometries are tiny and cached per call site shape). */
const geoCache = new Map<string, THREE.BufferGeometry>()
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key)
  if (!g) { g = make(); geoCache.set(key, g) }
  return g
}
const boxG = (w: number, h: number, d: number) => cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d))
const cylG = (rt: number, rb: number, h: number, s = 8) => cached(`c${rt},${rb},${h},${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s))
/** Prism: vertical edge at back (x=-w/2), slope falling toward +x. Extruded across z. */
const wedgeG = (w: number, h: number, d: number) => cached(`w${w},${h},${d}`, () => {
  const s = new THREE.Shape()
  s.moveTo(-w / 2, -h / 2); s.lineTo(w / 2, -h / 2); s.lineTo(-w / 2, h / 2); s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false })
  g.translate(0, 0, -d / 2)
  return g
})
const sphG = (r: number) => cached(`s${r}`, () => new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2))

function put(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.rotation.set(rx, ry, rz)
  parent.add(m)
  return m
}

export function createRigModel(chassis: string, faction: Faction, cls: RigClass): RigModel {
  const pal = PALETTES[faction]
  const h = hashStr(chassis)
  const crestStyle = h % 3
  const jitter = ((h >> 3) % 100) / 100

  const std = (color: number, metal: number, rough: number) =>
    new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, flatShading: true, envMapIntensity: 0.9 })
  // every chassis gets its own slice of the faction palette: a hue/lightness step on the body and the accent, so
  // two machines of one faction never read as the same paint job
  const vary = (hex: number, dh: number, ds: number, dl: number) => { const c = new THREE.Color(hex); const o = { h: 0, s: 0, l: 0 }; c.getHSL(o); return c.setHSL((o.h + dh + 1) % 1, Math.min(1, Math.max(0, o.s + ds)), Math.min(0.9, Math.max(0.06, o.l + dl))).getHex() }
  const hv = ((h % 13) - 6) / 6, hs = (((h >> 4) % 11) - 5) / 5, hl = (((h >> 8) % 9) - 4) / 4
  const mPrim = std(vary(pal.primary, hv * 0.045, hs * 0.1, hl * 0.09), 0.3, 0.5)
  const mSec = std(vary(pal.secondary, -hv * 0.07, hs * 0.08, hl * 0.07), 0.35, 0.45)
  const mTrim = std(vary(pal.trim, hs * 0.03, 0, hl * 0.06), 0.8, 0.32)
  const mDark = std(vary(pal.dark, hv * 0.03, 0, hl * 0.04), 0.6, 0.55)
  const glowCol = new THREE.Color(pal.glow)
  const mGlow = new THREE.MeshBasicMaterial({ color: glowCol.clone().multiplyScalar(3) })
  const mats = [mPrim, mSec, mTrim, mDark]
  const flashables = [mPrim, mSec, mTrim, mDark]

  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)

  // legs and feet (short, thick)
  const legs: THREE.Group[] = []
  for (const s of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.z = s * 0.46; body.add(leg); legs.push(leg)
    put(leg, boxG(1.05, 0.28, 0.66), mDark, 0.12, 0.14, 0)
    put(leg, wedgeG(0.5, 0.26, 0.6), mPrim, 0.78, 0.13, 0)
    put(leg, boxG(0.56, 0.62, 0.56), mPrim, -0.02, 0.62, 0)
    put(leg, wedgeG(0.32, 0.34, 0.5), mSec, 0.3, 0.7, 0, 0, 0, 0)
    put(leg, boxG(0.5, 0.2, 0.5), mTrim, 0.0, 0.98, 0)
    if (faction === 'dominion') put(leg, boxG(0.16, 0.7, 0.72), mSec, 0.3, 0.55, 0)
  }
  // pelvis and skirts
  put(body, boxG(1.0, 0.42, 1.25), mDark, 0, 1.2, 0)
  put(body, wedgeG(0.5, 0.5, 1.1), mPrim, 0.6, 1.1, 0)
  put(body, boxG(0.5, 0.5, 1.1), mPrim, -0.6, 1.1, 0)
  if (faction === 'dominion') { for (const s of [-1, 1]) put(body, boxG(0.9, 0.75, 0.16), mSec, 0, 1.0, s * 0.72) }
  if (faction === 'concord') { for (const s of [-1, 1]) put(body, wedgeG(0.8, 0.8, 0.12), mSec, -0.1, 1.05, s * 0.7, 0, 0, Math.PI) }

  // torso: deep chest
  const chest = new THREE.Group(); chest.position.y = 1.95; body.add(chest)
  put(chest, boxG(1.15, 1.0, 1.45), mPrim, 0, 0, 0)
  put(chest, wedgeG(0.55, 0.7, 1.25), mSec, 0.82, 0.12, 0)
  put(chest, boxG(0.12, 0.34, 0.9), mDark, 0.58, -0.32, 0)
  put(chest, boxG(0.22, 0.2, 0.2), mGlow, 0.62, 0.05, 0) // reactor lamp
  put(chest, boxG(1.2, 0.18, 1.5), mTrim, 0, -0.5, 0)
  for (const s of [-1, 1]) put(chest, boxG(0.6, 0.14, 0.34), mDark, 0.45, 0.35, s * 0.4)

  // pauldrons: faction silhouettes
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(0, 0.28, s * 1.0); chest.add(sh)
    if (faction === 'concord') {
      put(sh, boxG(0.8, 0.3, 0.85), mSec, 0, 0.15, 0)
      put(sh, wedgeG(0.9, 0.55, 0.14), mPrim, -0.25, 0.3, s * 0.32, 0, 0, 0.35)
      put(sh, boxG(0.5, 0.12, 0.6), mTrim, 0.1, 0.34, 0)
    } else if (faction === 'dominion') {
      put(sh, sphG(0.62), mPrim, 0, 0.05, 0)
      put(sh, cylG(0.64, 0.64, 0.12, 12), mTrim, 0, 0.05, 0)
      put(sh, boxG(0.7, 0.5, 0.7), mDark, 0, -0.25, 0)
    } else {
      const big = s === 1 ? 1.5 : 0.85
      put(sh, boxG(0.9 * big, 0.55 * big, 0.8 * big), s === 1 ? mPrim : mSec, 0, 0.1, s * 0.12 * big)
      put(sh, wedgeG(0.7 * big, 0.4 * big, 0.5 * big), mTrim, 0.2, 0.4 * big, 0)
      put(sh, cylG(0.07, 0.07, 1.1, 5), mDark, -0.3, -0.1, s * 0.3, Math.PI / 2, 0, 0)
    }
  }

  // head: large head unit, glowing visor, crest
  const head = new THREE.Group(); head.position.set(0.05, 2.62, 0); body.add(head)
  put(head, boxG(1.0, 0.82, 1.1), mPrim, 0, 0.62, 0)
  put(head, wedgeG(0.5, 0.62, 1.0), mPrim, 0.74, 0.62, 0)
  put(head, boxG(0.9, 0.2, 1.14), mDark, -0.02, 0.12, 0)
  put(head, wedgeG(0.55, 0.28, 0.86), mSec, 0.55, 0.12, 0, 0, 0, Math.PI)
  put(head, boxG(0.16, 0.2, 1.06), mGlow, 0.68, 0.62, 0) // visor strip
  put(head, boxG(0.55, 0.12, 0.2), mDark, 0.3, 0.2, 0.36)
  for (const s of [-1, 1]) put(head, boxG(0.5, 0.34, 0.14), mTrim, -0.1, 0.55, s * 0.62)
  if (crestStyle === 0) { put(head, wedgeG(0.9, 0.55 + jitter * 0.2, 0.1), mTrim, 0.1, 1.28, 0); }
  else if (crestStyle === 1) { for (const s of [-1, 1]) put(head, wedgeG(0.7, 0.7, 0.08), mTrim, 0.0, 1.2, s * 0.3, 0, 0, 0.0) }
  else { put(head, boxG(0.5, 0.45, 0.22), mDark, -0.05, 1.2, 0); put(head, cylG(0.04, 0.04, 0.9, 4), mTrim, -0.45, 1.5, 0.3) }

  // backpack and thrusters
  const pack = new THREE.Group(); pack.position.set(-0.95, 2.0, 0); body.add(pack)
  put(pack, boxG(0.6, 1.15, 1.2), mDark, 0, 0, 0)
  put(pack, boxG(0.3, 0.9, 0.9), mSec, -0.3, 0.1, 0)
  const nozzleMats: THREE.ShaderMaterial[] = []
  const nozzles: THREE.Object3D[] = []
  const flames: THREE.Mesh[] = []
  const makeFlameMat = () => {
    const m = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: glowCol.clone() }, uT: { value: 0 }, uI: { value: 1 } },
      vertexShader: flameVert, fragmentShader: flameFrag,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    })
    nozzleMats.push(m)
    return m
  }
  const flameGeo = cached('flame', () => { const g = new THREE.ConeGeometry(0.24, 1, 10, 1, true); g.translate(0, 0.5, 0); return g })
  const addNozzle = (parent: THREE.Object3D, x: number, y: number, z: number, rz: number, r = 0.2) => {
    put(parent, cylG(r + 0.04, r, 0.34, 8), mDark, x, y, z, 0, 0, Math.PI / 2)
    put(parent, boxG(0.06, r * 1.4, r * 1.4), mGlow, x - 0.19, y, z)
    const a = new THREE.Object3D(); a.position.set(x - 0.2, y, z); parent.add(a); nozzles.push(a)
    const f = new THREE.Mesh(flameGeo, makeFlameMat())
    f.position.set(x - 0.2, y, z); f.rotation.z = Math.PI / 2 + rz; f.scale.set(r / 0.24 * 1.0, 1.2, r / 0.24 * 1.0)
    parent.add(f); flames.push(f)
  }
  addNozzle(pack, -0.5, -0.25, 0.34, 0.05); addNozzle(pack, -0.5, -0.25, -0.34, 0.05)
  if (faction === 'concord') {
    for (const s of [-1, 1]) {
      const v = put(pack, wedgeG(1.7, 1.5, 0.08), mPrim, -0.6, 0.55, s * 0.95, 0, 0, 0.25)
      v.rotation.x = s * 0.25
      put(pack, boxG(1.3, 0.06, 0.1), mGlow, -0.78, 0.9, s * 1.0)
    }
  } else if (faction === 'dominion') {
    for (const s of [-1, 1]) put(pack, cylG(0.14, 0.14, 1.5, 6), mTrim, -0.2, 0.7, s * 0.6)
  } else {
    for (const s of [-1, 1]) put(pack, cylG(0.05, 0.05, 1.2, 4), mTrim, -0.35, 0.1, s * 0.55, 0.3, 0, 0.5 * s)
    put(pack, boxG(0.5, 0.25, 0.7), mTrim, -0.1, 0.7, 0)
  }
  if (cls === 'raider') {
    for (const s of [-1, 1]) {
      put(pack, wedgeG(1.9, 1.0, 0.07), mTrim, -0.8, 0.1, s * 1.0, s * 0.35, 0, 0.2)
      put(pack, boxG(1.0, 0.05, 0.08), mGlow, -1.0, 0.3, s * 1.05, s * 0.35, 0, 0.2)
    }
    addNozzle(pack, -0.5, 0.35, 0.34, -0.05, 0.15); addNozzle(pack, -0.5, 0.35, -0.34, -0.05, 0.15)
  }
  // foot thrusters (down jets)
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(flameGeo, makeFlameMat())
    f.position.set(0, 0.04, s * 0.46); f.rotation.z = Math.PI; f.scale.set(1.3, 0.8, 1.3)
    body.add(f); flames.push(f)
  }

  // arms
  const makeArm = (s: number, weapon: boolean) => {
    const arm = new THREE.Group(); arm.position.set(0, 2.28, s * 1.38); body.add(arm)
    put(arm, cylG(0.24, 0.22, 0.75, 8), mDark, 0, -0.4, 0)
    put(arm, boxG(0.5, 0.65, 0.55), mSec, 0.12, -1.0, 0)
    put(arm, boxG(0.5, 0.3, 0.5), mTrim, 0.12, -1.38, 0)
    return arm
  }
  const armR = makeArm(-1, true); const armL = makeArm(1, false)
  armR.name = 'armR'; armL.name = 'armL'
  const muzzle = new THREE.Object3D()
  if (cls === 'brawler') {
    put(armR, boxG(0.7, 0.55, 0.55), mPrim, 0.25, -1.55, 0)
    // blade
    put(armR, boxG(3.4, 0.1, 0.5), mDark, 1.9, -1.55, 0)
    put(armR, boxG(3.2, 0.05, 0.16), mGlow, 2.1, -1.55, 0)
    put(armR, wedgeG(0.7, 0.1, 0.5), mGlow, 3.85, -1.55, 0, 0, 0, 0)
    muzzle.position.set(3.4, -1.55, 0); armR.add(muzzle)
    // heavy fist
    put(armL, boxG(1.0, 0.85, 0.9), mPrim, 0.25, -1.65, 0)
    put(armL, boxG(0.5, 0.3, 0.95), mTrim, 0.7, -1.4, 0)
    put(armL, boxG(0.9, 0.1, 0.4), mDark, 0.65, -1.45, 0)
  } else if (cls === 'marksman') {
    put(armR, boxG(0.5, 0.45, 0.45), mPrim, 0.25, -1.55, 0)
    put(armR, boxG(2.8, 0.34, 0.34), mDark, 1.6, -1.45, 0)
    put(armR, cylG(0.09, 0.09, 1.7, 8), mTrim, 3.6, -1.45, 0, 0, 0, Math.PI / 2)
    put(armR, boxG(0.8, 0.3, 0.3), mSec, 0.9, -1.2, 0)
    put(armR, cylG(0.14, 0.14, 0.7, 8), mGlow, 1.4, -1.15, 0, 0, 0, Math.PI / 2)
    put(armR, boxG(0.05, 0.1, 0.4), mGlow, 2.2, -1.45, 0)
    muzzle.position.set(4.5, -1.45, 0); armR.add(muzzle)
    put(armL, boxG(0.5, 0.45, 0.45), mPrim, 0.25, -1.5, 0)
    put(armL, boxG(0.6, 0.4, 0.35), mDark, 0.2, -0.95, 0.45)
  } else {
    put(armR, boxG(0.5, 0.45, 0.45), mPrim, 0.25, -1.5, 0)
    put(armR, boxG(1.7, 0.3, 0.36), mDark, 1.2, -1.45, 0)
    put(armR, boxG(0.5, 0.18, 0.2), mTrim, 1.5, -1.25, 0)
    put(armR, boxG(0.04, 0.12, 0.3), mGlow, 1.9, -1.45, 0)
    muzzle.position.set(2.1, -1.45, 0); armR.add(muzzle)
    put(armL, boxG(0.5, 0.45, 0.45), mPrim, 0.25, -1.5, 0)
    put(armL, boxG(1.4, 0.08, 0.3), mGlow, 0.9, -1.45, 0)
    put(armL, boxG(1.4, 0.12, 0.34), mDark, 0.9, -1.5, 0)
  }
  // faction accent: shield slab for Dominion marksman/brawler left arm
  if (faction === 'dominion' && cls !== 'marksman') put(armL, boxG(0.18, 1.6, 1.1), mSec, 0.6, -1.0, 0.55)

  const glowMats = [mGlow]
  return {
    root, height: 4.0, muzzle, armR, armL, head, legs,
    nozzles,
    setFlash(v: number) {
      for (const m of flashables) { m.emissive.setRGB(v, v * 0.92, v * 0.8); m.emissiveIntensity = v > 0.01 ? 0.55 : 0 }
    },
    setThrust(v: number, time: number) {
      for (let i = 0; i < flames.length; i++) {
        const f = flames[i]!
        const down = i >= flames.length - 2
        const base = down ? 0.7 + 0.8 * Math.min(1, v + 0.2) : 0.5 + 2.2 * v
        f.scale.y = base * (0.9 + 0.1 * Math.sin(time * 40 + i))
        const mat = f.material as THREE.ShaderMaterial
        mat.uniforms.uT!.value = time + i
        mat.uniforms.uI!.value = down ? 0.7 : 0.9 + 0.5 * v
      }
    },
    setGlow(v: number) { for (const m of glowMats) m.color.copy(glowCol).multiplyScalar(1 + 2 * v) },
    dispose() { for (const m of mats) m.dispose(); for (const m of nozzleMats) m.dispose(); mGlow.dispose() },
  }
}

/** The stand-in provider: every chassis uses the procedural builder. */
export const proceduralProvider: ModelProvider = {
  has: () => true,
  create: createRigModel,
}
