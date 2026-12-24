import type { Ledger } from './logic/score';
import { JOBS, TURNAROUND, type JobId } from './jobs';
import { Rigged, type Job, type Stage } from './jobs/job';
import type { Paper } from './ui';

const KEY = 'plane.best.v1';
type Best = Partial<Record<JobId | 'all', number>>;
/** Menu, picking a job, chaining jobs into a turnaround, remembering the best pay. */
export class App {
  job: Job | null = null; id: JobId | 'menu' = 'menu';
  private best: Best = {}; private readonly lvl: Partial<Record<JobId, number>> = {}; private shift: { i: number; total: number } | null = null; private readonly eye: Rigged; private t = 0;
  constructor(private readonly s: Stage) {
    try { const b: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (b && typeof b === 'object') for (const [k, n] of Object.entries(b)) if (typeof n === 'number' && Number.isFinite(n)) this.best[k as JobId] = n; } catch { /* storage unavailable */ }
    this.eye = new Rigged(s); s.done = (p, l) => this.done(p, l); s.game.onEnd = s.done;
    s.ui.onPick = (id) => { s.snd.start(); s.snd.play('tap'); if (id === 'all') { this.shift = { i: 0, total: 0 }; this.start(TURNAROUND[0]!); } else { this.shift = null; this.start(id as JobId); } };
    s.ui.onMenu = () => { s.snd.play('tap'); this.menu(); };
    s.ui.onAction = s.input.onAction = () => { if (this.id === 'menu') return; if (this.job) this.job.press(); else s.game.act(); };
    s.input.onTap = (x, y) => this.job?.tap(x, y);
    const want = new URLSearchParams(location.search).get('job'); if (JOBS.some((j) => j.id === want)) this.start(want as JobId); else this.menu();
  }
  private clear(): void { this.job?.dispose(); this.job = null; }
  menu(): void { this.clear(); this.shift = null; this.id = 'menu'; this.s.game.park(); this.s.input.enabled = false; this.s.ui.menu(JOBS.map((j) => ({ id: j.id, name: j.name, blurb: j.blurb, best: this.best[j.id] })), this.best.all); this.s.snd.tick(0, 0, 0, 0); this.eye.update(this.orbit(), 0, false, true); }
  private orbit() { return { at: { x: 0, y: 27 }, yaw: 0.9 + this.t * 0.05, wide: 38, tilt: 0.6 }; }
  start(id: JobId): void {
    this.clear(); this.id = id; this.s.ui.menu(null); const e = JOBS.find((j) => j.id === id)!;
    if (e.make) { this.job = new e.make(this.s, Math.min(4, this.lvl[id] ?? 0)); this.job.begin(); } else { this.s.input.enabled = true; this.s.game.reset(); }
  }
  private save(k: JobId | 'all', n: number): void { if (n > (this.best[k] ?? 0)) { this.best[k] = n; try { localStorage.setItem(KEY, JSON.stringify(this.best)); } catch { /* storage unavailable */ } } }
  private done(p: Paper, l: Ledger): void {
    const id = this.id as JobId, ui = this.s.ui, name = JOBS.find((j) => j.id === id)!.name, shift = this.shift; this.s.input.enabled = false; ui.playing(false);
    if (p.win) { this.save(id, l.total); if (id !== 'push') this.lvl[id] = (this.lvl[id] ?? 0) + 1; }
    const redo = (): void => { this.s.snd.play('tap'); this.start(id); };
    if (!shift) { ui.report(p, l, { head: `${name} ${p.flight + 1}`, next: p.win ? 'Next plane' : 'Try again' }); ui.onRetry = redo; return; }
    shift.total += l.total; const last = shift.i === TURNAROUND.length - 1, head = `${name}, ${shift.i + 1} of ${TURNAROUND.length}`;
    if (!p.win) { ui.report(p, l, { head, next: 'Try again', total: shift.total }); ui.onRetry = redo; return; }
    shift.i++; if (last) { this.save('all', shift.total); ui.report({ ...p, title: shift.total > 0 ? 'Turnaround done. You made money!' : 'Turnaround done. You owe us.' }, l, { head, next: 'Another plane', total: shift.total }); ui.onRetry = () => { this.shift = { i: 0, total: 0 }; this.s.snd.play('tap'); this.start(TURNAROUND[0]!); }; return; }
    const next = TURNAROUND[shift.i]!; ui.report(p, l, { head, next: `Next: ${JOBS.find((j) => j.id === next)!.name}`, total: shift.total }); ui.onRetry = () => { this.s.snd.play('tap'); this.start(next); };
  }
  update(real: number): void {
    if (this.id === 'menu') { const dt = Math.min(real, 0.05); this.t += dt; this.eye.update(this.orbit(), dt, false); this.s.port.update(this.t, 1, false); this.s.plane.beacon.visible = this.t % 1.1 < 0.16; }
    else if (this.job) this.job.update(real); else this.s.game.update(real);
  }
}
