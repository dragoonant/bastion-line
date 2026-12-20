import * as THREE from 'three'

const CSS = `
.bl-ov{position:absolute;inset:0;pointer-events:none;overflow:hidden;font-family:"Barlow Condensed","Arial Narrow",Impact,sans-serif;color:#e9e4d4}
.bl-num{position:absolute;left:0;top:0;will-change:transform,opacity;font-weight:800;letter-spacing:.03em;text-shadow:0 2px 0 rgba(0,0,0,.65),0 0 8px rgba(0,0,0,.6);white-space:nowrap;display:none;font-variant-numeric:tabular-nums}
.bl-num.dmg{font-size:22px;color:#fff3dc}
.bl-num.crit{font-size:36px;color:#ffd21f;text-shadow:0 2px 0 #7a4a00,0 0 14px rgba(255,170,0,.7)}
.bl-num.heal{font-size:24px;color:#6dffa6}
.bl-num.block{font-size:20px;color:#8fe9ff}
.bl-num.big{font-size:64px;color:#fff;text-shadow:0 3px 0 #000,0 0 22px rgba(255,200,120,.9)}
.bl-bar{position:absolute;left:0;top:0;width:54px;display:none;will-change:transform}
.bl-bar .tick{position:absolute;left:-5px;top:-1px;width:3px;height:12px}
.bl-bar .shell{position:relative;height:9px;background:#0b0e13;border:1px solid rgba(233,228,212,.55);padding:1px;box-sizing:border-box;clip-path:polygon(0 0,calc(100% - 4px) 0,100% 4px,100% 100%,0 100%)}
.bl-bar .hull{height:100%;width:100%;-webkit-mask-image:repeating-linear-gradient(90deg,#000 0 5px,transparent 5px 7px);mask-image:repeating-linear-gradient(90deg,#000 0 5px,transparent 5px 7px)}
.bl-bar .sh{position:absolute;left:0;top:-4px;height:2px;background:#6fe8ff;box-shadow:0 0 6px #6fe8ff}
.bl-bar .gg{position:absolute;left:0;top:11px;height:2px;background:#f2b81c}
.bl-bar .gg.full{box-shadow:0 0 8px #f2b81c;background:#fff2a0}
.bl-feed{position:absolute;right:18px;top:78px;display:flex;flex-direction:column;align-items:flex-end;gap:5px}
.bl-call{background:rgba(20,26,34,.82);border-right:4px solid #f2b81c;padding:3px 12px 3px 14px;font-size:20px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;clip-path:polygon(10px 0,100% 0,100% 100%,0 100%,0 10px);transition:opacity .4s,transform .3s}
.bl-call.A{border-right-color:#41d6ff}.bl-call.B{border-right-color:#ff9a2a}.bl-call.warn{border-right-color:#e5483b;color:#ffd0c8}
.bl-bars{position:absolute;left:0;right:0;background:#000}
.bl-ci{position:absolute;inset:0;display:none}
.bl-lines{position:absolute;inset:-20%;background:repeating-conic-gradient(from 0deg at 50% 50%,rgba(255,255,255,0) 0deg,rgba(255,255,255,.55) .5deg,rgba(255,255,255,0) 1.2deg,rgba(255,255,255,0) 3.6deg);-webkit-mask-image:radial-gradient(circle at 50% 50%,transparent 24%,#000 62%);mask-image:radial-gradient(circle at 50% 50%,transparent 24%,#000 62%);mix-blend-mode:screen}
.bl-name{position:absolute;left:6%;bottom:17%;font-family:"Saira Stencil One",Impact,"Arial Black",sans-serif;font-size:76px;line-height:.95;letter-spacing:.04em;text-transform:uppercase;color:#e9e4d4;text-shadow:0 4px 0 rgba(0,0,0,.6);-webkit-mask-image:linear-gradient(#000 0 41%,transparent 41% 45%,#000 45% 76%,transparent 76% 79%,#000 79%);mask-image:linear-gradient(#000 0 41%,transparent 41% 45%,#000 45% 76%,transparent 76% 79%,#000 79%)}
.bl-sub{position:absolute;left:6.4%;bottom:12.5%;font-size:26px;font-weight:700;letter-spacing:.3em;color:#f2b81c;text-transform:uppercase;text-shadow:0 2px 0 #000}
.bl-ring{position:absolute;left:50%;top:70%;width:230px;height:230px;margin:-115px 0 0 -115px}
.bl-ring i{position:absolute;border-radius:50%;inset:0;border:5px solid rgba(233,228,212,.9);box-shadow:0 0 18px rgba(255,255,255,.35)}
.bl-ring b{position:absolute;border-radius:50%;inset:48px;border:5px solid #f2b81c;box-shadow:0 0 14px #f2b81c,inset 0 0 14px rgba(242,184,28,.5)}
.bl-ring u{position:absolute;inset:0;text-decoration:none;font-size:15px;font-weight:700;letter-spacing:.3em;text-align:center;line-height:230px;color:#e9e4d4;opacity:.8}
.bl-wipe{position:absolute;inset:-10%;display:none;background:repeating-linear-gradient(115deg,#f2b81c 0 38px,#1b1f24 38px 76px);transform-origin:50% 50%}
.bl-badge{position:absolute;left:0;right:0;top:36%;text-align:center;font-family:"Saira Stencil One",Impact,sans-serif;font-size:58px;letter-spacing:.2em;text-shadow:0 4px 0 rgba(0,0,0,.7),0 0 26px currentColor;display:none}
.bl-end{position:absolute;left:0;right:0;top:30%;text-align:center;font-family:"Saira Stencil One",Impact,sans-serif;font-size:84px;letter-spacing:.14em;color:#e9e4d4;text-shadow:0 4px 0 #000;display:none}
.bl-surge{position:absolute;left:0;right:0;top:0;height:6px;display:none;background:repeating-linear-gradient(90deg,#e5483b 0 40px,#1b1f24 40px 80px)}
.bl-pilot{position:absolute;bottom:15%;display:flex;align-items:stretch;gap:0;max-width:46%;opacity:0;will-change:transform,opacity;filter:drop-shadow(0 6px 10px rgba(0,0,0,.55))}
.bl-pilot.A{left:3%;flex-direction:row}.bl-pilot.B{right:3%;flex-direction:row-reverse}
.bl-pilot .pf{position:relative;width:112px;height:112px;flex:none;background:#0b0e13;border:2px solid var(--pc);box-shadow:0 0 16px var(--pcg),inset 0 0 18px rgba(0,0,0,.8);overflow:hidden;clip-path:polygon(0 0,calc(100% - 14px) 0,100% 14px,100% 100%,14px 100%,0 calc(100% - 14px))}
.bl-pilot .pf canvas,.bl-pilot .pf img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.bl-pilot .pf::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,.28) 0 2px,transparent 2px 4px);mix-blend-mode:multiply}
.bl-pilot .pf i{position:absolute;left:0;right:0;height:14%;background:rgba(255,255,255,.18);mix-blend-mode:screen}
.bl-pilot .tx{display:flex;flex-direction:column;justify-content:center;padding:8px 18px;min-width:250px;background:linear-gradient(90deg,rgba(14,18,24,.92),rgba(14,18,24,.78));border-top:2px solid var(--pc);border-bottom:2px solid rgba(233,228,212,.18)}
.bl-pilot.A .tx{clip-path:polygon(0 0,100% 0,calc(100% - 18px) 100%,0 100%)}
.bl-pilot.B .tx{clip-path:polygon(0 0,100% 0,100% 100%,18px 100%);text-align:right}
.bl-pilot .nm{font-size:15px;font-weight:700;letter-spacing:.32em;text-transform:uppercase;color:var(--pc)}
.bl-pilot .st{font-size:12px;font-weight:700;letter-spacing:.3em;color:#e5483b;text-transform:uppercase;margin-top:1px}
.bl-pilot .ln{font-size:27px;font-weight:700;line-height:1.08;margin-top:5px;color:#f4efe0;text-shadow:0 2px 0 rgba(0,0,0,.7)}
.bl-pilot .ln b{opacity:0}
.bl-surge-t{position:absolute;left:50%;top:14px;transform:translateX(-50%);font-size:22px;font-weight:800;letter-spacing:.5em;color:#ff6a5a;text-shadow:0 0 12px rgba(255,60,40,.7);display:none}
`

