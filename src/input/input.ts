import { CONFIG } from '../config';
import { clamp } from '../core/math';

/**
 * Merges touch, keyboard, wheel and gamepad into one state. Discrete actions are callbacks that carry the
 * event's own timestamp, so drop timing is not quantised to frames.
 */
export class Input {
  steer = 0; throttle = 0; brake = 0; bass = false;
  hz = 60;
  enabled = false;
  onDrop: (perfTime: number) => void = () => {};
  onPause: () => void = () => {};
  onTune: () => void = () => {};
  private readonly keys = new Set<string>();
  private touchSteer = 0;
  private readonly held = { gas: false, brake: false, bass: false };
  private steerId = -1;
  private steerX = 0;
  private sliderId = -1;
  private padDrop = false; private padPause = false; private padBass = false;
  usingTouch = false;

  constructor(private readonly root: HTMLElement) {
    addEventListener('keydown', (e) => this.key(e, true));
    addEventListener('keyup', (e) => this.key(e, false));
    addEventListener('blur', () => this.releaseAll());
    addEventListener('wheel', (e) => { if (this.enabled) { this.tune(this.hz - Math.sign(e.deltaY) * CONFIG.bass.wheelStepHz); e.preventDefault(); } }, { passive: false });
    // No pinch zoom, double-tap zoom, long-press menu or rubber-band scroll while playing.
    for (const t of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart']) document.addEventListener(t, (e) => { if (!(e.target as Partial<HTMLElement>).closest?.('input')) e.preventDefault(); }, { passive: false });
    document.addEventListener('touchmove', (e) => { if (!(e.target as Partial<HTMLElement>).closest?.('.scroll, input')) e.preventDefault(); }, { passive: false });

    this.hold('gas'); this.hold('brake'); this.hold('bass');
    const drop = this.el('drop');
    drop.addEventListener('pointerdown', (e) => { e.preventDefault(); this.usingTouch ||= e.pointerType === 'touch'; drop.classList.add('on'); if (this.enabled) this.onDrop(e.timeStamp); });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) drop.addEventListener(t, () => drop.classList.remove('on'));
    this.el('pause').addEventListener('click', () => this.onPause());
    this.bindSteer(this.el('steer')); this.bindSlider(this.el('tuner'));
  }
  private el(id: string): HTMLElement { return this.root.querySelector<HTMLElement>(`#${id}`)!; }

  private hold(name: 'gas' | 'brake' | 'bass'): void {
    const el = this.el(name), ids = new Set<number>();
    const set = (): void => { this.held[name] = ids.size > 0; el.classList.toggle('on', ids.size > 0); };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); this.usingTouch ||= e.pointerType === 'touch'; try { el.setPointerCapture(e.pointerId); } catch { /* synthetic event */ } ids.add(e.pointerId); set(); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(t, (e) => { ids.delete((e as PointerEvent).pointerId); set(); });
  }
  private bindSteer(el: HTMLElement): void {
    const knob = this.el('knob'), base = this.el('stick');
    const end = (e: PointerEvent): void => { if (e.pointerId !== this.steerId) return; this.steerId = -1; this.touchSteer = 0; knob.style.transform = ''; base.classList.remove('on'); base.style.transform = ''; };
    el.addEventListener('pointerdown', (e) => {
      if (this.steerId !== -1) return;
      e.preventDefault(); this.usingTouch ||= e.pointerType === 'touch'; this.steerId = e.pointerId; this.steerX = e.clientX;
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
      const r = base.getBoundingClientRect(), a = el.getBoundingClientRect();
      // The stick jumps under the thumb, wherever it lands.
      const x = clamp(e.clientX, a.left + r.width / 2, a.right - r.width / 2) - (r.left + r.width / 2), y = clamp(e.clientY, a.top + r.height / 2, a.bottom - r.height / 2) - (r.top + r.height / 2);
      base.style.transform = `translate(${x}px,${y}px)`; base.classList.add('on');
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.steerId) return;
      const d = clamp((e.clientX - this.steerX) / 58, -1, 1);
      this.touchSteer = Math.sign(d) * Math.pow(Math.abs(d), 1.25);
      knob.style.transform = `translateX(${d * 46}px)`;
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(t, end);
  }
  private bindSlider(el: HTMLElement): void {
    const track = this.el('track');
    const move = (e: PointerEvent): void => {
      const r = track.getBoundingClientRect(), k = clamp(1 - (e.clientY - r.top) / r.height);
      this.tune(CONFIG.bass.minHz + k * (CONFIG.bass.maxHz - CONFIG.bass.minHz));
    };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); this.sliderId = e.pointerId; try { el.setPointerCapture(e.pointerId); } catch { /* synthetic event */ } move(e); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === this.sliderId) move(e); });
    for (const t of ['pointerup', 'pointercancel'] as const) el.addEventListener(t, () => { this.sliderId = -1; });
  }

  tune(hz: number): void { this.hz = clamp(hz, CONFIG.bass.minHz, CONFIG.bass.maxHz); this.onTune(); }

  private key(e: KeyboardEvent, down: boolean): void {
    if ((e.target as Partial<HTMLElement>).closest?.('input')) return;
    const k = e.code;
    if (down && !e.repeat) {
      if (k === 'KeyP' || k === 'Escape') this.onPause();
      if (k === 'KeyE' && this.enabled) this.onDrop(e.timeStamp);
    }
    if (down) this.keys.add(k); else this.keys.delete(k);
    if (this.enabled && (k === 'Space' || k.startsWith('Arrow'))) e.preventDefault();
  }
  releaseAll(): void { this.keys.clear(); this.held.gas = this.held.brake = this.held.bass = false; this.touchSteer = 0; }

  update(dt: number): void {
    const k = this.keys, on = (...c: string[]): boolean => c.some((x) => k.has(x));
    let steer = (on('KeyD', 'ArrowRight') ? 1 : 0) - (on('KeyA', 'ArrowLeft') ? 1 : 0);
    let gas = on('KeyW', 'ArrowUp') || this.held.gas ? 1 : 0, brake = on('KeyS', 'ArrowDown') || this.held.brake ? 1 : 0;
    let bass = on('Space') || this.held.bass, tune = (on('KeyR') ? 1 : 0) - (on('KeyQ') ? 1 : 0);
    if (this.touchSteer !== 0) steer = this.touchSteer;
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (pad) {
      const x = pad.axes[0] ?? 0, y = pad.axes[3] ?? 0, b = (i: number): number => pad.buttons[i]?.value ?? 0;
      if (Math.abs(x) > 0.14) steer = Math.sign(x) * Math.pow(Math.abs(x), 1.4);
      gas = Math.max(gas, b(7)); brake = Math.max(brake, b(6));
      this.padBass = b(0) > 0.5; bass ||= this.padBass;
      if (Math.abs(y) > 0.2) tune -= y;
      const d = b(2) > 0.5, p = b(9) > 0.5;
      if (d && !this.padDrop && this.enabled) this.onDrop(performance.now());
      if (p && !this.padPause) this.onPause();
      this.padDrop = d; this.padPause = p;
    }
    if (tune !== 0 && this.enabled) this.tune(this.hz + tune * CONFIG.bass.tuneHzPerSecond * dt);
    this.steer = this.enabled ? steer : 0; this.throttle = this.enabled ? gas : 0; this.brake = this.enabled ? brake : 0; this.bass = this.enabled && bass;
  }
}
