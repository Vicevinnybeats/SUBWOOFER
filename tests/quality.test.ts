import { describe, expect, it } from 'vitest';
import { QUALITY, ResolutionGovernor, lower, pickQuality } from '../src/logic/quality';

describe('quality', () => {
  it('never starts a phone on High and respects the chunk caps', () => {
    expect(pickQuality({ touch: true, cores: 12, memoryGb: 12, shortSide: 430 })).toBe('medium');
    expect(pickQuality({ touch: true, cores: 4, memoryGb: 4, shortSide: 390 })).toBe('low');
    expect(QUALITY.medium.bodies).toBeLessThanOrEqual(120); expect(QUALITY.high.bodies).toBeLessThanOrEqual(400);
    expect(lower('high')).toBe('medium'); expect(lower('low')).toBe('low');
  });
  it('drops resolution on slow frames, recovers slowly, and reports overload', () => {
    const g = new ResolutionGovernor(30);
    for (let i = 0; i < 200; i++) g.sample(50, 0.05);
    expect(g.scale).toBeCloseTo(0.55); expect(g.overloaded).toBe(false);
    for (let i = 0; i < 300; i++) g.sample(50, 0.05);
    expect(g.overloaded).toBe(true);
    for (let i = 0; i < 4000; i++) g.sample(20, 0.02);
    expect(g.scale).toBeCloseTo(1); expect(g.overloaded).toBe(false);
  });
  it('ignores a single long hitch', () => {
    const g = new ResolutionGovernor(30);
    expect(g.sample(4000, 4)).toBe(false); expect(g.scale).toBe(1);
  });
});
