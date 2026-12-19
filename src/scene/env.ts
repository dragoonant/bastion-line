import * as THREE from 'three'
import type { Env } from './types'
import type { Billboards, Streaks } from './particles'
import { canvasTex, LANE_Z, R, Rng, wx } from './util'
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
  orbit: { hemiSky: 0x7f9bd8, hemiGround: 0x1a1830, hemiI: 0.32, keyColor: 0xfff1de, keyI: 1.35, keyPos: [-50, 70, 55], rimColor: 0x4f8cff, rimI: 1.1, rimPos: [60, 30, -70], fogColor: 0x070a14, fogDensity: 0.0006, exposure: 1.05, bloomThreshold: 1.35, bloomStrength: 0.55, envI: 0.38 },
  ground: { hemiSky: 0xffb48a, hemiGround: 0x3a2a3a, hemiI: 0.42, keyColor: 0xffc08a, keyI: 1.6, keyPos: [-60, 36, 50], rimColor: 0x7d8fe0, rimI: 1.0, rimPos: [70, 22, -60], fogColor: 0x7a5058, fogDensity: 0.0042, exposure: 1.1, bloomThreshold: 1.4, bloomStrength: 0.5, envI: 0.36 },
  storm: { hemiSky: 0x7a8aa0, hemiGround: 0x30241a, hemiI: 0.34, keyColor: 0xffe2b0, keyI: 1.1, keyPos: [-40, 50, 50], rimColor: 0x9ab6ff, rimI: 1.0, rimPos: [50, 30, -60], fogColor: 0x30261c, fogDensity: 0.0078, exposure: 1.0, bloomThreshold: 1.35, bloomStrength: 0.55, envI: 0.3 },
}

export interface EnvCtx { time: number; dt: number; billboards: Billboards; smoke: Billboards; streaks: Streaks; q: QualitySettings; camera: THREE.Camera }
export interface EnvInstance {
  group: THREE.Group
  update(c: EnvCtx): void
  /** 0..1 lightning/sky flash, read by the runtime to lift ambient light */
  flash: number
}

