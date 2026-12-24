export interface V { x: number; y: number }
export type Poly = V[];
export const v = (x: number, y: number): V => ({ x, y });
export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Local (forward, left) to world. Heading 0 looks along +x, y points away from the terminal. */
export const place = (p: V, at: V, heading: number): V => { const c = Math.cos(heading), s = Math.sin(heading); return { x: at.x + p.x * c - p.y * s, y: at.y + p.x * s + p.y * c }; };
export const box = (x: number, y: number, hx: number, hy: number, a = 0): Poly => [v(-hx, -hy), v(hx, -hy), v(hx, hy), v(-hx, hy)].map((p) => place(p, v(x, y), a));
export const round = (x: number, y: number, r: number, n = 10): Poly => Array.from({ length: n }, (_, i) => v(x + Math.cos((i / n) * 6.28319) * r, y + Math.sin((i / n) * 6.28319) * r));

export function overlap(a: Poly, b: Poly): boolean {
  for (const [p, q] of [[a, b], [b, a]] as const) for (let i = 0; i < p.length; i++) {
    const s = p[i]!, e = p[(i + 1) % p.length]!, nx = e.y - s.y, ny = s.x - e.x;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const k of p) { const d = k.x * nx + k.y * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const k of q) { const d = k.x * nx + k.y * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}
const onSegment = (p: V, a: V, b: V): V => { const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)); return v(a.x + dx * t, a.y + dy * t); };
export interface Gap { d: number; a: V; b: V }
/** Shortest gap between two convex shapes, with the point on each. Zero when they touch. */
export function gap(a: Poly, b: Poly): Gap {
  let best: Gap = { d: Infinity, a: a[0]!, b: b[0]! };
  const test = (p: Poly, q: Poly, swap: boolean): void => {
    for (const k of p) for (let i = 0; i < q.length; i++) {
      const c = onSegment(k, q[i]!, q[(i + 1) % q.length]!), d = Math.hypot(c.x - k.x, c.y - k.y);
      if (d < best.d) best = swap ? { d, a: c, b: k } : { d, a: k, b: c };
    }
  };
  test(a, b, false); test(b, a, true);
  if (overlap(a, b)) best.d = 0;
  return best;
}
