import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { T, type N } from '../render/tsl';
import { Model } from '../world/geo';
import { sunRim } from '../world/materials';
import { clamp } from '../core/math';

const { attribute, varying, vec3, vec4, mix, step, uniform, smoothstep, positionGeometry, float, texture, fract } = T;

/** Local space: -Z is forward, wheels touch y = 0. */
export const WHEELS: ReadonlyArray<{ x: number; z: number; front: boolean }> = [
  { x: -1.12, z: -2.75, front: true }, { x: 1.12, z: -2.75, front: true },
  { x: -1.12, z: 1.35, front: false }, { x: 1.12, z: 1.35, front: false },
  { x: -1.12, z: 2.6, front: false }, { x: 1.12, z: 2.6, front: false },
];
export const WHEEL_RADIUS = 0.52;

interface Cone { x: number; y: number; z: number; r: number; travel: number; side: number }

const PAINT = 0x1d3a42, CREAM = 0xe9dcc2, BLACK = 0x151517, DARK = 0x232427, STEEL = 0x8b8f93, AMBER = 0xffa63d;

function body(): THREE.BufferGeometry {
  const m = new Model();
  // Frame, bumpers, tanks.
  for (const s of [-0.42, 0.42]) m.box(0.16, 0.26, 7.2, s, 0.72, 0.15, BLACK);
  m.rbox(2.5, 0.42, 0.34, 0.08, 0, 0.62, -3.98, DARK).rbox(1.5, 0.1, 0.1, 0.03, 0, 0.92, -4.15, STEEL);
  m.rbox(2.46, 0.24, 0.22, 0.05, 0, 0.6, 3.78, DARK);
  for (const s of [-1, 1]) {
    m.cyl(0.3, 0.3, 1.5, 14, s * 0.98, 0.72, -0.55, STEEL, 'fixed', Math.PI / 2);
    for (const z of [-1.05, -0.1]) m.cyl(0.315, 0.315, 0.06, 14, s * 0.98, 0.72, z, BLACK, 'fixed', Math.PI / 2);
    // Mudguards.
    m.rbox(0.52, 0.09, 1.35, 0.03, s * 1.12, 1.16, -2.75, BLACK).rbox(0.52, 0.09, 2.6, 0.03, s * 1.12, 1.16, 1.98, BLACK);
    m.box(0.5, 0.6, 0.04, s * 1.1, 0.56, 3.36, BLACK);
  }
  // Cab-over: tapered nose, cream belt, brow.
  const cab = new RoundedBoxGeometry(2.42, 2.02, 1.95, 4, 0.22);
  const p = cab.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0 && p.getY(i) > 0.05) p.setZ(i, p.getZ(i) + (p.getY(i) - 0.05) * 0.24);
  cab.computeVertexNormals();
  m.add(cab, PAINT, 'tint', 0, 2.05, -2.9);
  m.rbox(2.47, 0.26, 1.86, 0.06, 0, 1.38, -2.9, CREAM).rbox(2.2, 0.3, 1.2, 0.12, 0, 3.12, -2.55, PAINT, 'tint');
  m.rbox(2.3, 0.13, 0.42, 0.04, 0, 2.93, -3.62, BLACK, 'fixed', -0.2);
  for (const s of [-1, 1]) {
    m.rbox(0.07, 0.9, 0.05, 0.02, s * 1.42, 2.25, -3.75, BLACK).rbox(0.24, 0.5, 0.09, 0.03, s * 1.42, 2.3, -3.72, BLACK);
    m.box(0.28, 0.05, 0.05, s * 1.3, 2.6, -3.72, BLACK);
    m.rbox(0.05, 0.05, 0.42, 0.02, s * 1.24, 1.72, -2.45, STEEL);
    for (const y of [0.62, 0.95]) m.box(0.35, 0.05, 0.5, s * 1.1, y, -3.45, STEEL);
    // Twin stacks behind the cab.
    m.cyl(0.1, 0.1, 2.9, 12, s * 1.0, 2.55, -1.66, STEEL).cyl(0.13, 0.13, 1.2, 12, s * 1.0, 2.1, -1.66, DARK).cyl(0.105, 0.1, 0.35, 12, s * 1.0, 4.1, -1.6, BLACK, 'fixed', 0.35);
  }
  for (let i = 0; i < 5; i++) m.box(1.5, 0.05, 0.05, 0, 1.02 + i * 0.1, -3.89, i % 2 ? BLACK : STEEL);
  // Bed, amp racks, cable trunks.
  m.box(2.5, 0.16, 5.3, 0, 1.2, 1.12, DARK).box(2.54, 0.1, 5.34, 0, 1.12, 1.12, CREAM);
  m.rbox(2.2, 1.7, 0.95, 0.05, 0, 2.15, -0.95, BLACK);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) m.box(0.9, 0.19, 0.03, s * 0.52, 1.5 + i * 0.25, -0.46, i % 3 === 0 ? STEEL : DARK);
  m.rbox(0.9, 0.5, 1.0, 0.05, -0.65, 1.55, 0.3, 0x5a4632).rbox(0.9, 0.42, 1.0, 0.05, 0.62, 1.5, 0.3, 0x3f4a44);
  for (let i = 0; i < 5; i++) m.add(new THREE.TorusGeometry(0.24, 0.035, 5, 14), BLACK, 'fixed', 0.62, 1.76, 0.02 + i * 0.09, 0, 0, 0);
  // Speaker wall cabinet: two stacks with a visible seam, corner irons, side ports.
  for (const s of [-1, 1]) {
    m.rbox(1.26, 1.42, 1.85, 0.05, s * 0.64, 2.0, 2.72, BLACK).rbox(1.26, 1.42, 1.85, 0.05, s * 0.64, 3.44, 2.72, BLACK);
    m.rbox(1.26, 0.78, 1.5, 0.05, s * 0.64, 4.56, 2.62, BLACK);
    for (const y of [1.36, 2.65, 2.79, 4.09, 4.2, 4.9]) for (const x of [0.06, 1.22]) m.box(0.12, 0.12, 0.05, s * x, y, 3.64 - (y > 4.15 ? 0.27 : 0), STEEL);
    m.rbox(0.06, 0.34, 0.5, 0.02, s * 1.28, 2.0, 2.4, DARK).rbox(0.06, 0.34, 0.5, 0.02, s * 1.28, 3.44, 2.4, DARK);
    for (let i = 0; i < 4; i++) m.box(0.02, 0.05, 1.3, s * 1.285, 4.35 + i * 0.13, 2.62, DARK);
  }
  // Ratchet straps.
  for (const z of [2.1, 3.2]) m.box(2.62, 0.02, 0.09, 0, 4.97 - (z > 3 ? 0 : 0), z, 0xb4632a).box(0.02, 3.6, 0.09, 1.3, 3.16, z, 0xb4632a).box(0.02, 3.6, 0.09, -1.3, 3.16, z, 0xb4632a);
  return m.build();
}

