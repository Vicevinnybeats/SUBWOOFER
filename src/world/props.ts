import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three/webgpu';
import { clamp } from '../core/math';
import type { Destruction } from '../destruction/destruction';
import type { Physics } from '../physics';
import { T } from '../render/tsl';
import { sunRim } from './materials';
import type { FacadeTextures } from './facadeTextures';
import type { Layout, PropKind, PropSpec } from './layout';
import { createPropMaterial } from './materials';
import { PROP_DEFS, faceGeometry, propGeometry, signAtlas, type PropDef } from './propModels';

type State = 'idle' | 'queued' | 'moving' | 'done';
interface Prop {
  s: PropSpec; d: PropDef; slot: number; state: State;
  x: number; y: number; z: number; q: THREE.Quaternion; base: THREE.Quaternion;
  vx: number; vy: number; vz: number; w: THREE.Vector3;
  dx: number; dz: number; angle: number; rate: number;
  delay: number; t: number; sink: number; force: number;
  collider: RAPIER.Collider | null; group: Prop[]; hitTruck: boolean; hitB: number; lean: boolean;
}
export interface PropEvents {
  broken(kind: PropKind, worth: number, x: number, z: number): void;
  hitBuilding(id: number, energy: number, dx: number, dz: number): void;
  hitTruck(damage: number): void;
}

const CELL = 16, UP = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), A = new THREE.Vector3();
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Everything breakable that is not a building. Idle props cost one instance each; broken ones are animated by hand, without physics bodies. */
export class Props {
  readonly group = new THREE.Group();
  private readonly all: Prop[] = [];
  private readonly grid = new Map<number, Prop[]>();
  private readonly meshes = new Map<PropKind, THREE.InstancedMesh[]>();
  private readonly active: Prop[] = [];
  private readonly shaken = new Set<Prop>();

