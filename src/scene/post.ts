import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js'
import type { QualitySettings } from './quality'

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVig: { value: 0.42 }, uChroma: { value: 0 }, uFlash: { value: 0 }, uTime: { value: 0 },
    uTint: { value: new THREE.Vector3(1, 1, 1) }, uAspect: { value: 1.78 }, uCut: { value: 0 }, uSat: { value: 1 }, uDark: { value: 0 }, uInv: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig; uniform float uChroma; uniform float uFlash; uniform float uTime; uniform vec3 uTint; uniform float uAspect; uniform float uCut; uniform float uSat; uniform float uDark; uniform float uInv; varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
  void main(){
    vec2 c = vUv-0.5; float r = length(c*vec2(uAspect*0.5+0.5,1.0));
    vec2 off = c*(uChroma*0.0045 + r*r*0.0025);
    vec3 col = vec3(texture2D(tDiffuse, vUv+off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv-off).b);
    col *= uTint;
    float lum = dot(col, vec3(0.299,0.587,0.114)); col = mix(vec3(lum), col, uSat); col *= 1.0 - 0.45 * uDark;
    // gentle contrast curve
    col = mix(col, col*col*(3.0-2.0*col), 0.22 + uCut*0.2);
    float vig = smoothstep(0.95, 0.25, r*(1.0+uVig));
    col *= mix(1.0, vig, uVig+uCut*0.35);
    col += vec3(0.98,0.99,1.0)*uFlash; // near-neutral: a warm flash over a drained frame reads beige
    // impact frame: a photographic negative for a frame or two (signature hits)
    col = mix(col, vec3(1.0) - clamp(col, 0.0, 1.0), uInv);
    col += (h(vUv*vec2(1920.0,1080.0)+uTime)-0.5)*0.018;
    gl_FragColor = vec4(col,1.0);
  }`,
}

/**
 * Draws the Strike subjects (attacker and defender, render layer 1) once more at the very end, with normal lights and
 * tone mapping, over the already dimmed and desaturated frame: the background drains, the two machines keep their paint.
 */
class SubjectPass extends Pass {
  private quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }',
    depthTest: false, depthWrite: false,
  }))
  hooks: { begin(): void; end(): void } = { begin() {}, end() {} }
  constructor(private scene: THREE.Scene, private camera: THREE.Camera) { super(); this.needsSwap = false; this.enabled = false }
  render(renderer: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const target = this.renderToScreen ? null : readBuffer
    if (this.renderToScreen) { (this.quad.material as THREE.ShaderMaterial).uniforms.tDiffuse!.value = readBuffer.texture; renderer.setRenderTarget(null); renderer.autoClear = false; this.quad.render(renderer) }
    renderer.setRenderTarget(target)
    const ac = renderer.autoClear, mask = this.camera.layers.mask, tm = renderer.toneMapping
    renderer.autoClear = false; renderer.clearDepth()
    this.camera.layers.set(1)
    if (!this.renderToScreen) renderer.toneMapping = THREE.NoToneMapping
    const bg = this.scene.background; this.scene.background = null
    this.hooks.begin()
    renderer.render(this.scene, this.camera)
    this.hooks.end()
    this.scene.background = bg
    this.camera.layers.mask = mask; renderer.autoClear = ac; renderer.toneMapping = tm
  }
  dispose(): void { (this.quad.material as THREE.Material).dispose(); this.quad.dispose() }
}

export class Post {
  composer!: EffectComposer
  private bloom!: UnrealBloomPass
  private final!: ShaderPass
  private subject!: SubjectPass
  hooks: { begin(): void; end(): void } = { begin() {}, end() {} }
  private renderPass!: RenderPass
  private w = 1; private h = 1; private dpr = 1
  private q!: QualitySettings

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera, q: QualitySettings) {
    this.build(q)
  }

  private build(q: QualitySettings): void {
    this.q = q
    this.composer?.dispose()
    const size = this.renderer.getSize(new THREE.Vector2())
    const target = new THREE.WebGLRenderTarget(size.x * this.dpr, size.y * this.dpr, { type: THREE.HalfFloatType, samples: q.tier === 'high' ? 4 : q.tier === 'medium' ? 2 : 0 })
    this.composer = new EffectComposer(this.renderer, target)
    this.composer.setPixelRatio(this.dpr)
    this.renderPass = new RenderPass(this.scene, this.camera)
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x * q.bloomScale, size.y * q.bloomScale), q.bloomStrength, 0.55, 0.9)
    this.bloom.enabled = q.bloom
    this.final = new ShaderPass(FinalShader)
    this.composer.addPass(this.renderPass); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass()); this.composer.addPass(this.final)
    this.subject = new SubjectPass(this.scene, this.camera); this.subject.hooks = { begin: () => this.hooks.begin(), end: () => this.hooks.end() }; this.composer.addPass(this.subject)
    this.composer.setSize(size.x, size.y)
  }

  setQuality(q: QualitySettings): void { this.build(q) }
  setSize(w: number, h: number, dpr: number): void {
    this.w = w; this.h = h; this.dpr = dpr
    this.composer.setPixelRatio(dpr); this.composer.setSize(w, h)
    this.bloom.resolution.set(w * this.q.bloomScale, h * this.q.bloomScale)
    this.final.uniforms.uAspect!.value = w / h
  }
  set(o: { bloomThreshold: number; bloomStrength: number; chroma: number; flash: number; time: number; cut: number; sat?: number; dark?: number; subject?: boolean; vig?: number; tint?: [number, number, number]; invert?: number }): void {
    this.bloom.threshold = o.bloomThreshold; this.bloom.strength = this.q.bloom ? o.bloomStrength * (this.q.bloomStrength / 0.55) : 0
    this.final.uniforms.uChroma!.value = this.q.chromatic ? o.chroma : 0
    this.final.uniforms.uFlash!.value = Math.min(0.5, o.flash)
    this.final.uniforms.uTime!.value = (o.time * 7.0) % 100; this.final.uniforms.uCut!.value = o.cut
    this.final.uniforms.uSat!.value = o.sat ?? 1; this.final.uniforms.uDark!.value = o.dark ?? 0; this.subject.enabled = !!o.subject
    this.final.uniforms.uInv!.value = o.invert ?? 0
    if (o.vig !== undefined) this.final.uniforms.uVig!.value = o.vig
    const t = o.tint ?? [1, 1, 1]; this.final.uniforms.uTint!.value.set(t[0], t[1], t[2])
  }
  render(dt: number): void { this.composer.render(dt) }
  dispose(): void { this.subject.dispose(); this.composer.dispose() }
}