function lights(): THREE.BufferGeometry {
  const m = new Model();
  for (const s of [-1, 1]) {
    m.rbox(0.42, 0.24, 0.06, 0.02, s * 0.86, 1.16, -3.91, 0xfff0cf, 'lit').rbox(0.3, 0.1, 0.05, 0.02, s * 0.86, 0.94, -3.9, AMBER, 'lit');
    m.rbox(0.4, 0.13, 0.05, 0.02, s * 0.95, 0.94, 3.86, 0xff2a16, 'lit').rbox(0.16, 0.13, 0.05, 0.02, s * 0.6, 0.94, 3.86, AMBER, 'lit');
  }
  for (let i = 0; i < 5; i++) m.rbox(0.16, 0.08, 0.1, 0.02, -0.8 + i * 0.4, 3.06, -3.62, AMBER, 'lit');
  // LED tube framing the wall: this is the truck's beat indicator.
  for (const s of [-1, 1]) m.box(0.035, 3.62, 0.035, s * 1.27, 3.12, 3.66, AMBER, 'lit');
  m.box(2.56, 0.035, 0.035, 0, 1.28, 3.66, AMBER, 'lit').box(2.5, 0.035, 0.035, 0, 4.98, 3.4, AMBER, 'lit');
  return m.build();
}

