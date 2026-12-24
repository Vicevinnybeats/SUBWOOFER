import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three/webgpu';
import { CONFIG } from '../config';
import { clamp, damp, lerp } from '../core/math';
import { WHEELS, WHEEL_RADIUS } from './truckModel';
import { GROUPS } from '../physics';

const C = CONFIG.truck;

export interface DriveInput { steer: number; throttle: number; brake: number }

/**
 * Arcade truck: a real rigid body on four suspension rays, but grip, yaw and engine
 * are steered directly so it feels heavy without ever being fiddly.
 */
export class Truck {
  readonly body: RAPIER.RigidBody;
  readonly half = { x: 1.25, y: 1.35, z: 3.9 };
  readonly position = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  private readonly prevP = new THREE.Vector3();
  private readonly prevQ = new THREE.Quaternion();
  private readonly curP = new THREE.Vector3();
  private readonly curQ = new THREE.Quaternion();
  readonly forward = new THREE.Vector3(0, 0, -1);
  readonly velocity = new THREE.Vector3();
  health: number = C.maxHealth;
  speed = 0;
  steer = 0;
  drifting = false;
  slip = 0;
  grounded = 0;
  /** 0..1: driving over rubble. Set by the destruction system every step. */
  rough = 0;
  braking = 0;
  /** Visual weight transfer. */
  roll = 0; pitch = 0; heave = 0;
  private rollV = 0; private pitchV = 0; private heaveV = 0;
  private lastSpeed = 0;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  readonly compression = new Float32Array(WHEELS.length);
  /** Speed lost in the last step by hitting something solid. */
  impact = 0;

  constructor(private readonly world: RAPIER.World, x: number, z: number) {
    const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(x, 1.9, z).setAngularDamping(1.2).setCanSleep(false).setCcdEnabled(true)
      .setAdditionalMassProperties(C.mass, { x: 0, y: -0.75, z: 0.1 }, { x: C.mass * 5.4, y: C.mass * 5.6, z: C.mass * 1.5 }, { x: 0, y: 0, z: 0, w: 1 });
    this.body = world.createRigidBody(desc);
    world.createCollider(RAPIER.ColliderDesc.roundCuboid(this.half.x - 0.2, this.half.y - 0.2, this.half.z - 0.2, 0.2).setDensity(0).setFriction(0.15).setRestitution(0.1).setCollisionGroups(GROUPS.truck), this.body);
    this.read(); this.prevP.copy(this.curP); this.prevQ.copy(this.curQ);
  }

  private read(): void {
    const t = this.body.translation(), r = this.body.rotation();
    this.curP.set(t.x, t.y, t.z); this.curQ.set(r.x, r.y, r.z, r.w);
  }

