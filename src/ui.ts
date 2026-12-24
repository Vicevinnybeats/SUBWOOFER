import { cm, euro, type Clock, type Ledger } from './logic/score';
import { clamp } from './logic/geom';
import type { Options } from './game';

const $ = <T extends Element = HTMLElement>(s: string): T => document.querySelector<T>(s)!;
export type HintKind = 'slide' | 'hold' | 'tap' | 'stick';
export interface Gauge { p: number; lo?: number; hi?: number; text: string; bad?: boolean }
export interface Row { id: string; name: string; blurb: string; best?: number }
export interface Paper { win: boolean; title: string; note: string; flight: number }
export class Ui {
  private readonly clock = $('#clock'); private readonly task = $('#task'); private readonly radioEl = $('#radio'); private readonly hud = $('#hud'); private readonly pops = $('#pop'); private readonly hint = $('#hint');
  private readonly btn = $<HTMLButtonElement>('#action'); private readonly ringEl = $('#ring'); private readonly label = this.btn.querySelector('b')!; private readonly gapEl = $<SVGElement>('#gap'); private readonly cmEl = $('#cm'); private readonly paper = $('#report');
  private radioT = 0; private c = ''; private missT = 0;
  onAction: () => void = () => {}; onRetry: () => void = () => {};
  onMenu: () => void = () => {}; onPick: (id: string) => void = () => {};
  /** The big button is being held down. */
  pressed = false;
  private readonly menuEl = $('#menu'); private readonly gaugeEl = $('#gauge'); private readonly gaugeText = this.gaugeEl.querySelector('b')!;
  constructor(private readonly o: Options, private readonly changed: () => void) { this.btn.addEventListener('pointerdown', (e) => { e.preventDefault(); this.pressed = true; this.onAction(); }); for (const n of ['pointerup', 'pointercancel', 'blur'] as const) addEventListener(n, () => { this.pressed = false; }); $('#back').addEventListener('click', () => this.onMenu()); this.btn.addEventListener('keydown', (e) => { if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); this.onAction(); } }); }
  time(c: Clock): void { if (this.c !== c.text) { this.clock.textContent = this.c = c.text; this.clock.classList.toggle('late', c.late > 0); } }
  say(t: string): void { if (this.task.textContent !== t) this.task.textContent = t; }
  radio(t: string): void { clearTimeout(this.radioT); this.radioEl.textContent = t; this.radioEl.classList.add('on'); this.radioT = window.setTimeout(() => this.radioEl.classList.remove('on'), 3600); }
  pop(t: string, sub = '', cls = '', sec = 1.25): void { const p = this.pops; p.className = ''; p.innerHTML = ''; p.append(t); if (sub) { const s = document.createElement('small'); s.textContent = sub; p.append(s); } void p.offsetWidth; p.style.setProperty('--d', `${sec}s`); p.className = `go ${cls}`; }
  showHint(on: boolean, kind: HintKind = 'slide', text = 'Hold and slide'): void { this.hint.classList.toggle('off', !on); if (on) { this.hint.dataset.kind = kind; this.hint.querySelector('p')!.textContent = text; } }
  gauge(g: Gauge | null): void { const e = this.gaugeEl; e.hidden = !g; if (!g) return; const c = (n: number): string => clamp(n).toFixed(3); e.style.setProperty('--p', c(g.p)); e.style.setProperty('--lo', c(g.lo ?? 0)); e.style.setProperty('--hi', c(g.hi ?? 0)); e.classList.toggle('bad', !!g.bad); if (this.gaugeText.textContent !== g.text) this.gaugeText.textContent = g.text; }
  gaugeSide(right: boolean): void { this.gaugeEl.classList.toggle('right', right); }
  menu(rows: Row[] | null, turnaround = 0): void {
    this.menuEl.hidden = !rows; $('#back').hidden = !!rows; this.pops.className = ''; if (!rows) return; this.playing(false); this.paper.hidden = true; this.showHint(false); this.gauge(null); this.gap(null); this.action(null);
    const pay = (n?: number): string => (n ? euro(n) : 'New'), cell = (r: Row): string => `<button class="row" data-id="${r.id}"><span><b>${r.name}</b><small>${r.blurb}</small></span><i class="${r.best ? '' : 'new'}">${pay(r.best)}</i></button>`;
    this.menuEl.innerHTML = `<h1>DON'T DROP<br>THE PLANE!</h1><button class="all" data-id="all"><b>Full turnaround</b><small>${turnaround ? `Best ${euro(turnaround)}` : 'Five jobs, one plane, one bill'}</small></button><div class="board"><div class="head"><span>Job</span><span>Best pay</span></div>${rows.map(cell).join('')}</div>`; this.menuEl.scrollTop = 0;
    this.menuEl.querySelectorAll<HTMLElement>('[data-id]').forEach((b) => b.addEventListener('click', () => this.onPick(b.dataset.id!)));
  }
  action(text: string | null, cls = ''): void { this.btn.hidden = !text; if (text && this.label.textContent !== text) this.label.textContent = text; if (performance.now() > this.missT) this.btn.className = cls; }
  missed(): void { this.missT = performance.now() + 220; this.btn.className = 'miss'; }
  ring(p: number, hot: boolean): void { this.ringEl.style.setProperty('--r', String(2.1 - 1.1 * p)); this.ringEl.style.setProperty('--o', p > 0 ? '1' : '0'); if (performance.now() > this.missT) this.btn.className = hot ? 'hot' : ''; }
  noRing(): void { this.ringEl.style.setProperty('--o', '0'); }
  /** Live gap in centimetres, drawn between the two closest points. */
  gap(d: number | null, ax = 0, ay = 0, bx = 0, by = 0): void {
    const o = d === null ? '0' : '1'; this.gapEl.style.opacity = o; this.cmEl.style.opacity = o; if (d === null) return;
    const c = d < 0.5 ? '#d6323a' : d < 1.2 ? '#e8590c' : '#17181c'; this.gapEl.style.setProperty('--c', c); this.cmEl.style.setProperty('--c', c); this.cmEl.textContent = cm(d);
    const l = this.gapEl.querySelector('line')!, [p, q] = this.gapEl.querySelectorAll('circle'); l.setAttribute('x1', `${ax}`); l.setAttribute('y1', `${ay}`); l.setAttribute('x2', `${bx}`); l.setAttribute('y2', `${by}`); p!.setAttribute('cx', `${ax}`); p!.setAttribute('cy', `${ay}`); q!.setAttribute('cx', `${bx}`); q!.setAttribute('cy', `${by}`);
    const s = d < 0.5 ? 1.25 : d < 1.2 ? 1.1 : 0.9; this.cmEl.style.transform = `translate(${clamp((ax + bx) / 2, 56, innerWidth - 56)}px, ${clamp((ay + by) / 2 - 38, 130, innerHeight - 40)}px) translate(-50%, -50%) scale(${s})`;
  }
  playing(on: boolean): void { $('#back').classList.toggle('off', !on); this.hud.classList.toggle('off', !on); if (on) this.paper.hidden = true; }
  report(p: Paper, l: Ledger, x: { head: string; next: string; total?: number }): void {
    const esc = (s: string): string => s.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`), r = this.paper; r.className = p.win ? 'win' : '';
    r.innerHTML = `<header><span>${p.win ? 'Job done' : 'Incident report'}</span><span>${esc(x.head)}</span></header><h1>${esc(p.title)}</h1><p>${esc(p.note)}</p>
      <ul>${l.lines.map((k) => `<li><span>${esc(k.text)}</span><b>${euro(k.euro)}</b></li>`).join('')}</ul><div class="sum"><span>${l.total >= 0 ? 'Your pay' : 'You owe'}</span><b>${euro(Math.abs(l.total))}</b></div>${x.total === undefined ? '' : `<div class="sum all"><span>This turnaround</span><b class="${x.total < 0 ? 'neg' : ''}">${euro(x.total)}</b></div>`}
      <button class="big" id="retry">${esc(x.next)}</button><button class="mid" id="jobs">All jobs</button><div class="sets"><button id="snd"></button><button id="mot"></button></div>`;
    const names = (): void => { $('#snd').textContent = this.o.sound ? 'Sound on' : 'Sound off'; $('#mot').textContent = this.o.motion ? 'Full motion' : 'Reduced motion'; }; names();
    $('#snd').addEventListener('click', () => { this.o.sound = !this.o.sound; names(); this.changed(); }); $('#mot').addEventListener('click', () => { this.o.motion = !this.o.motion; names(); this.changed(); }); $('#retry').addEventListener('click', () => this.onRetry()); $('#jobs').addEventListener('click', () => this.onMenu()); r.hidden = false;
  }
}
