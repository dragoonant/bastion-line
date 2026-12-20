import * as THREE from 'three'
import type { Env } from './types'
import type { Billboards, Streaks } from './particles'
import { BASTION_X, canvasTex, DIVIDER_W, FIELD_LEN, LANE_W, LANE_Z, mergeStaticChildren, R, Rng, wx } from './util'
import { glowDisc, horizonLayer } from './horizon'
import type { QualitySettings } from './quality'

export interface EnvLook {
  hemiSky: number; hemiGround: number; hemiI: number
  keyColor: number; keyI: number; keyPos: [number, number, number]
  rimColor: number; rimI: number; rimPos: [number, number, number]
  fogColor: number; fogDensity: number
  exposure: number; bloomThreshold: number; bloomStrength: number
  envI: number
}

export const LOOKS: Record<Env, EnvLook> = {
  orbit: { hemiSky: 0x7f9bd8, hemiGround: 0x1a1830, hemiI: 0.32, keyColor: 0xfff1de, keyI: 1.35, keyPos: [-50, 70, 55], rimColor: 0x4f8cff, rimI: 1.1, rimPos: [60, 30, -70], fogColor: 0x070a14, fogDensity: 0.0006, exposure: 0.95, bloomThreshold: 2.0, bloomStrength: 0.4, envI: 0.38 },
  ground: { hemiSky: 0xffb48a, hemiGround: 0x3a2a3a, hemiI: 0.42, keyColor: 0xffc08a, keyI: 1.6, keyPos: [-60, 36, 50], rimColor: 0x7d8fe0, rimI: 1.0, rimPos: [70, 22, -60], fogColor: 0x8a5a58, fogDensity: 0.0040, exposure: 0.99, bloomThreshold: 2.0, bloomStrength: 0.4, envI: 0.36 },
  deep: { hemiSky: 0x3a9aa6, hemiGround: 0x061c22, hemiI: 0.5, keyColor: 0xa6ecff, keyI: 1.25, keyPos: [-20, 80, 30], rimColor: 0x3fd8c0, rimI: 1.2, rimPos: [50, 20, -60], fogColor: 0x0e4048, fogDensity: 0.0078, exposure: 0.9, bloomThreshold: 2.0, bloomStrength: 0.4, envI: 0.34 },
  storm: { hemiSky: 0x8a98b0, hemiGround: 0x3a2c20, hemiI: 0.55, keyColor: 0xffe2b0, keyI: 1.5, keyPos: [-40, 50, 50], rimColor: 0x9ab6ff, rimI: 1.1, rimPos: [50, 30, -60], fogColor: 0x54402c, fogDensity: 0.0052, exposure: 0.9, bloomThreshold: 2.0, bloomStrength: 0.4, envI: 0.3 },
}

export interface EnvCtx { time: number; dt: number; billboards: Billboards; smoke: Billboards; streaks: Streaks; q: QualitySettings; camera: THREE.Camera; /** 0..1: fog and haze thin out as the camera pulls back, so a far view reads as clearly as a near one */ fogK?: number }
export interface EnvInstance {
  group: THREE.Group
  update(c: EnvCtx): void
  /** 0..1 lightning/sky flash, read by the runtime to lift ambient light */
  flash: number
}

