import { CONFIG } from '../config';
import { clamp, smoothstep } from '../core/math';

const B = CONFIG.bass;

/** 1 within +/-2 Hz, a smooth fall, ~0 past 12 Hz. */
export function tuningMatch(bassHz: number, buildingHz: number): number {
  const err = Math.abs(bassHz - buildingHz);
  return 1 - smoothstep(B.fullMatchHz, B.zeroMatchHz, err);
}

/** 1 close to the facade, 0 at max range. */
export function distanceFalloff(distance: number): number {
  return 1 - smoothstep(B.fullRange, B.maxRange, distance);
}

/** Taller buildings resonate lower. `spread` (-1..1) adds per-building character. */
export function frequencyForHeight(height: number, spread = 0): number {
  const t = clamp((height - 10) / 85);
  const hz = B.maxHz - 4 - Math.pow(t, 0.62) * (B.maxHz - B.minHz - 8) + spread * 4;
  return Math.round(clamp(hz, B.minHz, B.maxHz));
}

/** Bigger buildings take somewhat longer to excite. */
export function massResistance(volume: number): number {
  return clamp(Math.pow(volume / 9000, 0.28), 0.65, 1.7);
}

export type Stage = 0 | 1 | 2 | 3 | 4;
export function stageFor(energy: number): Stage {
  const s = CONFIG.stages;
  return energy >= s.ready ? 4 : energy >= s.detach ? 3 : energy >= s.glass ? 2 : energy >= s.rattle ? 1 : 0;
}

export interface ResonanceInput { power: number; bassHz: number; distance: number; dt: number }

/** Energy state of one building. */
export class Resonator {
  energy = 0;
  /** Highest stage ever reached: broken glass stays broken. */
  peak: Stage = 0;
  private idle = 0;
  constructor(readonly hz: number, readonly resistance: number) {}

  /** Advances energy. Returns the current gain per second (0 when nothing useful arrives). */
  update(i: ResonanceInput): number {
    const gain = (B.gainPerSecond * i.power * tuningMatch(i.bassHz, this.hz) * distanceFalloff(i.distance)) / this.resistance;
    if (gain > 0.004) {
      this.idle = 0;
      this.add(gain * i.dt);
    } else {
      this.idle += i.dt;
      if (this.idle > B.decayDelay) this.energy = Math.max(0, this.energy - B.decayPerSecond * i.dt);
    }
    return gain;
  }

  add(amount: number): void {
    this.energy = clamp(this.energy + amount);
    const s = stageFor(this.energy);
    if (s > this.peak) this.peak = s;
    this.idle = amount > 0 ? 0 : this.idle;
  }

  get ready(): boolean { return this.energy >= CONFIG.stages.ready; }
}

/** Amplifier heat. Overheating silences the bass for a fixed time. */
export class Amp {
  heat = 0;
  lockout = 0;
  /** Returns the bass power actually delivered (0..1). */
  update(held: boolean, dt: number): number {
    if (this.lockout > 0) {
      this.lockout = Math.max(0, this.lockout - dt);
      this.heat = this.lockout / B.overheatSeconds;
      return 0;
    }
    if (!held) {
      this.heat = Math.max(0, this.heat - B.coolPerSecond * dt);
      return 0;
    }
    this.addHeat(B.heatPerSecond * dt);
    return this.lockout > 0 ? 0 : 1;
  }
  addHeat(h: number): void {
    this.heat += h;
    if (this.heat >= 1) { this.heat = 1; this.lockout = B.overheatSeconds; }
  }
  get overheated(): boolean { return this.lockout > 0; }
}
