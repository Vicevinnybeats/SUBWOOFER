import * as THREE from 'three/webgpu';
import type RAPIER from '@dimforge/rapier3d-compat';
import { Ray } from '@dimforge/rapier3d-compat';
import { clamp, damp, lerp } from '../core/math';
import { GROUPS } from '../physics';
import type { Truck } from '../truck/truck';

/** Low chase camera with lag, speed FOV, beat shake and a gentle look at whatever is falling. */
export class ChaseCamera {
  private yaw = 0;
  private readonly look = new THREE.Vector3();
  private trauma = 0;
  private kick = 0;
  private dist = 12.6;
  private lookUp = 0;
  private roll = 0;
  reduced = false;
  /** Slow circle around the truck after a run. */
  orbit = false;
  private orbitYaw = 0;
  private rise = 0;
  private t = 0;

  constructor(private readonly cam: THREE.PerspectiveCamera, private readonly world: RAPIER.World) {}

  reset(truck: Truck): void { this.yaw = truck.yaw(); this.trauma = this.kick = 0; this.update(1, truck, null, 0, true); }
  /** 0..1 */
  shake(a: number): void { this.trauma = Math.min(1, this.trauma + a); }
  punch(a: number): void { this.kick = Math.max(this.kick, a); }

  update(dt: number, truck: Truck, focus: THREE.Vector3 | null, heightHint: number, snap = false): void {
    this.t += dt;
    const p = truck.position, speed = Math.abs(truck.speed), k = clamp(speed / 31);
    // Follow the direction of travel in a drift, the nose otherwise.
    let want = truck.yaw();
    if (truck.drifting && speed > 6) want = lerpAngle(want, Math.atan2(-truck.velocity.x, -truck.velocity.z), 0.45);
    this.yaw = snap ? want : lerpAngle(this.yaw, want, damp(3.4 + k * 1.6, dt));
    if (this.orbit && !this.reduced) this.orbitYaw += dt * 0.16;
    const sin = Math.sin(this.yaw + this.orbitYaw), cos = Math.cos(this.yaw + this.orbitYaw);
    this.rise = lerp(this.rise, this.orbit ? 1 : 0, damp(1.1, dt));
    const wantDist = lerp(12.6, 14.6, k) + this.rise * 9;
    const pivot = A.set(p.x, p.y + 2.1, p.z);
    const back = B.set(sin, lerp(0.1, 0.075, k) + this.rise * 0.5, cos).normalize();
    let d = wantDist;
    const hit = this.world.castRay(new Ray(pivot, back), wantDist + 0.8, true, undefined, GROUPS.cameraRay);
    if (hit) d = Math.max(3.2, hit.timeOfImpact - 0.8);
    this.dist = snap ? d : d < this.dist ? lerp(this.dist, d, damp(18, dt)) : lerp(this.dist, d, damp(2.5, dt));

    const c = this.cam.position.copy(pivot).addScaledVector(back, this.dist);
    c.y = Math.max(1.1, c.y);

    this.lookUp = lerp(this.lookUp, clamp(heightHint), damp(1.8, dt));
    const target = C.set(p.x - sin * 14, p.y + 2.3 + this.lookUp * 7.5, p.z - cos * 14);
    if (focus) {
      const f = D.subVectors(focus, c), len = f.length();
      f.divideScalar(len);
      const facing = -f.x * sin - f.z * cos;
      if (facing > 0.2 && len < 150) target.lerp(E.copy(c).addScaledVector(f, 16), 0.42 * clamp((facing - 0.2) * 2));
    }
    if (snap) this.look.copy(target); else this.look.lerp(target, damp(7, dt));
    this.cam.lookAt(this.look);

    this.trauma = Math.max(0, this.trauma - dt * 1.25); this.kick = Math.max(0, this.kick - dt * 4.5);
    const s = this.reduced ? 0 : this.trauma * this.trauma;
    if (s > 0.0005) {
      const n = (o: number): number => Math.sin(this.t * 37 + o) * 0.6 + Math.sin(this.t * 61.7 + o * 2.3) * 0.4;
      this.cam.position.x += n(1) * s * 0.5; this.cam.position.y += n(7) * s * 0.42;
      this.cam.rotateX(n(3) * s * 0.02); this.cam.rotateY(n(5) * s * 0.02); this.cam.rotateZ(n(11) * s * 0.028);
    }
    this.roll = lerp(this.roll, this.reduced ? 0 : -truck.steer * k * 0.028 - (truck.drifting ? truck.slip * 0.003 : 0), damp(4, dt));
    this.cam.rotateZ(this.roll);
    const fov = lerp(60, this.reduced ? 64 : 78, k * k) - (this.reduced ? 0 : this.kick * 3.2);
    const portraitFix = this.cam.aspect > 1.9 ? 0.93 : 1;
    this.cam.fov = fov * portraitFix;
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld();
  }

  /** Low hero angle over the truck for the title screen. */
  title(time: number): void {
    const a = this.reduced ? 0 : time;
    this.cam.position.set(5.6 + Math.sin(a * 0.09) * 0.9, 2.5 + Math.sin(a * 0.13) * 0.35, 38.5 - Math.sin(a * 0.07) * 1.2);
    this.cam.lookAt(1.6 + Math.sin(a * 0.06) * 0.8, 9.2, -20);
    this.cam.fov = this.cam.aspect > 1.9 ? 50 : 56;
    this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
  }
}
function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3(), E = new THREE.Vector3();
