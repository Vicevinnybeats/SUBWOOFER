import { describe, expect, it } from 'vitest';
import { detectTempo, loopRange } from '../src/logic/tempo';

/** Kick on every beat, hat on the off-beats. */
function track(bpm: number, offset: number, seconds = 24, rate = 22050): Float32Array {
  const x = new Float32Array(seconds * rate), beat = 60 / bpm;
  let s = 1;
  const noise = (): number => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return s / 2147483648; };
  for (let i = 0; i < x.length; i++) {
    const t = i / rate - offset; let v = noise() * 0.01;
    if (t >= 0) { const k = t % beat, h = (t + beat / 2) % beat; v += Math.sin(2 * Math.PI * 55 * k) * Math.exp(-k * 18) + noise() * Math.exp(-h * 60) * 0.25; }
    x[i] = v;
  }
  return x;
}
describe('tempo detection', () => {
  for (const [bpm, offset] of [[150, 0.12], [140, 0.3], [128, 0], [174, 0.2]] as const) it(`finds ${bpm} BPM and the first beat`, () => {
    const r = detectTempo(track(bpm, offset), 22050)!;
    expect(Math.abs(r.bpm - bpm)).toBeLessThan(0.6);
    const beat = 60 / bpm, d = Math.abs(r.offset - (offset % beat));
    expect(Math.min(d, beat - d)).toBeLessThan(0.03);
  });
  it('gives up on silence and very short clips', () => {
    expect(detectTempo(new Float32Array(22050 * 10), 22050)).toBeNull();
    expect(detectTempo(new Float32Array(2000), 22050)).toBeNull();
  });
  it('loops on whole bars', () => {
    const [a, b] = loopRange(61.3, 150, 0.25);
    expect(a).toBe(0.25); expect(((b - a) / 1.6) % 1).toBeCloseTo(0, 6); expect(b).toBeLessThanOrEqual(61.3);
    expect(loopRange(1, 150, 0)).toEqual([0, 1]);
  });
});