const skyVert = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position = p.xyww; }`
const skyFrag = `
uniform float uMode; uniform float uTime; uniform float uFlash; uniform vec3 uBolt; varying vec3 vDir;
float h31(vec3 p){ p = fract(p*0.3183099+vec3(0.1,0.2,0.3)); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*vn(p); p*=2.07; a*=0.5; } return s; }
float fbm3(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<3;i++){ s+=a*vn(p); p*=2.07; a*=0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  vec3 col = vec3(0.0);
  if(uMode < 0.5){ // orbit
    float st = 0.0;
    for(int k=0;k<3;k++){ vec3 q = d*(90.0+float(k)*70.0); vec3 c=floor(q); float h=h31(c+float(k)*7.0);
      if(h>0.972){ vec3 f=fract(q)-0.5; st += smoothstep(0.32,0.0,length(f))*(h-0.972)*50.0; } }
    vec3 mwAxis = normalize(vec3(0.35,0.55,-0.75));
    float band = exp(-pow(dot(d,mwAxis)*3.2,2.0));
    float n = fbm(d*3.2+vec3(2.0,1.0,0.0));
    vec3 neb = mix(vec3(0.10,0.05,0.22), vec3(0.04,0.22,0.38), vn(d*2.0+3.0)) * band * (0.35+1.4*n);
    col = vec3(st) * vec3(0.9,0.95,1.1) + neb + vec3(0.004,0.006,0.012);
  } else if(uMode < 1.5){ // ground dusk: dusty rose horizon, violet zenith, low sun, banded clouds
    float y = d.y;
    vec3 hor = vec3(0.60,0.37,0.34), mid = vec3(0.42,0.24,0.42), top = vec3(0.05,0.07,0.19);
    col = mix(hor, mid, smoothstep(0.0,0.20,y)); col = mix(col, top, smoothstep(0.16,0.75,y));
    vec3 sun = normalize(vec3(0.55,0.07,-0.78));
    float sd = max(dot(d,sun),0.0);
    col += vec3(1.0,0.52,0.24)*pow(sd,9.0)*0.95 + vec3(1.0,0.72,0.42)*pow(sd,60.0)*0.9 + vec3(1.0,0.9,0.7)*pow(sd,900.0)*4.0;
    float cl = fbm(vec3(d.x*4.0/(0.25+abs(d.y)),d.y*14.0,d.z*4.0/(0.25+abs(d.y)) )+vec3(uTime*0.01,0.0,0.0));
    float cm = smoothstep(0.45,0.8,cl) * smoothstep(0.0,0.12,y) * (1.0-smoothstep(0.35,0.7,y));
    col = mix(col, mix(vec3(0.25,0.13,0.25), vec3(1.0,0.55,0.3), pow(sd,3.0)), cm*0.7);
    col = mix(col, vec3(0.62,0.38,0.36), exp(-max(y,0.0)*14.0)*0.55);
    { // high cirrus streaks catching the last light, first stars near the zenith
      float ci = fbm3(vec3(d.x*2.0/(0.3+y)+uTime*0.004, y*38.0, d.z*2.0/(0.3+y)));
      col += mix(vec3(0.9,0.45,0.3), vec3(0.55,0.4,0.7), smoothstep(0.1,0.6,y)) * smoothstep(0.55,0.85,ci) * smoothstep(0.12,0.3,y) * (1.0-smoothstep(0.6,0.95,y)) * 0.35;
      vec3 q = d*210.0; vec3 c = floor(q); float hh = h31(c);
      if(hh>0.985){ vec3 f = fract(q)-0.5; col += vec3(0.9,0.9,1.0)*smoothstep(0.3,0.0,length(f))*(hh-0.985)*40.0*smoothstep(0.35,0.7,y); }
    }
  } else if(uMode < 2.5){ // storm: three rolling cloud decks, lightning lighting them from within
    float y = d.y;
    vec3 hor = vec3(0.52,0.37,0.22), zen = vec3(0.02,0.03,0.05);
    col = mix(hor, zen, smoothstep(0.0,0.5,y));
    float lit = uFlash * exp(-(1.0-dot(d, normalize(uBolt)))*5.0);
    float flashAll = uFlash*0.22;
    vec3 acc = col;
    for(int k=0;k<3;k++){
      float fk = float(k);
      vec2 p = d.xz / (max(d.y,0.0) + 0.09 + fk*0.13) * (1.5 - 0.3*fk) + vec2(uTime*(0.05+0.035*fk), uTime*0.018*(1.0+fk));
      float n = fbm(vec3(p*1.15, fk*3.1 + uTime*0.012));
      float dens = smoothstep(0.38, 0.72, n) * smoothstep(-0.01, 0.07, y);
      float thick = smoothstep(0.40, 0.92, n);
      vec3 cc = mix(vec3(0.30,0.22,0.16), vec3(0.012,0.015,0.026), thick*thick);
      cc += vec3(0.62,0.70,1.0) * (lit*(0.35+1.7*thick) + flashAll);
      cc += vec3(0.55,0.34,0.18) * (1.0-thick) * (1.0 - smoothstep(0.0,0.4,y)) * 0.55;
      acc = mix(acc, cc, dens*(0.9-0.1*fk));
    }
    col = acc + vec3(0.55,0.62,0.95)*lit*0.4;
    col = mix(col, vec3(0.40,0.30,0.20), exp(-max(y,0.0)*8.0)*0.5);
    { // a bruised sun smeared behind the deck, and rain curtains hanging from the cloud base on the horizon
      vec3 sun = normalize(vec3(-0.5,0.06,-0.8)); float sd = max(dot(d,sun),0.0);
      col += vec3(0.85,0.45,0.2) * (pow(sd,14.0)*0.5 + pow(sd,120.0)*0.7) * (1.0-smoothstep(0.0,0.35,y)*0.7);
      float rain = fbm3(vec3(atan(d.z,d.x)*9.0+uTime*0.05, y*3.0, 0.0));
      col = mix(col, vec3(0.26,0.2,0.16), smoothstep(0.5,0.85,rain) * (1.0-smoothstep(0.0,0.2,abs(y-0.04))) * 0.45);
    }
  } else { // deep: surface light far above, blue-green water column, shafts
    float y = d.y;
    vec3 abyss = vec3(0.004,0.03,0.045), mid = vec3(0.02,0.15,0.19), surf = vec3(0.10,0.52,0.54);
    col = mix(abyss, mid, smoothstep(-0.6,0.15,y)); col = mix(col, surf, smoothstep(0.05,0.95,y)*0.9);
    float ang = atan(d.z, d.x);
    float sh = vn(vec3(ang*7.0, 0.0, uTime*0.05)) * vn(vec3(ang*17.0+3.0, 1.0, uTime*0.08));
    col += vec3(0.25,0.85,0.8) * pow(sh,1.6) * smoothstep(0.02,0.6,y) * 0.7;
    float rip = fbm3(vec3(d.x/(y+0.3)*2.0 + uTime*0.04, d.z/(y+0.3)*2.0, uTime*0.03));
    col += vec3(0.2,0.72,0.66) * smoothstep(0.5,0.95,y) * rip * 0.7;
    col = mix(col, vec3(0.03,0.16,0.20), exp(-abs(y)*5.0)*0.65);
  }
  gl_FragColor = vec4(col, 1.0);
}`

function skyDome(mode: number): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMode: { value: mode }, uTime: { value: 0 }, uFlash: { value: 0 }, uBolt: { value: new THREE.Vector3(0.2, 0.5, -0.8) } },
    vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), mat)
  mesh.renderOrder = -10; mesh.frustumCulled = false
  return { mesh, mat }
}

/** Painted launch-deck lane fields, drawn once per environment. 19.7 px per world unit both ways. */
const LT_W = 4096, LT_LEN = FIELD_LEN + 4, LT_H = Math.round(LT_W * LANE_W / LT_LEN)
function laneTexture(env: Env, lane: 0 | 1): THREE.CanvasTexture {
  const W = LT_W, H = LT_H, ppu = W / LT_LEN
  return canvasTex(W, H, (g) => {
    const rail = env === 'orbit' ? '#46e0ff' : env === 'ground' ? '#e9e4d4' : env === 'deep' ? '#7fe8d4' : '#cfc3a4'
    const alpha = env === 'storm' ? 0.78 : 1
    const X = (worldX: number) => (worldX + LT_LEN / 2) * ppu
    g.clearRect(0, 0, W, H)
    // deck fill with a soft vignette toward the edges
    g.globalAlpha = env === 'orbit' ? 0.5 : 0.4
    g.fillStyle = '#10161e'; g.fillRect(0, 8, W, H - 16)
    g.globalAlpha = alpha
    // edge rails
    g.fillStyle = rail
    g.fillRect(0, 6, W, 7); g.fillRect(0, H - 13, W, 7)
    // two faint lateral guide lines at the thirds, dashed: they show the width of the field
    g.globalAlpha = alpha * 0.28
    for (const f of [1 / 3, 2 / 3]) for (let x = 40; x < W; x += 120) g.fillRect(x, H * f - 2, 60, 4)
    g.globalAlpha = alpha
    // hazard chevron launch zones at both carrier ends and in front of each bastion
    const chev = (cx: number, w: number, pad = 26) => {
      g.save(); g.beginPath(); g.rect(cx - w / 2, pad, w, H - pad * 2); g.clip()
      g.fillStyle = '#1b1f24'; g.fillRect(cx - w / 2, pad, w, H - pad * 2)
      g.strokeStyle = '#f2b81c'; g.lineWidth = 16
      for (let i = -H; i < w + H; i += 52) { g.beginPath(); g.moveTo(cx - w / 2 + i, H - pad); g.lineTo(cx - w / 2 + i + 60, pad); g.stroke() }
      g.restore()
    }
    chev(X(wx(0) + 8), 16 * ppu); chev(X(wx(100) - 8), 16 * ppu)
    for (const bx of [BASTION_X, 100 - BASTION_X]) chev(X(wx(bx) + (bx < 50 ? 19 : -19)), 8 * ppu, 130)
    // centre-line dashes along the lane axis
    g.fillStyle = '#f2b81c'; g.globalAlpha = alpha * 0.55
    for (let x = 60; x < W; x += 140) g.fillRect(x, H / 2 - 4, 56, 8)
    g.globalAlpha = alpha
    // big stencil lane numbers, painted across the field
    // range lines every 10% of the lane length (a brighter midline at 50%), faint, so distance reads across the open midfield
    g.fillStyle = rail
    for (let u = 10; u < 100; u += 10) { g.globalAlpha = alpha * (u === 50 ? 0.55 : 0.2); const w = u === 50 ? 7 : 4; g.fillRect(X(wx(u)) - w / 2, 14, w, H - 28) }
    // small lane numbers near each side's Carrier edge, out of the fighting
    g.fillStyle = '#e9e4d4'; g.font = 'bold 120px "Saira Stencil One", Impact, "Arial Black", sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center'
    g.globalAlpha = alpha * 0.8
    for (const u of [4.5, 95.5]) g.fillText(String(lane + 1), X(wx(u)), H - 90)
    g.globalAlpha = alpha
    // distance ticks
    g.fillStyle = rail
    for (let u = 0; u <= 100; u += 10) { const x = X(wx(u)); g.fillRect(x - 3, 13, 6, 22); g.fillRect(x - 3, H - 35, 6, 22) }
    g.globalAlpha = 0.5
    for (let i = 0; i < 1400; i++) { g.fillStyle = Math.random() < 0.5 ? '#000' : '#ccc'; g.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 14, 1) }
  })
}

/** the slim divider between the lanes: a recessed trench with an energy barrier line, our own design */
function makeDivider(env: Env, rail: THREE.Material): THREE.Group {
  const g = new THREE.Group()
  const trench = new THREE.Mesh(new THREE.BoxGeometry(FIELD_LEN + 6, 0.5, DIVIDER_W - 1.2), new THREE.MeshStandardMaterial({ color: env === 'orbit' ? 0x0a1018 : 0x15100e, roughness: 0.9, metalness: 0.4 }))
  trench.position.set(0, -0.05, 0); g.add(trench)
  const line = new THREE.Mesh(new THREE.BoxGeometry(FIELD_LEN + 6, 0.14, 0.34), rail); line.position.set(0, 0.2, 0); g.add(line)
  // pylons holding the barrier line, every 10 units
  const pylon = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 2.2, 0.9), new THREE.MeshStandardMaterial({ color: 0x1b2230, roughness: 0.6, metalness: 0.6, flatShading: true }), 11)
  const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.4, 0.5), rail, 11)
  for (let i = 0; i < 11; i++) { dummy.position.set(-FIELD_LEN / 2 + i * (FIELD_LEN / 10), 1.1, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); pylon.setMatrixAt(i, dummy.matrix); dummy.position.y = 2.4; dummy.updateMatrix(); cap.setMatrixAt(i, dummy.matrix) }
  g.add(pylon, cap)
  return g
}

function makeLanes(env: Env): THREE.Group {
  const g = new THREE.Group()
  for (const lane of [0, 1] as const) {
    const m = new THREE.MeshBasicMaterial({ map: laneTexture(env, lane), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    m.color.setScalar(env === 'orbit' ? 1.3 : 0.9)
    const p = new THREE.Mesh(new THREE.PlaneGeometry(LT_LEN, LANE_W), m)
    p.rotation.x = -Math.PI / 2
    p.position.set(0, 0.07, lane === 0 ? -LANE_Z : LANE_Z)
    p.renderOrder = 1
    g.add(p)
  }
  const railMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(env === 'orbit' ? 0x46e0ff : env === 'ground' ? 0xffd9a0 : env === 'deep' ? 0x7fe8d4 : 0xffc880).multiplyScalar(2.2) })
  g.add(makeDivider(env, railMat))
  return g
}

function groundTexture(base: [number, number, number], scar: [number, number, number], seed: number): THREE.CanvasTexture {
  const rng = new Rng(seed)
  return canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = `rgb(${base.join(',')})`; g.fillRect(0, 0, w, h)
    for (let i = 0; i < 2600; i++) {
      const x = rng.next() * w, y = rng.next() * h, r = 4 + rng.next() * 46, k = rng.next()
      const c = k < 0.5 ? base : scar
      const a = 0.04 + rng.next() * 0.1
      const gr = g.createRadialGradient(x, y, 0, x, y, r)
      gr.addColorStop(0, `rgba(${c.map((v) => Math.max(0, Math.min(255, v + (rng.next() - 0.5) * 60))).join(',')},${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2)
    }
    // pebbles and scuffs (no long strokes: the texture tiles)
    for (let i = 0; i < 900; i++) {
      const x = rng.next() * w, y = rng.next() * h, r = 0.8 + rng.next() * 2.6
      g.fillStyle = rng.next() < 0.5 ? 'rgba(0,0,0,0.28)' : 'rgba(255,240,220,0.14)'
      g.beginPath(); g.ellipse(x, y, r * 1.6, r, rng.next() * 3, 0, 7); g.fill()
    }
    for (let i = 0; i < 18; i++) { // craters
      const x = rng.next() * w, y = rng.next() * h, r = 10 + rng.next() * 40
      const gr = g.createRadialGradient(x, y, r * 0.2, x, y, r)
      gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(0.7, 'rgba(0,0,0,0.2)'); gr.addColorStop(1, 'rgba(255,255,255,0.08)')
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill()
    }
  })
}

