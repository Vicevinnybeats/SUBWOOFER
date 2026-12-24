import { CONFIG } from './config';
import { clamp } from './logic/geom';

const I = CONFIG.input;
/** One thumb: hold to push, slide sideways to steer, up for more push, down to brake and pull. */
export class Input {
  steer = 0; push: number | null = null;
  enabled = true;
  onAction: () => void = () => {};
  onFirst: () => void = () => {};
  private id = -1; private x0 = 0; private y0 = 0;
  private readonly keys = new Set<string>(); private keySteer = 0;
  private readonly thumb = document.querySelector<HTMLElement>('#thumb')!; private readonly knob = this.thumb.querySelector('i')!;
  constructor(view: HTMLElement) {
    view.addEventListener('pointerdown', (e) => { this.onFirst(); if (this.id >= 0 || !this.enabled) return; this.id = e.pointerId; this.x0 = e.clientX; this.y0 = e.clientY; try { view.setPointerCapture(e.pointerId); } catch { /* synthetic */ } this.move(e); });
    view.addEventListener('pointermove', (e) => { if (e.pointerId === this.id) this.move(e); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) view.addEventListener(n, (e) => { if ((e as PointerEvent).pointerId === this.id) this.release(); });
    addEventListener('keydown', (e) => { if (e.repeat) { if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault(); return; } this.onFirst(); if (e.code === 'Space' || e.code === 'Enter') { if (!(document.activeElement instanceof HTMLButtonElement)) { e.preventDefault(); this.onAction(); } return; } if (e.code.startsWith('Arrow')) e.preventDefault(); this.keys.add(e.code); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.release(); });
    for (const n of ['contextmenu', 'gesturestart', 'dblclick'] as const) document.addEventListener(n, (e) => e.preventDefault());
    document.addEventListener('touchmove', (e) => { if (!(e.target as Element).closest?.('#report')) e.preventDefault(); }, { passive: false });
  }
  release(): void { this.id = -1; this.push = null; this.steer = 0; this.thumb.hidden = true; }
  private move(e: PointerEvent): void {
    // The base follows a thumb that runs past the end, so turning back is instant.
    let dx = e.clientX - this.x0; if (Math.abs(dx) > I.steerPx + 14) { this.x0 += dx - Math.sign(dx) * (I.steerPx + 14); dx = e.clientX - this.x0; }
    let dy = e.clientY - this.y0; if (dy < -I.throttlePx) { this.y0 += dy + I.throttlePx; dy = -I.throttlePx; } if (dy > 140) { this.y0 += dy - 140; dy = 140; }
    const a = Math.max(0, Math.abs(dx) - I.deadzone) / (I.steerPx - I.deadzone);
    this.steer = Math.sign(dx) * clamp(a) ** 1.15;
    this.push = dy <= 18 ? I.idlePush + (1 - I.idlePush) * clamp((-dy - 18) / (I.throttlePx - 18)) : dy < 58 ? I.idlePush * (1 - (dy - 18) / 40) : -clamp((dy - 58) / 60);
    this.thumb.hidden = false; this.thumb.style.transform = `translate(${this.x0}px, ${this.y0}px)`;
    this.knob.style.transform = `translate(${clamp(dx, -76, 76)}px, ${dy}px)`;
  }
  update(dt: number): void {
    if (!this.enabled) { if (this.id >= 0) this.release(); this.push = null; this.steer = 0; return; }
    if (this.id >= 0) return;
    const k = (...c: string[]): number => (c.some((x) => this.keys.has(x)) ? 1 : 0);
    const want = k('ArrowRight', 'KeyD') - k('ArrowLeft', 'KeyA'), up = k('ArrowUp', 'KeyW'), down = k('ArrowDown', 'KeyS');
    this.keySteer += clamp(want * 0.82 - this.keySteer, -dt * 2.6, dt * 2.6); this.steer = this.keySteer; this.push = down ? -1 : up ? (k('ShiftLeft', 'ShiftRight') ? 1 : 0.7) : null;
  }
}