const skyVert = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position = p.xyww; }`
const skyFrag = `
uniform float uMode; uniform float uTime; uniform float uFlash; varying vec3 vDir;
float h31(vec3 p){ p = fract(p*0.3183099+vec3(0.1,0.2,0.3)); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*vn(p); p*=2.07; a*=0.5; } return s; }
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
  } else if(uMode < 1.5){ // ground dusk
    float y = d.y;
    vec3 hor = vec3(1.0,0.50,0.26), mid = vec3(0.42,0.24,0.40), top = vec3(0.04,0.07,0.17);
    col = mix(hor, mid, smoothstep(0.0,0.22,y)); col = mix(col, top, smoothstep(0.18,0.8,y));
    vec3 sun = normalize(vec3(0.55,0.06,-0.78));
    float sd = max(dot(d,sun),0.0);
    col += vec3(1.0,0.6,0.28)*pow(sd,18.0)*0.9 + vec3(1.0,0.85,0.6)*pow(sd,400.0)*3.0;
    float cl = fbm(vec3(d.x*4.0/(0.25+abs(d.y)),d.y*14.0,d.z*4.0/(0.25+abs(d.y)) )+vec3(uTime*0.01,0.0,0.0));
    float cm = smoothstep(0.45,0.8,cl) * smoothstep(0.0,0.12,y) * (1.0-smoothstep(0.35,0.7,y));
    col = mix(col, mix(vec3(0.25,0.13,0.25), vec3(1.0,0.55,0.3), pow(sd,3.0)), cm*0.7);
    col += step(y,0.0)*0.0;
  } else { // storm
    float y = d.y;
    vec3 hor = vec3(0.42,0.30,0.20), top = vec3(0.04,0.05,0.07);
    col = mix(hor, top, smoothstep(0.0,0.5,y));
    float cl = fbm(vec3(d.x*3.0/(0.3+abs(d.y)), d.y*8.0, d.z*3.0/(0.3+abs(d.y)))+vec3(uTime*0.03,0.0,uTime*0.02));
    col *= 0.45 + cl*1.1;
    col += vec3(0.55,0.62,0.9)*uFlash*(0.3+cl*1.4);
  }
  gl_FragColor = vec4(col, 1.0);
}`

function skyDome(mode: number): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMode: { value: mode }, uTime: { value: 0 }, uFlash: { value: 0 } },
    vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), mat)
  mesh.renderOrder = -10; mesh.frustumCulled = false
  return { mesh, mat }
}

/** Painted launch-deck lane lines, drawn once per environment. */
function laneTexture(env: Env, lane: 0 | 1): THREE.CanvasTexture {
  const W = 2048, H = 160
  return canvasTex(W, H, (g) => {
    const rail = env === 'orbit' ? '#46e0ff' : env === 'ground' ? '#e9e4d4' : '#cfc3a4'
    const alpha = env === 'storm' ? 0.78 : 1
    g.clearRect(0, 0, W, H)
    g.globalAlpha = env === 'orbit' ? 0.5 : 0.4
    g.fillStyle = '#10161e'; g.fillRect(0, 12, W, H - 24)
    g.globalAlpha = alpha
    // edge lines
    g.fillStyle = rail
    g.fillRect(0, 10, W, 5); g.fillRect(0, H - 15, W, 5)
    // dashed centre line
    g.fillStyle = '#f2b81c'
    for (let x = 60; x < W; x += 90) g.fillRect(x, H / 2 - 3, 44, 6)
    const X = (worldX: number) => ((worldX + 67) / 134) * W
    // hazard chevron blocks at launch zones and near each bastion
    const chev = (cx: number, w: number) => {
      g.save(); g.beginPath(); g.rect(cx - w / 2, 22, w, H - 44); g.clip()
      g.fillStyle = '#1b1f24'; g.fillRect(cx - w / 2, 22, w, H - 44)
      g.strokeStyle = '#f2b81c'; g.lineWidth = 12
      for (let i = -H; i < w + H; i += 36) { g.beginPath(); g.moveTo(cx - w / 2 + i, H - 22); g.lineTo(cx - w / 2 + i + 40, 22); g.stroke() }
      g.restore()
    }
    chev(X(wx(6) - 5), 110); chev(X(-wx(6) + 5), 110)
    for (const bx of [22, 78]) { chev(X(wx(bx) + (bx < 50 ? 11 : -11)), 70) }
    // stencil lane numbers
    g.fillStyle = '#e9e4d4'; g.font = 'bold 84px "Saira Stencil One", Impact, "Arial Black", sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center'
    for (const nx of [-20, 20, 0]) g.fillText(String(lane + 1), X(nx), H / 2 + 2)
    // distance ticks
    g.fillStyle = rail
    for (let u = 0; u <= 100; u += 10) { const x = X(wx(u)); g.fillRect(x - 2, 15, 4, 14); g.fillRect(x - 2, H - 29, 4, 14) }
    g.globalAlpha = 0.5
    for (let i = 0; i < 700; i++) { g.fillStyle = Math.random() < 0.5 ? '#000' : '#ccc'; g.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 12, 1) }
  })
}

function makeLanes(env: Env): THREE.Group {
  const g = new THREE.Group()
  for (const lane of [0, 1] as const) {
    const m = new THREE.MeshBasicMaterial({ map: laneTexture(env, lane), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    m.color.setScalar(env === 'orbit' ? 1.3 : 0.9)
    const p = new THREE.Mesh(new THREE.PlaneGeometry(134, 134 / (2048 / 160)), m)
    p.rotation.x = -Math.PI / 2
    p.position.set(0, 0.07, lane === 0 ? -LANE_Z : LANE_Z)
    p.renderOrder = 1
    g.add(p)
  }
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
  const segs = 8, segLen = 134 / segs
  for (const z of [-LANE_Z, LANE_Z]) for (let i = 0; i < segs; i++) {
    dummy.position.set(-67 + segLen * (i + 0.5), -0.5 - (i % 2) * 0.12, z); dummy.scale.set(segLen - 1.2, 1, 12.5); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); plates.setMatrixAt(n++, dummy.matrix)
  }
  // centre spine between lanes
  for (let i = 0; i < segs; i++) { dummy.position.set(-67 + segLen * (i + 0.5), -0.9, 0); dummy.scale.set(segLen - 2.5, 0.8, 3.6); dummy.updateMatrix(); plates.setMatrixAt(n++, dummy.matrix) }
  plates.count = n; group.add(plates)
  // rails: emissive strips
  const railMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x46e0ff).multiplyScalar(2.2) })
  for (const z of [-LANE_Z, LANE_Z]) for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(134, 0.18, 0.16), railMat); r.position.set(0, 0.12, z + s * 5.4); group.add(r)
    const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 0.9, 0.4), plateMat, 17)
    for (let i = 0; i < 17; i++) { dummy.position.set(-67 + i * 8.375, 0.4, z + s * 5.4); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); post.setMatrixAt(i, dummy.matrix) }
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
        col *= 0.75;
        col += vec3(0.25,0.55,1.0) * rim * (0.2+0.7*d) * 1.1;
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
    group.add(st)
  }
  // drifting debris
  const debrisN = Math.round(110 * q.envDetail) + 12
  const debris = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x7a7468, roughness: 0.9, metalness: 0.2, flatShading: true }), debrisN)
  const dd: { p: THREE.Vector3; s: number; r: THREE.Vector3; v: THREE.Vector3 }[] = []
  for (let i = 0; i < debrisN; i++) {
    const near = i % 3 === 0
    dd.push({ p: new THREE.Vector3(R.sym(150), near ? R.range(-14, -4) : R.range(-30, 55), near ? R.sym(40) : (R.next() < 0.7 ? -R.range(25, 120) : R.range(24, 70))), s: R.range(0.25, near ? 0.8 : 2.0), r: new THREE.Vector3(R.next(), R.next(), R.next()), v: new THREE.Vector3(R.sym(0.5), R.sym(0.1), R.sym(0.3)) })
  }
  debris.frustumCulled = false; group.add(debris)
  const inst: EnvInstance = {
    group, flash: 0,
    update(c) {
      sky.mat.uniforms.uTime!.value = c.time; planetMat.uniforms.uTime!.value = c.time
      for (let i = 0; i < dd.length; i++) {
        const d = dd[i]!
        dummy.position.set(((d.p.x + d.v.x * c.time + 200) % 400) - 200, d.p.y + Math.sin(c.time * 0.3 + i) * 0.6, d.p.z + d.v.z * c.time)
        dummy.rotation.set(d.r.x * c.time * 0.3, d.r.y * c.time * 0.25, d.r.z * c.time * 0.2); dummy.scale.setScalar(d.s); dummy.updateMatrix(); debris.setMatrixAt(i, dummy.matrix)
      }
      debris.instanceMatrix.needsUpdate = true
    },
  }
  return inst
}

function buildGround(q: QualitySettings): EnvInstance {
  const group = new THREE.Group()
  const sky = skyDome(1); group.add(sky.mesh)
  const tex = groundTexture([112, 92, 80], [60, 46, 44], 3); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(7, 4)
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(900, 520), new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 0.95, metalness: 0.05, envMapIntensity: 0.4 }))
  plane.rotation.x = -Math.PI / 2; plane.position.y = 0; group.add(plane)
  // citadel skyline (silhouettes with lit windows)
  const win = windowsTexture()
  const bMat = new THREE.MeshStandardMaterial({ color: 0x3a3340, roughness: 0.9, metalness: 0.2, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 1.4, flatShading: true })
  const nB = Math.round(110 * q.envDetail) + 24
  const sk = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), bMat, nB)
  const rng = new Rng(41)
  for (let i = 0; i < nB; i++) {
    const x = -420 + (i / nB) * 840 + rng.sym(6)
    const z = -240 - rng.next() * 90
    const hh = 18 + Math.pow(rng.next(), 2.2) * 120 + (Math.abs(x) < 120 ? 25 : 0)
    dummy.position.set(x, hh / 2 - 2, z); dummy.scale.set(8 + rng.next() * 16, hh, 8 + rng.next() * 16); dummy.rotation.set(0, rng.next() * 0.4, 0); dummy.updateMatrix(); sk.setMatrixAt(i, dummy.matrix)
  }
  group.add(sk)
  // ruined walls and rocks near the field
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x4a4048, roughness: 0.95, flatShading: true })
  const nR = Math.round(70 * q.envDetail) + 10
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), rockMat, nR)
  for (let i = 0; i < nR; i++) {
    const side = rng.next() < 0.6 ? -1 : 1
    dummy.position.set(rng.sym(130), 0, side * (17 + rng.next() * 60)); const s = 0.8 + rng.next() * 4
    dummy.scale.set(s * 1.5, s, s * 1.2); dummy.rotation.set(0, rng.next() * 6, 0); dummy.updateMatrix(); rocks.setMatrixAt(i, dummy.matrix)
  }
  group.add(rocks)
  const inst: EnvInstance = {
    group, flash: 0,
    update(c) {
      sky.mat.uniforms.uTime!.value = c.time
      // slow warm dust drifting across the field
      const n = Math.floor(c.dt * 18 * c.q.particleScale + R.next())
      for (let i = 0; i < n; i++) c.smoke.emit({ x: R.range(-75, 75), y: R.range(0.3, 6), z: R.range(-26, 26), vx: R.range(1, 2.5), vy: R.range(0, 0.25), vz: R.sym(0.3), life: R.range(4, 7), size0: 3, size1: 9, r0: 0.55, g0: 0.4, b0: 0.34, a0: 0.12, spin: R.sym(0.2) })
    },
  }
  return inst
}

function buildStorm(q: QualitySettings): EnvInstance {
  const group = new THREE.Group()
  const sky = skyDome(2); group.add(sky.mesh)
  const geo = new THREE.PlaneGeometry(900, 520, 150, 90); geo.rotateX(-Math.PI / 2)
  const p = geo.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i)
    const play = 1 - Math.min(1, Math.max(0, (Math.abs(z) - 14) / 24)) // 1 inside the lanes
    const dune = Math.sin(x * 0.021 + z * 0.012) * 9 + Math.sin(x * 0.053 - z * 0.037) * 3.2 + Math.sin(z * 0.045) * 6 + Math.max(0, Math.abs(z) - 40) * 0.12
    p.setY(i, dune * (1 - play) - 0.02 * play + (Math.sin(x * 0.4 + z * 0.1) * 0.05) * play)
  }
  geo.computeVertexNormals()
  const sand = groundTexture([128, 98, 62], [80, 56, 34], 8); sand.wrapS = sand.wrapT = THREE.RepeatWrapping; sand.repeat.set(9, 5)
  group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: sand, roughness: 1, metalness: 0, envMapIntensity: 0.25 })))
  // distant wrecks and pylons silhouettes
  const wMat = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 1, flatShading: true })
  const rng = new Rng(77)
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(3 + rng.next() * 5, 14 + rng.next() * 40, 3 + rng.next() * 5), wMat)
    m.position.set(rng.sym(300), 7, -90 - rng.next() * 160); m.rotation.set(rng.sym(0.2), rng.next() * 3, rng.sym(0.25)); group.add(m)
  }
  const inst: EnvInstance = {
    group, flash: 0,
    update(c) {
      sky.mat.uniforms.uTime!.value = c.time
      // deterministic lightning: bolts at pseudo-random times
      const slot = Math.floor(c.time / 2.6)
      const hs = Math.sin(slot * 91.7 + 3.1) * 43758.5453; const h = hs - Math.floor(hs)
      const ph = c.time - slot * 2.6
      let f = 0
      if (h > 0.35) {
        const t0 = h * 1.6
        const d = ph - t0
        if (d > 0 && d < 0.9) f = Math.max(Math.exp(-d * 9) * (0.6 + 0.4 * Math.sin(d * 70)), 0)
      }
      inst.flash = f; sky.mat.uniforms.uFlash!.value = f
      // blown sand: fast low streaks and puffs
      const n = Math.floor(c.dt * 60 * c.q.particleScale + R.next())
      for (let i = 0; i < n; i++) {
        const x = R.range(-80, 70), z = R.range(-30, 40), y = R.range(0.3, 9)
        c.smoke.emit({ x, y, z, vx: R.range(22, 36), vy: R.sym(0.4), vz: R.range(-2, 5), life: R.range(1.4, 2.4), size0: 3, size1: 11, r0: 0.5, g0: 0.38, b0: 0.24, a0: 0.16, spin: R.sym(0.3) })
      }
      const ns = Math.floor(c.dt * 35 * c.q.particleScale + R.next())
      for (let i = 0; i < ns; i++) {
        const a = new THREE.Vector3(R.range(-80, 70), R.range(0.3, 14), R.range(-32, 44))
        const b = a.clone(); b.x += R.range(4, 12)
        const b1 = b.clone().addScalar(0); b1.x += 26; const a1 = a.clone(); a1.x += 26
        c.streaks.add({ a0: a, b0: b, a1, b1, width: 0.05, life: 0.35, r: 0.9, g: 0.75, b: 0.5, alpha: 0.35, fadeEnds: true })
      }
      if (f > 0.5 && R.next() < c.dt * 40) {
        // visible bolt from clouds to the far dunes
        const bx = R.range(-120, 120), bz = -R.range(120, 220)
        let px = bx, py = 160, pz = bz
        for (let k = 0; k < 9; k++) {
          const nx = px + R.sym(10), ny = py - 20, nz = pz + R.sym(8)
          c.streaks.add({ a0: new THREE.Vector3(px, py, pz), b0: new THREE.Vector3(nx, ny, nz), width: 0.9, life: 0.18, r: 1.4, g: 1.5, b: 2.4 })
          px = nx; py = ny; pz = nz
        }
      }
    },
  }
  return inst
}

export function buildEnv(env: Env, q: QualitySettings): EnvInstance {
  const e = env === 'orbit' ? buildOrbit(q) : env === 'ground' ? buildGround(q) : buildStorm(q)
  e.group.add(makeLanes(env))
  return e
}
