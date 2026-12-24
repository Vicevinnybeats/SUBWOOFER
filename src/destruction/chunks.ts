import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three/webgpu';
import { MassAttributes } from '../world/city';
import type { FacadeTextures } from '../world/facadeTextures';
import type { BuildingState } from '../world/buildingState';
import { createMassMaterial } from '../world/massMaterial';
import type { BlockSpec, BuildingSpec } from '../world/layout';
import { Rng } from '../core/math';
import { GROUPS } from '../physics';

export type ChunkState = 'free' | 'attached' | 'loose' | 'rubble';

export interface Chunk {
  slot: number;
  state: ChunkState;
  body: RAPIER.RigidBody | null;
  building: BuildingSpec;
  block: BlockSpec;
  /** Place in the original block, for the facade shader and for splitting. */
  ox: number; oy: number; oz: number;
  size: THREE.Vector3;
  mass: number;
  p: THREE.Vector3; q: THREE.Quaternion;
  pp: THREE.Vector3; pq: THREE.Quaternion;
  v: THREE.Vector3;
  age: number;
  still: number;
  /** Vertical speed one step ago, to detect hard landings. */
  vy: number;
  sink: number;
  sinkTarget: number;
  splits: number;
  hitTruck: boolean;
  hits: Set<number>;
  chain: number;
  group: number;
  dirty: boolean;
}

const VARIANTS = 3;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
export const CHUNK_DENSITY = 0.05; // tonnes per cubic metre: buildings are mostly air

/** Unit box with chipped corners and edges. Faces stay flat where they are facade. */
function brokenBox(seed: number): THREE.BufferGeometry {
  const r = new Rng(seed), n = 3;
  const g = new THREE.BoxGeometry(1, 1, 1, n, n, n);
  const p = g.attributes.position as THREE.BufferAttribute;
  const moved = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let m = moved.get(key);
    if (!m) {
      const on = (Math.abs(x) > 0.49 ? 1 : 0) + (Math.abs(y) > 0.49 ? 1 : 0) + (Math.abs(z) > 0.49 ? 1 : 0);
      const bite = on === 3 ? (r.chance(0.45) ? r.range(0.12, 0.36) : 0) : on === 2 ? (r.chance(0.35) ? r.range(0.06, 0.2) : 0) : 0;
      const slide = (v: number): number => (Math.abs(v) > 0.49 ? v * (1 - bite * r.range(0.3, 1)) : v + r.range(-0.07, 0.07));
      m = [slide(x), slide(y), slide(z)];
      moved.set(key, m);
    }
    p.setXYZ(i, ...m);
  }
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** Fixed pools for chunk visuals (slots) and physics bodies. Nothing is allocated while playing. */
export class ChunkPool {
  readonly group = new THREE.Group();
  readonly live: Chunk[] = [];
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly attrs: MassAttributes[] = [];
  private readonly free: number[] = [];
  private readonly spare: RAPIER.RigidBody[] = [];
  private readonly perMesh: number;
  activeBodies = 0;
  private attrsDirty = false;

