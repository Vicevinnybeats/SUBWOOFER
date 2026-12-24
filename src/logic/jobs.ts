import { CONFIG } from '../config';
import { clamp } from './geom';

const J = CONFIG.jobs;
/** A stack falls when everything above some bag hangs over that bag's edge. Returns the side, or 0. */
export function topples(xs: readonly number[], half: number): -1 | 0 | 1 {
  for (let i = 0; i < xs.length - 1; i++) {
    const above = xs.slice(i + 1), d = above.reduce((s, x) => s + x, 0) / above.length - xs[i]!;
    if (Math.abs(d) > half) return d > 0 ? 1 : -1;
  }
  return 0;
}
/** 0 steady .. 1 about to fall, for the wobble. */
export const lean = (xs: readonly number[], half: number): number => { let m = 0; for (let i = 0; i < xs.length - 1; i++) { const a = xs.slice(i + 1), d = (a.reduce((s, x) => s + x, 0) / a.length - xs[i]!) / half; if (Math.abs(d) > Math.abs(m)) m = d; } return clamp(m, -1, 1); };

/** Fuel keeps dribbling after you let go: that is the whole joke. */
export class Pump {
  litres = 0; flow = 0;
  tick(held: boolean, dt: number): void { this.flow = held ? Math.min(J.fuel.max, this.flow + J.fuel.ramp * dt) : this.flow * Math.exp(-dt / J.fuel.dribble); if (!held && this.flow < 3) this.flow = 0; this.litres += this.flow * dt; }
}
export type Fill = 'short' | 'perfect' | 'good' | 'spill';
export const judge = (litres: number, target: number): Fill => { const d = litres - target; return d < -J.fuel.under ? 'short' : Math.abs(d) <= J.fuel.perfect ? 'perfect' : d <= J.fuel.over ? 'good' : 'spill'; };

/** A needle with some weight: hold pushes it up, letting go drops it. */
export class Needle {
  p = 0; v = 0; high = 0;
  tick(held: boolean, dt: number): void { this.v += ((held ? 1 : -1) * J.toilet.push - this.v * J.toilet.drag) * dt; this.p += this.v * dt; if (this.p < 0) { this.p = 0; this.v = Math.max(0, this.v); } if (this.p > 1) { this.p = 1; this.v = Math.min(0, this.v); } this.high = this.p > J.toilet.burst ? this.high + dt : 0; }
  get burst(): boolean { return this.high > J.toilet.burstHold; }
}
export const parked = (side: number, along: number): 'wait' | 'perfect' | 'good' | 'past' => (along < -J.marshal.along ? 'past' : along > J.marshal.along ? 'wait' : Math.abs(side) < 0.4 && Math.abs(along) < 0.5 ? 'perfect' : 'good');
