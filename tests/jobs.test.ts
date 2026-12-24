import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Needle, Pump, judge, lean, parked, topples } from '../src/logic/jobs';

const J = CONFIG.jobs;
describe('jobs', () => {
  it('a straight stack stands, a leaning one falls to its side', () => { expect(topples([0, 0.1, -0.1, 0.2], 0.6)).toBe(0); expect(topples([0, 0.7], 0.6)).toBe(1); expect(topples([0, -0.4, -0.9, -1.1], 0.6)).toBe(-1); expect(Math.abs(lean([0, 0.3], 0.6))).toBeCloseTo(0.5); });
  it('fuel dribbles on after letting go', () => { const p = new Pump(); for (let i = 0; i < 60; i++) p.tick(true, 1 / 60); const a = p.litres; for (let i = 0; i < 120; i++) p.tick(false, 1 / 60); expect(p.litres).toBeGreaterThan(a + 20); expect(p.flow).toBe(0); });
  it('judges the fill', () => { expect(judge(600, 640)).toBe('short'); expect(judge(637, 640)).toBe('perfect'); expect(judge(652, 640)).toBe('good'); expect(judge(700, 640)).toBe('spill'); });
  it('the toilet hose bursts only when pushed too long, and can be held in the green', () => {
    const n = new Needle(); for (let i = 0; i < 240; i++) n.tick(true, 1 / 60); expect(n.burst).toBe(true);
    const m = new Needle(); let bad = 0; for (let i = 0; i < 900; i++) { m.tick(m.p + m.v * 0.35 < 0.55, 1 / 60); if (i > 200 && Math.abs(m.p - 0.55) > J.toilet.half) bad++; } expect(bad).toBe(0);
  });
  it('parking', () => { expect(parked(0, 5)).toBe('wait'); expect(parked(0.1, 0.2)).toBe('perfect'); expect(parked(1, 1)).toBe('good'); expect(parked(0, -3)).toBe('past'); });
});
