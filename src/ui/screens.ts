import { logoSvg } from './logo';
import type { Best } from '../core/storage';
import type { Outcome } from '../logic/run';

const root = (): HTMLElement => document.querySelector<HTMLElement>('#screens')!;
/** Replaces the current screen. `on` maps element ids to click handlers. */
export function screen(html: string, on: Record<string, () => void> = {}): HTMLElement {
  const r = root();
  r.innerHTML = html;
  for (const [id, f] of Object.entries(on)) r.querySelector(`#${id}`)?.addEventListener('click', f);
  const first = r.querySelector<HTMLElement>('[data-focus]');
  if (first && !document.body.classList.contains('touch')) first.focus({ preventScroll: true });
  return r;
}
export function clearScreen(): void { root().innerHTML = ''; }
const n = (v: number): string => Math.round(v).toLocaleString('en-US');

export function titleScreen(best: Best, h: { play(): void; settings(): void }): void {
  screen(`<div class="screen title">${logoSvg()}<div class="foot">
    <div class="side">${best.score ? `Best score<b>${n(best.score)}</b>` : 'The city is empty.<br />Bring it down with bass.'}</div>
    <button class="play" id="play" data-focus>Play</button>
    <div class="side"><button class="link" id="settings">Settings</button></div></div></div>`, { play: h.play, settings: h.settings });
}

export function pauseScreen(h: { resume(): void; restart(): void; settings(): void; quit(): void }): void {
  screen(`<div class="screen dim"><div class="panel"><h2>Paused</h2><div class="col">
    <button class="play" id="resume" data-focus>Resume</button>
    <div class="row"><button class="link" id="settings">Settings</button><button class="link" id="restart">Restart</button><button class="link" id="quit">Quit</button></div></div></div></div>`,
    { resume: h.resume, restart: h.restart, settings: h.settings, quit: h.quit });
}

const ENDINGS: Record<Outcome, [string, string]> = {
  win: ['DISTRICT DOWN', 'You hit the destruction target with time to spare.'],
  landmark: ['OBELISK DOWN', 'Three perfect drops. The landmark is dust.'],
  time: ['OUT OF TIME', 'The city is still standing. Chain bigger drops.'],
  crushed: ['CRUSHED', 'A large chunk landed on the truck. Watch the shadows on the ground.'],
  wrecked: ['TRUCK WRECKED', 'Too much debris. Drop, then drive.'],
};
export interface EndStats { outcome: Outcome; score: number; chain: number; perfects: number; destroyed: number; best: Best; newBest: boolean }
export function endScreen(s: EndStats, h: { again(): void; fresh(): void; quit(): void }): void {
  const [title, line] = ENDINGS[s.outcome], won = s.outcome === 'win' || s.outcome === 'landmark';
  screen(`<div class="screen dim end ${won ? 'won' : 'lost'}" id="end"><div class="panel">
    <h2>${title}</h2><p>${line}</p>
    <div class="score"><b>${n(s.score)}</b><span>${s.newBest ? 'New best score' : `Best ${n(s.best.score)}`}</span></div>
    <dl><div><dt>Biggest chain</dt><dd>${s.chain}</dd></div><div><dt>Perfect drops</dt><dd>${s.perfects}</dd></div><div><dt>Destroyed</dt><dd>${Math.round(s.destroyed * 100)}%</dd></div></dl>
    <div class="row"><button class="play" id="again" data-focus>Play again</button><button class="link" id="fresh">New city</button><button class="link" id="quit">Title</button></div></div></div>`,
    { again: h.again, fresh: h.fresh, quit: h.quit });
}
