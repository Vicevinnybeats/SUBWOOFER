import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { box, gap, overlap, round, wrap } from '../src/logic/geom';
import { makeLevel, planeShapes } from '../src/logic/level';
import { autopilot } from '../src/logic/autopilot';
import { chockBites, chockRing, drift, fairSlope, hitch, newRig, nose, tow } from '../src/logic/tow';

const DOWN = -Math.PI / 2, run = (steer: number, push: number | null, s: number, r = newRig(0, 0, DOWN)) => { let snapped = false; for (let t = 0; t < s && !snapped; t += 1 / 60) snapped = tow(r, steer, push, 1 / 60); return { r, snapped }; };

describe('towing', () => {
  it('pushes straight back when the thumb is centred', () => { const { r } = run(0, 1, 5); expect(r.y).toBeGreaterThan(10); expect(Math.abs(r.x)).toBeLessThan(1e-6); });
  it('tug right: the tug moves right, the nose swings left, the tail goes right', () => {
    const { r } = run(0.45, 0.8, 1.5);
    expect(hitch(r).x).toBeGreaterThan(nose(r).x);
    expect(nose(r).x).toBeLessThan(r.x); run(0.45, 0.8, 3, r); expect(r.x).toBeGreaterThan(1); expect(wrap(r.heading - DOWN)).toBeLessThan(0);
  });
  it('steers the same way mirrored', () => { const a = run(0.4, 0.8, 4).r, b = run(-0.4, 0.8, 4).r; expect(a.x).toBeCloseTo(-b.x, 6); expect(a.y).toBeCloseTo(b.y, 6); });
  it('is heavy: not at full speed after one second, still rolling one second after letting go', () => {
    const { r } = run(0, 1, 1); expect(-r.speed).toBeLessThan(CONFIG.plane.maxPush * 0.5);
    const b = run(0, 1, 6).r; run(0, null, 1, b); expect(-b.speed).toBeGreaterThan(1);
  });
  it('keeps the wheelbase and the bar rigid', () => { const { r } = run(0.6, 0.6, 6); const n = nose(r), h = hitch(r); expect(Math.hypot(n.x - r.x, n.y - r.y)).toBeCloseTo(CONFIG.plane.wheelbase); expect(Math.hypot(h.x - n.x, h.y - n.y)).toBeCloseTo(CONFIG.tug.barLength); });
  it('snaps the bar when full lock meets full speed, not when creeping', () => { expect(run(1, 1, 8).snapped).toBe(true); expect(run(1, 0.25, 8).snapped).toBe(false); expect(run(1, CONFIG.input.idlePush, 8).snapped).toBe(false); });
});

describe('runaway', () => {
  it('always leaves a few seconds before the first hit', () => {
    const l = makeLevel(0), hits = (r: { x: number; y: number; heading: number }): boolean => planeShapes(r, r.heading).some(([, p]) => l.things.some((t) => t.shapes.some((s) => overlap(p, s))));
    for (const y of [28, 40, 50, 58]) for (const a of [0, -0.4, -0.8]) {
      const r = { ...newRig(2, y, DOWN + a), speed: -5, bar: 0.8 }; 
      if (planeShapes(r, r.heading).some(([, p]) => l.things.some((t) => t.shapes.some((s) => gap(p, s).d < 1.2)))) continue;
      const f = fairSlope(r, hits); r.speed = f.speed; let t = 0; while (!hits(r) && t < 10) { drift(r, f.slope, 1 / 60); t += 1 / 60; }
      expect(t, `${y} ${a}`).toBeGreaterThan(1.8);
    }
  });
  it('chocks bite when the ring is on the wheel', () => { const p = CONFIG.runaway.chockPeriod; expect(chockRing(p * 0.82)).toBeCloseTo(1); expect(chockBites(p * 0.82)).toBe(true); expect(chockBites(p * 0.3)).toBe(false); expect(chockBites(p * 1.82)).toBe(true); });
});

describe('clearance', () => {
  it('measures the gap between shapes', () => {
    expect(gap(box(0, 0, 1, 1), box(3.5, 0, 1, 1)).d).toBeCloseTo(1.5); expect(gap(box(0, 0, 1, 1), box(1.5, 0, 1, 1)).d).toBe(0);
    expect(gap(box(0, 0, 1, 1), round(4, 0, 1, 40)).d).toBeCloseTo(2, 2);
    const g = gap(box(0, 0, 1, 1), box(4, 0.2, 1, 0.1)); expect(g.a.x).toBeCloseTo(1); expect(g.b.x).toBeCloseTo(3);
  });
});

describe('level', () => {
  for (const f of [0, 1, 2, 3, 6, 9]) it(`flight ${f} starts clear and can be finished without touching anything`, () => {
    const l = makeLevel(f), clear = (r: { x: number; y: number; heading: number }): number => Math.min(...planeShapes(r, r.heading).flatMap(([, p]) => l.things.flatMap((t) => t.shapes.map((s) => gap(p, s).d))));
    const r = newRig(l.start.x, l.start.y, l.start.a); expect(clear(r)).toBeGreaterThan(1);
    let t = 0, done = false, min = 99;
    for (; t < 70 && !done; t += 1 / 60) { const c = autopilot(r, l); expect(tow(r, c.steer, c.push, 1 / 60)).toBe(false); min = Math.min(min, clear(r)); done = c.done; }
    expect(done).toBe(true); expect(min).toBeGreaterThan(0.3); expect(t).toBeLessThan(CONFIG.clock.departure);
    console.log(`flight ${f}: ${t.toFixed(0)} s, closest ${min.toFixed(2)} m`);
  });
});
