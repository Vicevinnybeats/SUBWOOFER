import { CONFIG } from '../config';

const H = CONFIG.hit, P = CONFIG.pay;
export interface Line { text: string; euro: number }
/** Everything that ends up on the paper at the end. Positive earns, negative costs. */
export class Ledger {
  readonly lines: Line[] = [];
  closest = Infinity; closestTo = '';
  misses = 0;
  add(text: string, euro: number): void {
    const same = this.lines.find((l) => l.text === text);
    if (same) same.euro += euro; else this.lines.push({ text, euro });
  }
  get total(): number { return this.lines.reduce((s, l) => s + l.euro, 0); }
  get damage(): number { return this.lines.reduce((s, l) => s + Math.min(0, l.euro), 0); }
}

/** Follows the gap to one obstacle and pays once it was close and is safely behind. */
export class NearMiss {
  private min = Infinity;
  /** Returns the closest gap in metres when a near miss is complete. */
  sample(gap: number, touched: boolean): number | null {
    if (touched) { this.min = -1; return null; }
    if (gap > H.forget) { const m = this.min; this.min = Infinity; return m >= 0 && m < H.nearMiss ? m : null; }
    if (this.min >= 0) this.min = Math.min(this.min, gap);
    return null;
  }
  /** Closest gap so far that would still count, used when the run ends well. */
  finish(): number | null { const m = this.min; this.min = Infinity; return m >= 0 && m < H.nearMiss ? m : null; }
}
export const missPay = (gap: number): number => (gap < H.tight ? P.tight : P.nearMiss);
export const cm = (m: number): string => (m < 1 ? `${Math.max(1, Math.round(m * 100))} cm` : `${m.toFixed(1)} m`);
export const euro = (n: number): string => `${n < 0 ? '−' : ''}€${Math.abs(Math.round(n)).toLocaleString('en-US')}`;

export class Clock {
  constructor(public left: number = CONFIG.clock.departure) {}
  tick(dt: number): boolean { const before = this.left; this.left -= dt; return before > 0 && this.left <= 0; }
  get late(): number { return Math.max(0, -this.left); }
  get text(): string { const s = Math.ceil(Math.abs(this.left) - (this.left < 0 ? 1 : 0)); return `${this.left < 0 ? '+' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
}
/** Pay for a finished pushback. */
export function settle(l: Ledger, c: Clock, what = 'Pushback', base: number = P.base, early: number = P.early): void {
  l.add(what, base);
  if (c.left > 0) l.add('Ahead of the clock', Math.round(c.left) * early);
  else l.add(`${Math.ceil(c.late)} s late`, -Math.ceil(c.late) * CONFIG.clock.latePerSecond);
}