function windowsTexture(): THREE.CanvasTexture {
  const rng = new Rng(55)
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#05060a'; g.fillRect(0, 0, w, h)
    for (let y = 6; y < h - 6; y += 10) for (let x = 6; x < w - 6; x += 9) {
      if (rng.next() < 0.45) { g.fillStyle = rng.next() < 0.7 ? '#ffb96b' : '#ffe6b0'; g.fillRect(x, y, 4, 5) }
    }
  })
}

function panelTexture(tint: string): THREE.CanvasTexture {
  const rng = new Rng(9)
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = tint; g.fillRect(0, 0, w, h)
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2
    for (let x = 0; x <= w; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke() }
    for (let y = 0; y <= h; y += 128) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke() }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${rng.next() < 0.5 ? '255,255,255' : '0,0,0'},${rng.next() * 0.08})`; g.fillRect(rng.next() * w, rng.next() * h, rng.next() * 40, rng.next() * 8) }
    g.fillStyle = 'rgba(255,255,255,0.25)'
    for (let x = 12; x < w; x += 128) for (let y = 12; y < h; y += 128) { g.fillRect(x, y, 3, 3); g.fillRect(x + 100, y, 3, 3) }
  })
}

const dummy = new THREE.Object3D()

function buildOrbit(q: QualitySettings): EnvInstance {
  const group = new THREE.Group()
  const sky = skyDome(0); group.add(sky.mesh)
  // deck plates under lanes, with gaps and hard-light guide rails
  const panel = panelTexture('#2a3544'); panel.wrapS = panel.wrapT = THREE.RepeatWrapping; panel.repeat.set(1, 1)
  const plateMat = new THREE.MeshStandardMaterial({ map: panel, color: 0xb8c4d6, metalness: 0.5, roughness: 0.6, envMapIntensity: 0.8 })
  const plateGeo = new THREE.BoxGeometry(1, 1, 1)
  const plates = new THREE.InstancedMesh(plateGeo, plateMat, 64); let n = 0
  const segs = 8, segLen = (FIELD_LEN + 4) / segs
  for (const z of [-LANE_Z, LANE_Z]) for (let i = 0; i < segs; i++) {
    dummy.position.set(-(FIELD_LEN + 4) / 2 + segLen * (i + 0.5), -0.5 - (i % 2) * 0.12, z); dummy.scale.set(segLen - 1.2, 1, LANE_W - 1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); plates.setMatrixAt(n++, dummy.matrix)
  }
  // centre spine under the divider
  for (let i = 0; i < segs; i++) { dummy.position.set(-(FIELD_LEN + 4) / 2 + segLen * (i + 0.5), -0.9, 0); dummy.scale.set(segLen - 2.5, 0.8, DIVIDER_W - 0.6); dummy.updateMatrix(); plates.setMatrixAt(n++, dummy.matrix) }
  plates.count = n; group.add(plates)
  // outer rails: emissive strips along each lane's outside edge, with posts
  const railMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x46e0ff).multiplyScalar(2.2) })
  for (const z of [-LANE_Z, LANE_Z]) {
    const s = Math.sign(z)
    const r = new THREE.Mesh(new THREE.BoxGeometry(FIELD_LEN + 4, 0.18, 0.2), railMat); r.position.set(0, 0.12, z + s * (LANE_W / 2 - 0.4)); group.add(r)
    const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 1.1, 0.5), plateMat, 17)
    for (let i = 0; i < 17; i++) { dummy.position.set(-(FIELD_LEN + 4) / 2 + i * ((FIELD_LEN + 4) / 16), 0.5, z + s * (LANE_W / 2 - 0.4)); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); post.setMatrixAt(i, dummy.matrix) }
    group.add(post)
  }
  // planet limb
  const planetMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vN; varying vec3 vP; varying vec3 vWP; void main(){ vN = normalize(normalMatrix*normal); vP = position; vec4 w = modelMatrix*vec4(position,1.0); vWP=w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vP; varying vec3 vWP; uniform float uTime;
      float h(vec3 p){ p=fract(p*0.3183099+vec3(0.1,0.2,0.3)); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){
        vec3 n = normalize(vN); vec3 V = normalize(cameraPosition - vWP);
        vec3 L = normalize(vec3(-0.5,0.6,0.7));
        float d = clamp(dot(n,L)*1.2+0.15,0.0,1.0);
        vec3 p = normalize(vP)*7.0;
        float bands = 0.5;
        float cl = vn(p*3.0 + vec3(uTime*0.01,0.0,0.0));
        vec3 land = mix(vec3(0.03,0.10,0.22), vec3(0.20,0.26,0.16), smoothstep(0.52,0.58, vn(p*0.8)+0.25*vn(p*3.1)));
        vec3 col = mix(land, vec3(0.9,0.93,1.0), smoothstep(0.55,0.9,cl)*0.5) * (0.45+0.55*bands*0.3+0.2);
        col *= d*0.9;
        float rim = pow(1.0-max(dot(n,V),0.0), 3.0);
        col *= 0.5;
        col += vec3(0.25,0.55,1.0) * rim * (0.2+0.7*d) * 0.6;
        gl_FragColor = vec4(col,1.0);
      }`,
    fog: false,
  })
  const planet = new THREE.Mesh(new THREE.SphereGeometry(900, 72, 48), planetMat)
  planet.position.set(60, -930, -380); planet.rotation.set(0.4, 0.7, 0.2); group.add(planet)
  const atmoMat = new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vN; varying vec3 vWP; void main(){ vN = normalize(normalMatrix*normal); vec4 w = modelMatrix*vec4(position,1.0); vWP=w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vWP; void main(){ vec3 V = normalize(cameraPosition - vWP); float f = pow(1.0-abs(dot(normalize(vN),V)), 4.0); gl_FragColor = vec4(vec3(0.25,0.55,1.0)*f*1.4, f); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, fog: false,
  })
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(930, 48, 32), atmoMat); atmo.position.copy(planet.position); group.add(atmo)
  // ring of orbital foundries
  const ringN = Math.round(260 * q.envDetail) + 40
  const ring = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x8e9bb0, metalness: 0.6, roughness: 0.5, emissive: 0x20324a, emissiveIntensity: 0.8 }), ringN)
  const lit = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.8, 0.45).multiplyScalar(2) }), ringN)
  for (let i = 0; i < ringN; i++) {
    const a = (i / ringN) * Math.PI * 2
    const rad = 1250
    // ring around the planet's equator tilted toward the camera, seen as an arc behind the field
    const px = Math.cos(a) * rad, pz = Math.sin(a) * rad
    dummy.position.set(60 + px, -930 + 260 + pz * 0.25, -380 + pz * 0.97 - 300)
    const big = i % 11 === 0
    const sz = big ? 14 + R.next() * 16 : 4 + R.next() * 7
    dummy.scale.set(sz * 1.8, sz * 0.5, sz * 0.8); dummy.rotation.set(0, -a, 0); dummy.updateMatrix(); ring.setMatrixAt(i, dummy.matrix)
    dummy.scale.set(sz * 0.18, sz * 0.18, sz * 0.18); dummy.position.y += sz * 0.35; dummy.updateMatrix(); lit.setMatrixAt(i, dummy.matrix)
  }
  ring.frustumCulled = false; lit.frustumCulled = false
  group.add(ring, lit)
  // closer foundry stations
  const stationMat = new THREE.MeshStandardMaterial({ color: 0x6b7686, metalness: 0.7, roughness: 0.45, flatShading: true, envMapIntensity: 0.8 })
  const winMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.85, 1.0).multiplyScalar(2.2) })
  const stations: [number, number, number, number][] = [[-260, 70, -420, 1.4], [170, 110, -520, 1.9], [380, 60, -380, 1.0]]
  for (const [sx, sy, sz, sc] of stations) {
    const st = new THREE.Group(); st.position.set(sx, sy, sz); st.scale.setScalar(sc * 2); st.rotation.y = 0.6
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 28, 12), stationMat); hub.rotation.z = Math.PI / 2; st.add(hub)
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(16, 1.6, 6, 28), stationMat); wheel.rotation.y = Math.PI / 2; st.add(wheel)
    for (let k = 0; k < 8; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.8, 32, 0.8), stationMat); sp.rotation.x = (k / 8) * Math.PI; st.add(sp) }
    for (let k = 0; k < 16; k++) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), winMat); const a = (k / 16) * Math.PI * 2; w.position.set(0, Math.cos(a) * 16, Math.sin(a) * 16); st.add(w) }
    mergeStaticChildren(st)
    group.add(st)
  }
  // drifting debris
  const debrisN = Math.round(110 * q.envDetail) + 12
  const debris = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x7a7468, roughness: 0.9, metalness: 0.2, flatShading: true }), debrisN)
  const dd: { p: THREE.Vector3; s: number; r: THREE.Vector3; v: THREE.Vector3 }[] = []
  for (let i = 0; i < debrisN; i++) {
    const near = i % 3 === 0
    dd.push({ p: new THREE.Vector3(R.sym(250), near ? R.range(-22, -6) : R.range(-45, 80), near ? R.sym(100) : (R.next() < 0.7 ? -R.range(80, 210) : R.range(80, 135))), s: R.range(0.4, near ? 1.3 : 3.2), r: new THREE.Vector3(R.next(), R.next(), R.next()), v: new THREE.Vector3(R.sym(0.5), R.sym(0.1), R.sym(0.3)) })
  }
  debris.frustumCulled = false; group.add(debris)
  const inst: EnvInstance = {
    group, flash: 0,
    update(c) {
      sky.mat.uniforms.uTime!.value = c.time; planetMat.uniforms.uTime!.value = c.time
      for (let i = 0; i < dd.length; i++) {
        const d = dd[i]!
        dummy.position.set(((d.p.x + d.v.x * c.time + 350) % 700) - 350, d.p.y + Math.sin(c.time * 0.3 + i) * 0.6, d.p.z + d.v.z * c.time)
        dummy.rotation.set(d.r.x * c.time * 0.3, d.r.y * c.time * 0.25, d.r.z * c.time * 0.2); dummy.scale.setScalar(d.s); dummy.updateMatrix(); debris.setMatrixAt(i, dummy.matrix)
      }
      debris.instanceMatrix.needsUpdate = true
    },
  }
  return inst
}