export type NumKind = 'dmg' | 'crit' | 'heal' | 'block' | 'big'
interface Num { el: HTMLDivElement; on: boolean; t: number; life: number; p: THREE.Vector3; vy: number; vx: number; kind: NumKind }
interface BarEl { el: HTMLDivElement; hull: HTMLDivElement; sh: HTMLDivElement; gg: HTMLDivElement; tick: HTMLDivElement; used: boolean }
interface Call { el: HTMLDivElement; t: number }
interface PilotCard { el: HTMLDivElement; pf: HTMLDivElement; bar: HTMLElement; ln: HTMLDivElement; text: string; t: number; side: 'A' | 'B'; shown: number }
const CARD_LIFE = 3.4

/** Drawn stand-in portrait until Operator art exists: helmeted bust, faction colours, cracked visor. */
const portraitCache = new Map<string, HTMLCanvasElement>()
function placeholderPortrait(seed: string, color: string): HTMLCanvasElement {
  const key = seed + color
  const hit = portraitCache.get(key); if (hit) return hit
  let h = 2166136261; for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) }
  const rnd = () => { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; return h / 4294967296 }
  const c = document.createElement('canvas'); c.width = 128; c.height = 128
  const g = c.getContext('2d')!
  const bg = g.createLinearGradient(0, 0, 0, 128); bg.addColorStop(0, '#1b222c'); bg.addColorStop(1, '#07090c'); g.fillStyle = bg; g.fillRect(0, 0, 128, 128)
  g.globalAlpha = 0.25; g.fillStyle = color; g.fillRect(0, 70, 128, 58); g.globalAlpha = 1
  // shoulders and collar
  g.fillStyle = '#2b3440'; g.beginPath(); g.moveTo(10, 128); g.lineTo(22, 96); g.lineTo(106, 96); g.lineTo(118, 128); g.fill()
  g.fillStyle = color; g.globalAlpha = 0.85; g.fillRect(30, 98, 68, 5); g.globalAlpha = 1
  // helmet shell
  const hx = 64 + (rnd() - 0.5) * 6, hw = 30 + rnd() * 5
  g.fillStyle = '#c9cdd2'; g.beginPath(); g.ellipse(hx, 60, hw, 38, 0, 0, Math.PI * 2); g.fill()
  g.fillStyle = '#8d949c'; g.beginPath(); g.ellipse(hx + 6, 64, hw - 6, 32, 0, 0, Math.PI * 2); g.fill()
  // visor band
  g.fillStyle = '#0a0d11'; g.beginPath(); g.moveTo(hx - hw + 4, 54); g.lineTo(hx + hw - 2, 50); g.lineTo(hx + hw - 6, 72); g.lineTo(hx - hw + 8, 74); g.closePath(); g.fill()
  const vg = g.createLinearGradient(0, 50, 0, 74); vg.addColorStop(0, color); vg.addColorStop(1, 'rgba(0,0,0,0)')
  g.globalAlpha = 0.8; g.fillStyle = vg; g.fill(); g.globalAlpha = 1
  // crest stripe
  g.fillStyle = color; g.fillRect(hx - 3, 22, 6, 26)
  // crack across the visor
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.5; g.beginPath()
  let x = hx - hw + 10, y = 58 + rnd() * 8; g.moveTo(x, y)
  for (let i = 0; i < 5; i++) { x += 8 + rnd() * 6; y += (rnd() - 0.5) * 9; g.lineTo(x, y) }
  g.stroke()
  portraitCache.set(key, c)
  return c
}

