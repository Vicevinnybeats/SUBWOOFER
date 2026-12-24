import { CONFIG } from '../config';
import { box, place, round, v, type Poly, type V } from './geom';

export type Kind = 'post' | 'catering' | 'fuel' | 'bags' | 'car' | 'jet' | 'terminal' | 'pond';
export interface Thing { id: number; kind: Kind; name: string; x: number; y: number; a: number; shapes: Poly[]; /** Livery for parked jets. */ look?: number }

/** The plane from above, in (forward, left) metres from the main wheels. */
export const PLANE: Record<'body' | 'wingL' | 'wingR' | 'tailL' | 'tailR', Poly> = {
  body: [v(13, 0), v(11.6, 1.2), v(8.5, 1.75), v(-6, 1.75), v(-12.8, 0.5), v(-12.8, -0.5), v(-6, -1.75), v(8.5, -1.75), v(11.6, -1.2)],
  wingL: [v(3.6, 1.6), v(-1.6, 12), v(-3.4, 12), v(-1.8, 1.6)],
  wingR: [v(3.6, -1.6), v(-1.8, -1.6), v(-3.4, -12), v(-1.6, -12)],
  tailL: [v(-8.8, 0.8), v(-11.6, 4.7), v(-12.9, 4.7), v(-11.8, 0.4)],
  tailR: [v(-8.8, -0.8), v(-11.8, -0.4), v(-12.9, -4.7), v(-11.6, -4.7)],
};
export type Part = keyof typeof PLANE | 'tug';
export const TUG = { back: 5.4, half: 1.35 };

export const planeShapes = (at: V, heading: number): Array<[Part, Poly]> => (Object.keys(PLANE) as Array<keyof typeof PLANE>).map((k) => [k, PLANE[k].map((p) => place(p, at, heading))]);
const SIZE: Partial<Record<Kind, [number, number]>> = { catering: [3.6, 1.35], fuel: [4.2, 1.4], bags: [5.6, 0.95], car: [2.2, 1] };

export function shapesOf(kind: Kind, x: number, y: number, a: number): Poly[] {
  if (kind === 'jet') return planeShapes(v(x, y), a).map(([, p]) => p);
  if (kind === 'post') return [round(x, y, 0.35, 8)];
  if (kind === 'terminal') return [box(x, y, 90, 6)];
  if (kind === 'pond') return [box(x, y, 90, 12)];
  const [hx, hy] = SIZE[kind]!;
  return [box(x, y, hx, hy, a)];
}
export interface Level { side: 1 | -1; start: V & { a: number }; goal: V & { a: number }; path: V[]; things: Thing[] }

const DOWN = -Math.PI / 2;
/** One stand. `flight` mirrors it every other time and squeezes the gaps a little after each clean run. */
export function makeLevel(flight: number): Level {
  const side: 1 | -1 = flight % 2 ? -1 : 1, sq = Math.min(1, Math.floor(flight / 2) * 0.35), R = CONFIG.route;
  const things: Thing[] = [];
  const add = (kind: Kind, name: string, x: number, y: number, a: number, look?: number): void => { const t: Thing = { id: things.length, kind, name, x: x * side, y, a: side > 0 ? a : Math.PI - a, shapes: [], look }; t.shapes = shapesOf(kind, t.x, t.y, t.a); things.push(t); };
  add('terminal', 'the terminal', 0, -6, 0);
  add('pond', 'the duck pond', 0, 103, 0);
  add('jet', 'the plane next door', -27.2 + sq * 0.8, 26, DOWN, 1);
  add('post', 'the lamp post', 14.6 - sq * 0.6, 34, 0);
  add('post', 'the lamp post', -5 + sq * 0.6, 74.4 - sq * 0.8, 0);
  add('post', 'the lamp post', 34, 80, 0);
  add('catering', 'the catering truck', 20.5 - sq * 0.8, 45 + sq * 0.6, 1.15);
  add('bags', 'the bag train', -16.6 + sq, 49, 1.45);
  add('car', "the director's new car", 9, 83.6 - sq * 0.8, 0.12);
  add('fuel', 'the fuel truck', 24.5, 15, DOWN);
  add('jet', 'the plane in the queue', 48.5 - sq, 66, Math.PI, 2);
  const path: V[] = [];
  for (let y = 26; y < R.pushOut; y += 1) path.push(v(0, y));
  for (let i = 0; i <= 22; i++) { const a = (i / 22) * (Math.PI / 2); path.push(v(side * R.radius * (1 - Math.cos(a)), R.pushOut + R.radius * Math.sin(a))); }
  for (let x = R.radius + 1; x <= R.targetX; x += 1) path.push(v(side * x, R.pushOut + R.radius));
  return { side, start: { x: 0, y: 26, a: DOWN }, goal: { x: side * R.targetX, y: R.pushOut + R.radius, a: side > 0 ? Math.PI : 0 }, path, things };
}