const _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _vc = new THREE.Vector3(), _vd = new THREE.Vector3()
const resFor = (q: QualitySettings): number => (q.envDetail >= 1 ? 4096 : q.envDetail > 0.5 ? 3072 : 2048)

function buildGround(q: QualitySettings): EnvInstance {
  const group = new THREE.Group()
  const sky = skyDome(1); group.add(sky.mesh)
  // low sun on the far side of the field, partly hidden by the ruined skyline
  group.add(glowDisc(new THREE.Vector3(0.55, 0.075, -0.78), 880, 640, new THREE.Color(1.0, 0.5, 0.22).multiplyScalar(0.85), -9))
  group.add(glowDisc(new THREE.Vector3(0.55, 0.075, -0.78), 870, 170, new THREE.Color(1.0, 0.85, 0.55).multiplyScalar(1.4), -9))
  const tex = groundTexture([112, 92, 80], [60, 46, 44], 3); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(22, 12)
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2600, 1500), new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 0.95, metalness: 0.05, envMapIntensity: 0.4 }))
  plane.rotation.x = -Math.PI / 2; plane.position.y = 0; group.add(plane)
  // layered horizon: far ridgelines, then two ruined skylines with depth haze, then dark wreck silhouettes
  const res = resFor(q)
  group.add(
    horizonLayer({ kind: 'ridge', radius: 860, height: 300, y0: -70, seed: 5, top: '#b3786d', base: '#9b6761', relief: 0.40, res, renderOrder: -8 }),
    horizonLayer({ kind: 'ridge', radius: 760, height: 260, y0: -60, seed: 9, top: '#94615f', base: '#8f5e5d', relief: 0.34, res, renderOrder: -7 }),
    horizonLayer({ kind: 'ruins', radius: 660, height: 330, y0: -45, seed: 21, top: '#6d4458', base: '#8d5b5f', lit: '#ffc99a', litDensity: 0.10, relief: 0.42, res, renderOrder: -6 }),
    horizonLayer({ kind: 'towers', radius: 590, height: 420, y0: -50, seed: 27, top: '#4d3048', base: '#7e4f58', lit: '#ffd6a0', litDensity: 0.18, relief: 0.62, res, renderOrder: -5.5 }),
    horizonLayer({ kind: 'ruins', radius: 520, height: 300, y0: -40, seed: 33, top: '#33263a', base: '#6e4652', lit: '#ffb868', litDensity: 0.26, relief: 0.34, res, renderOrder: -5 }),
    horizonLayer({ kind: 'wrecks', radius: 360, height: 140, y0: -14, seed: 44, top: '#1c1520', base: '#4a3340', relief: 0.5, res: Math.round(res * 0.75), renderOrder: -4 }),
  )
  const rng = new Rng(41)
  // ruined walls and rocks near the field
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x4a4048, roughness: 0.95, flatShading: true })
  const nR = Math.round(70 * q.envDetail) + 10
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), rockMat, nR)
  for (let i = 0; i < nR; i++) {
    const side = rng.next() < 0.6 ? -1 : 1
    dummy.position.set(rng.sym(220), 0, side * (78 + rng.next() * 110)); const s = 1.3 + rng.next() * 6.4
    dummy.scale.set(s * 1.5, s, s * 1.2); dummy.rotation.set(0, rng.next() * 6, 0); dummy.updateMatrix(); rocks.setMatrixAt(i, dummy.matrix)
  }
  group.add(rocks)
  const inst: EnvInstance = {
    group, flash: 0,
    update(c) {
      sky.mat.uniforms.uTime!.value = c.time
      // slow warm dust drifting across the field
      const n = Math.floor(c.dt * 18 * c.q.particleScale + R.next())
      for (let i = 0; i < n; i++) c.smoke.emit({ x: R.range(-125, 125), y: R.range(0.3, 10), z: R.range(-44, 44), vx: R.range(1.6, 4), vy: R.range(0, 0.25), vz: R.sym(0.3), life: R.range(4, 7), size0: 5, size1: 15, r0: 0.55, g0: 0.4, b0: 0.34, a0: 0.12, spin: R.sym(0.2) })
    },
  }
  return inst
}

