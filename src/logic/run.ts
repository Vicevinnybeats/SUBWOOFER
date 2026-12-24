import { CONFIG } from '../config';

const R = CONFIG.run;
export type Outcome = 'win' | 'landmark' | 'time' | 'crushed' | 'wrecked';
export type RunEvent = 'awake' | 'hurry' | 'over';

/** Clock, goal and landmark of one run. No rendering, no audio. */
export class RunState {
  timeLeft: number = R.seconds;
  elapsed = 0;
  awake = false;
  /** Perfect drops landed on the landmark. */
  hits = 0;
  outcome: Outcome | null = null;
  private hurried = false;

  get won(): boolean { return this.outcome === 'win' || this.outcome === 'landmark'; }

  tick(dt: number, progress: number, health: number): RunEvent[] {
    if (this.outcome) return [];
    const out: RunEvent[] = [];
    this.elapsed += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (!this.awake && progress >= R.landmarkWake) { this.awake = true; out.push('awake'); }
    if (!this.hurried && this.timeLeft <= 30) { this.hurried = true; out.push('hurry'); }
    // A run won in the same instant it would be lost still counts as won.
    if (progress >= 1) this.outcome = 'win';
    else if (health <= 0) this.outcome = 'wrecked';
    else if (this.timeLeft <= 0) this.outcome = 'time';
    if (this.outcome) out.push('over');
    return out;
  }
  crush(): void { this.outcome ??= 'crushed'; }
  /** A drop on the primed landmark. Only perfect ones count; true when it falls. */
  hitLandmark(perfect: boolean): boolean {
    if (!this.awake || this.outcome || !perfect) return false;
    this.hits++;
    if (this.hits < R.landmarkPerfects) return false;
    this.outcome = 'landmark';
    return true;
  }
}