/** Cone profile: rubber surround, paper cone, dust cap. Faces +Z. */
function coneGeometry(): THREE.BufferGeometry {
  const pts: Array<[number, number]> = [[0, 0.0], [0.12, -0.005], [0.22, -0.045], [0.27, -0.085], [0.28, -0.09], [0.8, 0.0], [0.83, 0.02], [0.88, 0.055], [0.93, 0.055], [0.98, 0.015], [1, 0]];
  const g = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 36);
  return g.rotateX(Math.PI / 2);
}
function ringGeometry(): THREE.BufferGeometry {
  return new THREE.TorusGeometry(1.045, 0.034, 8, 44);
}

export class TruckModel {
  readonly root = new THREE.Group();
  /** Leans with weight transfer; wheels stay on the ground. */
  readonly chassis = new THREE.Group();
  private readonly cones: Cone[] = [];
  private readonly coneMesh: THREE.InstancedMesh;
  private readonly wheelMesh: THREE.InstancedMesh;
  private readonly uGlow: N = uniform(0);
  private readonly uBrake: N = uniform(0);
  private readonly uPump: N = uniform(0);
  private spin = 0;
  readonly wheelDrop = new Float32Array(WHEELS.length);

  constructor(env: THREE.Texture | null, surface: THREE.Texture | null) {
    const vert: N = varying(attribute('aVert', 'vec4'), 'vTruck');
    const paint = new THREE.MeshStandardNodeMaterial();
    const dust = smoothstep(2.2, 0.4, positionGeometry.y).mul(0.55);
    const n = surface ? texture(surface, positionGeometry.yz.add(positionGeometry.xx).mul(0.35)).depth(9).w : float(0.5);
    paint.colorNode = vec4(mix(vert.rgb, vec3(0.34, 0.26, 0.19), dust.mul(n.mul(1.4))), 1);
    paint.roughnessNode = mix(float(0.62), float(0.27), step(0.5, vert.w)).add(n.mul(0.22));
    paint.metalnessNode = float(0.25);
    paint.emissiveNode = sunRim(1.5);
    if (env) { paint.envMap = env; paint.envMapIntensity = 1; }
    const shell = new THREE.Mesh(body(), paint);

    const glassMat = new THREE.MeshStandardNodeMaterial({ color: 0x0c1116, roughness: 0.08, metalness: 0.6 });
    if (env) { glassMat.envMap = env; glassMat.envMapIntensity = 1.6; }
    const glass = new Model().rbox(2.1, 0.86, 0.06, 0.03, 0, 2.42, -3.66, 0xffffff, 'fixed', 0.235)
      .rbox(0.05, 0.72, 0.98, 0.02, 1.2, 2.42, -2.92, 0xffffff).rbox(0.05, 0.72, 0.98, 0.02, -1.2, 2.42, -2.92, 0xffffff).build();

    const lamp = new THREE.MeshBasicNodeMaterial();
    const isRed = step(vert.g, 0.1);
    lamp.colorNode = vert.rgb.mul(mix(float(0.35).add(this.uGlow.mul(2.1)), float(0.5).add(this.uBrake.mul(4)), isRed));
    const lampMesh = new THREE.Mesh(lights(), lamp);

    // Cones.
    const Z = 3.655;
    for (const s of [-1, 1]) {
      for (const y of [2.0, 3.44]) this.cones.push({ x: s * 0.64, y, z: Z, r: 0.54, travel: 0.17, side: 0 });
      this.cones.push({ x: s * 0.36, y: 4.56, z: 3.385, r: 0.2, travel: 0.05, side: 0 }, { x: s * 0.9, y: 4.56, z: 3.385, r: 0.2, travel: 0.05, side: 0 });
      for (const y of [2.0, 3.44]) this.cones.push({ x: s * 1.275, y, z: 3.1, r: 0.3, travel: 0.07, side: s });
    }
    const coneMat = new THREE.MeshStandardNodeMaterial();
    const rad = positionGeometry.xy.length();
    const cap = step(rad, 0.275), rubber = step(0.8, rad);
    coneMat.colorNode = vec4(mix(mix(vec3(0.09, 0.085, 0.082), vec3(0.018), rubber), vec3(0.2, 0.15, 0.09), cap).mul(fract(rad.mul(14)).mul(0.25).add(0.8)), 1);
    coneMat.roughnessNode = mix(float(0.7), float(0.3), cap);
    coneMat.metalnessNode = cap.mul(0.6);
    // Heat of the voice coil glowing through when it works hard.
    coneMat.emissiveNode = vec3(1, 0.45, 0.12).mul(smoothstep(0.55, 0.22, rad).mul(this.uPump).mul(0.55).add(smoothstep(0.78, 1.0, rad).mul(this.uPump).mul(0.25)));
    if (env) { coneMat.envMap = env; coneMat.envMapIntensity = 0.7; }
    coneMat.side = THREE.DoubleSide;
    this.coneMesh = new THREE.InstancedMesh(coneGeometry(), coneMat, this.cones.length);
    this.coneMesh.frustumCulled = false;

    const ringMat = new THREE.MeshBasicNodeMaterial();
    ringMat.colorNode = vec3(1, 0.52, 0.16).mul(this.uGlow.mul(1.7).add(0.06));
    const rings = new THREE.InstancedMesh(ringGeometry(), ringMat, this.cones.length);
    rings.frustumCulled = false;
    this.cones.forEach((c, i) => rings.setMatrixAt(i, this.coneMatrix(c, 0)));

    // Wheels: tyre, rim, hub nuts.
    const w = new Model();
    const half = 0.19;
    w.add(new THREE.LatheGeometry([[0.3, -half], [0.47, -half], [0.52, -half * 0.75], [0.52, half * 0.75], [0.47, half], [0.3, half]].map(([x, y]) => new THREE.Vector2(x, y)), 24), 0x17171a, 'fixed', 0, 0, 0, 0, 0, Math.PI / 2);
    w.cyl(0.3, 0.3, 0.26, 18, 0, 0, 0, 0x9a958a, 'fixed', 0, 0, Math.PI / 2).cyl(0.12, 0.12, 0.44, 10, 0, 0, 0, 0x3a3a3c, 'fixed', 0, 0, Math.PI / 2);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; w.box(0.34, 0.07, 0.07, 0, Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0x2a2a2c); }
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; w.box(half * 1.7, 0.03, 0.07, 0, Math.cos(a) * 0.52, Math.sin(a) * 0.52, 0x1d1d20, 'fixed', -a); }
    const wheelMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 });
    wheelMat.colorNode = vert.rgb;
    wheelMat.emissiveNode = sunRim(0.8);
    this.wheelMesh = new THREE.InstancedMesh(w.build(), wheelMat, WHEELS.length);
    this.wheelMesh.frustumCulled = false;

    this.chassis.add(shell, new THREE.Mesh(glass, glassMat), lampMesh, this.coneMesh, rings);
    this.root.add(this.chassis, this.wheelMesh);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = o !== lampMesh && o !== rings; o.receiveShadow = true; } });
  }

  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private coneMatrix(c: Cone, push: number): THREE.Matrix4 {
    this.q.setFromEuler(this.e.set(0, c.side * Math.PI / 2, 0));
    const x = c.x + (c.side ? c.side * push : 0), z = c.z + (c.side ? 0 : push);
    return this.m.compose(new THREE.Vector3(x, c.y, z), this.q, new THREE.Vector3(c.r, c.r, c.r * (1 + push * 4)));
  }

  /** excursion: signed cone position -1..1. glow: LED/beat level. */
  update(dt: number, s: { speed: number; steer: number; excursion: number; pump: number; glow: number; brake: number; roll: number; pitch: number; heave: number }): void {
    this.spin -= (s.speed * dt) / WHEEL_RADIUS;
    WHEELS.forEach((w, i) => {
      this.q.setFromEuler(this.e.set(this.spin, w.front ? -s.steer * 0.5 : 0, 0, 'YXZ'));
      this.wheelMesh.setMatrixAt(i, this.m.compose(new THREE.Vector3(w.x, WHEEL_RADIUS + this.wheelDrop[i]!, w.z), this.q, new THREE.Vector3(1, 1, 1)));
    });
    this.e.order = 'XYZ';
    this.wheelMesh.instanceMatrix.needsUpdate = true;
    this.cones.forEach((c, i) => this.coneMesh.setMatrixAt(i, this.coneMatrix(c, c.travel * (0.46 + s.excursion * 0.42))));
    this.coneMesh.instanceMatrix.needsUpdate = true;
    this.uGlow.value = clamp(s.glow, 0, 2); this.uBrake.value = s.brake; this.uPump.value = clamp(s.pump, 0, 1.5);
    this.chassis.rotation.set(s.pitch, 0, s.roll);
    this.chassis.position.y = s.heave;
  }
}