/** low ochre haze for the storm map: thin over the lanes, thick toward the field edges, drifting with the wind (+x); lightning lifts it */
const hazeFrag = `
uniform float uT; uniform float uFlash; uniform float uK; uniform vec3 uCol; varying vec2 vP;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
void main(){
  vec2 w = vP - vec2(uT*7.0, uT*1.2);
  float n = vn(w*0.022)*0.55 + vn(w*0.06+7.0)*0.3 + vn(w*0.15+3.0)*0.15;
  float ex = smoothstep(95.0, 180.0, abs(vP.x)), ez = smoothstep(54.0, 105.0, abs(vP.y));
  float edge = max(ex, ez);
  float wgt = 0.06 + 0.94*edge;
  float a = smoothstep(0.25, 0.8, n) * wgt * uK * (1.0 - 0.5*uFlash);
  float lim = 1.0 - smoothstep(300.0, 520.0, length(vP*vec2(0.75,1.0)));
  gl_FragColor = vec4(uCol*(1.0+uFlash*1.6), a*lim);
}`

function buildStorm(q: QualitySettings): EnvInstance {
  const group = new THREE.Group()
  const sky = skyDome(2); group.add(sky.mesh)
  const geo = new THREE.PlaneGeometry(1500, 900, 220, 120); geo.rotateX(-Math.PI / 2)
  const p = geo.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i)
    const play = 1 - Math.min(1, Math.max(0, (Math.abs(z) - 66) / 36)) // 1 inside the lanes
    const dune = Math.sin(x * 0.021 + z * 0.012) * 3.6 + Math.sin(x * 0.053 - z * 0.037) * 1.5 + Math.sin(z * 0.045) * 2.2 + Math.max(0, Math.abs(z) - 62) * 0.02
    p.setY(i, dune * (1 - play) - 0.02 * play + (Math.sin(x * 0.4 + z * 0.1) * 0.05) * play)
  }
  geo.computeVertexNormals()
  const sand = groundTexture([158, 122, 82], [96, 70, 44], 8); sand.wrapS = sand.wrapT = THREE.RepeatWrapping; sand.repeat.set(15, 9)
  group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: sand, roughness: 1, metalness: 0, envMapIntensity: 0.25 })))
  const res = resFor(q)
  group.add(
    horizonLayer({ kind: 'dunes', radius: 860, height: 260, y0: -60, seed: 12, top: '#6b5238', base: '#4d3a28', relief: 0.30, res, renderOrder: -8 }),
    horizonLayer({ kind: 'dunes', radius: 700, height: 240, y0: -50, seed: 14, top: '#4d3a28', base: '#3d2e22', relief: 0.26, res, renderOrder: -7 }),
    horizonLayer({ kind: 'pylons', radius: 560, height: 260, y0: -40, seed: 17, top: '#2b221b', base: '#40301f', relief: 0.40, res, renderOrder: -6, opacity: 0.9 }),
    horizonLayer({ kind: 'wrecks', radius: 400, height: 150, y0: -16, seed: 19, top: '#17110e', base: '#34261a', relief: 0.5, res: Math.round(res * 0.75), renderOrder: -5 }),
  )
  // distant wrecks and pylons silhouettes
  const wMat = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 1, flatShading: true })
  const rng = new Rng(77)
  for (let i = 0; i < 14; i++) {
    const hh = 22 + rng.next() * 54
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5 + rng.next() * 0.8, 2 + rng.next() * 2.4, hh, 5), wMat)
    m.position.set(rng.sym(480), hh * 0.45, -110 - rng.next() * 260); m.rotation.set(rng.sym(0.22), rng.next() * 3, rng.sym(0.3)); group.add(m)
  }
  const hazeMats: THREE.ShaderMaterial[] = []
  const layers = q.tier === 'low' ? 1 : 3
  for (let i = 0; i < layers; i++) {
    const m = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uFlash: { value: 0 }, uK: { value: [0.8, 0.65, 0.55][i]! }, uCol: { value: new THREE.Color(0.30, 0.24, 0.17) } },
      vertexShader: 'varying vec2 vP; void main(){ vP = (modelMatrix*vec4(position,1.0)).xz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: hazeFrag, transparent: true, depthWrite: false, fog: false,
    })
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(900, 640), m); pl.rotation.x = -Math.PI / 2; pl.position.set(0, [3.2, 8.5, 16][i]!, 0); pl.renderOrder = 3 + i
    hazeMats.push(m); group.add(pl)
  }
  const inst: EnvInstance = {
    group, flash: 0,
    update(c) {
      sky.mat.uniforms.uTime!.value = c.time
      const hk = Math.min(1, (c.fogK ?? 1) * 1.5)
      hazeMats.forEach((m, i) => { m.uniforms.uT!.value = c.time; m.uniforms.uFlash!.value = inst.flash; m.uniforms.uK!.value = [0.8, 0.65, 0.55][i]! * hk })
      // deterministic lightning: bolts at pseudo-random times, each with its own place in the cloud deck
      const slot = Math.floor(c.time / 2.6)
      const hs = Math.sin(slot * 91.7 + 3.1) * 43758.5453; const h = hs - Math.floor(hs)
      const h2s = Math.sin(slot * 17.3 + 8.9) * 12543.17; const h2 = h2s - Math.floor(h2s)
      const bx = (h2 - 0.5) * 300, bz = -(130 + ((h * 7.31) % 1) * 110)
      const ph = c.time - slot * 2.6
      let f = 0
      if (h > 0.35) {
        const t0 = h * 1.6
        const d = ph - t0
        if (d > 0 && d < 0.9) f = Math.max(Math.exp(-d * 9) * (0.6 + 0.4 * Math.sin(d * 70)), 0)
      }
      inst.flash = f; sky.mat.uniforms.uFlash!.value = f
      ;(sky.mat.uniforms.uBolt!.value as THREE.Vector3).set(bx, 170, bz)
      // blown sand: fast low streaks and puffs
      const n = Math.floor(c.dt * 60 * c.q.particleScale + R.next())
      for (let i = 0; i < n; i++) {
        const x = R.range(-135, 120), z = R.range(-50, 66), y = R.range(0.3, 14)
        c.smoke.emit({ x, y, z, vx: R.range(22, 36), vy: R.sym(0.4), vz: R.range(-2, 5), life: R.range(1.4, 2.4), size0: 5, size1: 18, r0: 0.5, g0: 0.38, b0: 0.24, a0: 0.16, spin: R.sym(0.3) })
      }
      const ns = Math.floor(c.dt * 35 * c.q.particleScale + R.next())
      for (let i = 0; i < ns; i++) {
        _va.set(R.range(-135, 120), R.range(0.3, 22), R.range(-52, 72)); _vb.copy(_va); _vb.x += R.range(6, 18)
        _vc.copy(_va); _vc.x += 40; _vd.copy(_vb); _vd.x += 40
        c.streaks.add({ a0: _va, b0: _vb, a1: _vc, b1: _vd, width: 0.05, life: 0.35, r: 0.9, g: 0.75, b: 0.5, alpha: 0.35, fadeEnds: true })
      }
      // wind-driven grit: long low streaks, all moving +x, more of them toward the field edges (none on low quality)
      const ng = q.tier === 'low' ? 0 : Math.floor(c.dt * 220 * c.q.particleScale + R.next())
      for (let i = 0; i < ng; i++) {
        const edge = R.next() < 0.6
        const z = edge ? (R.next() < 0.5 ? -1 : 1) * R.range(62, 135) : R.range(-62, 62)
        _va.set(R.range(-185, 150), R.range(0.4, 11), z); _vb.copy(_va); _vb.x += R.range(10, 26)
        _vc.copy(_va); _vc.x += 52; _vd.copy(_vb); _vd.x += 52
        c.streaks.add({ a0: _va, b0: _vb, a1: _vc, b1: _vd, width: 0.16, life: 0.45, r: 1.0, g: 0.78, b: 0.5, alpha: edge ? 0.85 : 0.3, fadeEnds: true })
      }
      // rain: steep, slightly wind-slanted streaks across the whole field volume
      const nr = Math.floor(c.dt * 210 * c.q.particleScale + R.next())
      for (let i = 0; i < nr; i++) {
        _va.set(R.range(-185, 165), R.range(30, 80), R.range(-90, 125)); _vb.set(_va.x + 1.1, _va.y - 7, _va.z)
        _vc.set(_va.x + 7, _va.y - 36, _va.z); _vd.set(_vb.x + 7, _vb.y - 36, _vb.z)
        c.streaks.add({ a0: _va, b0: _vb, a1: _vc, b1: _vd, width: 0.1, life: 0.55 + R.next() * 0.2, r: 0.55, g: 0.65, b: 0.85, alpha: 0.22 + f * 0.5, fadeEnds: true })
      }
      if (f > 0.5 && R.next() < c.dt * 40) {
        // a forked bolt from the clouds to the far dunes, where the sky is brightest
        let px = bx, py = 190, pz = bz
        for (let k = 0; k < 10; k++) {
          const nx = px + R.sym(10), ny = py - 19, nz = pz + R.sym(8)
          _va.set(px, py, pz); _vb.set(nx, ny, nz)
          c.streaks.add({ a0: _va, b0: _vb, width: 0.9, life: 0.18, r: 1.4, g: 1.5, b: 2.4 })
          if (k === 4 && R.next() < 0.7) { // a side fork
            _vc.set(nx, ny, nz); _vd.set(nx + R.sym(40), ny - 60, nz + R.sym(10)); c.streaks.add({ a0: _vc, b0: _vd, width: 0.55, life: 0.14, r: 1.1, g: 1.2, b: 2.0 })
          }
          px = nx; py = ny; pz = nz
        }
      }
    },
  }
  return inst
}