  constructor(world: RAPIER.World, slots: number, readonly maxBodies: number, tex: FacadeTextures, state: BuildingState) {
    this.perMesh = Math.ceil(slots / VARIANTS);
    const mat = createMassMaterial(tex, state, true);
    for (let i = 0; i < VARIANTS; i++) {
      const g = brokenBox(40 + i);
      const a = new MassAttributes(g, this.perMesh, true);
      const m = new THREE.InstancedMesh(g, mat, this.perMesh);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let k = 0; k < this.perMesh; k++) m.setMatrixAt(k, ZERO);
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.name = 'chunks';
      this.meshes.push(m); this.attrs.push(a); this.group.add(m);
    }
    for (let i = this.perMesh * VARIANTS - 1; i >= 0; i--) this.free.push(i);
    for (let i = 0; i < maxBodies; i++) {
      const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, -60, 0).setEnabled(false).setLinearDamping(0.05).setAngularDamping(0.5));
      world.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 1).setFriction(0.75).setRestitution(0.06).setDensity(CHUNK_DENSITY * 1000).setCollisionGroups(GROUPS.chunk), b);
      this.spare.push(b);
    }
  }

  get bodiesLeft(): number { return this.spare.length; }

  add(b: BuildingSpec, k: BlockSpec, ox: number, oy: number, oz: number, sx: number, sy: number, sz: number, group: number, chain: number): Chunk | null {
    let slot = this.free.pop();
    if (slot === undefined) {
      // Recycle the oldest rubble.
      const old = this.live.find((c) => c.state === 'rubble');
      if (!old) return null;
      this.remove(old);
      slot = this.free.pop()!;
    }
    const c: Chunk = {
      slot, state: 'attached', body: null, building: b, block: k, ox, oy, oz, size: new THREE.Vector3(sx, sy, sz), mass: sx * sy * sz * CHUNK_DENSITY,
      p: new THREE.Vector3(), q: new THREE.Quaternion(), pp: new THREE.Vector3(), pq: new THREE.Quaternion(), v: new THREE.Vector3(),
      age: 0, still: 0, vy: 0, sink: 0, sinkTarget: 0, splits: 0, hitTruck: false, hits: new Set(), chain, group, dirty: true,
    };
    const a = this.attrs[slot % VARIANTS]!;
    a.set((slot / VARIANTS) | 0, b, k, ox, oy, oz, sx, sy, sz);
    this.attrsDirty = true;
    this.live.push(c);
    return c;
  }

  /** Hands a body to a chunk. Returns false when the budget is spent. */
  release(c: Chunk, v: THREE.Vector3, w: THREE.Vector3): boolean {
    let b = this.spare.pop();
    if (!b) {
      let slow: Chunk | null = null;
      for (const o of this.live) if (o.body && o.age > 1.2 && (!slow || o.v.lengthSq() < slow.v.lengthSq())) slow = o;
      if (slow && slow.v.lengthSq() < 9) { this.settle(slow); b = this.spare.pop(); }
    }
    if (!b) return false;
    c.body = b; c.state = 'loose'; c.age = 0;
    b.setEnabled(true);
    const col = b.collider(0);
    col.setHalfExtents({ x: Math.max(0.15, c.size.x * 0.44), y: Math.max(0.15, c.size.y * 0.44), z: Math.max(0.15, c.size.z * 0.44) });
    b.setTranslation(c.p, true); b.setRotation(c.q, true); b.setLinvel(v, true); b.setAngvel(w, true);
    b.recomputeMassPropertiesFromColliders();
    c.v.copy(v);
    this.activeBodies++;
    return true;
  }
  /** Frees the body and turns the chunk into static rubble. */
  settle(c: Chunk): void {
    if (c.body) {
      c.body.setLinvel({ x: 0, y: 0, z: 0 }, false); c.body.setTranslation({ x: 0, y: -60, z: 0 }, false); c.body.setEnabled(false);
      this.spare.push(c.body); c.body = null; this.activeBodies--;
    }
    c.state = 'rubble'; c.v.set(0, 0, 0); c.pp.copy(c.p); c.pq.copy(c.q); c.dirty = true;
  }
  remove(c: Chunk): void {
    if (c.body) this.settle(c);
    c.state = 'free';
    const i = this.live.indexOf(c);
    if (i >= 0) this.live.splice(i, 1);
    const m = this.meshes[c.slot % VARIANTS]!;
    m.setMatrixAt((c.slot / VARIANTS) | 0, ZERO); m.instanceMatrix.needsUpdate = true;
    this.free.push(c.slot);
  }
  readBodies(): void {
    for (const c of this.live) if (c.body) {
      c.pp.copy(c.p); c.pq.copy(c.q);
      const t = c.body.translation(), r = c.body.rotation(), v = c.body.linvel();
      c.p.set(t.x, t.y, t.z); c.q.set(r.x, r.y, r.z, r.w); c.v.set(v.x, v.y, v.z);
      c.dirty = true;
    }
  }
  private readonly m = new THREE.Matrix4();
  private readonly ip = new THREE.Vector3();
  private readonly iq = new THREE.Quaternion();
  render(alpha: number): void {
    for (const c of this.live) {
      if (!c.dirty) continue;
      this.ip.lerpVectors(c.pp, c.p, alpha); this.iq.slerpQuaternions(c.pq, c.q, alpha);
      this.ip.y -= c.sink;
      const mesh = this.meshes[c.slot % VARIANTS]!;
      mesh.setMatrixAt((c.slot / VARIANTS) | 0, this.m.compose(this.ip, this.iq, c.size));
      mesh.instanceMatrix.needsUpdate = true;
      if (c.state === 'rubble' && c.sink >= c.sinkTarget) c.dirty = false;
    }
    if (this.attrsDirty) { for (const a of this.attrs) a.touch(); this.attrsDirty = false; }
  }
}
