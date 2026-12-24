import { describe, expect, it } from 'vitest';
import { BeatClock, TapTempo, calibrationOffset, judge } from '../src/logic/beat';

describe('judgement windows', () => {
  it('perfect to 60 ms, good to 120 ms, else miss', () => {
    expect(judge(0.06)).toBe('perfect');
    expect(judge(-0.06)).toBe('perfect');
    expect(judge(0.061)).toBe('good');
    expect(judge(-0.12)).toBe('good');
    expect(judge(0.121)).toBe('miss');
  });
});

describe('beat clock', () => {
  const c = new BeatClock(150, 10, 0.05);
  it('has 0.4 s beats at 150 BPM', () => expect(c.beatLength).toBeCloseTo(0.4));
  it('honours start and first-beat offset', () => {
    expect(c.beatAt(10.05)).toBeCloseTo(0);
    expect(c.beatAt(10.45)).toBeCloseTo(1);
  });
  it('reports signed error to the nearest beat', () => {
    expect(c.errorAt(10.45 + 0.03)).toBeCloseTo(0.03);
    expect(c.errorAt(10.45 - 0.03)).toBeCloseTo(-0.03);
  });
  it('judges far into a run without drift', () => {
    const t = 10.05 + 0.4 * 5000;
    expect(c.judgeAt(t + 0.05)).toBe('perfect');
    expect(c.judgeAt(t - 0.1)).toBe('good');
    expect(c.judgeAt(t + 0.2)).toBe('miss');
  });
  it('finds the next beat and subdivision', () => {
    expect(c.nextBeat(10.1)).toBeCloseTo(10.45);
    expect(c.nextBeat(10.1, 4)).toBeCloseTo(10.15);
    expect(c.nextBeat(10.45)).toBeCloseTo(10.45);
  });
  it('counts bars', () => expect(c.bar(10.05 + 0.4 * 9)).toBe(2));
});

describe('tap tempo', () => {
  it('needs four taps and ignores jitter', () => {
    const t = new TapTempo();
    const jitter = [0, 0.01, -0.008, 0.005, -0.01, 0.004, 0, 0.006];
    const out = jitter.map((j, i) => t.tap(i * 0.4 + j));
    expect(out[2]).toBeNull();
    expect(Math.abs(out[7]! - 150)).toBeLessThan(2);
  });
  it('restarts after a pause', () => {
    const t = new TapTempo();
    for (let i = 0; i < 6; i++) t.tap(i * 0.4);
    expect(t.tap(20)).toBeNull();
    expect(t.count).toBe(1);
  });
});

it('calibration averages taps and drops outliers', () => {
  expect(calibrationOffset([])).toBe(0);
  expect(calibrationOffset([0.1, 0.11, 0.09, 0.1, 0.1, 0.1, 0.5, -0.4])).toBeCloseTo(0.1, 2);
});
