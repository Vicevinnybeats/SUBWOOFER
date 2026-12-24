import { CONFIG } from '../config';
import { clamp, wrap } from './geom';
import type { Level } from './level';
import type { Rig } from './tow';

export const atGoal = (r: Rig, l: Level): boolean => Math.hypot(r.x - l.goal.x, r.y - l.goal.y) < CONFIG.goal.radius && Math.abs(wrap(r.heading - l.goal.a)) < CONFIG.goal.angle;

/** Follows the painted line. Proves every level can be finished; used by the tests only. */
export function autopilot(r: Rig, l: Level): { steer: number; push: number | null; done: boolean } {
  let near = 0, d = Infinity;
  l.path.forEach((p, i) => { const k = Math.hypot(p.x - r.x, p.y - r.y); if (k < d) { d = k; near = i; } });
  const end = l.path.at(-1)!, left = l.path.length - 1 - near;
  const past = near + 6 - (l.path.length - 1), t = past > 0 ? { x: end.x + l.side * past, y: end.y } : l.path[near + 6]!;
  // Pure pursuit, tail first.
  const back = wrap(Math.atan2(t.y - r.y, t.x - r.x) - (r.heading + Math.PI)), curve = (2 * Math.sin(back)) / Math.hypot(t.x - r.x, t.y - r.y);
  const bar = -Math.atan(curve * CONFIG.plane.wheelbase);
  return { steer: clamp(bar / CONFIG.tug.maxAngle, -1, 1), push: atGoal(r, l) ? null : left < 5 ? 0.3 : 0.6, done: atGoal(r, l) && Math.abs(r.speed) < CONFIG.goal.speed };
}
