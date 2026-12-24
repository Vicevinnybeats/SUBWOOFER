import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { RunState } from '../src/logic/run';

describe('run', () => {
  it('ends when time runs out', () => {
    const r = new RunState();
    let last: string[] = [];
    for (let t = 0; t < CONFIG.run.seconds + 1 && !r.outcome; t += 0.5) last = r.tick(0.5, 0.1, 100);
    expect(r.outcome).toBe('time'); expect(last).toContain('over'); expect(r.won).toBe(false);
  });
  it('is won at the destruction target, even with an empty clock', () => {
    const r = new RunState(); r.timeLeft = 0.1;
    r.tick(1, 1, 100);
    expect(r.outcome).toBe('win');
  });
  it('is lost when crushed or wrecked', () => {
    const a = new RunState(); a.crush(); expect(a.outcome).toBe('crushed');
    const b = new RunState(); b.tick(0.1, 0, 0); expect(b.outcome).toBe('wrecked');
  });
  it('wakes the landmark once and needs three perfect drops', () => {
    const r = new RunState();
    expect(r.hitLandmark(true)).toBe(false); expect(r.hits).toBe(0);
    expect(r.tick(0.1, CONFIG.run.landmarkWake, 100)).toContain('awake');
    expect(r.tick(0.1, CONFIG.run.landmarkWake, 100)).not.toContain('awake');
    expect(r.hitLandmark(true)).toBe(false); expect(r.hitLandmark(false)).toBe(false); expect(r.hitLandmark(true)).toBe(false);
    expect(r.hits).toBe(2); expect(r.outcome).toBeNull();
    expect(r.hitLandmark(true)).toBe(true); expect(r.outcome).toBe('landmark'); expect(r.won).toBe(true);
  });
});
