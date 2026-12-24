import { CONFIG } from '../config';
import { clamp } from '../core/math';
import type { Judgement } from './beat';

const S = CONFIG.scoring;

/** Score, combo and statistics for one run. Time is run time in seconds. */
export class Scoring {
  score = 0;
  combo = 1;
  bestChain = 0;
  perfects = 0;
  drops = 0;
  nearMisses = 0;
  buildings = 0;
  props = 0;
  destroyedVolume = 0;
  private lastDestruction = -Infinity;

  constructor(readonly totalVolume: number) {}

  update(now: number): void {
    if (this.combo > 1 && now - this.lastDestruction > S.comboWindow) this.combo = 1;
  }
  /** Fraction of the combo window left, for the HUD. */
  comboLeft(now: number): number {
    return this.combo > 1 ? clamp(1 - (now - this.lastDestruction) / S.comboWindow) : 0;
  }

  private award(points: number): number {
    const p = Math.round(points * this.combo);
    this.score += p;
    return p;
  }
  private destroyed(now: number): void {
    this.update(now);
    this.lastDestruction = now;
    this.combo = Math.min(S.maxCombo, this.combo + S.comboStep);
  }

  /** chain = 1 for the building you dropped, 2 for the first it knocked over, ... */
  building(now: number, volume: number, chain: number, landmark = false): number {
    this.update(now);
    const p = this.award(volume * S.pointsPerCubicMetre + (chain - 1) * S.chainBonus + (landmark ? S.landmarkBonus : 0));
    this.buildings++;
    this.destroyedVolume += volume;
    this.bestChain = Math.max(this.bestChain, chain);
    this.destroyed(now);
    return p;
  }
  prop(now: number, worth = 1): number {
    this.update(now);
    const p = this.award(S.prop * worth);
    this.props++;
    // Props keep a combo alive but do not raise it.
    if (this.combo > 1) this.lastDestruction = now;
    return p;
  }
  drop(j: Judgement): number {
    this.drops++;
    if (j === 'perfect') { this.perfects++; return this.award(S.perfectBonus); }
    return j === 'good' ? this.award(S.goodBonus) : 0;
  }
  nearMiss(): number { this.nearMisses++; return this.award(S.nearMiss); }

  get destroyedShare(): number { return this.totalVolume > 0 ? this.destroyedVolume / this.totalVolume : 0; }
  /** 0..1 toward the win target. */
  get progress(): number { return clamp(this.destroyedShare / CONFIG.run.targetShare); }
}