const causticFrag = `
uniform float uTime; varying vec2 vP;
vec2 h2(vec2 p){ p = vec2(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453); }
float edge(vec2 p, float t){
  vec2 i=floor(p), f=fract(p); float d1=8.0, d2=8.0;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g=vec2(float(x),float(y)); vec2 o=0.5+0.5*sin(t+6.2831*h2(i+g)); vec2 r=g+o-f; float d=dot(r,r);
    if(d<d1){ d2=d1; d1=d; } else if(d<d2){ d2=d; }
  }
  return sqrt(d2)-sqrt(d1);
}
void main(){
  float c = pow(1.0-smoothstep(0.0,0.34,edge(vP*0.085, uTime*0.55)), 2.4) * 0.8 + pow(1.0-smoothstep(0.0,0.36,edge(vP*0.16+7.0, uTime*0.8+3.0)), 2.4) * 0.55;
  float fade = (1.0-smoothstep(32.0,66.0,abs(vP.y))) * (1.0-smoothstep(70.0,118.0,abs(vP.x)));
  gl_FragColor = vec4(vec3(0.30,0.95,0.88)*c*fade*0.26, 1.0);
}`
const shaftFrag = `
uniform float uA; uniform float uTime; varying vec2 vUv;
void main(){
  float across = smoothstep(0.0,0.5,vUv.x)*smoothstep(1.0,0.5,vUv.x);
  float along = smoothstep(0.0,0.25,vUv.y)*pow(vUv.y,0.7);
  float stripes = 0.65 + 0.35*sin(vUv.x*23.0 + uTime*0.4)*sin(vUv.x*9.0 - uTime*0.23);
  float a = across*across*along*stripes*uA;
  gl_FragColor = vec4(vec3(0.35,0.95,0.9)*a, a);
}`

