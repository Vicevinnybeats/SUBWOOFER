import * as THREE from 'three';
import type { Sound } from '../audio';
import { CONFIG } from '../config';
import type { Game, Options } from '../game';
import type { Input } from '../input';
import { clamp, wrap, type V } from '../logic/geom';
import type { Kind } from '../logic/level';
import { Clock, Ledger, cm, settle } from '../logic/score';
import type { HintKind, Paper, Ui } from '../ui';
import { to3, type Airport, type Bits } from '../world/airport';
import type { PlaneModel } from '../world/models';

export interface Stage { scene: THREE.Scene; cam: THREE.PerspectiveCamera; ui: Ui; input: Input; snd: Sound; opt: Options; port: Airport; game: Game; bits: Bits; plane: PlaneModel; done: (p: Paper, l: Ledger) => void }
/** wide = metres that must fit across a phone screen. tilt: 0 level .. 1 straight down. */
export interface View { at: V; h?: number; yaw: number; wide: number; tilt?: number }
export const NORTH = Math.PI / 2, SOUTH = -Math.PI / 2, WEST = Math.PI, EAST = 0;
/** The plane on its stand. */
export const STAND = { x: 0, y: 26, a: SOUTH };

/** Shared camera for menu and jobs. */
export class Rigged {
  private yaw = 0; private d = 0; private readonly look = new THREE.Vector3(); private readonly q = new THREE.Vector3(); private lift = 0; private side = 0; shake = 0; private t = 0;
  constructor(private readonly s: Pick<Stage, 'cam' | 'port' | 'opt'>) {}
  update(v: View, dt: number, paper: boolean, cut = false): void {
    const c = this.s.cam, k = (x: number): number => (cut ? 1 : 1 - Math.exp(-x * dt)), up = v.tilt ?? 0.62, back = Math.sqrt(1 - up * up), wideScreen = innerWidth >= 900;
    const d = v.wide / (2 * Math.tan((c.fov * Math.PI) / 360) * Math.min(0.92, c.aspect)); this.t += dt;
    if (cut) { this.yaw = v.yaw; this.d = d; } this.yaw += wrap(v.yaw - this.yaw) * k(3); this.d += (d - this.d) * k(3); this.look.lerp(to3(v.at, v.h ?? 1.5, this.q), k(5));
    this.shake = Math.max(0, this.shake - dt * 1.7); const j = this.s.opt.motion ? this.shake * this.shake * 0.8 : 0;
    c.position.set(this.look.x - Math.cos(this.yaw) * this.d * back + Math.sin(this.t * 71) * j, this.look.y + this.d * up + Math.sin(this.t * 83) * j, this.look.z + Math.sin(this.yaw) * this.d * back); c.lookAt(this.look);
    this.lift += ((paper && !wideScreen ? 0.24 : 0) - this.lift) * k(5); this.side += ((paper && wideScreen ? 0.15 : 0) - this.side) * k(5);
    c.setViewOffset(innerWidth, innerHeight, innerWidth * this.side, innerHeight * this.lift, innerWidth, innerHeight); c.updateMatrixWorld(); this.s.port.follow(this.q.set(this.look.x, 0, this.look.z));
  }
}

export abstract class Job {
  readonly root = new THREE.Group(); readonly ledger = new Ledger(); clock = new Clock();
  /** Name on the bill. */
  abstract readonly bill: string; abstract readonly time: number; abstract readonly task: string;
  readonly hint: HintKind = 'hold'; readonly hintText: string = 'Hold'; readonly look: 'rail' | 'pad' | 'none' = 'none';
  /** Surroundings that would be in the way. */
  readonly hide: readonly Kind[] = []; radio = '';
  /** -1 mirrors the whole job across the plane. Jobs are written as if x grows away from the hull; on the stand the plane's left (doors, bridge) is +x and its right (holds, catering, fuel) is -x. */
  readonly flip: 1 | -1 = 1;
  protected t = 0; protected ended = false; private endT = 0; private slow = 1; private endWin = false; private title = ''; private note = ''; private sent = false; private started = false; private readonly eye: Rigged;
  constructor(protected readonly s: Stage, protected readonly lvl: number) { this.eye = new Rigged(s); }

  begin(): void {
    const { s } = this; s.game.park(); for (const b of s.game.bodies) if (this.hide.includes(b.t.kind)) b.g.visible = false;
    this.root.scale.x = this.flip; s.ui.gaugeSide(this.flip < 0); s.scene.add(this.root); this.clock = new Clock(this.time); s.input.look = this.look; s.input.enabled = true; s.input.release(); this.place(s.plane.root, STAND.x, STAND.y, 0, STAND.a);
    this.setup(); s.ui.playing(true); s.ui.say(this.task); s.ui.time(this.clock); s.ui.action(null); s.ui.gap(null); s.ui.gauge(null); s.ui.showHint(true, this.hint, this.hintText); if (this.radio) { s.ui.radio(this.radio); s.snd.play('radio'); }
    this.eye.update(this.framed(), 0, false, true);
  }
  protected abstract setup(): void;
  protected abstract tick(dt: number): void;
  protected abstract view(): View;
  press(): void {}
  tap(_x: number, _y: number): void {}

