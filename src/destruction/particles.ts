import * as THREE from 'three/webgpu';
import { T, type N } from '../render/tsl';
import { SUN_DIR, uTime } from '../render/atmosphere';
import { tileNoise } from '../world/facadeTextures';
import { sunRim } from '../world/materials';

const { attribute, vec2, vec3, vec4, float, mix, smoothstep, step, sin, cos, texture, uv, positionLocal, normalLocal, cameraWorldMatrix, cameraPosition, varying, positionWorld, Fn, max, min, fract, uniform, transformNormalToView } = T;

const GRAVITY = 13.5;

/** Ring buffer of instance attributes. Only freshly written ranges travel to the GPU. */
class Ring {
  readonly attrs: THREE.InstancedBufferAttribute[] = [];
  private head = 0;
  private from = 0;
  private dirty = 0;
  constructor(geo: THREE.BufferGeometry, readonly capacity: number, names: string[]) {
    for (const n of names) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(n, a);
      this.attrs.push(a);
    }
    this.attrs[0]!.array.fill(-1000);
  }
  next(): number {
    const i = this.head;
    if (this.dirty === 0) this.from = i;
    this.dirty = Math.min(this.capacity, this.dirty + 1);
    this.head = (i + 1) % this.capacity;
    return i;
  }
  flush(): void {
    if (this.dirty === 0) return;
    for (const a of this.attrs) {
      a.clearUpdateRanges();
      const end = this.from + this.dirty;
      if (end <= this.capacity) a.addUpdateRange(this.from * 4, this.dirty * 4);
      else { a.addUpdateRange(this.from * 4, (this.capacity - this.from) * 4); a.addUpdateRange(0, (end - this.capacity) * 4); }
      a.needsUpdate = true;
    }
    this.dirty = 0;
  }
}

export type DebrisKind = 'concrete' | 'glass' | 'metal' | 'spark';
const DEBRIS_COLOR: Record<DebrisKind, [number, number, number]> = { concrete: [0.42, 0.37, 0.32], glass: [0.5, 0.62, 0.7], metal: [0.2, 0.2, 0.21], spark: [6, 3, 0.9] };

/** Small rubble: thrown ballistically, entirely on the GPU, rests where it lands. */
export class Debris {
  readonly mesh: THREE.Mesh;
  private readonly ring: Ring;
  constructor(capacity: number) {
    const lump = new THREE.DodecahedronGeometry(0.5, 0).scale(1, 0.62, 0.8);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', lump.attributes.position!); geo.setAttribute('normal', lump.attributes.normal!);
    geo.instanceCount = capacity;
    this.ring = new Ring(geo, capacity, ['aP', 'aV', 'aC']);
    const m = new THREE.MeshLambertNodeMaterial();
    const p0 = attribute('aP', 'vec4'), v0 = attribute('aV', 'vec4'), c0: N = varying(attribute('aC', 'vec4'), 'vDeb');
    const age = uTime.sub(p0.w);
    const land = v0.y.add(v0.y.mul(v0.y).add(p0.y.max(0).mul(2 * GRAVITY)).sqrt()).div(GRAVITY);
    const t = min(age, land).max(0);
    const life = attribute('aC', 'vec4').w;
    const alive = step(age, life).mul(step(0, age));
    const spin = t.mul(v0.w.mul(37).fract().mul(9).add(4)).add(v0.w.mul(51));
    const s = v0.w.mul(alive).mul(smoothstep(life, life.sub(1.5), age));
    const c = cos(spin), k = sin(spin), l = positionLocal;
    const a1 = vec3(l.x.mul(c).sub(l.y.mul(k)), l.x.mul(k).add(l.y.mul(c)), l.z);
    const a2 = vec3(a1.x, a1.y.mul(c).sub(a1.z.mul(k)), a1.y.mul(k).add(a1.z.mul(c)));
    // Glass flakes are thin.
    const flat = mix(float(1), float(0.12), step(0.55, attribute('aC', 'vec4').z));
    m.positionNode = p0.xyz.add(vec3(v0.x.mul(t), v0.y.mul(t).sub(t.mul(t).mul(GRAVITY / 2)), v0.z.mul(t))).add(a2.mul(vec3(1, flat, 1)).mul(s)).max(vec3(-1e4, 0.03, -1e4));
    const n = normalLocal;
    const n1 = vec3(n.x.mul(c).sub(n.y.mul(k)), n.x.mul(k).add(n.y.mul(c)), n.z);
    m.normalNode = transformNormalToView(varying(vec3(n1.x, n1.y.mul(c).sub(n1.z.mul(k)), n1.y.mul(k).add(n1.z.mul(c))), 'vDebN'));
    const glassy = step(0.55, c0.z), hot = step(2, c0.x);
    m.colorNode = c0.rgb.min(1);
    const glint = sin(uTime.mul(23).add(positionWorld.x.mul(3)).add(positionWorld.y.mul(2.3))).max(0).pow(10);
    m.emissiveNode = vec3(1, 0.66, 0.32).mul(glint.mul(glassy).mul(3.2)).add(c0.rgb.mul(hot)).add(sunRim(0.35));
    this.mesh = new THREE.Mesh(geo, m);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.mesh.name = 'debris';
  }
  emit(now: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, kind: DebrisKind, life = 9): void {
    const i = this.ring.next(), [p, v, c] = this.ring.attrs, col = DEBRIS_COLOR[kind], j = 0.8 + Math.random() * 0.4;
    p!.setXYZW(i, x, Math.max(0.05, y), z, now); v!.setXYZW(i, vx, vy, vz, kind === 'glass' ? size * 0.6 : size); c!.setXYZW(i, col[0] * j, col[1] * j, col[2] * (kind === 'glass' ? 1 : j), life);
  }
  burst(now: number, x: number, y: number, z: number, count: number, spread: number, speed: number, size: number, kind: DebrisKind, dx = 0, dy = 0, dz = 0): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random();
      this.emit(now, x + (Math.random() - 0.5) * spread, y + (Math.random() - 0.5) * spread, z + (Math.random() - 0.5) * spread,
        dx + Math.cos(a) * speed * e, dy + Math.random() * speed * 0.8, dz + Math.sin(a) * speed * e, size * (0.35 + Math.random() * Math.random() * 1.3), kind, kind === 'spark' ? 0.9 : 7 + Math.random() * 6);
    }
  }
  flush(): void { this.ring.flush(); }
}

