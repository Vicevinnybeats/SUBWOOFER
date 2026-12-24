import { CONFIG } from '../config';
import { clamp, place, v, wrap, type V } from './geom';

const P = CONFIG.plane, T = CONFIG.tug, B = CONFIG.bar;
export interface Rig {
  /** Main wheels: the point the plane pivots about. */
  x: number; y: number;
  /** Direction the nose points. */
  heading: number;
  /** Along the nose; negative is being pushed back. */
  speed: number;
  /** Tow bar angle to the plane, positive when the tug sits to the driver's right. */
  bar: number;
  /** 0 relaxed, 1 snapping. */
  stress: number;
  over: number;
}
export const newRig = (x: number, y: number, heading: number): Rig => ({ x, y, heading, speed: 0, bar: 0, stress: 0, over: 0 });
export const nose = (r: Rig): V => place(v(P.wheelbase, 0), r, r.heading);
export const hitch = (r: Rig): V => place(v(T.barLength, 0), nose(r), r.heading + r.bar);

/** Rolls the plane along its wheels. The nose wheel points along the tow bar. */
export function roll(r: Rig, dt: number): void {
  const mid = r.heading + (r.speed * Math.tan(r.bar) / P.wheelbase) * dt * 0.5;
  r.x += Math.cos(mid) * r.speed * dt; r.y += Math.sin(mid) * r.speed * dt;
  r.heading = wrap(r.heading + (r.speed * Math.tan(r.bar) / P.wheelbase) * dt);
}

/** steer -1..1 (right is positive), push -1 (pull forward) .. 1 (full push), null = thumb off. Returns true when the bar snaps. */
export function tow(r: Rig, steer: number, push: number | null, dt: number): boolean {
  const want = push === null ? 0 : push > 0 ? -push * P.maxPush : -push * P.maxPull;
  const slowing = want === 0 || Math.sign(want) !== Math.sign(r.speed) && Math.abs(r.speed) > 0.05 || Math.abs(want) < Math.abs(r.speed);
  const rate = push === null ? P.coast : slowing ? P.brake : P.accel;
  r.speed += clamp(want - r.speed, -rate * dt, rate * dt);
  const k = clamp(Math.abs(r.speed) / P.maxPush), max = T.swingStill + (T.swingRate - T.swingStill) * Math.min(1, k * 2);
  let turn = clamp((clamp(steer, -1, 1) * T.maxAngle - r.bar) * T.follow, -max, max);
  const past = Math.abs(r.bar) - T.jackAngle;
  if (r.speed < 0 && past > 0) turn += Math.sign(r.bar) * past * -r.speed * T.jackPull;
  r.bar = clamp(r.bar + turn * dt, -T.maxAngle, T.maxAngle);
  roll(r, dt);
  const load = Math.pow(Math.abs(r.bar) / B.angle, B.power) * (B.base + B.bySpeed * k);
  r.stress += (load - r.stress) * Math.min(1, (load > r.stress ? B.rise : B.fall) * dt);
  r.over = r.stress >= 1 ? r.over + dt : Math.max(0, r.over - dt * 2);
  return r.over > B.snapHold;
}

/** One step of a plane nobody is holding. */
export function drift(r: Rig, slope: number, dt: number): void {
  r.speed = Math.max(-CONFIG.runaway.maxSpeed, r.speed - slope * dt);
  r.bar *= Math.exp(-CONFIG.runaway.castor * dt);
  roll(r, dt);
}
/**
 * The player always gets a fair chance: finds the steepest slope that still leaves `minWarning`
 * seconds before the first hit, and slows the plane if even flat ground is too quick.
 */
export function fairSlope(r: Rig, hits: (r: Rig) => boolean): { slope: number; speed: number } {
  const R = CONFIG.runaway, dt = 1 / 20;
  const time = (slope: number, speed: number): number => { const s = { ...r, speed }; let t = 0; while (t < 12) { drift(s, slope, dt); t += dt; if (hits(s)) break; } return t; };
  for (const f of [1, 0.75, 0.5, 0.3]) for (const slope of [1, 0.6, 0.3]) {
    const speed = Math.min(-0.3, Math.min(0, r.speed) * f);
    if (time(slope * R.slope, speed) >= R.minWarning) return { slope: slope * R.slope, speed };
  }
  // Hardly any room left: let it creep, so there is still time to react.
  for (const k of [0.5, 0.2, 0.08]) if (time(0.12 * k, -0.3 * k) >= R.minWarning) return { slope: 0.12 * k, speed: -0.3 * k };
  return { slope: 0.01, speed: -0.01 };
}

/** The ring round the wheel: 0 far, 1 exactly on it, then it starts again. */
export const chockRing = (t: number): number => { const p = (t / CONFIG.runaway.chockPeriod) % 1; return p < 0.82 ? p / 0.82 : 1 - (p - 0.82) / 0.18; };
export const chockBites = (t: number): boolean => { const p = CONFIG.runaway.chockPeriod, d = (((t / p) % 1) - 0.82) * p; return Math.abs(d) <= CONFIG.runaway.chockWindow; };
