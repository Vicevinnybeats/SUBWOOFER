import { describe, expect, it } from 'vitest';
import { generateLayout } from '../src/world/layout';
import { planChunks } from '../src/destruction/plan';

describe('district layout', () => {
  const a = generateLayout({ seed: 7 });
  it('is identical for the same seed and different for another', () => {
    expect(JSON.stringify(generateLayout({ seed: 7 }))).toBe(JSON.stringify(a));
    expect(JSON.stringify(generateLayout({ seed: 8 }))).not.toBe(JSON.stringify(a));
  });
  it('has 8+ building types, one landmark and fits the GPU state table', () => {
    expect(new Set(a.buildings.map((b) => b.type)).size).toBeGreaterThanOrEqual(8);
    expect(a.buildings.filter((b) => b.landmark)).toHaveLength(1);
    expect(a.buildings.length).toBeLessThan(160);
    for (const b of a.buildings) { expect(b.hz).toBeGreaterThanOrEqual(35); expect(b.hz).toBeLessThanOrEqual(90); }
  });
  it('never overlaps two buildings', () => {
    for (const p of a.buildings) for (const q of a.buildings) if (p.id < q.id) {
      expect(Math.abs(p.x - q.x) >= p.fx + q.fx - 0.01 || Math.abs(p.z - q.z) >= p.fz + q.fz - 0.01).toBe(true);
    }
  });
});

describe('chunk plans', () => {
  it('tile the full volume with 20..60-ish chunks for every building', () => {
    for (const b of generateLayout({ seed: 3 }).buildings) for (const target of [22, 32, 54]) {
      const c = planChunks(b, target);
      expect(c.length).toBeGreaterThanOrEqual(14);
      expect(c.length).toBeLessThanOrEqual(72);
      expect(c.reduce((s, k) => s + k.sx * k.sy * k.sz, 0)).toBeCloseTo(b.volume, 0);
    }
  });
});
