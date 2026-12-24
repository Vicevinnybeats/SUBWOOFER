import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from './config';
import { clamp } from './core/math';
import type { Layout } from './world/layout';

const bit = { ground: 1, building: 2, truck: 4, chunk: 8, prop: 16 };
const g = (member: number, filter: number): number => ((member << 16) | filter) >>> 0;
export const GROUPS = {
  ground: g(bit.ground, 0xffff),
  building: g(bit.building, 0xffff),
  truck: g(bit.truck, 0xffff),
  chunk: g(bit.chunk, 0xffff),
  prop: g(bit.prop, 0xffff),
  wheelRay: g(bit.truck, bit.ground),
  cameraRay: g(bit.truck, bit.building),
};

/** Rapier world with static colliders for the ground, the borders and every intact building. */
export class Physics {
  readonly world: RAPIER.World;
  private readonly fixed: RAPIER.RigidBody;
  private readonly buildings = new Map<number, RAPIER.Collider[]>();
  accumulator = 0;

  constructor(layout: Layout) {
    this.world = new RAPIER.World({ x: 0, y: -CONFIG.physics.gravity, z: 0 });
    this.world.timestep = CONFIG.physics.step;
    this.fixed = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const box = (hx: number, hy: number, hz: number, x: number, y: number, z: number, group: number): RAPIER.Collider =>
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setCollisionGroups(group).setFriction(0.8), this.fixed);
    box(1200, 5, 1200, 0, -5, 0, GROUPS.ground);
    for (const s of layout.slabs) box(s.hx, 0.18, s.hz, s.x, 0, s.z, GROUPS.ground);
    const b = layout.bounds, cz = (b.z0 + b.z1) / 2, lz = (b.z1 - b.z0) / 2, lx = (b.x1 - b.x0) / 2;
    box(1, 20, lz, b.x0 - 1, 10, cz, GROUPS.building); box(1, 20, lz, b.x1 + 1, 10, cz, GROUPS.building);
    box(lx, 20, 1, 0, 10, b.z0 - 1, GROUPS.building); box(lx, 20, 1, 0, 10, b.z1 + 1, GROUPS.building);
    for (const s of layout.buildings) {
      this.buildings.set(s.id, s.blocks.map((k) => box(k.hx, k.hy, k.hz, s.x + k.cx, k.cy, s.z + k.cz, GROUPS.building)));
    }
  }
  addProp(x: number, y: number, z: number, h: [number, number, number], yaw: number): RAPIER.Collider {
    return this.world.createCollider(RAPIER.ColliderDesc.cuboid(...h).setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setCollisionGroups(GROUPS.prop).setFriction(0.5), this.fixed);
  }
  removeBuilding(id: number): void {
    for (const c of this.buildings.get(id) ?? []) this.world.removeCollider(c, false);
    this.buildings.delete(id);
  }
  /** Runs whole fixed steps and returns the interpolation factor for rendering. */
  advance(dt: number, step: (h: number) => void): number {
    const h = CONFIG.physics.step;
    this.accumulator = Math.min(this.accumulator + dt, h * CONFIG.physics.maxSubSteps);
    while (this.accumulator >= h) { step(h); this.accumulator -= h; }
    return clamp(this.accumulator / h);
  }
  dispose(): void { this.world.free(); }
}
