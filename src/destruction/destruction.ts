import * as THREE from 'three/webgpu';
import { CONFIG } from '../config';
import { clamp, lerp } from '../core/math';
import type { Quality } from '../logic/quality';
import type { Physics } from '../physics';
import RAPIER from '@dimforge/rapier3d-compat';
import type { City } from '../world/city';
import type { BuildingSpec, CollapseType } from '../world/layout';
import { FLOOR } from '../world/layout';
import { ChunkPool, type Chunk } from './chunks';
import { Debris, Dust, GroundFx } from './particles';
import { planChunks } from './plan';
import type { Truck } from '../truck/truck';
import { GROUPS } from '../physics';

export interface DestructionEvents {
  /** Falling mass from `from` struck an intact building. */
  hitBuilding(id: number, energy: number, chain: number, dirX: number, dirZ: number): void;
  hitTruck(damage: number, crushed: boolean): void;
  nearMiss(): void;
  /** strength 0..1+ */
  impact(x: number, y: number, z: number, strength: number): void;
  /** Heavy piece moving through a place where props stand. */
  sweep(x: number, z: number, radius: number, speed: number, dx: number, dz: number): void;
  layerBreak(x: number, y: number, z: number, first: boolean): void;
}

interface Collapse {
  b: BuildingSpec;
  type: CollapseType;
  chunks: Chunk[];
  layers: number;
  layerOf: Map<Chunk, number>;
  base: Map<Chunk, THREE.Vector3>;
  t: number;
  dir: THREE.Vector3;
  power: number;
  chain: number;
  angle: number; rate: number;
  drop: number; dropV: number;
  next: number; timer: number;
  neighbours: BuildingSpec[];
  done: boolean;
  group: number;
  beat: number;
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), W = new THREE.Vector3(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Turns intact buildings into falling chunks, dust and rubble, and reports what they hit. */
export class Destruction {
  readonly group = new THREE.Group();
  readonly chunks: ChunkPool;
  readonly debris: Debris;
  readonly dust: Dust;
  readonly fx = new GroundFx();
  private readonly active: Collapse[] = [];
  private readonly rubbleColliders: RAPIER.Collider[] = [];
  readonly standing = new Map<number, BuildingSpec>();
  private groupId = 0;
  private lastNear = -10;
  now = 0;

  constructor(private readonly physics: Physics, private readonly city: City, private readonly q: Quality, private readonly truck: Truck, private readonly ev: DestructionEvents) {
    this.chunks = new ChunkPool(physics.world, q.chunkSlots, q.bodies, city.tex, city.state);
    this.debris = new Debris(q.debris);
    this.dust = new Dust(q.dust);
    this.group.add(this.chunks.group, this.debris.mesh, this.dust.mesh, this.fx.group);
    for (const b of city.layout.buildings) this.standing.set(b.id, b);
  }

  get dustK(): number { return this.q.dust / 500; }
  get debrisK(): number { return this.q.debris / 2600; }

  get truckPosition(): THREE.Vector3 { return this.truck.position; }
  impact(x: number, y: number, z: number, s: number): void { this.ev.impact(x, y, z, s); }
  get collapsing(): number { return this.active.length; }
  /** Centre of the newest collapse, for the camera. */
  focus(): THREE.Vector3 | null {
    const c = this.active[this.active.length - 1];
    return c && c.t < 3.5 ? A.set(c.b.x, Math.max(6, (c.b.height - c.drop) * 0.45), c.b.z) : null;
  }

  collapse(b: BuildingSpec, type: CollapseType, dx: number, dz: number, power: number, chain: number, beat: number): void {
    if (!this.standing.delete(b.id)) return;
    this.city.hide(b.id);
    this.physics.removeBuilding(b.id);
    const dir = new THREE.Vector3(dx, 0, dz);
    if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
    // Rotation happens about a footprint edge, so snap the fall to the nearest axis with a small deviation.
    dir.normalize();
    const plan = planChunks(b, this.q.chunksPerBuilding);
    const layers = Math.max(...plan.map((p) => p.layer)) + 1;
    const c: Collapse = {
      b, type, chunks: [], layers, layerOf: new Map(), base: new Map(), t: 0, dir, power, chain, angle: 0, rate: type === 'topple' ? 0.16 * power : 0,
      drop: 0, dropV: 0, next: 0, timer: 0, done: false, group: ++this.groupId, beat,
      neighbours: [...this.standing.values()].filter((o) => Math.hypot(o.x - b.x, o.z - b.z) < b.height + 40),
    };
    for (const p of plan) {
      const k = this.chunks.add(b, p.block, p.ox, p.oy, p.oz, p.sx, p.sy, p.sz, c.group, chain);
      if (!k) continue;
      k.p.set(b.x + p.x, p.y, b.z + p.z); k.pp.copy(k.p);
      c.chunks.push(k); c.layerOf.set(k, p.layer); c.base.set(k, new THREE.Vector3(p.x, p.y, p.z));
    }
    this.active.push(c);
    if (type === 'topple') {
      const w = Math.abs(dir.x) * b.fz * 2 + Math.abs(dir.z) * b.fx * 2, reach = Math.abs(dir.x) * b.fx + Math.abs(dir.z) * b.fz;
      this.fx.warn(this.now, b.x + dir.x * (reach + b.height * 0.5), b.z + dir.z * (reach + b.height * 0.5), w, b.height, 2.6, Math.atan2(-dir.x, -dir.z), true);
    }
    this.initialBlast(b);
  }

  private initialBlast(b: BuildingSpec): void {
    const n = Math.ceil(26 * this.dustK);
    for (let i = 0; i < n; i++) {
      const [x, z, nx, nz] = this.edge(b);
      this.dust.emit(this.now, x, rand(0.5, 5), z, nx * rand(5, 15), rand(0.5, 4), nz * rand(5, 15), rand(4, 8), rand(15, 26), rand(3.5, 7), rand(0.65, 0.95));
    }
    // Cracks spit dust all the way up: hides the swap to chunks.
    for (let i = 0; i < Math.ceil(22 * this.dustK); i++) {
      const [x, z, nx, nz] = this.edge(b);
      this.dust.emit(this.now, x, rand(0.1, 0.95) * b.height, z, nx * rand(2, 7), rand(-2, 1), nz * rand(2, 7), rand(4, 7), rand(10, 17), rand(2, 4), rand(0.55, 0.9));
    }
    for (let i = 0; i < Math.ceil(130 * this.debrisK); i++) {
      const [x, z, nx, nz] = this.edge(b);
      this.debris.emit(this.now, x, rand(1, b.height), z, nx * rand(1, 8) + rand(-2, 2), rand(-1, 5), nz * rand(1, 8) + rand(-2, 2), rand(0.15, 0.7), Math.random() < 0.35 ? 'glass' : 'concrete');
    }
  }

  /** Random point on the footprint edge with its outward normal. */
  private edge(b: BuildingSpec): [number, number, number, number] {
    const s = Math.random() < 0.5 ? -1 : 1;
    return Math.random() < b.fx / (b.fx + b.fz) ? [b.x + rand(-b.fx, b.fx), b.z + s * b.fz, 0, s] : [b.x + s * b.fx, b.z + rand(-b.fz, b.fz), s, 0];
  }

  // ---- facade damage while a building still stands ----
  shatterGlass(b: BuildingSpec): void {
    for (let i = 0; i < Math.ceil(260 * this.debrisK); i++) {
      const [x, z, nx, nz] = this.edge(b);
      this.debris.emit(this.now, x + nx * 0.3, rand(4, b.height), z + nz * 0.3, nx * rand(1, 6) + rand(-1, 1), rand(-1, 2.5), nz * rand(1, 6) + rand(-1, 1), rand(0.12, 0.45), 'glass', 6);
    }
    this.fallingDust(b, 10, 0.4);
  }
  dropFixtures(b: BuildingSpec): void {
    for (const d of b.details) if (d.loose && Math.random() < 0.7) {
      const l = Math.hypot(d.x, d.z) || 1;
      this.debris.burst(this.now, b.x + d.x, d.y, b.z + d.z, Math.max(1, Math.round(3 * this.debrisK + 0.4)), 1, 2.5, Math.min(1.5, Math.cbrt(d.sx * d.sy * d.sz)) * 0.7, 'metal', (d.x / l) * 3, 0.5, (d.z / l) * 3);
    }
    this.fallingDust(b, 14, 0.5);
  }
  fallingDust(b: BuildingSpec, n: number, o: number): void {
    for (let i = 0; i < Math.ceil(n * this.dustK); i++) {
      const [x, z, nx, nz] = this.edge(b);
      this.dust.emit(this.now, x + nx, rand(0.2, 1) * b.height, z + nz, nx * 1.5, rand(-7, -3), nz * 1.5, rand(0.8, 2), rand(3, 6), rand(1.4, 2.6), o);
    }
  }

  /** Tears a few loose pieces off a building that keeps standing (the landmark between drops). */
  shed(b: BuildingSpec, count: number, dx: number, dz: number): void {
    const k = b.blocks[Math.min(1, b.blocks.length - 1)]!;
    for (let i = 0; i < count; i++) {
      const s = Math.random() < 0.5 ? -1 : 1, onX = Math.random() < 0.5, w = rand(3, 5), h = rand(3, 5), d = rand(1.4, 2.2);
      const ox = onX ? s * (k.hx - d / 2) : rand(-k.hx + w / 2, k.hx - w / 2), oz = onX ? rand(-k.hz + w / 2, k.hz - w / 2) : s * (k.hz - d / 2), oy = rand(-k.hy * 0.8, k.hy * 0.9);
      const c = this.chunks.add(b, k, ox, oy, oz, onX ? d : w, h, onX ? w : d, ++this.groupId, 1);
      if (!c) return;
      c.hits.add(b.id);
      c.p.set(b.x + k.cx + ox + (onX ? s * 1.6 : 0), k.cy + oy, b.z + k.cz + oz + (onX ? 0 : s * 1.6)); c.pp.copy(c.p);
      B.set((onX ? s * rand(4, 9) : rand(-2, 2)) + dx * 2, rand(0, 3), (onX ? rand(-2, 2) : s * rand(4, 9)) + dz * 2);
      W.set(rand(-2, 2), rand(-1, 1), rand(-2, 2));
      if (!this.chunks.release(c, B, W)) this.chunks.remove(c); else this.puff(c.p, 7);
    }
    this.shatterGlass(b); this.dropFixtures(b); this.fallingDust(b, 40, 0.75);
  }

  // ---- simulation ----
  step(h: number): void {
    for (const c of this.active) this.stepCollapse(c, h);
    for (let i = this.active.length - 1; i >= 0; i--) if (this.active[i]!.done) this.active.splice(i, 1);
  }

  private place(c: Collapse, k: Chunk): void {
    const base = c.base.get(k)!;
    k.pp.copy(k.p); k.pq.copy(k.q); k.dirty = true;
    if (c.type === 'topple') {
      const edge = Math.abs(c.dir.x) * c.b.fx + Math.abs(c.dir.z) * c.b.fz;
      W.crossVectors(Y, c.dir).normalize();
      Q.setFromAxisAngle(W, c.angle);
      A.copy(base).addScaledVector(c.dir, -edge * 0.8).applyQuaternion(Q).addScaledVector(c.dir, edge * 0.8);
      k.p.set(c.b.x + A.x, A.y - c.drop, c.b.z + A.z);
      k.q.copy(Q);
    } else {
      k.p.set(c.b.x + base.x, base.y - c.drop, c.b.z + base.z);
      // The mass twists slightly as it goes, never a clean elevator ride.
      const tw = Math.min(0.06, c.drop * 0.0018) * (c.b.id % 2 ? 1 : -1);
      Q.setFromAxisAngle(W.set(c.dir.z, 0, -c.dir.x).normalize(), tw);
      k.p.sub(A.set(c.b.x, 0, c.b.z)).applyQuaternion(Q).add(A); k.q.copy(Q);
    }
    k.v.subVectors(k.p, k.pp).multiplyScalar(1 / CONFIG.physics.step);
  }

  private free(c: Collapse, k: Chunk, kick: number, up: number): void {
    const i = c.chunks.indexOf(k);
    if (i >= 0) c.chunks.splice(i, 1);
    A.set(k.p.x - c.b.x, 0, k.p.z - c.b.z);
    if (A.lengthSq() < 0.5) A.set(rand(-1, 1), 0, rand(-1, 1));
    A.normalize();
    B.copy(k.v).clampLength(0, 26).multiplyScalar(c.type === 'topple' ? 0.92 : 0.55).addScaledVector(A, kick * rand(0.5, 1.2) * c.power).addScaledVector(c.dir, kick * 0.35);
    B.y += up * rand(0.2, 1);
    W.set(rand(-1, 1), rand(-0.5, 0.5), rand(-1, 1)).multiplyScalar(2.2);
    if (c.type === 'topple') W.addScaledVector(new THREE.Vector3().crossVectors(Y, c.dir), c.rate * 0.8);
    if (!this.chunks.release(k, B, W)) { this.puff(k.p, Math.cbrt(k.mass / 0.05)); this.chunks.remove(k); return; }
    // Predict where it comes down.
    if (k.mass > 5 && k.p.y > 7) {
      const t = (B.y + Math.sqrt(Math.max(0, B.y * B.y + 2 * CONFIG.physics.gravity * k.p.y))) / CONFIG.physics.gravity;
      const s = Math.max(k.size.x, k.size.z) * 1.25;
      const x = k.p.x + B.x * t, z = k.p.z + B.z * t;
      if (Math.hypot(x - this.truck.position.x, z - this.truck.position.z) < 60) this.fx.warn(this.now, x, z, s, s, t);
    }
  }

  private stepCollapse(c: Collapse, h: number): void {
    c.t += h;
    const b = c.b, unit = b.height / c.layers;
    if (c.type === 'topple') {
      // Inverted pendulum with a crumbling base.
      c.rate += (Math.sin(Math.max(0.05, c.angle)) * 1.5 * CONFIG.physics.gravity / b.height + 0.05) * h;
      c.angle += c.rate * h;
      c.drop = Math.min(FLOOR, c.drop + h * 1.6);
      for (const k of c.chunks) this.place(c, k);
      const crumble = c.layers * clamp((c.angle - 0.1) * 0.5, 0, 0.35);
      for (const k of [...c.chunks]) {
        const layer = c.layerOf.get(k)!;
        const speed = k.v.length();
        const low = k.p.y - k.size.length() * 0.3 < 1;
        let hit = false;
        for (const o of c.neighbours) if (this.touches(k, o)) { this.strike(k, o, c.dir, 1.5); hit = true; }
        if (hit) c.rate *= 0.9;
        if (layer < crumble) this.free(c, k, 5, 2);
        else if (hit || (low && c.angle > 0.7) || c.angle > 1.35 + layer * 0.01) this.free(c, k, 1.5, 0);
        if (low || k.p.y < 14) this.ev.sweep(k.p.x, k.p.z, Math.max(k.size.x, k.size.z) * 0.6, speed, c.dir.x, c.dir.z);
        this.checkTruck(k);
      }
      // Tearing dust along the hinge.
      if (Math.random() < 0.7) for (let i = 0; i < 2; i++) {
        const [x, z, nx, nz] = this.edge(b);
        this.dust.emit(this.now, x, rand(0, 6), z, nx * rand(3, 9), rand(1, 4), nz * rand(3, 9), rand(3, 5), rand(9, 15), rand(2.5, 4.5), 0.6);
      }
    } else {
      const floors = c.type === 'floors';
      if (floors) {
        // One layer bursts on every eighth note, the rest drops onto it.
        c.timer -= h;
        const want = c.next * unit;
        c.dropV = c.drop < want ? c.dropV + CONFIG.physics.gravity * 2.4 * h : 0;
        c.drop = Math.min(want, c.drop + c.dropV * h);
        if (c.timer <= 0) { c.timer += Math.max(0.09, c.beat / 2 - c.next * 0.006); this.crush(c, c.next, 9, 4); c.next++; }
      } else {
        c.dropV += CONFIG.physics.gravity * (c.t < 0.35 ? 0.35 : 0.8) * h;
        c.drop += c.dropV * h;
        while (c.next < c.layers && c.drop > (c.next + 0.15) * unit) { this.crush(c, c.next, 7, 3); c.next++; }
      }
      for (const k of c.chunks) { this.place(c, k); this.checkTruck(k); }
      // Curtain of dust down the facade.
      if (Math.random() < 0.7 * (0.5 + this.dustK)) {
        const [x, z, nx, nz] = this.edge(b), top = Math.max(4, b.height - c.drop);
        this.dust.emit(this.now, x, rand(0.2, 1) * top, z, nx * rand(2, 5), -c.dropV * 0.5, nz * rand(2, 5), rand(4, 7), rand(12, 19), rand(2.5, 4.5), 0.75);
      }
    }
    if (c.chunks.length === 0 || c.t > 9) {
      for (const k of [...c.chunks]) this.free(c, k, 2, 0);
      c.done = true;
      this.finish(c);
    }
  }

  /** Breaks one layer at the base of a sinking building. */
  private crush(c: Collapse, layer: number, kick: number, up: number): void {
    const b = c.b;
    let any: Chunk | null = null;
    for (const k of [...c.chunks]) if (c.layerOf.get(k) === layer) {
      any = k;
      k.p.y = Math.max(k.p.y, k.size.y * 0.5); k.pp.y = k.p.y;
      this.free(c, k, kick, up);
      // The base is ground to pieces, not lowered onto the street in one block.
      if (k.state === 'loose' && this.chunks.bodiesLeft > this.q.bodies * 0.25) this.split(k);
    }
    if (!any) return;
    const n = Math.ceil(13 * this.dustK);
    for (let i = 0; i < n; i++) {
      const [x, z, nx, nz] = this.edge(b);
      this.dust.emit(this.now, x, rand(0.5, 6), z, nx * rand(8, 21), rand(0.5, 5), nz * rand(8, 21), rand(5, 9), rand(17, 30), rand(4, 8), rand(0.65, 0.95));
    }
    for (let i = 0; i < Math.ceil(34 * this.debrisK); i++) {
      const [x, z, nx, nz] = this.edge(b);
      this.debris.emit(this.now, x, rand(1, 7), z, nx * rand(4, 17) + rand(-3, 3), rand(1, 9), nz * rand(4, 17) + rand(-3, 3), rand(0.2, 0.95), Math.random() < 0.2 ? 'glass' : 'concrete');
    }
    this.ev.layerBreak(b.x, 3, b.z, layer === 0);
  }

  private finish(c: Collapse): void {
    const b = c.b;
    // A low heap keeps the lot solid; streets stay open because rubble there sinks (see settle).
    const hy = clamp(b.height * 0.03, 0.8, 1.8);
    this.rubbleColliders.push(this.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(b.fx * 0.72, hy, b.fz * 0.72).setTranslation(b.x, hy, b.z).setCollisionGroups(GROUPS.building).setFriction(0.6)));
    for (let i = 0; i < Math.ceil(20 * this.dustK); i++) this.dust.emit(this.now, b.x + rand(-b.fx, b.fx), rand(2, 8), b.z + rand(-b.fz, b.fz), rand(-6, 6), rand(1, 5), rand(-6, 6), rand(6, 10), rand(16, 28), rand(6, 11), rand(0.4, 0.65));
  }

  private puff(p: THREE.Vector3, s: number): void {
    const r = Math.min(9, s);
    for (let i = 0; i < Math.ceil(2 + 2 * this.dustK); i++) this.dust.emit(this.now, p.x, Math.max(0.6, p.y - s * 0.3), p.z, rand(-6, 6), rand(0.5, 3), rand(-6, 6), r * 0.5, r * 1.9, rand(1.8, 3.8), 0.5);
  }

  private touches(k: Chunk, o: BuildingSpec): boolean {
    if (!this.standing.has(o.id) || k.hits.has(o.id) || k.building === o) return false;
    const r = Math.min(k.size.x, k.size.y, k.size.z) * 0.45;
    return k.p.y - r < o.height && Math.abs(k.p.x - o.x) < o.fx + r && Math.abs(k.p.z - o.z) < o.fz + r;
  }
  private strike(k: Chunk, o: BuildingSpec, dir: THREE.Vector3, boost: number): void {
    k.hits.add(o.id);
    const speed = k.v.length();
    if (speed < 3) return;
    const e = Math.min(CONFIG.chain.maxPerHit, k.mass * speed * CONFIG.chain.energyPerImpulse * boost);
    this.puff(k.p, 5);
    this.debris.burst(this.now, k.p.x, k.p.y, k.p.z, Math.ceil(16 * this.debrisK), 3, 7, 0.5, 'glass');
    this.ev.impact(k.p.x, k.p.y, k.p.z, 0.6);
    this.ev.hitBuilding(o.id, e, k.chain, dir.x, dir.z);
  }

  /** Called after the physics step, once chunk transforms were read back. */
  afterStep(h: number): void {
    const t = this.truck;
    let rough = 0;
    for (let i = this.chunks.live.length - 1; i >= 0; i--) {
      const k = this.chunks.live[i]!;
      if (k.state === 'rubble') {
        if (k.sink < k.sinkTarget) { k.sink = Math.min(k.sinkTarget, k.sink + h * 2.2); k.dirty = true; }
        const reach = Math.max(k.size.x, k.size.z) * 0.5 + 0.8;
        const d = Math.hypot(k.p.x - t.position.x, k.p.z - t.position.z);
        if (d < reach + 2) rough = Math.max(rough, clamp((reach + 2 - d) / 2));
        continue;
      }
      if (k.state !== 'loose' || !k.body) continue;
      k.age += h;
      const speed = k.v.length();
      const low = k.p.y - Math.min(k.size.y, k.size.x, k.size.z) * 0.6;
      // Vertical speed that vanished in one step means it hit something hard.
      const vyBefore = k.vy;
      if (vyBefore < -7 && k.v.y > vyBefore * 0.55) this.landed(k, -vyBefore);
      k.vy = k.v.y;
      if (k.state !== 'loose') continue;
      if (speed > 4) {
        for (const o of this.standing.values()) if (this.touches(k, o)) this.strike(k, o, A.copy(k.v).setY(0).normalize(), 1);
        if (low < 5) this.ev.sweep(k.p.x, k.p.z, Math.max(k.size.x, k.size.z) * 0.55, speed, k.v.x / speed, k.v.z / speed);
      }
      // Anything big that reaches the ground keeps breaking until it reads as rubble.
      if (low < 0.8 && k.age > 0.25 && k.splits < 3 && Math.max(k.size.x, k.size.y, k.size.z) > 4.4 && this.chunks.bodiesLeft > this.q.bodies * 0.08) { this.split(k); continue; }
      this.checkTruck(k);
      k.still = speed < 0.7 ? k.still + h : 0;
      if (k.still > 0.7 || k.age > 6 || k.p.y < -5) this.settle(k);
    }
    t.rough = lerp(t.rough, rough, 0.25);
  }

  private landed(k: Chunk, v: number): void {
    const s = Math.cbrt(k.size.x * k.size.y * k.size.z), strength = clamp((v * k.mass) / 260, 0.1, 1.4);
    this.puff(k.p, s * 1.2);
    this.debris.burst(this.now, k.p.x, Math.max(0.4, k.p.y - k.size.y * 0.3), k.p.z, Math.ceil((5 + strength * 10) * this.debrisK), s * 0.6, 7, 0.55, 'concrete');
    this.ev.impact(k.p.x, k.p.y, k.p.z, strength);
    const d = Math.hypot(k.p.x - this.truck.position.x, k.p.z - this.truck.position.z);
    if (k.mass > 6 && d < CONFIG.truck.nearMissRadius + s * 0.5 && !k.hitTruck && this.now - this.lastNear > 2.5 && Math.abs(this.truck.speed) > 3) { this.lastNear = this.now; this.ev.nearMiss(); }
    // Large slabs crack on landing.
    if (k.splits < 3 && Math.max(k.size.x, k.size.y, k.size.z) > 4.2 && v > 6 && this.chunks.bodiesLeft > this.q.bodies * 0.12) this.split(k);
  }

  private split(k: Chunk): void {
    const ax = k.size.x >= k.size.y && k.size.x >= k.size.z ? 'x' : k.size.y >= k.size.z ? 'y' : 'z';
    const f = rand(0.38, 0.62), full = k.size[ax], parts: Array<[number, number]> = [[-full / 2 + (full * f) / 2, full * f], [full / 2 - (full * (1 - f)) / 2, full * (1 - f)]];
    const vel = k.v.clone(), pos = k.p.clone(), rot = k.q.clone(), size = k.size.clone();
    const { building, block, ox, oy, oz, group, chain, splits, hitTruck } = k;
    this.chunks.remove(k);
    for (const [o, s] of parts) {
      const off = new THREE.Vector3(); off[ax] = o;
      const sz = size.clone(); sz[ax] = s;
      const n = this.chunks.add(building, block, ox + off.x, oy + off.y, oz + off.z, sz.x, sz.y, sz.z, group, chain);
      if (!n) continue;
      n.splits = splits + 1; n.hitTruck = hitTruck;
      n.p.copy(off).applyQuaternion(rot).add(pos); n.q.copy(rot); n.pp.copy(n.p); n.pq.copy(rot);
      const push = off.clone().applyQuaternion(rot).normalize().multiplyScalar(2.5);
      if (!this.chunks.release(n, vel.clone().multiplyScalar(0.6).add(push), new THREE.Vector3(rand(-2, 2), rand(-1, 1), rand(-2, 2)))) this.chunks.remove(n);
    }
  }

  /** Rubble outside old footprints sinks until a truck can roll over it: streets can never be blocked. */
  private settle(k: Chunk): void {
    this.chunks.settle(k);
    const e = new THREE.Matrix4().makeRotationFromQuaternion(k.q).elements;
    const top = Math.abs(e[1]!) * k.size.x * 0.5 + Math.abs(e[5]!) * k.size.y * 0.5 + Math.abs(e[9]!) * k.size.z * 0.5;
    const b = k.building;
    const inside = Math.abs(k.p.x - b.x) < b.fx * 0.8 && Math.abs(k.p.z - b.z) < b.fz * 0.8;
    k.sinkTarget = Math.max(0, k.p.y + top - (inside ? 2.6 : 0.55));
    if (k.sinkTarget > 0.5) this.puff(k.p, 4);
  }

  private readonly inv = new THREE.Quaternion();
  private checkTruck(k: Chunk): void {
    if (k.hitTruck) return;
    const t = this.truck, r = Math.min(k.size.x, k.size.y, k.size.z) * 0.42;
    A.subVectors(k.p, t.position);
    if (A.lengthSq() > 300) return;
    A.applyQuaternion(this.inv.copy(t.quaternion).invert());
    const dx = Math.max(0, Math.abs(A.x) - t.half.x), dy = Math.max(0, Math.abs(A.y) - t.half.y - 0.8), dz = Math.max(0, Math.abs(A.z) - t.half.z);
    if (dx * dx + dy * dy + dz * dz > r * r) return;
    const rel = B.subVectors(k.v, t.velocity).length();
    if (rel < 3.5) return;
    k.hitTruck = true;
    const crushed = k.mass >= CONFIG.truck.crushMass && k.v.y < -CONFIG.truck.crushSpeed && k.p.y > t.position.y + 0.6;
    this.ev.hitTruck(clamp(k.mass * rel * CONFIG.truck.debrisDamage, 3, 45), crushed);
  }

  render(alpha: number): void {
    this.chunks.render(alpha);
  }
  /** Uploads new particles. Only call right before drawing: a skipped draw would lose them. */
  flush(): void { this.debris.flush(); this.dust.flush(); this.fx.flush(); }
}