  constructor(layout: Layout, tex: FacadeTextures, env: THREE.Texture | null, private readonly physics: Physics, private readonly dst: Destruction, private readonly ev: PropEvents) {
    const by = new Map<PropKind, Prop[]>(), stacks = new Map<string, Prop[]>();
    for (const s of layout.props) {
      const d = PROP_DEFS[s.kind], list = by.get(s.kind) ?? [];
      by.set(s.kind, list);
      const base = new THREE.Quaternion().setFromAxisAngle(UP, s.rotY);
      const p: Prop = { s, d, slot: list.length, state: 'idle', x: s.x, y: this.floor(s.x, s.z, layout) + (s.y ?? 0), z: s.z, q: base.clone(), base, vx: 0, vy: 0, vz: 0, w: new THREE.Vector3(), dx: 1, dz: 0, angle: 0, rate: 0, delay: 0, t: 0, sink: 0, force: 1, collider: null, group: [], hitTruck: false, hitB: 0, lean: false };
      list.push(p); this.all.push(p);
      const k = this.key(s.x, s.z), cell = this.grid.get(k); if (cell) cell.push(p); else this.grid.set(k, [p]);
      if (s.kind === 'frame') { const id = `${s.x.toFixed(1)},${s.z.toFixed(1)}`, st = stacks.get(id) ?? []; st.push(p); stacks.set(id, st); p.group = st; }
      if (d.solid && !(s.kind === 'frame' && (s.y ?? 0) > 0.1)) p.collider = physics.addProp(s.x, d.solid[1], s.z, d.solid, s.rotY);
      if (s.kind === 'bridge') p.collider = physics.addProp(s.x - s.size / 2, 3.5, s.z, [0.8, 3.5, 1], 0);
    }
    const matte = createPropMaterial(tex, false, env), gloss = createPropMaterial(tex, true, env);
    const face = new THREE.MeshLambertNodeMaterial(), atlas = T.texture(signAtlas());
    face.colorNode = atlas.mul(0.92); face.emissiveNode = atlas.rgb.mul(0.05).add(sunRim(0.25));
    for (const [kind, list] of by) {
      const col = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4), c = new THREE.Color();
      list.forEach((p, i) => { c.setHex(p.s.color); col.setXYZW(i, c.r, c.g, c.b, kind === 'light' ? 1.6 : kind === 'signal' || kind === 'barrier' ? 2.6 : 1.4); });
      const geo = propGeometry(kind); geo.setAttribute('aCol', col);
      const parts = [new THREE.InstancedMesh(geo, PROP_DEFS[kind].gloss ? gloss : matte, list.length)];
      const print = kind === 'sign' ? faceGeometry(1.84, 1.24, 0, 2.3, 0.03, 0) : kind === 'barrier' ? faceGeometry(2.6, 0.34, 0, 0.84, 0.03, 1, true) : kind === 'bridge' ? faceGeometry(8 / 1.53, 3, 0, 8.4, 4.62, 4) : null;
      if (print) parts.push(new THREE.InstancedMesh(print, face, list.length));
      if (kind === 'billboard') list.forEach((_, i) => parts.push(new THREE.InstancedMesh(faceGeometry(11.8, 4.95, 0, 10.6, 0.0, [2, 3, 6, 7][i % 4]!), face, list.length)));
      for (const m of parts) { m.frustumCulled = false; m.receiveShadow = true; m.castShadow = m === parts[0]; m.name = `prop:${kind}`; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); }
      this.meshes.set(kind, parts);
      for (const p of list) this.write(p);
    }
  }

  private floor(x: number, z: number, l: Layout): number { return l.slabs.some((s) => Math.abs(x - s.x) < s.hx && Math.abs(z - s.z) < s.hz) ? 0.18 : 0; }
  private key(x: number, z: number): number { return (Math.floor(x / CELL) + 500) * 1000 + Math.floor(z / CELL) + 500; }
  private near(x: number, z: number, r: number, f: (p: Prop) => void): void {
    const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL), z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) for (const p of this.grid.get((i + 500) * 1000 + j + 500) ?? []) f(p);
  }

  private write(p: Prop, jitter = 0): void {
    const sx = p.s.kind === 'bridge' ? p.s.size / 17 : p.s.kind === 'tree' || p.s.kind === 'crane' ? p.s.size : 1, sy = p.s.kind === 'bridge' ? 1 : sx;
    M.compose(P.set(p.x, p.y - p.sink + jitter, p.z), p.q, S.set(sx, sy, sy));
    const parts = this.meshes.get(p.s.kind)!;
    parts.forEach((m, i) => {
      // Overhead gantry only where the bridge crosses the avenue; each billboard has its own print.
      const skip = i > 0 && ((p.s.kind === 'bridge' && Math.abs(p.s.x) > 1) || (p.s.kind === 'billboard' && i - 1 !== p.slot));
      m.setMatrixAt(p.slot, skip ? ZERO : M); m.instanceMatrix.needsUpdate = true;
    });
  }
  private hide(p: Prop): void { for (const m of this.meshes.get(p.s.kind)!) { m.setMatrixAt(p.slot, ZERO); m.instanceMatrix.needsUpdate = true; } }

  // ---- triggers ----
  /** strength 0..1; (dx, dz) is where the push comes from the opposite of. */
  private hit(p: Prop, strength: number, dx: number, dz: number, delay = 0): void {
    if (p.state !== 'idle' || strength < p.d.tough) return;
    const l = Math.hypot(dx, dz) || 1;
    p.state = 'queued'; p.delay = delay; p.force = clamp(strength, 0.3, 2); p.dx = dx / l; p.dz = dz / l;
    this.active.push(p);
    for (const o of p.group) if (o !== p) this.hit(o, 1, dx, dz, delay + Math.abs((o.s.y ?? 0) - (p.s.y ?? 0)) * 0.012);
  }
  shockwave(x: number, z: number, radius: number, power: number): void {
    this.near(x, z, radius, (p) => { const d = Math.hypot(p.s.x - x, p.s.z - z); if (d < radius) this.hit(p, (1 - d / radius) * power, p.s.x - x, p.s.z - z, d * 0.011); });
  }
  sweep(x: number, z: number, r: number, speed: number, dx: number, dz: number): void {
    this.near(x, z, r + 9, (p) => { const reach = p.s.kind === 'bridge' ? 7 : p.d.r; if (Math.abs(p.s.x - x) < r + reach && Math.abs(p.s.z - z) < r + (p.s.kind === 'bridge' ? 4.5 : p.d.r)) this.hit(p, speed * 0.07, dx + (p.s.x - x) * 0.05, dz + (p.s.z - z) * 0.05); });
  }
  /** Truck contact. Returns the share of speed that is left. */
  ram(x: number, z: number, fx: number, fz: number, speed: number, vx: number, vz: number): number {
    let keep = 1;
    if (Math.abs(speed) < 1) return 1;
    this.near(x, z, 7, (p) => {
      if (p.state !== 'idle' || p.d.keep === 0) return;
      const ox = p.s.x - x, oz = p.s.z - z, a = ox * fx + oz * fz, b = ox * -fz + oz * fx;
      if (Math.abs(a) > 3.9 + p.d.r || Math.abs(b) > 1.25 + p.d.r * 0.8) return;
      this.hit(p, 1, vx + ox * 0.6, vz + oz * 0.6); p.force = clamp(Math.abs(speed) / 16, 0.25, 1.5);
      keep *= p.d.keep;
      if (p.d.damage && Math.abs(speed) > 9) this.ev.hitTruck(p.d.damage);
    });
    return keep;
  }
  /** Loose objects hop with the bass. */
  shake(x: number, z: number, level: number): void {
    if (level < 0.02) { if (this.shaken.size) { for (const p of this.shaken) if (p.state === 'idle') this.write(p); this.shaken.clear(); } return; }
    this.near(x, z, 17, (p) => {
      if (p.state !== 'idle' || p.d.motion === 'deck' || p.d.energy) return;
      const d = Math.hypot(p.s.x - x, p.s.z - z), k = clamp(1 - d / 17) * level;
      if (k <= 0) return;
      this.shaken.add(p); this.write(p, Math.abs(Math.sin(this.dst.now * 47 + p.slot * 2.1)) * k * (p.d.motion === 'fly' ? 0.13 : 0.03));
    });
  }

  // ---- motion ----
  private launch(p: Prop): void {
    p.state = 'moving'; p.t = 0;
    if (p.collider) { this.physics.world.removeCollider(p.collider, false); p.collider = null; }
    const { d } = p, f = p.force, D = this.dst, y = Math.min(d.h * 0.5, 4);
    this.ev.broken(p.s.kind, d.worth, p.x, p.z);
    D.debris.burst(D.now, p.x, y, p.z, Math.ceil((d.energy ? 16 : 5) * D.debrisK), d.r, 5, 0.4, d.debris, p.dx * 3, 1, p.dz * 3);
    if (d.motion === 'fly') {
      const v = 5 + 11 * f; p.vx = p.dx * v + rand(-1.5, 1.5); p.vz = p.dz * v + rand(-1.5, 1.5); p.vy = 3 + 5 * f * Math.random() + (p.s.kind === 'bin' || p.s.kind === 'barrier' ? 3 : 0);
      p.w.set(rand(-1, 1) + p.dz * 1.4, rand(-1.5, 1.5), rand(-1, 1) - p.dx * 1.4).multiplyScalar(1.6 + f * 2.2);
    } else if (d.motion === 'fall') {
      p.rate = d.energy ? 0.12 + 0.25 * f : 0.9 + f * 1.6;
      if (d.h > 12) D.fx.warn(D.now, p.x + p.dx * d.h * 0.5, p.z + p.dz * d.h * 0.5, d.h > 30 ? 5 : 8, d.h, d.h > 30 ? 3 : 1.9, Math.atan2(-p.dx, -p.dz), true);
    } else {
      p.w.set(rand(-0.12, 0.12), 0, rand(-0.16, 0.16));
      D.fx.warn(D.now, p.x, p.z, p.s.size, 9, 1.2, 0, true);
      // A broken span takes its neighbours along.
      for (const o of this.all) if (o.s.kind === 'bridge' && o !== p && Math.abs(o.s.x - p.s.x) < 23) this.hit(o, clamp(0.95 - Math.abs(o.s.x) * 0.0006, 0, 1) * p.force, rand(-1, 1), 0, 0.32);
      p.force *= 0.8;
      for (let i = 0; i < 3 + 4 * D.dustK; i++) D.dust.emit(D.now, p.x + rand(-8, 8), rand(4, 8), p.z + rand(-4, 4), rand(-3, 3), -2, rand(-3, 3), 3, 11, rand(2, 4), 0.6);
    }
  }

  step(h: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i]!;
      if (p.state === 'queued') { p.delay -= h; if (p.delay <= 0) this.launch(p); continue; }
      // A crane that hit a building leans on it until that goes too.
      if (p.lean) { if (this.dst.standing.has(p.hitB)) continue; p.lean = false; p.rate = 0.3; }
      p.t += h;
      if (p.d.motion === 'fly') this.fly(p, h); else if (p.d.motion === 'fall') this.fall(p, h); else this.deck(p, h);
      if (p.state === 'moving') this.write(p);
      if (p.state === 'done') this.active.splice(i, 1);
    }
  }

  private fly(p: Prop, h: number): void {
    const [hx, hy, hz] = p.d.half;
    // Centre of the box, from the origin at its base.
    const c = P.set(0, hy, 0).applyQuaternion(p.q); let cx = p.x + c.x, cy = p.y + c.y, cz = p.z + c.z;
    p.vy -= 16 * h; cx += p.vx * h; cy += p.vy * h; cz += p.vz * h;
    const w = p.w.length();
    if (w > 0.01) p.q.premultiply(Q.setFromAxisAngle(A.copy(p.w).divideScalar(w), w * h)).normalize();
    for (const b of this.dst.standing.values()) if (Math.abs(cx - b.x) < b.fx + 0.6 && Math.abs(cz - b.z) < b.fz + 0.6 && cy < b.height) {
      const px = b.fx + 0.6 - Math.abs(cx - b.x), pz = b.fz + 0.6 - Math.abs(cz - b.z);
      if (px < pz) { cx += Math.sign(cx - b.x) * px; p.vx *= -0.35; } else { cz += Math.sign(cz - b.z) * pz; p.vz *= -0.35; }
    }
    // Which side is closest to down, and how high does the centre sit on it?
    let best = 1, bd = -1, sign = 1;
    for (let k = 0; k < 3; k++) { const d = A.copy(AXES[k]!).applyQuaternion(p.q).y; if (Math.abs(d) > bd) { bd = Math.abs(d); best = k; sign = Math.sign(d) || 1; } }
    const rest = [hx, hy, hz][best]!, lean = Math.abs(A.set(hx, 0, 0).applyQuaternion(p.q).y) + Math.abs(A.set(0, hy, 0).applyQuaternion(p.q).y) + Math.abs(A.set(0, 0, hz).applyQuaternion(p.q).y);
    if (cy < lean) {
      cy = lean;
      if (p.vy < -5) { this.dst.debris.burst(this.dst.now, cx, 0.4, cz, Math.ceil(4 * this.dst.debrisK), 1, 4, 0.28, p.d.debris); this.dst.dust.emit(this.dst.now, cx, 0.6, cz, 0, 1, 0, 1.5, 5, 1.6, 0.45); }
      p.vy = Math.abs(p.vy) * 0.24; p.vx *= 1 - 3.2 * h; p.vz *= 1 - 3.2 * h; p.w.multiplyScalar(1 - 4 * h);
      // Roll onto a face instead of balancing on an edge.
      A.copy(AXES[best]!).applyQuaternion(p.q).multiplyScalar(sign);
      p.q.premultiply(Q.setFromUnitVectors(A, UP).slerp(ID, 1 - Math.min(1, 7 * h))).normalize();
    }
    if (p.t > 0.8 && Math.hypot(p.vx, p.vz) < 0.7 && cy < rest + 0.25 || p.t > 6) p.state = 'done';
    const c2 = P.set(0, hy, 0).applyQuaternion(p.q); p.x = cx - c2.x; p.y = cy - c2.y; p.z = cz - c2.z;
    if (p.state === 'done') this.write(p);
  }

  private fall(p: Prop, h: number): void {
    const d = p.d, D = this.dst, H = d.h * (p.s.kind === 'crane' ? p.s.size : 1);
    if (p.sink > 0 || p.angle >= 1.5) {
      // On the ground: heavy steel buckles until a truck can roll over it.
      const want = p.s.kind === 'crane' ? 1.0 : 0.05;
      p.sink = Math.min(want, p.sink + h * 0.8 + 0.001);
      if (p.sink >= want) { p.state = 'done'; this.write(p); }
      return;
    }
    const hh = p.s.kind === 'frame' ? 12 : H;
    p.rate += Math.sin(Math.max(0.12, p.angle)) * (1.5 * 13.5 / hh) * h; p.angle += p.rate * h;
    A.set(p.dz, 0, -p.dx); Q.setFromAxisAngle(A, p.angle); p.q.copy(Q).multiply(p.base);
    if (p.s.kind === 'frame') { const y = p.s.y ?? 0; P.set(0, y, 0).applyQuaternion(Q); p.x = p.s.x + P.x; p.y = P.y * (1 - Math.min(0.75, p.angle * 0.4)) + 0.1; p.z = p.s.z + P.z; }
    const s = Math.sin(p.angle), c = Math.cos(p.angle);
    // Sample along the body for things it hits.
    if (d.energy) for (const k of [0.45, 0.7, 1]) {
      const x = p.s.x + p.dx * s * H * k, z = p.s.z + p.dz * s * H * k, y = c * H * k;
      for (const b of D.standing.values()) if (b.id !== p.hitB && y < b.height && Math.abs(x - b.x) < b.fx + 0.5 && Math.abs(z - b.z) < b.fz + 0.5) {
        p.hitB = b.id; this.ev.hitBuilding(b.id, d.energy, p.dx, p.dz);
        D.debris.burst(D.now, x, y, z, Math.ceil(18 * D.debrisK), 3, 7, 0.55, 'metal'); D.dust.emit(D.now, x, y, z, 0, 0, 0, 4, 13, 3, 0.7);
        this.land(p, H); return;
      }
      const tx = x - D.truckPosition.x, tz = z - D.truckPosition.z;
      if (!p.hitTruck && y < 4 && tx * tx + tz * tz < 14) { p.hitTruck = true; this.ev.hitTruck(d.h > 12 ? 34 : 18); }
    }
    if (p.angle >= 1.5) { p.angle = 1.5; if (d.h > 5) this.sweepLine(p, H); this.land(p, H); }
  }
  private sweepLine(p: Prop, H: number): void { for (let k = 0.3; k <= 1; k += 0.18) this.sweep(p.s.x + p.dx * H * k, p.s.z + p.dz * H * k, 1.8, p.d.energy ? 14 : 7, p.dx, p.dz); }
  private land(p: Prop, H: number): void {
    const D = this.dst, big = !!p.d.energy;
    const n = Math.ceil((big ? 3 + H * 0.16 : 1) * (0.4 + D.dustK));
    for (let i = 0; i < n; i++) { const k = rand(0.1, 1) * H * Math.sin(p.angle); D.dust.emit(D.now, p.x + p.dx * k + rand(-2, 2), 1 + Math.cos(p.angle) * k, p.z + p.dz * k + rand(-2, 2), rand(-4, 4), rand(0.5, 2), rand(-4, 4), big ? 3 : 1, big ? 12 : 4, rand(1.6, 4), 0.65); }
    if (big) { D.impact(p.x + p.dx * H * 0.6, 1, p.z + p.dz * H * 0.6, clamp(H / 40, 0.25, 0.9)); for (let i = 0; i < 4; i++) { const k = rand(0.2, 1) * H; D.debris.burst(D.now, p.x + p.dx * k * Math.sin(p.angle), 1.2 + k * Math.cos(p.angle), p.z + p.dz * k * Math.sin(p.angle), Math.ceil(16 * D.debrisK), 3.4, 7, 0.95, p.d.debris); } }
    if (p.d.crumbles) { p.state = 'done'; this.hide(p); } else if (p.angle < 1.5) p.lean = true;
  }

  private deck(p: Prop, h: number): void {
    if (p.sink > 0) { p.sink = Math.min(0.35, p.sink + h * 0.5); if (p.sink >= 0.35) { p.state = 'done'; this.hide(p); } return; }
    p.vy -= 13.5 * h * (p.t < 0.3 ? 0.4 : 1); p.y += p.vy * h;
    p.q.multiply(Q.setFromAxisAngle(A.set(p.w.x, 0, p.w.z).normalize(), Math.hypot(p.w.x, p.w.z) * h * 2)).normalize();
    const D = this.dst, t = D.truckPosition, top = p.y + 8;
    if (!p.hitTruck && top < 4.4 && top > 1 && Math.abs(t.x - p.x) < p.s.size / 2 + 1 && Math.abs(t.z - p.z) < 6) { p.hitTruck = true; this.ev.hitTruck(55); }
    if (top > 0.7) return;
    // The slab shatters into pieces small enough to drive over.
    D.impact(p.x, 1, p.z, 0.8); this.sweep(p.x, p.z, 7, 14, rand(-1, 1), rand(-1, 1));
    for (let i = 0; i < 6 + 7 * D.dustK; i++) D.dust.emit(D.now, p.x + rand(-8, 8), rand(0.5, 3), p.z + rand(-4, 4), rand(-7, 7), rand(0.5, 3), rand(-11, 11), 4, 17, rand(3, 6), 0.85);
    for (let i = 0; i < 6; i++) D.debris.burst(D.now, p.x + rand(-7, 7), 1.4, p.z + rand(-3, 3), Math.ceil(16 * D.debrisK), 3, 6, 1.5, 'concrete');
    p.state = 'done'; this.hide(p);
  }
}
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), ID = new THREE.Quaternion();
