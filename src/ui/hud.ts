import { CONFIG } from '../config';
import { clamp } from '../core/math';

const $ = <T extends Element = HTMLElement>(s: string): T => document.querySelector<T>(s)!;

export interface TargetView { x: number; y: number; hz: number; energy: number; match: number; ready: boolean; label: string; beat: number }

/** Writes to the DOM only when something changed. */
export class Hud {
  private readonly root = $('#hud');
  private readonly e = {
    score: $('#score'), combo: $('#combo'), time: $('#time'), goal: $('#goal i'), goalText: $('#goalText'), speed: $('#speed b'), health: $('#health u'), healthBox: $('#health'),
    heat: $('#heat u'), heatBox: $('#heat'), msg: $('#msg'), hint: $('#hint'), target: $('#target'), tHz: $('#tHz'), tState: $('#tState'), tuner: $('#tuner'), notch: $('#notch'),
    thumb: $('#thumb'), hz: $('#hz b'), drop: $('#drop'), bass: $('#bass'), tRing: $<SVGCircleElement>('#tRing'), tBeat: $<SVGCircleElement>('#tBeat'),
  };
  private readonly last = new Map<string, string>();
  private hintTimer = 0;

  show(v: boolean): void { this.root.hidden = !v; }
  private set(key: string, value: string, apply: (v: string) => void): void { if (this.last.get(key) !== value) { this.last.set(key, value); apply(value); } }

  score(n: number): void { this.set('score', Math.round(n).toLocaleString('en-US'), (v) => { this.e.score.textContent = v; }); }
  combo(mult: number, left: number): void {
    this.set('combo', mult > 1 ? `x${mult.toFixed(1)}|${left.toFixed(2)}` : '', (v) => {
      const [m, l] = v.split('|');
      this.e.combo.innerHTML = m ? `${m}<i style="transform:scaleX(${l})"></i>` : '';
    });
  }
  time(seconds: number | null): void {
    const s = seconds === null ? '' : `${Math.floor(Math.ceil(seconds) / 60)}:${String(Math.ceil(seconds) % 60).padStart(2, '0')}`;
    this.set('time', s, (v) => { this.e.time.textContent = v; this.e.time.classList.toggle('low', seconds !== null && seconds <= 30); });
  }
  goal(p: number, text: string): void {
    this.set('goal', p.toFixed(3), (v) => { this.e.goal.style.transform = `scaleX(${v})`; });
    this.set('goalText', text, (v) => { this.e.goalText.textContent = v; });
  }
  speed(ms: number): void { this.set('speed', String(Math.round(Math.abs(ms) * 3.6)), (v) => { this.e.speed.textContent = v; }); }
  health(h: number): void { this.set('health', h.toFixed(2), (v) => { this.e.health.style.transform = `scaleX(${v})`; this.e.healthBox.classList.toggle('hurt', h < 0.35); }); }
  heat(h: number, dead: boolean): void {
    this.set('heat', h.toFixed(2), (v) => { this.e.heat.style.transform = `scaleX(${v})`; });
    this.set('hot', String(dead || h > 0.82), (v) => this.e.heatBox.classList.toggle('hot', v === 'true'));
    this.set('dead', String(dead), (v) => this.e.bass.classList.toggle('dead', v === 'true'));
  }
  tuner(hz: number, targetHz: number | null, match: number, wave: number): void {
    const pos = (f: number): string => `${((1 - (f - CONFIG.bass.minHz) / (CONFIG.bass.maxHz - CONFIG.bass.minHz)) * 100).toFixed(1)}%`;
    this.set('hz', String(Math.round(hz)), (v) => { this.e.hz.textContent = v; });
    this.set('thumb', pos(hz), (v) => { this.e.thumb.style.top = v; });
    this.set('notch', targetHz === null ? '' : pos(targetHz), (v) => { this.e.notch.style.display = v ? '' : 'none'; this.e.notch.style.top = v; });
    this.set('match', String(match > 0.98), (v) => this.e.tuner.classList.toggle('match', v === 'true'));
    this.set('wave', wave.toFixed(1), (v) => this.e.bass.style.setProperty('--wave', v));
  }
  target(t: TargetView | null): void {
    this.set('tVis', String(!!t), (v) => { this.e.target.hidden = v !== 'true'; });
    if (!t) { this.set('dropReady', 'false', () => this.e.drop.classList.remove('ready')); return; }
    this.e.target.style.transform = `translate(${t.x.toFixed(1)}px,${t.y.toFixed(1)}px)`;
    this.set('tHz', String(t.hz), (v) => { this.e.tHz.textContent = v; });
    this.set('tRing', (100 - t.energy * 100).toFixed(1), (v) => { this.e.tRing.style.strokeDashoffset = v; });
    this.set('tState', t.label, (v) => { this.e.tState.textContent = v; });
    this.set('tMatch', String(t.match > 0.98), (v) => this.e.target.classList.toggle('match', v === 'true'));
    this.set('dropReady', String(t.ready), (v) => { this.e.target.classList.toggle('ready', v === 'true'); this.e.drop.classList.toggle('ready', v === 'true'); });
    if (t.ready) {
      // Closes onto the ring exactly on the beat.
      this.e.tBeat.style.transform = `scale(${(1 + (1 - t.beat) * 0.75).toFixed(3)})`;
      this.e.drop.style.setProperty('--beat', t.beat.toFixed(2));
    }
  }
  message(text: string, sub = '', tone: '' | 'gold' | 'bad' = ''): void {
    const m = this.e.msg;
    m.textContent = text;
    if (sub) { const s = document.createElement('small'); s.textContent = sub; m.append(s); }
    m.className = tone; void m.offsetWidth; m.classList.add('show');
    this.busy = 0.95; this.root.classList.add('busy');
  }
  hint(text: string, seconds = 4): void {
    this.set('hint', text, (v) => { if (v) this.e.hint.textContent = v; this.e.hint.classList.toggle('show', !!v); });
    this.hintTimer = clamp(seconds, 0, 60);
  }
  private busy = 0;
  tick(dt: number): void {
    if (this.busy > 0 && (this.busy -= dt) <= 0) this.root.classList.remove('busy');
    if (this.hintTimer > 0 && (this.hintTimer -= dt) <= 0) this.hint('', 0); }
}