const _v = new THREE.Vector3()

export interface CutinView {
  letterbox: number // 0..1
  lines: number // 0..1
  name: string; sub: string; nameK: number // 0..1 slide-in
  ring: number // -1 hidden, else 0..1 progress of converging ring
  wipe: number // -1 hidden, else 0..1
  badge: string; badgeColor: string; badgeK: number
  active: boolean
}

export class Overlay {
  readonly root: HTMLDivElement
  private nums: Num[] = []
  private bars = new Map<string, BarEl>()
  private feed: HTMLDivElement
  private calls: Call[] = []
  private ci: HTMLDivElement; private barsTop: HTMLDivElement; private barsBot: HTMLDivElement; private lines: HTMLDivElement
  private name: HTMLDivElement; private sub: HTMLDivElement; private ring: HTMLDivElement; private ringOuter: HTMLElement; private wipe: HTMLDivElement; private badge: HTMLDivElement
  private endEl: HTMLDivElement; private surgeBar: HTMLDivElement; private surgeT: HTMLDivElement
  private w = 1; private h = 1
  private cards: PilotCard[] = []
  barsVisible = true

  constructor(host: HTMLElement) {
    if (!document.getElementById('bl-ov-css')) { const s = document.createElement('style'); s.id = 'bl-ov-css'; s.textContent = CSS; document.head.appendChild(s) }
    this.root = document.createElement('div'); this.root.className = 'bl-ov'; host.appendChild(this.root)
    for (let i = 0; i < 28; i++) {
      const el = document.createElement('div'); el.className = 'bl-num'; this.root.appendChild(el)
      this.nums.push({ el, on: false, t: 0, life: 1, p: new THREE.Vector3(), vy: 3, vx: 0, kind: 'dmg' })
    }
    this.feed = document.createElement('div'); this.feed.className = 'bl-feed'; this.root.appendChild(this.feed)
    this.ci = document.createElement('div'); this.ci.className = 'bl-ci'; this.root.appendChild(this.ci)
    this.lines = document.createElement('div'); this.lines.className = 'bl-lines'; this.ci.appendChild(this.lines)
    this.barsTop = document.createElement('div'); this.barsTop.className = 'bl-bars'; this.barsTop.style.top = '0'; this.root.appendChild(this.barsTop)
    this.barsBot = document.createElement('div'); this.barsBot.className = 'bl-bars'; this.barsBot.style.bottom = '0'; this.root.appendChild(this.barsBot)
    this.name = document.createElement('div'); this.name.className = 'bl-name'; this.ci.appendChild(this.name)
    this.sub = document.createElement('div'); this.sub.className = 'bl-sub'; this.ci.appendChild(this.sub)
    this.ring = document.createElement('div'); this.ring.className = 'bl-ring'; this.ring.innerHTML = '<b></b><i></i><u>HOLD</u>'; this.ci.appendChild(this.ring)
    this.ringOuter = this.ring.querySelector('i') as HTMLElement
    this.badge = document.createElement('div'); this.badge.className = 'bl-badge'; this.ci.appendChild(this.badge)
    this.wipe = document.createElement('div'); this.wipe.className = 'bl-wipe'; this.root.appendChild(this.wipe)
    this.surgeBar = document.createElement('div'); this.surgeBar.className = 'bl-surge'; this.root.appendChild(this.surgeBar)
    this.surgeT = document.createElement('div'); this.surgeT.className = 'bl-surge-t'; this.surgeT.textContent = 'SURGE'; this.root.appendChild(this.surgeT)
    this.endEl = document.createElement('div'); this.endEl.className = 'bl-end'; this.root.appendChild(this.endEl)
  }

