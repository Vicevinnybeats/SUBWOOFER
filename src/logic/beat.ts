import { CONFIG } from '../config';

export type Judgement = 'perfect' | 'good' | 'miss';

export function judge(errorSeconds: number): Judgement {
  // Rounded to the microsecond so the window edges are not at the mercy of float noise.
  const ms = Math.round(Math.abs(errorSeconds) * 1e6) / 1000;
  return ms <= CONFIG.drop.perfectMs ? 'perfect' : ms <= CONFIG.drop.goodMs ? 'good' : 'miss';
}

/**
 * Maps AudioContext time to musical time. `start` is the context time at which the
 * track's position 0 sounds; `offset` is where the first beat sits inside the track.
 */
export class BeatClock {
  constructor(public bpm: number = CONFIG.beat.bpm, public start = 0, public offset = 0) {}
  get beatLength(): number { return 60 / this.bpm; }
  /** Fractional beat number at a context time. */
  beatAt(t: number): number { return (t - this.start - this.offset) / this.beatLength; }
  /** Signed seconds to the nearest beat (negative = early). */
  errorAt(t: number): number {
    const b = this.beatAt(t);
    return (b - Math.round(b)) * this.beatLength;
  }
  judgeAt(t: number): Judgement { return judge(this.errorAt(t)); }
  /** 0 right on the beat, rising to 1 just before the next one. */
  phase(t: number): number { const b = this.beatAt(t); return b - Math.floor(b); }
  /** Context time of the first beat (or subdivision) at or after t. */
  nextBeat(t: number, subdivision = 1): number {
    const n = Math.ceil(this.beatAt(t) * subdivision - 1e-9) / subdivision;
    return this.start + this.offset + n * this.beatLength;
  }
  bar(t: number): number { return Math.floor(this.beatAt(t) / CONFIG.beat.beatsPerBar); }
}

/** Median-based tap tempo. Feed it tap times in seconds. */
export class TapTempo {
  private taps: number[] = [];
  tap(t: number): number | null {
    const last = this.taps[this.taps.length - 1];
    if (last !== undefined && t - last > 2.2) this.taps = [];
    this.taps.push(t);
    if (this.taps.length > 12) this.taps.shift();
    if (this.taps.length < 4) return null;
    const gaps: number[] = [];
    for (let i = 1; i < this.taps.length; i++) gaps.push(this.taps[i]! - this.taps[i - 1]!);
    const sorted = [...gaps].sort((a, b) => a - b);
    const mid = sorted[Math.floor(sorted.length / 2)]!;
    const good = gaps.filter((g) => Math.abs(g - mid) < mid * 0.25);
    const mean = good.reduce((a, b) => a + b, 0) / good.length;
    const bpm = 60 / mean;
    return bpm >= 40 && bpm <= 260 ? Math.round(bpm * 10) / 10 : null;
  }
  get count(): number { return this.taps.length; }
  reset(): void { this.taps = []; }
}

/** Average signed error of calibration taps against a click track, trimmed of outliers. */
export function calibrationOffset(errors: readonly number[]): number {
  if (errors.length === 0) return 0;
  const s = [...errors].sort((a, b) => a - b);
  const cut = s.length >= 6 ? Math.floor(s.length / 5) : 0;
  const kept = s.slice(cut, s.length - cut);
  return kept.reduce((a, b) => a + b, 0) / kept.length;
}