let shared: THREE.DataTexture | null = null;
function smokeTexture(size: number): THREE.DataTexture {
  return (shared ??= paintSmoke(size));
}
function paintSmoke(size: number): THREE.DataTexture {
  const n = tileNoise(size, 4, 5, 77), d = new Uint8Array(size * size * 4);
  const dens = (x: number, y: number): number => {
    const u = (x / size) * 2 - 1, v = (y / size) * 2 - 1, r = Math.hypot(u, v);
    const k = n[((y + size) % size) * size + ((x + size) % size)]!;
    return Math.max(0, Math.min(1, (1 - r * 1.04) * 1.9)) * Math.max(0, Math.min(1, (k - 0.26 - r * 0.18) * 2.6));
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, a = dens(x, y);
    d[i] = 127 + Math.max(-127, Math.min(127, (dens(x - 2, y) - dens(x + 2, y)) * 420));
    d[i + 1] = 127 + Math.max(-127, Math.min(127, (dens(x, y - 2) - dens(x, y + 2)) * 420));
    d[i + 2] = n[y * size + x]! * 255;
    d[i + 3] = a * 255;
  }
  const t = new THREE.DataTexture(d, size, size);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/** Collapse dust: billboards that expand, drag and rise on the GPU, gold when backlit. */
export class Dust {
  readonly mesh: THREE.Mesh;
  private readonly ring: Ring;
  constructor(capacity: number) {
    const plane = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = plane.index; geo.setAttribute('position', plane.attributes.position!); geo.setAttribute('uv', plane.attributes.uv!); geo.setAttribute('normal', plane.attributes.normal!);
    geo.instanceCount = capacity;
    this.ring = new Ring(geo, capacity, ['aP', 'aV', 'aS']);
    const tex = smokeTexture(128);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const p0 = attribute('aP', 'vec4'), v0 = attribute('aV', 'vec4'), s0 = attribute('aS', 'vec4'); // s0: size0, size1, life, opacity
    const age = uTime.sub(p0.w).max(0), k = age.div(s0.z).min(1);
    const drag = age.mul(-1.15).exp().oneMinus().div(1.15);
    const center = p0.xyz.add(vec3(v0.x, v0.y, v0.z).mul(drag)).add(vec3(0.25, 0.35, 0.5).mul(age));
    const size = mix(s0.x, s0.y, k.oneMinus().pow(2.4).oneMinus()).mul(step(uTime.sub(p0.w), s0.z)).mul(step(-0.001, uTime.sub(p0.w)));
    const rot = v0.w.add(age.mul(v0.w.sub(3.1).mul(0.045)));
    const c = cos(rot), s = sin(rot), l = positionLocal.xy;
    const q = vec2(l.x.mul(c).sub(l.y.mul(s)), l.x.mul(s).add(l.y.mul(c)));
    const right = cameraWorldMatrix.element(0).xyz, up = cameraWorldMatrix.element(1).xyz;
    m.positionNode = center.add(right.mul(q.x.mul(size))).add(up.mul(q.y.mul(size)));
    const vK: N = varying(k, 'vK'), vO: N = varying(s0.w, 'vO'), vRot: N = varying(vec2(c, s), 'vRot');
    const tx = texture(tex, uv());
    const nrm = Fn(() => { const n = tx.xy.sub(0.5).mul(2); return vec2(n.x.mul(vRot.x).sub(n.y.mul(vRot.y)), n.x.mul(vRot.y).add(n.y.mul(vRot.x))); })();
    const V = positionWorld.sub(cameraPosition), dist = V.length(), dir = V.div(dist);
    const sun = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);
    const back = dir.dot(sun).max(0);
    const sunR = sun.dot(cameraWorldMatrix.element(0).xyz), sunU = sun.dot(cameraWorldMatrix.element(1).xyz);
    const lit = nrm.x.mul(sunR).add(nrm.y.mul(sunU.add(0.35))).mul(0.5).add(0.5).clamp(0, 1);
    const high = smoothstep(0, 16, positionWorld.y).mul(0.65).add(0.35);
    const thin = tx.w.oneMinus();
    const shade = mix(vec3(0.115, 0.105, 0.115), vec3(0.3, 0.215, 0.15), back.mul(0.75).add(0.1));
    const gold = vec3(1.25, 0.66, 0.27).mul(lit.mul(0.5).add(thin.mul(0.55)).mul(back.pow(3).mul(1.05).add(0.14)).mul(high));
    m.colorNode = shade.mul(lit.mul(0.6).add(0.62)).add(gold);
    m.opacityNode = tx.w.mul(vO).mul(smoothstep(0, 0.06, vK)).mul(vK.oneMinus().pow(1.25)).mul(smoothstep(1.5, 9, dist)).mul(smoothstep(-0.1, 1.6, positionWorld.y)).clamp(0, 0.93);
    this.mesh = new THREE.Mesh(geo, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.name = 'dust';
  }
  emit(now: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size0: number, size1: number, life: number, opacity: number): void {
    const i = this.ring.next(), [p, v, s] = this.ring.attrs;
    p!.setXYZW(i, x, y, z, now); v!.setXYZW(i, vx, vy, vz, Math.random() * 6.28); s!.setXYZW(i, size0, size1, life, opacity);
  }
  flush(): void { this.ring.flush(); }
}

/** Flat ground effects: bass rings, drop shockwaves and warning shadows. */
export class GroundFx {
  readonly group = new THREE.Group();
  private readonly rings: Ring;
  private readonly warnMesh: THREE.InstancedMesh;
  private readonly warnTime: THREE.InstancedBufferAttribute;
  private warnHead = 0;
  readonly uFall: N = uniform(new THREE.Vector4(0, 0, 0, 0));
  private readonly preview: THREE.Mesh;

  constructor() {
    // Rings.
    const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = plane.index; geo.setAttribute('position', plane.attributes.position!); geo.setAttribute('uv', plane.attributes.uv!); geo.setAttribute('normal', plane.attributes.normal!);
    geo.instanceCount = 24;
    this.rings = new Ring(geo, 24, ['aP', 'aR']);
    const p0 = attribute('aP', 'vec4'), r0 = attribute('aR', 'vec4'); // r0: maxRadius, life, brightness, width
    const age = uTime.sub(p0.w), k = age.div(r0.y).clamp(0, 1);
    const radius = r0.x.mul(k.oneMinus().pow(2.2).oneMinus());
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    m.fog = false;
    m.positionNode = p0.xyz.add(positionLocal.mul(vec3(radius, 1, radius)).mul(step(age, r0.y)));
    const vR: N = varying(vec4(k, r0.z, r0.w.div(max(radius, 0.01)), 0), 'vRing');
    const d = uv().sub(0.5).length().mul(2);
    const band = smoothstep(vR.z.oneMinus(), 1, d).mul(smoothstep(1, 0.985, d));
    m.colorNode = vec3(1, 0.56, 0.2).mul(band.pow(1.6)).mul(vR.x.oneMinus().pow(1.5)).mul(vR.y);
    const ring = new THREE.Mesh(geo, m);
    ring.frustumCulled = false; ring.renderOrder = 3;

    // Impact warnings: a dark disc with a closing amber rim.
    const wg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.warnTime = new THREE.InstancedBufferAttribute(new Float32Array(32 * 4).fill(-100), 4); // start, end
    this.warnTime.setUsage(THREE.DynamicDrawUsage);
    wg.setAttribute('aW', this.warnTime);
    const wm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    wm.fog = false;
    const w: N = varying(attribute('aW', 'vec4'), 'vWarn');
    const q = uv().sub(0.5).abs().mul(2), box = max(q.x, q.y), circ = uv().sub(0.5).length().mul(2);
    const shape = mix(circ, box, w.z);
    const prog = uTime.sub(w.x).div(w.y.sub(w.x).max(0.01)).clamp(0, 1);
    const inside = smoothstep(1, 0.86, shape);
    const rim = smoothstep(0.84, 0.92, shape).mul(smoothstep(1, 0.95, shape));
    const close = smoothstep(0.06, 0.0, shape.sub(prog.oneMinus().mul(0.9)).abs()).mul(0.7);
    const flash = sin(uTime.mul(22)).mul(0.25).add(0.75);
    wm.colorNode = mix(vec3(0.01, 0.008, 0.012), vec3(1.6, 0.5, 0.12), rim.add(close).min(1).mul(flash));
    wm.opacityNode = inside.mul(0.5).add(rim.add(close).mul(0.8)).clamp(0, 0.85).mul(step(uTime, w.y)).mul(smoothstep(0, 0.12, prog));
    this.warnMesh = new THREE.InstancedMesh(wg, wm, 32);
    this.warnMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.warnMesh.frustumCulled = false; this.warnMesh.renderOrder = 2;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < 32; i++) this.warnMesh.setMatrixAt(i, zero);

    // Where a primed tower would fall: soft chevrons on the ground.
    const pm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    pm.fog = false;
    const u = uv(), chev = fract(u.y.mul(6).sub(u.x.sub(0.5).abs().mul(1.4)).sub(uTime.mul(1.25)));
    pm.colorNode = vec3(1, 0.45, 0.12).mul(smoothstep(0.55, 0.95, chev).mul(0.5).add(smoothstep(0.94, 1, u.x.sub(0.5).abs().mul(2)).mul(0.9))).mul(smoothstep(1, 0.6, u.y)).mul(this.uFall.x);
    const pg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
    this.preview = new THREE.Mesh(pg, pm);
    this.preview.visible = false; this.preview.renderOrder = 2;
    this.group.add(ring, this.warnMesh, this.preview);
  }
  ring(now: number, x: number, z: number, radius: number, life: number, bright: number, width: number): void {
    const i = this.rings.next();
    this.rings.attrs[0]!.setXYZW(i, x, 0.22, z, now); this.rings.attrs[1]!.setXYZW(i, radius, life, bright, width);
  }
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  warn(now: number, x: number, z: number, w: number, d: number, seconds: number, yaw = 0, box = false): void {
    const i = this.warnHead; this.warnHead = (i + 1) % 32;
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
    this.warnMesh.setMatrixAt(i, this.m.compose(new THREE.Vector3(x, 0.24, z), this.q, new THREE.Vector3(w, 1, d)));
    this.warnMesh.instanceMatrix.needsUpdate = true;
    this.warnTime.setXYZW(i, now, now + seconds, box ? 1 : 0, 0); this.warnTime.needsUpdate = true;
  }
  showFall(x: number, z: number, dx: number, dz: number, width: number, length: number, strength: number): void {
    this.preview.visible = strength > 0.01;
    this.preview.position.set(x, 0.23, z);
    this.preview.rotation.y = Math.atan2(-dx, -dz);
    this.preview.scale.set(width, 1, length);
    this.uFall.value.x = strength;
  }
  flush(): void { this.rings.flush(); }
}
