import * as THREE from 'three'

const CSS = `
.bl-ov.cutting .bl-feed,.bl-ov.no-callouts .bl-feed,.bl-ov.no-end .bl-end,.bl-ov.no-rings .bl-ring,.bl-ov.no-rings .bl-hold,.bl-ov.no-gauges .bl-gauge,.bl-ov.no-surget .bl-surge-t{display:none!important}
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
.bl-call{background:rgba(20,26,34,.82);border-right:4px solid #f2b81c;padding:4px 12px 3px 14px;font-family:"Saira Stencil One",Impact,"Arial Black",sans-serif;font-size:17px;font-weight:400;letter-spacing:.1em;text-transform:uppercase;clip-path:polygon(10px 0,100% 0,100% 100%,0 100%,0 10px);transition:opacity .4s,transform .3s}
.bl-call.A{border-right-color:#41d6ff}.bl-call.B{border-right-color:#ff9a2a}.bl-call.warn{border-right-color:#e5483b;color:#ffd0c8}
.bl-bars{position:absolute;left:0;right:0;background:#000}
.bl-safe{position:absolute;overflow:hidden;pointer-events:none;--lx:50%}
.bl-ci{position:absolute;inset:0;display:none}
.bl-lines{position:absolute;inset:-20%;background:repeating-conic-gradient(from 0deg at var(--lx) 50%,rgba(255,255,255,0) 0deg,rgba(255,255,255,.55) .5deg,rgba(255,255,255,0) 1.2deg,rgba(255,255,255,0) 3.6deg);-webkit-mask-image:radial-gradient(circle at var(--lx) 50%,transparent 24%,#000 62%);mask-image:radial-gradient(circle at var(--lx) 50%,transparent 24%,#000 62%);mix-blend-mode:screen}
.bl-plate{position:absolute;will-change:transform,opacity}
.bl-name{font-family:"Saira Stencil One",Impact,"Arial Black",sans-serif;font-size:var(--nf,58px);line-height:.95;letter-spacing:.04em;text-transform:uppercase;color:#e9e4d4;text-shadow:0 4px 0 rgba(0,0,0,.6);white-space:nowrap;-webkit-mask-image:linear-gradient(#000 0 41%,transparent 41% 45%,#000 45% 76%,transparent 76% 80%,#000 80%);mask-image:linear-gradient(#000 0 41%,transparent 41% 45%,#000 45% 76%,transparent 76% 80%,#000 80%)}
.bl-sub{margin-top:6px;font-size:calc(var(--nf,58px)*.34);font-weight:700;letter-spacing:.3em;color:#f2b81c;text-transform:uppercase;text-shadow:0 2px 0 #000;white-space:nowrap}
.bl-haz{margin-top:8px;height:10px;width:100%;background:repeating-linear-gradient(115deg,#f2b81c 0 12px,#1b1f24 12px 24px);clip-path:polygon(0 0,100% 0,calc(100% - 8px) 100%,0 100%)}
.bl-ring{position:absolute;width:var(--rs,130px);height:var(--rs,130px);margin:calc(var(--rs,130px)/-2) 0 0 calc(var(--rs,130px)/-2)}
.bl-ring i{position:absolute;border-radius:50%;inset:0;border:4px solid rgba(233,228,212,.9);box-shadow:0 0 14px rgba(255,255,255,.3)}
.bl-ring b{position:absolute;border-radius:50%;inset:27%;border:4px solid #f2b81c;box-shadow:0 0 12px #f2b81c,inset 0 0 12px rgba(242,184,28,.5)}
.bl-ring.def b{border-color:#5fd8ff;box-shadow:0 0 12px #5fd8ff,inset 0 0 12px rgba(95,216,255,.5)}
.bl-ring.def i{border-color:rgba(160,232,255,.9)}
.bl-ring u{position:absolute;inset:0;text-decoration:none;font-family:"Saira Stencil One",Impact,sans-serif;font-size:calc(var(--rs,130px)*.11);letter-spacing:.2em;text-align:center;line-height:var(--rs,130px);color:#e9e4d4;opacity:.85}
.bl-ring s{position:absolute;left:-30%;right:-30%;top:calc(100% + 6px);text-decoration:none;text-align:center;font-family:"Saira Stencil One",Impact,sans-serif;font-size:calc(var(--rs,130px)*.17);letter-spacing:.18em;text-shadow:0 3px 0 rgba(0,0,0,.7),0 0 16px currentColor}
.bl-op{position:absolute;display:none;width:var(--ow,110px);will-change:transform,opacity}
.bl-op .fr{position:relative;width:100%;aspect-ratio:3/4;background:linear-gradient(160deg,var(--oc,#41d6ff) -40%,#10151c 70%);border:2px solid var(--oc,#41d6ff);clip-path:polygon(0 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%);overflow:hidden}
.bl-op .fr img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.bl-op .fr svg{position:absolute;left:10%;bottom:0;width:80%;opacity:.8}
.bl-op .nm{margin-top:4px;background:rgba(20,26,34,.88);border-left:4px solid var(--oc,#41d6ff);padding:3px 8px;font-family:"Saira Stencil One",Impact,sans-serif;font-size:calc(var(--ow,110px)*.13);letter-spacing:.12em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bl-hold{position:absolute;left:0;right:0;top:calc(12% + 10px);text-align:center;font-family:"Saira Stencil One",Impact,sans-serif;font-size:16px;letter-spacing:.6em;color:#f2b81c;text-shadow:0 2px 0 #000;display:none}
.bl-gauge{position:absolute;bottom:64px;display:none;flex-direction:column;gap:4px;font-family:"Saira Stencil One",Impact,sans-serif}
.bl-gauge.A{left:22px}.bl-gauge.B{right:22px;align-items:flex-end}
.bl-gauge .lab{font-size:13px;letter-spacing:.3em;color:#e9e4d4;text-shadow:0 2px 0 #000;display:flex;gap:10px;align-items:baseline}
.bl-gauge .lab em{font-style:normal;font-size:11px;letter-spacing:.2em;color:#7d8794}
.bl-gauge.ready .lab em{color:#ffe27a;text-shadow:0 0 10px rgba(255,200,60,.9)}
.bl-gauge .cells{display:flex;gap:4px}
.bl-gauge .cell{position:relative;width:32px;height:15px;background:#0b0e13;border:1px solid rgba(233,228,212,.5);box-sizing:border-box;overflow:hidden;clip-path:polygon(7px 0,100% 0,calc(100% - 7px) 100%,0 100%)}
.bl-gauge.A .cell{border-bottom:2px solid #41d6ff}.bl-gauge.B .cell{border-bottom:2px solid #ff9a2a}
.bl-gauge .cell i{position:absolute;left:0;top:0;bottom:0;width:0;background:#f2b81c}
.bl-gauge.ready .cell i{background:#ffe27a;box-shadow:0 0 10px #ffd34a}
.bl-gauge .cell.cost{outline:1px solid rgba(255,226,122,.0)}
.bl-wipe{position:absolute;inset:-10%;display:none;background:repeating-linear-gradient(115deg,#f2b81c 0 38px,#1b1f24 38px 76px);transform-origin:50% 50%}
.bl-sig{position:absolute;left:0;right:0;top:15%;display:none;text-align:center;white-space:nowrap;pointer-events:none}
.bl-sig .t{display:inline-block;font-family:"Saira Stencil One",Impact,sans-serif;font-size:calc(var(--nf) * 1.55);line-height:1;color:#fff;text-transform:uppercase}
.bl-sig .s{font-family:"Barlow Condensed","Arial Narrow",Impact,sans-serif;font-weight:700;font-size:calc(var(--nf) * .42);letter-spacing:.7em;color:var(--sc);text-shadow:0 2px 0 #000;margin-top:6px}
.bl-sig.sky .t{font-style:italic;text-shadow:0 0 22px var(--sc),0 0 6px var(--sc),0 5px 0 rgba(0,0,0,.8)}
.bl-sig.sky .bk{position:absolute;left:0;right:0;top:4%;height:72%;background:linear-gradient(90deg,transparent,rgba(10,30,48,.55) 25%,rgba(10,30,48,.55) 75%,transparent);border-top:2px solid var(--sc);border-bottom:2px solid var(--sc);transform-origin:50% 50%}
.bl-sig.siege .t{color:#14181d;padding:6px 34px 2px;background:var(--sc);text-shadow:none;box-shadow:0 6px 0 rgba(0,0,0,.6)}
.bl-sig.siege .bk{position:absolute;left:0;right:0;top:-12%;height:124%;background:repeating-linear-gradient(-45deg,var(--sc) 0 26px,#14181d 26px 52px);opacity:.85;transform-origin:50% 50%}
.bl-sig.forge .t{color:#fff;padding:8px 40px 4px;background:linear-gradient(180deg,#3a3f46,#1d2126);border:3px solid var(--sc);clip-path:polygon(0 18%,4% 0,100% 0,100% 82%,96% 100%,0 100%);text-shadow:3px 0 0 rgba(255,40,140,.75),-3px 0 0 rgba(0,220,255,.45),0 4px 0 #000;box-shadow:inset 0 0 0 2px rgba(0,0,0,.6)}
.bl-sig.forge .bk{position:absolute;left:0;right:0;top:-6%;height:112%;background:linear-gradient(90deg,transparent,rgba(30,8,14,.7) 18%,rgba(30,8,14,.7) 82%,transparent);border-top:3px solid var(--sc);border-bottom:3px solid var(--sc);transform-origin:100% 50%}
.bl-sig.forge .bk::before,.bl-sig.forge .bk::after{content:"";position:absolute;top:50%;width:10px;height:10px;margin-top:-5px;border-radius:50%;background:var(--sc);box-shadow:0 0 8px var(--sc)}
.bl-sig.forge .bk::before{left:22%}.bl-sig.forge .bk::after{right:22%}
.bl-sig .t,.bl-sig .s{position:relative}
.bl-skip{position:absolute;right:3.2%;bottom:3%;display:none;font-family:"Saira Stencil One",Impact,sans-serif;font-size:15px;letter-spacing:.24em;color:#e9e4d4;text-shadow:0 2px 0 rgba(0,0,0,.7);pointer-events:none}
.bl-skip:before{content:"";display:inline-block;width:.55em;height:.55em;margin-right:.6em;border:2px solid currentColor;border-radius:50%;vertical-align:.05em}
.bl-comm{position:absolute;display:none;width:min(48%,var(--cw,600px));will-change:transform,opacity;pointer-events:none}
.bl-comm .in{display:flex;align-items:stretch;filter:drop-shadow(0 6px 0 rgba(0,0,0,.55))}
.bl-comm.r .in{flex-direction:row-reverse}
.bl-comm .pf{position:relative;flex:0 0 auto;width:var(--cp,100px);height:var(--cp,100px);background:linear-gradient(160deg,var(--cc) -60%,#0c1117 70%);border:2px solid var(--cc);clip-path:polygon(0 0,100% 0,100% 100%,14px 100%,0 calc(100% - 14px));overflow:hidden}
.bl-comm.r .pf{clip-path:polygon(0 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%)}
.bl-comm .pf img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 16%}
.bl-comm .pf svg{position:absolute;left:12%;bottom:0;width:76%;opacity:.8}
.bl-comm .pf:after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,.28) 0 2px,transparent 2px 4px)}
.bl-comm .bx{position:relative;flex:1 1 auto;min-width:0;background:rgba(9,13,19,.9);border-top:2px solid var(--cc);border-bottom:2px solid var(--cc);padding:calc(var(--cp,100px)*.07) calc(var(--cp,100px)*.2) calc(var(--cp,100px)*.09) calc(var(--cp,100px)*.16);clip-path:polygon(0 0,calc(100% - 18px) 0,100% 18px,100% 100%,0 100%)}
.bl-comm.r .bx{clip-path:polygon(18px 0,100% 0,100% 100%,0 100%,0 18px);text-align:right}
.bl-comm .hd{display:flex;gap:.8em;align-items:center;font-family:"Saira Stencil One",Impact,sans-serif;font-size:calc(var(--cp,100px)*.15);letter-spacing:.16em;color:var(--cc);text-transform:uppercase;white-space:nowrap;overflow:hidden}
.bl-comm.r .hd{flex-direction:row-reverse}
.bl-comm .hd b{flex:0 0 auto;width:.6em;height:.6em;border-radius:50%;background:#e5483b;box-shadow:0 0 8px #e5483b}
.bl-comm .hd em{font-style:normal;color:#8a94a2;font-size:.78em;letter-spacing:.24em}
.bl-comm .tx{margin-top:.15em;font-family:"Barlow Condensed","Arial Narrow",sans-serif;font-weight:700;font-style:italic;font-size:calc(var(--cp,100px)*.34);line-height:1.08;color:#f1eee4;text-shadow:0 2px 0 #000}
.bl-comm .tx span+span{opacity:0}
.bl-comm.shout .bx{background:linear-gradient(100deg,rgba(9,13,19,.94) 40%,rgba(48,20,10,.92));clip-path:polygon(0 0,91% 0,95% 9%,100% 0,97% 28%,100% 44%,96% 58%,100% 76%,95% 84%,98% 100%,0 100%)}
.bl-comm.shout.r .bx{clip-path:polygon(2% 0,100% 0,100% 100%,5% 100%,0 86%,4% 74%,0 56%,4% 42%,0 26%,5% 10%)}
.bl-comm.shout .tx{font-family:"Saira Stencil One",Impact,sans-serif;font-style:normal;font-size:calc(var(--cp,100px)*.44);line-height:1;letter-spacing:.03em;text-transform:uppercase;color:#fff;text-shadow:0 0 18px var(--cc),0 0 4px var(--cc),0 4px 0 #000}
.bl-badge{position:absolute;text-align:left;font-family:"Saira Stencil One",Impact,sans-serif;font-size:58px;letter-spacing:.2em;text-shadow:0 4px 0 rgba(0,0,0,.7),0 0 26px currentColor;display:none}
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
interface Num { key: string; val: number; el: HTMLDivElement; on: boolean; t: number; life: number; p: THREE.Vector3; vy: number; vx: number; kind: NumKind; sc: number }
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
  ring: number // attacker ring: -1 hidden, else 0..1 progress of the converging ring
  /** defender brace ring: -1 hidden, else 0..1 progress (frozen when locked) */
  braceRing: number
  braceResult: string; braceColor: string
  hold: boolean
  wipe: number // -1 hidden, else 0..1
  badge: string; badgeColor: string; badgeK: number
  active: boolean
  /** layout in fractions of the safe rectangle, from the runtime's cut staging */
  lay: CutLayout
  operator: string; portrait: string; opColor: string; opK: number // 0..1 slide-in
  /** a signature attack's title card (null: none) */
  sig?: { text: string; sub: string; k: number; a: number; style: 'sky' | 'siege' | 'forge'; color: string } | null
  /** a signature's pilot comms box (null: none); the name and portrait are the Operator's above */
  /** the tap-to-skip hint's opacity (0: hidden), shown once a signature can be skipped */
  skip?: number
  comm?: { text: string; k: number; a: number; reveal: number; shout: number; side: 'l' | 'r'; pos: 'top' | 'bottom'; color: string; tag: string } | null
}
export interface CutLayout {
  /** screen x of the machine in frame (0..1) and which edge the portrait panel hugs */
  machineX: number
  strike: { x: number; y: number }; brace: { x: number; y: number }
  plate: { x: number; y: number }
  /** the panel sits on the machine's outer edge */
  panelSide: 'l' | 'r'
  lineX: number
  /** safe-rect height fraction taken by each letterbox bar at full */
  bar: number
}

export class Overlay {
  readonly root: HTMLDivElement
  private nums: Num[] = []
  private bars = new Map<string, BarEl>()
  private feed: HTMLDivElement
  private calls: Call[] = []
  private safe: HTMLDivElement; private plate: HTMLDivElement; private op: HTMLDivElement; private opImg: HTMLImageElement; private opSil: SVGElement; private opName: HTMLElement; private haz: HTMLDivElement
  private safeRect = { x: 0, y: 0, w: 1, h: 1 }
  private ci: HTMLDivElement; private barsTop: HTMLDivElement; private barsBot: HTMLDivElement; private lines: HTMLDivElement
  private name: HTMLDivElement; private sub: HTMLDivElement; private ring: HTMLDivElement; private ringOuter: HTMLElement; private wipe: HTMLDivElement; private badge: HTMLDivElement
  private sigEl: HTMLDivElement; private sigT: HTMLElement; private sigS: HTMLElement; private sigBk: HTMLElement
  private comm: HTMLDivElement; private commImg: HTMLImageElement; private commSil: SVGElement; private commNm: HTMLElement; private commTag: HTMLElement; private commA: HTMLElement; private commB: HTMLElement; private commKey = ''; private skipEl: HTMLDivElement
  private ringB: HTMLDivElement; private ringBOuter: HTMLElement; private ringBResult: HTMLElement; private holdEl: HTMLDivElement
  private gauges: Record<'A' | 'B', { el: HTMLDivElement; fills: HTMLElement[]; em: HTMLElement; sig: string }>
  private endEl: HTMLDivElement; private surgeBar: HTMLDivElement; private surgeT: HTMLDivElement
  private w = 1; private h = 1
  private cards: PilotCard[] = []
  barsVisible = true

  constructor(host: HTMLElement) {
    if (!document.getElementById('bl-ov-css')) { const s = document.createElement('style'); s.id = 'bl-ov-css'; s.textContent = CSS; document.head.appendChild(s) }
    this.root = document.createElement('div'); this.root.className = 'bl-ov'; host.appendChild(this.root)
    for (let i = 0; i < 28; i++) {
      const el = document.createElement('div'); el.className = 'bl-num'; this.root.appendChild(el)
      this.nums.push({ key: '', val: 0, el, on: false, t: 0, life: 1, p: new THREE.Vector3(), vy: 3, vx: 0, kind: 'dmg', sc: 1 })
    }
    this.feed = document.createElement('div'); this.feed.className = 'bl-feed'; this.root.appendChild(this.feed)
    this.safe = document.createElement('div'); this.safe.className = 'bl-safe'; this.safe.style.inset = '0'; this.root.appendChild(this.safe)
    this.ci = document.createElement('div'); this.ci.className = 'bl-ci'; this.safe.appendChild(this.ci)
    this.lines = document.createElement('div'); this.lines.className = 'bl-lines'; this.ci.appendChild(this.lines)
    this.barsTop = document.createElement('div'); this.barsTop.className = 'bl-bars'; this.barsTop.style.top = '0'; this.safe.appendChild(this.barsTop)
    this.barsBot = document.createElement('div'); this.barsBot.className = 'bl-bars'; this.barsBot.style.bottom = '0'; this.safe.appendChild(this.barsBot)
    this.skipEl = document.createElement('div'); this.skipEl.className = 'bl-skip'; this.skipEl.textContent = 'TAP TO SKIP'; this.safe.appendChild(this.skipEl) // over the bottom bar
    this.plate = document.createElement('div'); this.plate.className = 'bl-plate'; this.ci.appendChild(this.plate)
    this.name = document.createElement('div'); this.name.className = 'bl-name'; this.plate.appendChild(this.name)
    this.sub = document.createElement('div'); this.sub.className = 'bl-sub'; this.plate.appendChild(this.sub)
    this.haz = document.createElement('div'); this.haz.className = 'bl-haz'; this.plate.appendChild(this.haz)
    this.op = document.createElement('div'); this.op.className = 'bl-op'
    this.op.innerHTML = '<div class="fr"><svg viewBox="0 0 100 110"><path d="M50 8c-13 0-22 11-22 25 0 10 5 19 12 23-20 5-32 17-34 54h88c-2-37-14-49-34-54 7-4 12-13 12-23 0-14-9-25-22-25z" fill="#0b0e13"/></svg><img alt=""></div><div class="nm"></div>'
    this.ci.appendChild(this.op)
    this.opImg = this.op.querySelector('img') as HTMLImageElement; this.opSil = this.op.querySelector('svg') as SVGElement; this.opName = this.op.querySelector('.nm') as HTMLElement
    this.ring = document.createElement('div'); this.ring.className = 'bl-ring atk'; this.ring.innerHTML = '<b></b><i></i><u>STRIKE</u><s></s>'; this.ci.appendChild(this.ring)
    this.ringOuter = this.ring.querySelector('i') as HTMLElement
    this.ringB = document.createElement('div'); this.ringB.className = 'bl-ring def'; this.ringB.innerHTML = '<b></b><i></i><u>BRACE</u><s></s>'; this.ci.appendChild(this.ringB)
    this.ringBOuter = this.ringB.querySelector('i') as HTMLElement; this.ringBResult = this.ringB.querySelector('s') as HTMLElement
    this.holdEl = document.createElement('div'); this.holdEl.className = 'bl-hold'; this.holdEl.textContent = 'FIELD HELD'; this.ci.appendChild(this.holdEl)
    const mkGauge = (side: 'A' | 'B') => {
      const el = document.createElement('div'); el.className = `bl-gauge ${side}`
      const lab = document.createElement('div'); lab.className = 'lab'; lab.innerHTML = `<span>STRIKE GAUGE</span><em></em>`
      const cells = document.createElement('div'); cells.className = 'cells'
      const fills: HTMLElement[] = []
      for (let i = 0; i < 5; i++) { const c = document.createElement('div'); c.className = 'cell'; const f = document.createElement('i'); c.appendChild(f); cells.appendChild(c); fills.push(f) }
      el.append(lab, cells); this.root.appendChild(el)
      return { el, fills, em: lab.querySelector('em') as HTMLElement, sig: '' }
    }
    this.gauges = { A: mkGauge('A'), B: mkGauge('B') }
    this.badge = document.createElement('div'); this.badge.className = 'bl-badge'; this.ci.appendChild(this.badge)
    this.sigEl = document.createElement('div'); this.sigEl.className = 'bl-sig'; this.sigEl.innerHTML = '<div class="bk"></div><div class="t"></div><div class="s"></div>'; this.ci.appendChild(this.sigEl)
    this.sigT = this.sigEl.querySelector('.t') as HTMLElement; this.sigS = this.sigEl.querySelector('.s') as HTMLElement; this.sigBk = this.sigEl.querySelector('.bk') as HTMLElement
    this.comm = document.createElement('div'); this.comm.className = 'bl-comm'
    this.comm.innerHTML = '<div class="in"><div class="pf"><svg viewBox="0 0 100 110"><path d="M50 8c-13 0-22 11-22 25 0 10 5 19 12 23-20 5-32 17-34 54h88c-2-37-14-49-34-54 7-4 12-13 12-23 0-14-9-25-22-25z" fill="#0b0e13"/></svg><img alt=""></div><div class="bx"><div class="hd"><b></b><span></span><em></em></div><div class="tx"><span></span><span></span></div></div></div>'
    this.ci.appendChild(this.comm)
    this.commImg = this.comm.querySelector('img') as HTMLImageElement; this.commSil = this.comm.querySelector('svg') as SVGElement
    this.commNm = this.comm.querySelector('.hd span') as HTMLElement; this.commTag = this.comm.querySelector('.hd em') as HTMLElement
    const tx = this.comm.querySelectorAll<HTMLElement>('.tx span'); this.commA = tx[0]!; this.commB = tx[1]!
    this.wipe = document.createElement('div'); this.wipe.className = 'bl-wipe'; this.safe.insertBefore(this.wipe, this.ci)
    this.surgeBar = document.createElement('div'); this.surgeBar.className = 'bl-surge'; this.root.appendChild(this.surgeBar)
    this.surgeT = document.createElement('div'); this.surgeT.className = 'bl-surge-t'; this.surgeT.textContent = 'SURGE'; this.root.appendChild(this.surgeT)
    this.endEl = document.createElement('div'); this.endEl.className = 'bl-end'; this.root.appendChild(this.endEl)
  }

  resize(w: number, h: number): void { this.w = w; this.h = h; this.applySafe() }
  private ins = { top: 0, right: 0, bottom: 0, left: 0 }
  /** every cut-in element (bars, plate, rings, wipe, portrait) lives inside the window minus these pixel insets */
  setInsets(i: { top: number; right: number; bottom: number; left: number }): void { this.ins = { ...i }; this.applySafe() }
  private applySafe(): void {
    const i = this.ins
    this.safe.style.inset = `${i.top}px ${i.right}px ${i.bottom}px ${i.left}px`
    this.safeRect = { x: i.left, y: i.top, w: Math.max(2, this.w - i.left - i.right), h: Math.max(2, this.h - i.top - i.bottom) }
  }
  /** the safe rectangle in CSS pixels of the scene host */
  get safeBox(): { x: number; y: number; w: number; h: number } { return this.safeRect }
  /** switch overlay parts on/off (undefined = on) */
  setHud(s: { callouts?: boolean; endBanner?: boolean; strikeRings?: boolean; gauges?: boolean; surgeText?: boolean }): void {
    const c = this.root.classList
    c.toggle('no-callouts', s.callouts === false); c.toggle('no-end', s.endBanner === false); c.toggle('no-rings', s.strikeRings === false)
    c.toggle('no-gauges', s.gauges === false); c.toggle('no-surget', s.surgeText === false)
  }

  /** damage numbers with the same `key` (the target) inside 0.4 s merge into one running total */
  number(p: THREE.Vector3, text: string, kind: NumKind, scale = 1, key = ''): void {
    const amt = parseInt(text, 10)
    if (key && (kind === 'dmg' || kind === 'crit') && Number.isFinite(amt)) {
      for (const o of this.nums) {
        if (o.on && o.key === key && o.t < 0.4 && (o.kind === 'dmg' || o.kind === 'crit')) {
          o.val += amt
          if (kind === 'crit' && o.kind !== 'crit') { o.kind = 'crit'; o.sc = scale }
          o.el.className = 'bl-num ' + o.kind; o.el.textContent = o.kind === 'crit' ? `${o.val}!` : String(o.val)
          o.t = Math.min(o.t, 0.1); o.life = Math.max(o.life, o.kind === 'crit' ? 1.3 : 0.95); o.p.copy(p).y += 0
          return
        }
      }
    }
    let n = this.nums.find((x) => !x.on)
    if (!n) n = this.nums.reduce((a, b) => (a.t > b.t ? a : b))
    n.on = true; n.t = 0; n.key = key; n.val = Number.isFinite(amt) ? amt : 0; n.kind = kind; n.sc = scale; n.life = kind === 'big' ? 1.6 : kind === 'crit' ? 1.3 : 0.95
    n.p.copy(p)
    // stagger: a number landing near a live one is pushed up and sideways so they never stack
    let k = 0
    for (const o of this.nums) if (o !== n && o.on && o.t < 0.8 && o.p.distanceTo(p) < 7) k++
    n.p.y += k * 2.8 * scale; n.p.x += (k % 2 ? 1 : -1) * Math.min(6, 1.5 + k * 1.6) * scale * (k ? 1 : 0) + (Math.random() - 0.5) * 1.2
    n.vy = kind === 'big' ? 1.2 : 3.6; n.vx = (k % 2 ? 1 : -1) * k * 0.4 + (Math.random() - 0.5) * 1.0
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
    const x = (_v.x * 0.5 + 0.5) * this.w
    let y = (-_v.y * 0.5 + 0.5) * this.h
    // bars within one bar's width of each other stack upward instead of overlapping
    const bw = 54 * scale, bh = 15 * scale
    for (let pass = 0; pass < 6; pass++) {
      let hit = false
      for (let i = 0; i < this.placed.length; i += 2) if (Math.abs(this.placed[i]! - x) < bw && Math.abs(this.placed[i + 1]! - y) < bh) { y = this.placed[i + 1]! - bh; hit = true }
      if (!hit) break
    }
    this.placed.push(x, y)
    b.el.style.display = 'block'
    b.el.style.transform = `translate(${(x - 27 * scale).toFixed(1)}px,${y.toFixed(1)}px) scale(${scale.toFixed(2)})`
    b.hull.style.width = `${Math.max(0, Math.min(100, hull)).toFixed(0)}%`
    b.hull.style.background = hull > 55 ? '#3ecf7a' : hull > 25 ? '#f2b81c' : '#e5483b'
    b.sh.style.width = `${Math.max(0, Math.min(100, shield)).toFixed(0)}%`; b.sh.style.display = shield > 0.5 ? 'block' : 'none'
    b.gg.style.width = `${Math.max(0, Math.min(100, gauge)).toFixed(0)}%`; b.gg.className = gauge >= 99.5 ? 'gg full' : 'gg'
  }
  private placed: number[] = []
  beginBars(): void { this.placed.length = 0; for (const b of this.bars.values()) b.used = false }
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
  /** the shared Strike gauge readout (segments); hidden while a cut-in is up */
  setGauges(g: Record<'A' | 'B', { segments: number; max: number; cost?: number }> | null, show: boolean): void {
    for (const side of ['A', 'B'] as const) {
      const r = this.gauges[side], v = g?.[side]
      r.el.style.display = v && show ? 'flex' : 'none'
      if (!v || !show) continue
      const sig = `${v.segments.toFixed(2)}|${v.max}|${v.cost ?? 0}`
      if (sig === r.sig) continue
      r.sig = sig
      const ready = v.cost !== undefined && v.segments >= v.cost
      r.el.classList.toggle('ready', ready)
      r.fills.forEach((f, i) => { const k = Math.max(0, Math.min(1, v.segments - i)); f.style.width = `${(k * 100).toFixed(0)}%`; f.parentElement!.style.display = i < v.max ? 'block' : 'none' })
      r.em.textContent = `${Math.floor(v.segments)}/${v.max}` + (ready ? '  READY' : '')
    }
  }
  setEnd(text: string | null): void { this.endEl.style.display = text ? 'block' : 'none'; if (text) this.endEl.textContent = text }

  setCutin(c: CutinView): void {
    const L = c.lay, sr = this.safeRect
    this.ci.style.display = c.active || c.letterbox > 0.001 ? 'block' : 'none'
    this.root.classList.toggle('cutting', c.active)
    const lb = c.letterbox * L.bar * 100
    this.barsTop.style.height = `${lb}%`; this.barsBot.style.height = `${lb}%`
    // the tap-to-skip hint sits on the bottom letterbox bar (on the picture when there is no bar)
    const skipK = c.skip ?? 0
    this.skipEl.style.display = skipK > 0.01 ? 'block' : 'none'
    if (skipK > 0.01) {
      this.skipEl.style.opacity = String(0.85 * skipK * (0.75 + 0.25 * Math.sin(performance.now() / 260)))
      this.skipEl.style.bottom = lb > 4 ? `calc(${(lb / 2).toFixed(2)}% - 0.6em)` : '3%'
    }
    this.safe.style.setProperty('--lx', `${(L.lineX * 100).toFixed(1)}%`)
    this.lines.style.opacity = String(c.lines); this.lines.style.transform = `rotate(${(c.lines * 180).toFixed(1)}deg) scale(${1 + c.lines * 0.2})`
    const unit = sr.h
    const rs = Math.max(96, Math.min(150, unit * 0.19))
    this.ci.style.setProperty('--rs', `${rs.toFixed(0)}px`)
    this.ci.style.setProperty('--nf', `${Math.max(34, Math.min(66, unit * 0.075)).toFixed(0)}px`)
    this.ci.style.setProperty('--ow', `${Math.max(84, Math.min(130, unit * 0.15)).toFixed(0)}px`)
    // name plate: in the clear third opposite the machine
    this.name.textContent = c.name; this.sub.textContent = c.sub
    const nk = c.nameK, toRight = L.plate.x > L.machineX ? 1 : -1
    this.plate.style.left = `${(L.plate.x * 100).toFixed(1)}%`; this.plate.style.top = `${(L.plate.y * 100).toFixed(1)}%`
    this.plate.style.opacity = String(Math.min(1, nk * 3)); this.plate.style.transform = `translateX(${(toRight * (1 - nk) * 90).toFixed(0)}px) skewX(-8deg)`
    // operator panel on the machine's outer edge
    const showOp = c.opK > 0.01
    this.op.style.display = showOp ? 'block' : 'none'
    if (showOp) {
      this.op.style.setProperty('--oc', c.opColor)
      this.op.style.left = L.panelSide === 'l' ? '2.2%' : 'auto'; this.op.style.right = L.panelSide === 'r' ? '2.2%' : 'auto'
      this.op.style.bottom = `${(L.bar * 100 + 4).toFixed(1)}%`
      const out = (L.panelSide === 'l' ? -1 : 1) * (1 - c.opK) * 160
      this.op.style.transform = `translateX(${out.toFixed(0)}px) skewX(-4deg)`; this.op.style.opacity = String(Math.min(1, c.opK * 2))
      if (c.portrait) { if (this.opImg.getAttribute('src') !== c.portrait) this.opImg.src = c.portrait; this.opImg.style.display = 'block'; this.opSil.style.display = 'none' }
      else { this.opImg.style.display = 'none'; this.opSil.style.display = 'block' }
      this.opName.textContent = c.operator
      this.op.querySelector<HTMLElement>('.nm')!.style.display = c.operator ? 'block' : 'none'
    }
    this.ring.style.left = `${(L.strike.x * 100).toFixed(1)}%`; this.ring.style.top = `${(L.strike.y * 100).toFixed(1)}%`
    this.ringB.style.left = `${(L.brace.x * 100).toFixed(1)}%`; this.ringB.style.top = `${(L.brace.y * 100).toFixed(1)}%`
    this.ring.style.display = c.ring >= 0 ? 'block' : 'none'
    if (c.ring >= 0) {
      const sc = 2.0 - 1.0 * c.ring
      this.ringOuter.style.transform = `scale(${sc.toFixed(3)})`
      this.ringOuter.style.borderColor = Math.abs(c.ring - 1) < 0.08 ? '#fff' : 'rgba(233,228,212,.9)'
    }
    this.ringB.style.display = c.braceRing >= 0 ? 'block' : 'none'
    if (c.braceRing >= 0) {
      this.ringBOuter.style.transform = `scale(${(2.0 - 1.0 * c.braceRing).toFixed(3)})`
      this.ringBResult.textContent = c.braceResult; this.ringBResult.style.color = c.braceColor
      this.ringBOuter.style.borderColor = c.braceResult ? c.braceColor : 'rgba(160,232,255,.9)'
    }
    this.holdEl.style.display = c.hold ? 'block' : 'none'
    if (c.hold) this.holdEl.style.opacity = String(0.55 + 0.45 * Math.sin(performance.now() / 160))
    this.badge.style.left = `${(L.plate.x * 100).toFixed(1)}%`; this.badge.style.top = `${(L.plate.y * 100).toFixed(1)}%`
    this.badge.style.display = c.badgeK > 0 ? 'block' : 'none'; this.badge.textContent = c.badge; this.badge.style.color = c.badgeColor
    this.badge.style.opacity = String(Math.min(1, c.badgeK * 2)); this.badge.style.transform = `scale(${1 + (1 - Math.min(1, c.badgeK * 4)) * 0.6})`
    this.wipe.style.display = c.wipe >= 0 && c.wipe <= 1 ? 'block' : 'none'
    if (c.wipe >= 0 && c.wipe <= 1) this.wipe.style.transform = `translateX(${(-100 + c.wipe * 200).toFixed(1)}%) skewX(-18deg)`
    // signature title card: the sky style slides in and its letters close up; the siege style stamps down on a hazard band;
    // the forge style slams a riveted plate in from the side
    const sg = c.sig
    const sk = sg ? Math.max(0, Math.min(1, sg.k)) : 0, sa = sg ? Math.max(0, Math.min(1, sg.a)) : 0
    this.sigEl.style.display = sk > 0.005 && sa > 0.005 ? 'block' : 'none'
    if (sg && sk > 0.005 && sa > 0.005) {
      this.sigEl.className = `bl-sig ${sg.style}`
      this.sigEl.style.setProperty('--sc', sg.color)
      if (this.sigT.textContent !== sg.text) this.sigT.textContent = sg.text
      if (this.sigS.textContent !== sg.sub) this.sigS.textContent = sg.sub
      this.sigEl.style.opacity = String(Math.min(1, sk * 2.5) * sa)
      if (sg.style === 'sky') {
        this.sigT.style.letterSpacing = `${(0.06 + (1 - sk) * 0.9).toFixed(3)}em`
        this.sigT.style.transform = `translateX(${((1 - sk) * -38).toFixed(1)}%) skewX(-14deg)`
        this.sigBk.style.transform = `scaleX(${sk.toFixed(3)})`
      } else if (sg.style === 'forge') {
        // slams in from the right, overshoots, and the type tears sideways for a moment as it lands
        const over = sk < 1 ? Math.sin(sk * Math.PI) * 0.06 : 0
        const tear = sk > 0.6 && sk < 0.98 ? (Math.sin(performance.now() * 0.09) * 8 * (1 - sk)) : 0
        this.sigT.style.letterSpacing = '.08em'
        this.sigT.style.transform = `translateX(${((1 - sk) * 120 - over * 100 + tear).toFixed(1)}%) skewX(${(-10 * (1 - sk)).toFixed(2)}deg)`
        this.sigBk.style.transform = `scaleX(${sk.toFixed(3)})`
      } else {
        this.sigT.style.letterSpacing = '.12em'
        this.sigT.style.transform = `scale(${(1 + (1 - sk) * 1.6).toFixed(3)}) rotate(${((1 - sk) * -6).toFixed(2)}deg)`
        this.sigBk.style.transform = `scaleY(${sk.toFixed(3)}) skewX(-8deg)`
      }
    }
    // the pilot's comms box: slides in from its edge, types its line out; a shout lands whole, bigger, and shakes
    const cm = c.comm
    const ck = cm ? Math.max(0, Math.min(1, cm.k)) : 0, ca = cm ? Math.max(0, Math.min(1, cm.a)) : 0
    this.comm.style.display = cm && ck > 0.005 && ca > 0.005 ? 'block' : 'none'
    if (cm && ck > 0.005 && ca > 0.005) {
      const shout = cm.shout > 0
      this.comm.className = `bl-comm ${cm.side}${shout ? ' shout' : ''}`
      this.comm.style.setProperty('--cc', cm.color)
      this.comm.style.setProperty('--cp', `${Math.max(70, Math.min(124, sr.h * 0.14)).toFixed(0)}px`)
      this.comm.style.setProperty('--cw', `${Math.max(380, Math.min(680, sr.h * 0.8)).toFixed(0)}px`)
      this.comm.style.left = cm.side === 'l' ? '2.5%' : 'auto'; this.comm.style.right = cm.side === 'r' ? '2.5%' : 'auto'
      const edge = `${(c.letterbox * L.bar * 100 + 3).toFixed(1)}%`
      this.comm.style.top = cm.pos === 'top' ? edge : 'auto'; this.comm.style.bottom = cm.pos === 'bottom' ? edge : 'auto'
      if (c.portrait) { if (this.commImg.getAttribute('src') !== c.portrait) this.commImg.src = c.portrait; this.commImg.style.display = 'block'; this.commSil.style.display = 'none' }
      else { this.commImg.style.display = 'none'; this.commSil.style.display = 'block' }
      this.commNm.textContent = c.operator || 'OPERATOR'; this.commTag.textContent = cm.tag
      const n = Math.ceil(cm.text.length * Math.max(0, Math.min(1, cm.reveal)))
      const key = `${cm.text}|${n}`
      if (key !== this.commKey) { this.commKey = key; this.commA.textContent = cm.text.slice(0, n); this.commB.textContent = cm.text.slice(n) }
      const out = (cm.side === 'l' ? -1 : 1) * (1 - ck) * 220
      const sh = shout ? cm.shout * 7 : 0, ph = performance.now() / 23
      const pop = shout ? 1 + (1 - ck) * 0.45 : 1
      this.comm.style.transformOrigin = cm.side === 'l' ? '0% 50%' : '100% 50%'
      this.comm.style.transform = `translate(${(out + Math.sin(ph * 1.7) * sh).toFixed(1)}px,${(Math.cos(ph * 2.3) * sh * 0.6).toFixed(1)}px) skewX(-6deg) scale(${pop.toFixed(3)})`
      this.comm.style.opacity = String(Math.min(1, ck * 2) * ca)
    }
  }

  update(dt: number, camera: THREE.Camera): void {
    // while the timing badge (PERFECT / GOOD / MISS) is up, numbers that would land on it drop below it
    let bx0 = 0, bx1 = 0, by0 = 0, by1 = -1
    if (this.badge.style.display === 'block' && this.nums.some((n) => n.on)) {
      const r = this.badge.getBoundingClientRect(), o = this.root.getBoundingClientRect()
      // margins hold half a number's width and height, since a number is placed by its centre
      bx0 = r.left - o.left - 70; bx1 = r.right - o.left + 70; by0 = r.top - o.top - 34; by1 = r.bottom - o.top + 34
    }
    for (const n of this.nums) {
      if (!n.on) continue
      n.t += dt
      if (n.t >= n.life) { n.on = false; n.el.style.display = 'none'; continue }
      const k = n.t / n.life
      n.p.y += n.vy * dt * (1 - k); n.p.x += n.vx * dt
      _v.copy(n.p).project(camera)
      if (_v.z > 1) { n.el.style.display = 'none'; continue }
      n.el.style.display = 'block'
      const x = (_v.x * 0.5 + 0.5) * this.w
      let y = (-_v.y * 0.5 + 0.5) * this.h
      if (x > bx0 && x < bx1 && y > by0 && y < by1) y = by1 + 6
      const pop = (1 + 0.55 * Math.exp(-n.t * 14)) * n.sc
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