  resize(w: number, h: number): void { this.w = w; this.h = h }

  number(p: THREE.Vector3, text: string, kind: NumKind): void {
    let n = this.nums.find((x) => !x.on)
    if (!n) n = this.nums.reduce((a, b) => (a.t > b.t ? a : b))
    n.on = true; n.t = 0; n.kind = kind; n.life = kind === 'big' ? 1.6 : kind === 'crit' ? 1.3 : 0.95
    n.p.copy(p); n.p.x += (Math.random() - 0.5) * 1.6; n.vy = kind === 'big' ? 1.2 : 3.6; n.vx = (Math.random() - 0.5) * 1.5
    n.el.className = 'bl-num ' + kind; n.el.textContent = text; n.el.style.display = 'block'
  }

  callout(text: string, side?: 'A' | 'B', warn = false): void {
    const el = document.createElement('div'); el.className = 'bl-call' + (warn ? ' warn' : side ? ' ' + side : ''); el.textContent = text
    this.feed.appendChild(el); this.calls.push({ el, t: 0 })
    while (this.calls.length > 5) { const c = this.calls.shift()!; c.el.remove() }
  }

  setBar(id: string, top: THREE.Vector3, hull: number, shield: number, gauge: number, side: 'A' | 'B', camera: THREE.Camera, scale = 1): void {
    let b = this.bars.get(id)
    if (!b) {
      const el = document.createElement('div'); el.className = 'bl-bar'
      el.innerHTML = '<div class="tick"></div><div class="sh"></div><div class="shell"><div class="hull"></div></div><div class="gg"></div>'
      this.root.appendChild(el)
      b = { el, hull: el.querySelector('.hull')!, sh: el.querySelector('.sh')!, gg: el.querySelector('.gg')!, tick: el.querySelector('.tick')!, used: true }
      b.tick.style.background = side === 'A' ? '#41d6ff' : '#ff9a2a'
      this.bars.set(id, b)
    }
    b.used = true
    _v.copy(top).project(camera)
    if (_v.z > 1 || !this.barsVisible) { b.el.style.display = 'none'; return }
    const x = (_v.x * 0.5 + 0.5) * this.w, y = (-_v.y * 0.5 + 0.5) * this.h
    b.el.style.display = 'block'
    b.el.style.transform = `translate(${(x - 27 * scale).toFixed(1)}px,${y.toFixed(1)}px) scale(${scale.toFixed(2)})`
    b.hull.style.width = `${Math.max(0, Math.min(100, hull)).toFixed(0)}%`
    b.hull.style.background = hull > 55 ? '#3ecf7a' : hull > 25 ? '#f2b81c' : '#e5483b'
    b.sh.style.width = `${Math.max(0, Math.min(100, shield)).toFixed(0)}%`; b.sh.style.display = shield > 0.5 ? 'block' : 'none'
    b.gg.style.width = `${Math.max(0, Math.min(100, gauge)).toFixed(0)}%`; b.gg.className = gauge >= 99.5 ? 'gg full' : 'gg'
  }
  beginBars(): void { for (const b of this.bars.values()) b.used = false }
  endBars(): void { for (const [id, b] of this.bars) if (!b.used) { b.el.remove(); this.bars.delete(id) } }