  update(real: number): void {
    const dt = Math.min(real, 0.05), s = this.s; this.t += dt; s.input.update(dt);
    if (!this.started && (s.input.held || Math.abs(s.input.jx) + Math.abs(s.input.jy) > 0.1 || s.ui.pressed)) { this.started = true; s.ui.showHint(false); }
    if (this.ended) {
      this.endT += dt; const target = !this.endWin && s.opt.motion && this.endT < 1.3 ? 0.16 : 1; this.slow = target < this.slow ? target : Math.min(target, this.slow + dt * 1.6);
      if (!this.sent && this.endT > (this.endWin ? 1.5 : s.opt.motion ? 2.7 : 1.4)) { this.sent = true; s.ui.gauge(null); s.ui.gap(null); s.ui.action(null); s.done({ win: this.endWin, title: this.title, note: this.note, flight: this.lvl }, this.ledger); }
    } else if (this.started || this.runs) { if (this.clock.tick(dt)) this.late(); s.ui.time(this.clock); }
    const g = dt * this.slow, n = Math.max(1, Math.ceil(g / (1 / 60))); for (let i = 0; i < n; i++) this.tick(g / n);
    const p = s.plane; p.beacon.visible = this.t % 1.1 < 0.16; s.bits.update(g); s.port.update(this.t, 1, false); this.eye.update(this.framed(), dt, this.sent); s.snd.tick(this.hum, this.effort, this.creak, this.jet);
  }
  /** Things that move before the first touch keep the clock running too. */
  protected runs = false; protected hum = 0; protected effort = 0; protected creak = 0; protected jet = 0;
  protected late(): void { this.s.ui.radio('Tower: your slot was a minute ago.'); this.s.snd.play('late'); }

  protected win(title: string, note: string): void { if (this.ended) return; settle(this.ledger, this.clock, this.bill, CONFIG.jobPay.base + this.lvl * 100, CONFIG.jobPay.early); this.stop(true, title, note); this.s.snd.play('win'); this.s.ui.say('Done'); this.s.ui.pop('DONE!', '', 'good'); this.buzz(40); }
  protected fail(title: string, note: string, item: string, euro: number): void { if (this.ended) return; this.ledger.add(item, -euro); this.stop(false, title, note); this.eye.shake = 1; this.buzz(180); }
  private stop(w: boolean, title: string, note: string): void { this.ended = true; this.endWin = w; this.title = title; this.note = note; this.hum = this.effort = this.creak = 0; this.s.ui.action(null); this.s.ui.gap(null); this.s.ui.noRing(); this.s.ui.showHint(false); }
  protected bonus(n = 1): void { this.ledger.add('Nice work', CONFIG.jobPay.perfect * n); }
  protected fine(text: string, euro: number, shout: string): void { this.ledger.add(text, -euro); this.s.ui.pop(shout, `−€${euro.toLocaleString('en-US')}`, 'bad', 1); this.buzz(50); }
  protected buzz(ms: number): void { try { navigator.vibrate?.(ms); } catch { /* unsupported */ } }
  protected shake(k: number): void { this.eye.shake = Math.max(this.eye.shake, k); }
  protected place(o: THREE.Object3D, x: number, y: number, h = 0, a?: number): void { o.position.set(x, h, -y); if (a !== undefined) o.rotation.y = a; }
  protected add<T extends THREE.Object3D>(o: T, x: number, y: number, h = 0, a = 0): T { this.place(o, x, y, h, a); this.root.add(o); return o; }
  private readonly pv = new THREE.Vector3();
  protected screen(p: V, h: number): [number, number] { to3(p, h, this.pv).project(this.s.cam); return [(this.pv.x * 0.5 + 0.5) * innerWidth, (0.5 - this.pv.y * 0.5) * innerHeight]; }
  protected gap(d: number, a: V, b: V, h: number): void { if (this.ended || d > 6) { this.s.ui.gap(null); return; } const p = this.screen(this.world(a), h), q = this.screen(this.world(b), h); this.s.ui.gap(Math.max(0.01, d), p[0], p[1], q[0], q[1]); }
  private framed(): View { const w = this.view(); return { ...w, at: this.world(w.at) }; }
  private world(p: V): V { return { x: p.x * this.flip, y: p.y }; }
  protected burst(...[at, h, n, colors, speed, size, o]: Parameters<Bits['burst']>): void { this.s.bits.burst(this.world(at), h, n, colors, speed, size, o?.dir ? { ...o, dir: this.world(o.dir) } : o); }
  protected near(d: number): string { return cm(Math.max(0.01, d)); }
  /** Where a tap lands on the ground. */
  protected ground(x: number, y: number): V { const c = this.s.cam, v = new THREE.Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(c).sub(c.position), k = -c.position.y / v.y; return { x: c.position.x + v.x * k, y: -(c.position.z + v.z * k) }; }
  dispose(): void { this.s.scene.remove(this.root); this.root.traverse((o) => { if (o instanceof THREE.Mesh && !(o as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) o.geometry.dispose(); }); for (const f of this.s.plane.fans) f.scale.setScalar(1); this.s.ui.gauge(null); this.s.ui.gap(null); }
}
export { clamp };