function buildDeep(q: QualitySettings): EnvInstance {
  const group = new THREE.Group()
  const sky = skyDome(3); group.add(sky.mesh)
  const rng = new Rng(88)
  const silt = groundTexture([78, 122, 118], [32, 62, 68], 13); silt.wrapS = silt.wrapT = THREE.RepeatWrapping; silt.repeat.set(20, 11)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2400, 1400), new THREE.MeshStandardMaterial({ map: silt, color: 0xcfe6e0, roughness: 0.98, metalness: 0, envMapIntensity: 0.25 }))
  floor.rotation.x = -Math.PI / 2; group.add(floor)
  // caustic light web projected onto the seabed under the field
  const cm = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    vertexShader: `varying vec2 vP; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vP = w.xz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: causticFrag,
  })
  const caustics = new THREE.Mesh(new THREE.PlaneGeometry(420, 230).rotateX(-Math.PI / 2), cm); caustics.position.y = 0.045; caustics.renderOrder = 0; group.add(caustics)
  // slow shafts of surface light
  const shafts: THREE.ShaderMaterial[] = []
  const nSh = Math.round(9 * Math.max(0.4, q.envDetail))
  for (let i = 0; i < nSh; i++) {
    const m = new THREE.ShaderMaterial({ uniforms: { uA: { value: 0.3 }, uTime: { value: 0 } }, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`, fragmentShader: shaftFrag, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(10 + rng.next() * 16, 170), m)
    mesh.position.set(-200 + (i / Math.max(1, nSh - 1)) * 400 + rng.sym(14), 65, -34 - rng.next() * 130); mesh.rotation.set(0, rng.sym(0.7), 0.26 + rng.sym(0.06)); mesh.renderOrder = -3
    group.add(mesh); shafts.push(m)
  }
  // pipelines on pylons crossing the seabed behind the field
  const steel = new THREE.MeshStandardMaterial({ color: 0x28444a, roughness: 0.7, metalness: 0.7, flatShading: true, envMapIntensity: 0.6 })
  const seam = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.0, 0.85).multiplyScalar(1.6), fog: true })
  for (const [z, r, y] of [[-100, 3.6, 8.5], [-155, 5.6, 12]] as const) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 620, 12), steel); pipe.rotation.z = Math.PI / 2; pipe.position.set(0, y, z); group.add(pipe)
    const nS = 14
    const bands = new THREE.InstancedMesh(new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.5, 12), seam, nS)
    const legs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, nS)
    for (let i = 0; i < nS; i++) {
      const x = -260 + i * 40
      dummy.position.set(x, y, z); dummy.rotation.set(0, 0, Math.PI / 2); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); bands.setMatrixAt(i, dummy.matrix)
      dummy.position.set(x + 8, y / 2 - 0.5, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(r * 1.1, y, r * 2.2); dummy.updateMatrix(); legs.setMatrixAt(i, dummy.matrix)
    }
    group.add(bands, legs)
  }
  // kelp: three-segment swaying strands
  const kelpMat = new THREE.MeshStandardMaterial({ color: 0x1d5a3c, roughness: 0.85, metalness: 0, emissive: 0x0a3a2c, emissiveIntensity: 0.6, flatShading: true })
  const nK = Math.round(80 * q.envDetail) + 14
  const segGeo = new THREE.CylinderGeometry(0.28, 0.5, 1, 5, 1).translate(0, 0.5, 0)
  const segs = [0, 1, 2].map(() => { const m = new THREE.InstancedMesh(segGeo, kelpMat, nK); m.frustumCulled = false; group.add(m); return m })
  const kelp = Array.from({ length: nK }, (_, i) => ({
    x: rng.sym(250), z: i % 4 === 0 ? 78 + rng.next() * 90 : -(78 + rng.next() * 140), h: 14 + rng.next() * 40, ph: rng.next() * 6.28, sp: 0.5 + rng.next() * 0.5, w: 0.7 + rng.next() * 1.0,
  }))
  const inst: EnvInstance = {
    group, flash: 0,
    update(c) {
      sky.mat.uniforms.uTime!.value = c.time; cm.uniforms.uTime!.value = c.time
      for (let i = 0; i < shafts.length; i++) { shafts[i]!.uniforms.uTime!.value = c.time + i * 3.7; shafts[i]!.uniforms.uA!.value = 0.22 + 0.12 * Math.sin(c.time * 0.31 + i * 1.9) }
      for (let i = 0; i < nK; i++) {
        const k = kelp[i]!
        let x = k.x, y = 0, z = k.z, ang = 0
        const sway = Math.sin(c.time * k.sp + k.ph) * 0.2 + Math.sin(c.time * 0.37 + k.ph * 2) * 0.1
        for (let s = 0; s < 3; s++) {
          ang += sway * (0.7 + s * 0.35)
          const L = k.h / 3
          dummy.position.set(x, y, z); dummy.rotation.set(Math.sin(c.time * 0.23 + k.ph) * 0.08, 0, ang); dummy.scale.set(k.w * (1 - s * 0.22), L, k.w * (1 - s * 0.22)); dummy.updateMatrix(); segs[s]!.setMatrixAt(i, dummy.matrix)
          x += -Math.sin(ang) * L; y += Math.cos(ang) * L
        }
      }
      for (const m of segs) m.instanceMatrix.needsUpdate = true
      // marine snow drifting slowly, and the odd bubble climbing from the seabed
      const ns = Math.floor(c.dt * 55 * c.q.particleScale + R.next())
      for (let i = 0; i < ns; i++) c.billboards.emit({ x: R.range(-170, 160), y: R.range(0.5, 56), z: R.range(-70, 125), vx: R.range(0.2, 0.7), vy: R.range(-0.15, 0.3), vz: R.sym(0.15), life: R.range(6, 10), size0: R.range(0.1, 0.22), r0: 0.7, g0: 1.0, b0: 0.95, a0: 0.38 })
      const nb = Math.floor(c.dt * 5 * c.q.particleScale + R.next())
      for (let i = 0; i < nb; i++) c.billboards.emit({ x: R.range(-150, 150), y: 0.3, z: R.range(-80, 95), vx: R.sym(0.2), vy: R.range(2.5, 4.5), vz: R.sym(0.2), life: R.range(5, 8), size0: R.range(0.25, 0.5), r0: 0.6, g0: 1.0, b0: 0.95, a0: 0.3 })
    },
  }
  // far silhouettes
  const res = resFor(q)
  group.add(
    horizonLayer({ kind: 'ridge', radius: 860, height: 300, y0: -70, seed: 61, top: '#1d6670', base: '#10474f', relief: 0.34, res, renderOrder: -8 }),
    horizonLayer({ kind: 'pylons', radius: 640, height: 300, y0: -50, seed: 62, top: '#155560', base: '#0f4650', relief: 0.5, res, renderOrder: -7 }),
    horizonLayer({ kind: 'towers', radius: 480, height: 300, y0: -34, seed: 63, top: '#0b3a45', base: '#0e4650', lit: '#7fffe0', litDensity: 0.22, relief: 0.4, res, renderOrder: -6 }),
  )
  return inst
}

export function buildEnv(env: Env, q: QualitySettings): EnvInstance {
  const e = env === 'orbit' ? buildOrbit(q) : env === 'ground' ? buildGround(q) : env === 'storm' ? buildStorm(q) : buildDeep(q)
  e.group.add(makeLanes(env))
  return e
}