  beforeStep(input: DriveInput, dt: number): void {
    this.prevP.copy(this.curP); this.prevQ.copy(this.curQ);
    const b = this.body, q = this.curQ;
    const fwd = v1.set(0, 0, -1).applyQuaternion(q), up = v2.set(0, 1, 0).applyQuaternion(q), right = v3.set(1, 0, 0).applyQuaternion(q);
    this.forward.copy(fwd);

    // Suspension. Body centre rides at y = 1.95 above the wheels' contact.
    const rest = 1.25, reach = rest + 0.35;
    let grounded = 0;
    const m = C.mass, k = (m * CONFIG.physics.gravity) / WHEELS.length / 0.2;
    for (let i = 0; i < WHEELS.length; i++) {
      const w = WHEELS[i]!;
      const p = v4.set(w.x, -0.65, w.z).applyQuaternion(q).add(this.curP);
      this.ray.origin = p; this.ray.dir = { x: -up.x, y: -up.y, z: -up.z };
      const hit = this.world.castRay(this.ray, reach, true, undefined, GROUPS.wheelRay, undefined, b);
      if (!hit) { this.compression[i] = lerp(this.compression[i]!, -0.15, 0.2); continue; }
      grounded++;
      const comp = rest + 0.2 - hit.timeOfImpact;
      this.compression[i] = comp - 0.2;
      const vel = b.velocityAtPoint(p);
      const vUp = vel.x * up.x + vel.y * up.y + vel.z * up.z;
      const force = clamp(k * comp - vUp * m * 1.05, 0, k * 0.9);
      b.applyImpulseAtPoint({ x: up.x * force * dt, y: up.y * force * dt, z: up.z * force * dt }, p, true);
    }
    this.grounded = grounded / WHEELS.length;

    const lv = b.linvel();
    const v = v5.set(lv.x, lv.y, lv.z);
    const vf = v.dot(fwd), vl = v.dot(right);
    const speed = Math.abs(vf);
    this.steer = lerp(this.steer, input.steer, damp(9, dt));

    if (grounded > 1) {
      const g = this.grounded;
      const roughMax = lerp(1, 0.42, this.rough);
      let a = 0;
      if (input.throttle > 0) a += C.accel * input.throttle * Math.max(0, 1 - Math.pow(Math.max(0, vf) / (C.maxSpeed * roughMax), 2.2));
      if (vf < -0.5 && input.throttle > 0) a += C.brake * 0.6;
      if (input.brake > 0) a -= vf > 0.6 ? C.brake * input.brake : C.accel * 0.7 * input.brake * Math.max(0, 1 + vf / C.reverseSpeed);
      if (!input.throttle && !input.brake) a -= clamp(vf, -1, 1) * C.coast;
      a -= vf * this.rough * 0.9;
      this.braking = input.brake > 0 && vf > 0.6 ? 1 : 0;

      // Drift: brake + steer at speed breaks traction, a big slip angle keeps it broken.
      const slip = Math.abs(vl);
      const wants = speed > 9 && input.brake > 0.3 && Math.abs(input.steer) > 0.35;
      this.drifting = wants || (this.drifting && slip > 2.2 && speed > 6);
      if (this.drifting && input.brake > 0 && input.throttle > 0) a += C.brake * 0.72 * input.brake;
      const grip = this.drifting ? C.driftGrip : C.grip;
      const dvl = -vl * damp(grip, dt) * g;
      v.addScaledVector(right, dvl).addScaledVector(fwd, a * dt * g);
      // Some of the sideways energy is turned back into forward speed, so drifts stay fast.
      if (this.drifting) v.addScaledVector(fwd, Math.abs(dvl) * 0.42 * Math.sign(vf || 1));
      this.slip = vl;
      b.setLinvel({ x: v.x, y: v.y, z: v.z }, true);

      const maxYaw = Math.min(C.steerRate * (this.drifting ? C.driftSteer : 1), speed / C.minTurnRadius) * lerp(1, 0.62, clamp((speed - 14) / 18) * (this.drifting ? 0.3 : 1));
      const yaw = -this.steer * maxYaw * Math.sign(vf || 1);
      const av = b.angvel(), wy = av.x * up.x + av.y * up.y + av.z * up.z;
      const dw = (yaw - wy) * damp(this.drifting ? 5 : 9, dt) * g;
      b.setAngvel({ x: av.x + up.x * dw, y: av.y + up.y * dw, z: av.z + up.z * dw }, true);

      const latAcc = clamp(-dvl / dt, -16, 16), lonAcc = clamp((vf - this.lastSpeed) / dt, -26, 16);
      this.rollV += (-latAcc * 0.0062 - this.roll) * 62 * dt - this.rollV * 7 * dt;
      this.pitchV += (lonAcc * 0.0032 - this.pitch) * 55 * dt - this.pitchV * 6.5 * dt;
    } else {
      this.drifting = false; this.braking = 0;
      this.rollV += -this.roll * 40 * dt - this.rollV * 5 * dt;
      this.pitchV += -this.pitch * 40 * dt - this.pitchV * 5 * dt;
    }
    this.roll += this.rollV * dt; this.pitch += this.pitchV * dt;
    this.heaveV += -this.heave * 190 * dt - this.heaveV * 13 * dt;
    this.heave = clamp(this.heave + this.heaveV * dt, -0.18, 0.2);

    // Never leave the player on their roof.
    if (up.y < 0.9) {
      const ax = v1.set(0, 1, 0).cross(up).multiplyScalar(-1), f = up.y < 0.4 ? 9 : 3.5;
      const av = b.angvel();
      b.setAngvel({ x: av.x + ax.x * f * dt * 6, y: av.y, z: av.z + ax.z * f * dt * 6 }, true);
    }
    this.lastSpeed = vf;
    this.speed = vf;
  }

  afterStep(): void {
    this.read();
    const v = this.body.linvel();
    const after = v.x * this.forward.x + v.y * this.forward.y + v.z * this.forward.z;
    this.impact = Math.max(0, Math.abs(this.speed) - Math.abs(after) - 1);
    this.velocity.set(v.x, v.y, v.z);
    this.speed = after;
  }

  /** Loses speed by ploughing through something. */
  slow(keep: number): void { const v = this.body.linvel(); this.body.setLinvel({ x: v.x * keep, y: v.y, z: v.z * keep }, true); }
  /** Bass kicks lift the suspension. */
  thump(a: number): void { this.heaveV += a; }

  interpolate(alpha: number): void {
    this.position.lerpVectors(this.prevP, this.curP, alpha);
    this.quaternion.slerpQuaternions(this.prevQ, this.curQ, alpha);
  }
  /** Position of the wheel contact plane for the visual root. */
  get rideHeight(): number { return 1.9 - WHEEL_RADIUS * 0; }

  teleport(x: number, z: number, yaw = 0): void {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body.setTranslation({ x, y: 1.9, z }, true);
    this.body.setRotation(q, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.read(); this.prevP.copy(this.curP); this.prevQ.copy(this.curQ);
  }
  yaw(): number { return Math.atan2(-this.forward.x, -this.forward.z); }
}
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), v5 = new THREE.Vector3();