  /** pop up the downed Operator's portrait with their retreat line; `color` is the faction glow, `portrait` an optional image URL */
  pilotCard(side: 'A' | 'B', name: string, line: string, color: string, portrait?: string): void {
    for (const c of this.cards) if (c.side === side) c.t = Math.max(c.t, CARD_LIFE - 0.25)
    const el = document.createElement('div'); el.className = `bl-pilot ${side}`
    el.style.setProperty('--pc', color); el.style.setProperty('--pcg', color + '66')
    const pf = document.createElement('div'); pf.className = 'pf'
    if (portrait) { const img = document.createElement('img'); img.src = portrait; img.alt = ''; pf.appendChild(img) }
    else {
      const src = placeholderPortrait(name, color)
      const cv = document.createElement('canvas'); cv.width = src.width; cv.height = src.height
      cv.getContext('2d')!.drawImage(src, 0, 0); pf.appendChild(cv)
    }
    const bar = document.createElement('i'); pf.appendChild(bar)
    const tx = document.createElement('div'); tx.className = 'tx'
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = name
    const st = document.createElement('div'); st.className = 'st'; st.textContent = 'Signal lost · retreating'
    const ln = document.createElement('div'); ln.className = 'ln'
    tx.append(nm, st, ln); el.append(pf, tx)
    this.root.appendChild(el)
    this.cards.push({ el, pf, bar, ln, text: `"${line}"`, t: 0, side, shown: -1 })
  }

  setSurge(on: boolean, time: number): void {
    this.surgeBar.style.display = on ? 'block' : 'none'; this.surgeT.style.display = on ? 'block' : 'none'
    if (on) { const p = 0.55 + 0.45 * Math.sin(time * 7); this.surgeT.style.opacity = String(p); this.surgeBar.style.opacity = String(0.5 + 0.5 * p) }
  }
  setEnd(text: string | null): void { this.endEl.style.display = text ? 'block' : 'none'; if (text) this.endEl.textContent = text }

