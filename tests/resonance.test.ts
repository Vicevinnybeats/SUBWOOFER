import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { Amp, Resonator, distanceFalloff, frequencyForHeight, stageFor, tuningMatch } from '../src/logic/resonance';

describe('tuning match', () => {
  it('is full within 2 Hz', () => {
    for (const d of [0, 1, -2, 2]) expect(tuningMatch(50 + d, 50)).toBe(1);
  });
  it('falls smoothly and is near zero past 12 Hz', () => {
    let last = 1;
    for (let d = 2; d <= 12; d += 0.5) {
      const m = tuningMatch(50 + d, 50);
      expect(m).toBeLessThanOrEqual(last);
      expect(last - m).toBeLessThan(0.1);
      last = m;
    }
    expect(tuningMatch(62.1, 50)).toBeLessThan(0.01);
    expect(tuningMatch(35, 90)).toBe(0);
  });
  it('is symmetric', () => expect(tuningMatch(44, 50)).toBeCloseTo(tuningMatch(56, 50)));
});

describe('building frequency', () => {
  it('goes down with height and stays inside 35..90 Hz', () => {
    let last = Infinity;
    for (let h = 8; h < 160; h += 4) {
      const f = frequencyForHeight(h);
      expect(f).toBeLessThanOrEqual(last);
      expect(f).toBeGreaterThanOrEqual(35);
      expect(f).toBeLessThanOrEqual(90);
      last = f;
    }
    expect(frequencyForHeight(10, 1)).toBeLessThanOrEqual(90);
    expect(frequencyForHeight(150, -1)).toBeGreaterThanOrEqual(35);
  });
});

describe('resonator', () => {
  const run = (hz: number, dist: number, secs: number, r = new Resonator(50, 1)) => {
    for (let t = 0; t < secs; t += 1 / 60) r.update({ power: 1, bassHz: hz, distance: dist, dt: 1 / 60 });
    return r;
  };
  it('fills at the configured rate when tuned and close', () => {
    expect(run(50, 5, 1).energy).toBeCloseTo(CONFIG.bass.gainPerSecond, 1);
    expect(run(50, 5, 10).ready).toBe(true);
  });
  it('gains nothing off-tune or out of range', () => {
    expect(run(80, 5, 3).energy).toBe(0);
    expect(run(50, 60, 3).energy).toBe(0);
  });
  it('decays after the bass stops but remembers its peak stage', () => {
    const r = run(50, 5, 2);
    expect(r.peak).toBe(2);
    const e = r.energy;
    for (let t = 0; t < 8; t += 1 / 60) r.update({ power: 0, bassHz: 50, distance: 5, dt: 1 / 60 });
    expect(r.energy).toBeLessThan(e);
    expect(r.peak).toBe(2);
  });
  it('maps energy to stages at 25/50/75/100%', () => {
    expect([0.24, 0.25, 0.5, 0.75, 1].map(stageFor)).toEqual([0, 1, 2, 3, 4]);
  });
  it('falls off with distance', () => {
    expect(distanceFalloff(5)).toBe(1);
    expect(distanceFalloff(30)).toBeLessThan(1);
    expect(distanceFalloff(100)).toBe(0);
  });
});

describe('amp', () => {
  it('overheats, stays silent for 4 seconds, then works again', () => {
    const a = new Amp();
    let t = 0;
    while (a.update(true, 1 / 60) > 0 && t < 60) t += 1 / 60;
    expect(a.overheated).toBe(true);
    let silent = 0;
    while (a.overheated) { expect(a.update(true, 1 / 60)).toBe(0); silent += 1 / 60; }
    expect(silent).toBeCloseTo(CONFIG.bass.overheatSeconds, 1);
    expect(a.update(true, 1 / 60)).toBe(1);
  });
  it('allows at least one full charge of an average building before overheating', () => {
    expect(1 / CONFIG.bass.heatPerSecond).toBeGreaterThan(1 / CONFIG.bass.gainPerSecond);
  });
});
