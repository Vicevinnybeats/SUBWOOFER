import * as THREE from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { T, type N } from './tsl';
import type { Quality } from '../logic/quality';
import { SUN_COLOR, SUN_DIR, createFog, createSky, uTime } from './atmosphere';

const { pass, uniform, uv, vec2, vec3, vec4, mix, smoothstep, renderOutput, screenCoordinate, fract, sin, dot, Fn } = T;

export class Stage {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.3, 1600);
  readonly sun = new THREE.DirectionalLight(SUN_COLOR, 7.2);
  /** Screen-space punch: 0 none, 1 strong. Drives a radial smear on big drops. */
  readonly uPunch: N = uniform(0);
  readonly uDamage: N = uniform(0);
  private readonly uSunUv: N = uniform(new THREE.Vector2(0.5, 0.5));
  private readonly uSunVis: N = uniform(0);
  private pipeline!: THREE.RenderPipeline;
  private scenePass: N;
  private frame = 0;
  /** Frames between shadow updates; raised when the device cannot keep up. */
  shadowEvery = 1;
  env: THREE.Texture | null = null;

  constructor(readonly canvas: HTMLCanvasElement, readonly q: Quality, forceWebGL: boolean) {
    this.shadowEvery = q.shadowEvery;
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: q.antialias, powerPreference: 'high-performance', forceWebGL });
  }

  async init(): Promise<void> {
    const r = this.renderer, q = this.q;
    await r.init();
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene.backgroundNode = createSky();
    (this.scene as unknown as { fogNode: N }).fogNode = createFog(0.0036);

    // Warm key from the sun, cool fill from the open sky.
    this.scene.add(new THREE.HemisphereLight(new THREE.Color(0.36, 0.54, 1.0), new THREE.Color(0.55, 0.36, 0.25), 1.7));
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.set(q.shadowSize, q.shadowSize);
    const c = s.shadow.camera;
    c.left = -78; c.right = 78; c.top = 92; c.bottom = -26; c.near = 1; c.far = 620;
    s.shadow.bias = -0.0009; s.shadow.normalBias = 0.12;
    this.scene.add(s, s.target);

    const pm = new THREE.PMREMGenerator(r);
    const envScene = new THREE.Scene();
    envScene.backgroundNode = this.scene.backgroundNode;
    this.env = pm.fromScene(envScene, 0.02, 0.1, 100).texture;

    this.buildPost();
    this.resize();
  }

  get backendName(): string {
    return (this.renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  }

  private buildPost(): void {
    this.scenePass = pass(this.scene, this.camera);
    const color = this.scenePass.getTextureNode('output');
    const glow = bloom(color, 0.24, 0.6, 1.15) as N;
    glow.setResolutionScale(this.q.bloomScale);
    const shafts = this.q.shafts;

    this.pipeline = new THREE.RenderPipeline(this.renderer);
    this.pipeline.outputColorTransform = false;
    this.pipeline.outputNode = Fn(() => {
      const p = uv();
      const c = color.rgb.toVar();
      const b = glow.rgb.toVar();
      if (shafts) {
        // Cheap light shafts: march the (already blurred) bloom toward the sun on screen.
        const step_ = this.uSunUv.sub(p).mul(0.1).toVar(), acc = vec3(0).toVar();
        const j = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453));
        for (let i = 1; i <= 8; i++) acc.addAssign(glow.getTextureNode().sample(p.add(step_.mul(j.add(i)))).rgb.mul(1 - i * 0.09));
        b.addAssign(acc.mul(vec3(1, 0.72, 0.42)).mul(0.085).mul(this.uSunVis));
      }
      c.addAssign(b);
      // Grade: lift shadows toward blue, keep highlights warm.
      const l = dot(c, vec3(0.25, 0.6, 0.15));
      c.assign(mix(c.mul(vec3(0.93, 0.99, 1.13)), c.mul(vec3(1.05, 1.0, 0.93)), smoothstep(0.02, 0.6, l)));
      const q = p.sub(0.5).mul(vec2(1.05, 1.0));
      const vig = smoothstep(0.28, 0.92, q.length());
      c.mulAssign(vig.mul(0.5).oneMinus());
      const edge = smoothstep(0.25, 0.75, q.length());
      c.assign(mix(c, vec3(0.5, 0.035, 0.01), edge.mul(this.uDamage)));
      c.addAssign(vec3(1.0, 0.62, 0.28).mul(edge.oneMinus().mul(this.uPunch).mul(0.22)));
      const out = renderOutput(vec4(c, 1)).toVar();
      const g = fract(sin(dot(screenCoordinate.xy.add(uTime.mul(61).mod(97)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      out.rgb.addAssign(g.mul(0.022));
      return vec4(out.rgb, 1);
    })();
  }

  setRenderScale(s: number): void { this.scenePass.setResolutionScale(s); }

  resize(): void {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.maxPixelRatio));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private readonly v = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  /** Keeps the shadow frustum ahead of the truck, snapped to texels so edges do not crawl. */
  private placeSun(focus: THREE.Vector3): void {
    const texel = 156 / this.q.shadowSize;
    this.right.crossVectors(SUN_DIR, THREE.Object3D.DEFAULT_UP).normalize();
    this.up.crossVectors(this.right, SUN_DIR).normalize();
    const v = this.v.copy(focus);
    const a = v.dot(this.right), b = v.dot(this.up);
    v.addScaledVector(this.right, Math.round(a / texel) * texel - a).addScaledVector(this.up, Math.round(b / texel) * texel - b);
    this.sun.target.position.copy(v);
    this.sun.position.copy(v).addScaledVector(SUN_DIR, 330);
  }

  render(focus: THREE.Vector3): void {
    this.frame++;
    const sh = this.sun.shadow;
    sh.autoUpdate = this.shadowEvery === 1;
    if (this.frame % this.shadowEvery === 0) { this.placeSun(focus); sh.needsUpdate = true; }
    const v = this.v.copy(this.camera.position).addScaledVector(SUN_DIR, 1000).project(this.camera);
    const front = this.camera.getWorldDirection(this.up).dot(SUN_DIR);
    this.uSunUv.value.set(v.x * 0.5 + 0.5, 0.5 - v.y * 0.5);
    this.uSunVis.value = THREE.MathUtils.smoothstep(front, 0.25, 0.8) * (1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(v.x), Math.abs(v.y)), 1.0, 1.7));
    this.pipeline.render();
  }
}