  setCutin(c: CutinView): void {
    this.ci.style.display = c.active || c.letterbox > 0.001 ? 'block' : 'none'
    const lb = c.letterbox * 12
    this.barsTop.style.height = `${lb}%`; this.barsBot.style.height = `${lb}%`
    this.lines.style.opacity = String(c.lines); this.lines.style.transform = `rotate(${(c.lines * 180).toFixed(1)}deg) scale(${1 + c.lines * 0.2})`
    this.name.textContent = c.name; this.sub.textContent = c.sub
    const nk = c.nameK
    this.name.style.opacity = String(Math.min(1, nk * 3)); this.name.style.transform = `translateX(${((1 - nk) * -90).toFixed(0)}px) skewX(-8deg)`
    this.sub.style.opacity = String(Math.min(1, nk * 2)); this.sub.style.transform = `translateX(${((1 - nk) * -60).toFixed(0)}px)`
    this.ring.style.display = c.ring >= 0 ? 'block' : 'none'
    if (c.ring >= 0) {
      const s = 3.0 - 2.0 * c.ring
      this.ringOuter.style.transform = `scale(${s.toFixed(3)})`
      this.ringOuter.style.borderColor = Math.abs(c.ring - 1) < 0.08 ? '#fff' : 'rgba(233,228,212,.9)'
    }
    this.badge.style.display = c.badgeK > 0 ? 'block' : 'none'; this.badge.textContent = c.badge; this.badge.style.color = c.badgeColor
    this.badge.style.opacity = String(Math.min(1, c.badgeK * 2)); this.badge.style.transform = `scale(${1 + (1 - Math.min(1, c.badgeK * 4)) * 0.6})`
    this.wipe.style.display = c.wipe >= 0 && c.wipe <= 1 ? 'block' : 'none'
    if (c.wipe >= 0 && c.wipe <= 1) this.wipe.style.transform = `translateX(${(-100 + c.wipe * 200).toFixed(1)}%) skewX(-18deg)`
  }

  update(dt: number, camera: THREE.Camera): void {
    for (const n of this.nums) {
      if (!n.on) continue
      n.t += dt
      if (n.t >= n.life) { n.on = false; n.el.style.display = 'none'; continue }
      const k = n.t / n.life
      n.p.y += n.vy * dt * (1 - k); n.p.x += n.vx * dt
      _v.copy(n.p).project(camera)
      if (_v.z > 1) { n.el.style.display = 'none'; continue }
      n.el.style.display = 'block'
      const x = (_v.x * 0.5 + 0.5) * this.w, y = (-_v.y * 0.5 + 0.5) * this.h
      const pop = 1 + 0.55 * Math.exp(-n.t * 14)
      n.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${pop.toFixed(2)})`
      n.el.style.opacity = String(k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3)
    }
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i]!; c.t += dt
      if (c.t >= CARD_LIFE) { c.el.remove(); this.cards.splice(i, 1); continue }
      const inK = Math.min(1, c.t / 0.22), outK = Math.max(0, (c.t - (CARD_LIFE - 0.3)) / 0.3)
      const sx = (c.side === 'A' ? -1 : 1) * ((1 - inK) * (1 - inK) * 140 + outK * 90)
      c.el.style.opacity = String(Math.min(inK * 1.5, 1 - outK))
      c.el.style.transform = `translateX(${sx.toFixed(1)}px) skewX(${(c.side === 'A' ? -1 : 1) * (1 - inK) * 14}deg)`
      // the feed breaks up: a rolling bar and jitter on the portrait
      c.bar.style.top = `${((c.t * 140) % 130) - 15}%`
      const jit = Math.random() < 0.12 ? (Math.random() - 0.5) * 8 : 0
      c.pf.style.transform = `translateX(${jit.toFixed(1)}px)`
      c.pf.style.filter = Math.random() < 0.08 ? 'brightness(1.8) contrast(1.4)' : ''
      // typed on, one character at a time
      const n = Math.min(c.text.length, Math.floor(Math.max(0, c.t - 0.18) * 42))
      if (n !== c.shown) { c.shown = n; c.ln.textContent = c.text.slice(0, n); const rest = document.createElement('b'); rest.textContent = c.text.slice(n); c.ln.appendChild(rest) }
    }
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const c = this.calls[i]!; c.t += dt
      if (c.t > 3.2) c.el.style.opacity = '0'
      if (c.t > 3.7) { c.el.remove(); this.calls.splice(i, 1) }
    }
  }

  reset(): void {
    for (const n of this.nums) { n.on = false; n.el.style.display = 'none' }
    for (const c of this.calls) c.el.remove(); this.calls.length = 0
    for (const b of this.bars.values()) b.el.remove(); this.bars.clear()
    for (const c of this.cards) c.el.remove(); this.cards.length = 0
    this.setEnd(null)
  }
  dispose(): void { this.root.remove() }
}
