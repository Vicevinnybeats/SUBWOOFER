import * as THREE from 'three';
import { CONFIG } from '../config';
import { clamp, lerp, v, type V } from '../logic/geom';
import { Needle, Pump, judge, lean, topples } from '../logic/jobs';
import type { Kind } from '../logic/level';
import { Kit, decal, paint } from '../world/kit';
import { FONT, chockModel, crewModel, duckModel, thingModel, toy } from '../world/models';
import { Job, NORTH, WEST, type View } from './job';

const J = CONFIG.jobs, DARK = 0x2a2d34, GLASS = 0x1c2a3a;
const BAGS = [0xe0245e, 0x2b8a3e, 0x7048e8, 0xf08c00, 0x1c7ed6, 0x495057, 0xffd43b], FOOD = [0xf08c00, 0xffe066, 0x2b8a3e, 0xe03131, 0xffffff];
/** A bendy hose between two points: a few fat beads and tubes, rebuilt cheaply by moving parts. */
class Hose {
  readonly g = new THREE.Group(); private readonly b: THREE.Mesh[] = [];
  constructor(color: number, r = 0.2, n = 18) { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5 }), geo = new THREE.SphereGeometry(r, 10, 8); for (let i = 0; i < n; i++) { const k = new THREE.Mesh(geo, m); k.castShadow = true; this.b.push(k); this.g.add(k); } }
  set(a: V & { h: number }, z: V & { h: number }, sag: number, pulse: number, t: number): void { this.b.forEach((m, i) => { const k = i / (this.b.length - 1); m.position.set(lerp(a.x, z.x, k), Math.max(0.2, lerp(a.h, z.h, k) - Math.sin(k * Math.PI) * sag), -lerp(a.y, z.y, k)); m.scale.setScalar(1.25 + pulse * Math.max(0, Math.sin(i * 0.9 - t * 16)) * 0.9); }); }
}
const puddle = (color: number): THREE.Mesh => { const s = new THREE.Shape(); for (let i = 0; i <= 40; i++) { const a = (i / 40) * 6.2832, r = 1 + Math.sin(a * 3 + 1) * 0.13 + Math.sin(a * 5) * 0.08; if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(r, 0); } const m = new THREE.Mesh(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color, roughness: 0.08, transparent: true, opacity: 0.88 })); m.visible = false; m.receiveShadow = true; return m; };

/** Drive up without touching, then drop every suitcase on the pile. */
export class Bags extends Job {
  override readonly flip = -1;
  readonly bill = 'Bags unloaded'; readonly time = J.bags.time; readonly task = 'Drive to the hold'; override readonly hint = 'hold'; override readonly hintText = 'Hold to drive'; override readonly hide: Kind[] = ['post', 'catering', 'fuel'];
  override radio = 'Crew: careful, those are other people’s.';
  private x: number = J.bags.from; private sp = 0; private dock = false; private rig!: THREE.Group; private belt!: THREE.Mesh; private bag: THREE.Mesh | null = null; private bx = 0; private n = 0; private xs: number[] = []; private pile: THREE.Mesh[] = []; private wait = 0; private drop: { m: THREE.Mesh; x: number; h: number; v: number; miss: boolean } | null = null; private tip = 0; private tipA = 0; private wob = 0; private wobV = 0; private readonly tower = new THREE.Group(); private lost = 0; private need = 0; private top = 2.2; private wasHeld = false;
  private readonly cartX = 8.7; private readonly y = 19.5;
  protected setup(): void {
    this.need = J.bags.count + this.lvl; const k = new Kit().box([5, 0.8, 1.8], 0.22, 0x3c6ff0, [2.7, 0.8, 0]).box([1.2, 1.2, 1.5], 0.25, GLASS, [4.4, 1.6, 0]).box([1.4, 0.16, 1.7], 0.06, 0x3c6ff0, [4.4, 2.25, 0]); for (const x of [1, 4.4]) for (const s of [-1, 1]) k.wheel(0.42, 0.3, [x, 0.42, s * 0.85]);
    this.rig = new THREE.Group(); this.rig.add(k.mesh(toy)); this.add(this.rig, this.x, this.y - 0.2);
    this.belt = this.add(new Kit().box([1, 0.22, 1.5], 0.08, 0x34405a, [0.5, 0, 0]).box([1, 0.12, 1.1], 0.05, 0x17181c, [0.5, 0.12, 0]).mesh(toy), 0, this.y);
    this.root.add(new Kit().box([0.1, 1.7, 2.1], 0.04, 0x17181c, [1.72, 2.35, -this.y]).mesh(toy));
    const c = new Kit().box([2.2, 0.22, 2], 0.08, 0xffc400, [0, 0.62, 0]); for (const x of [-0.8, 0.8]) for (const s of [-1, 1]) c.wheel(0.3, 0.22, [x, 0.3, s * 0.85]); this.tower.add(c.mesh(toy)); this.add(this.tower, this.cartX, this.y); this.tower.visible = false;
    this.add(crewModel(0xff7a1a), 13, 17, 0, WEST);
  }
  private suitcase(i: number): THREE.Mesh { const w = 1.5 + (i * 7 % 3) * 0.12; return new Kit().box([w, J.bags.size - 0.03, 1.1], 0.16, BAGS[i % BAGS.length]!, [0, 0, 0]).box([0.14, J.bags.size, 1.14], 0.05, 0xf4f1ea, [-w * 0.27, 0, 0]).box([0.14, J.bags.size, 1.14], 0.05, 0xf4f1ea, [w * 0.27, 0, 0]).mesh(toy); }
  override tap(): void { this.release(); }
  private release(): void { if (this.ended || !this.dock || !this.bag || this.drop || this.bx < 3.2) return; const miss = Math.abs(this.bx - this.cartX - (this.xs.at(-1) ?? 0)) > 1.15; this.drop = { m: this.bag, x: this.bx, h: this.bag.position.y, v: 0, miss }; this.bag = null; this.s.snd.play('tap'); }
  protected tick(dt: number): void {
    const B = J.bags, s = this.s, held = s.input.held && !this.ended; if (held && !this.wasHeld) this.release(); this.wasHeld = held;
    if (!this.dock) {
      this.sp += (held ? B.accel : -B.brake) * dt; this.sp = clamp(this.sp, 0, B.max); if (!this.ended) this.x -= this.sp * dt; this.hum = this.sp / 6; this.effort = held ? 0.6 : 0; const g = this.x - 1.85;
      if (!this.ended) {
        this.gap(g, v(this.x, this.y), v(1.85, this.y), 1.8);
        if (g <= 0) { this.x = 1.9; const sp = this.sp; this.sp = 0; s.snd.play(sp > B.dent ? 'crash' : 'scrape'); if (sp > B.crash) { this.burst(v(1.9, this.y), 2.2, 40, BAGS, 6, 0.8, { up: 8 }); this.fail('The hold is open. All of it.', 'Loading is now much easier.', 'One large new door', 58000); return; } this.fine('Fuselage, kissed', sp > B.dent ? 3200 : 800, 'BONK'); this.shake(0.4); this.ready(0); }
        else if (this.sp < 0.02 && g < B.dock && !held) { this.ready(g); }
      }
    } else if (!this.ended) this.stack(dt);
    this.place(this.rig, this.x, this.y); const bx = this.dock ? 2 : this.x, end = this.dock ? 12 : this.x + 5, h0 = 1.95, h1 = this.dock ? this.top + 0.75 : 2.4; this.place(this.belt, bx, this.y, h0); this.belt.scale.x = Math.hypot(end - bx, h1 - h0); this.belt.rotation.z = Math.atan2(h1 - h0, end - bx);
    if (this.drop) { const d = this.drop; d.v += 20 * dt; d.h -= d.v * dt; const floor = d.miss ? 0.35 : 0.73 + this.xs.length * B.size + B.size / 2; d.m.position.y = d.h; if (d.miss) d.m.rotation.z += dt * 3; if (d.h <= floor) { d.h = floor; d.m.position.y = floor; this.land(d.m, d.x - this.cartX, d.miss); this.drop = null; } }
    const l = lean(this.xs, B.half); this.wobV += (-(this.wob - l * 0.05) * 40 - this.wobV * 2.2) * dt; this.wob += this.wobV * dt;
    if (this.tip) { this.tipA += (1.2 + this.tipA * 5) * dt; this.pile.forEach((m, i) => { if (!m.visible) return; const k = Math.min(1.5, this.tipA) * this.tip, r = 0.73 + (i + 0.5) * B.size; m.position.x = this.xs[i]! + Math.sin(k) * r * 0.9; m.position.y = Math.max(0.3, Math.cos(k) * r); m.rotation.z = -k; if (m.position.y <= 0.32) { m.visible = false; this.burst(v(this.cartX + m.position.x, this.y), 0.7, 5, [BAGS[i % 7]!, 0xffffff, 0xffd43b], 3.4, 0.6, { up: 5 }); s.snd.play('chain'); } }); }
    else this.pile.forEach((m, i) => { m.position.x = this.xs[i]! + this.wob * (i + 1) * 0.55; m.rotation.z = -this.wob * 0.8; });
  }
  private ready(g: number): void { if (this.dock) return; this.dock = true; if (g > 0 && g < 0.35) { this.bonus(3); this.s.ui.pop(this.near(g), 'Lovely parking', 'good', 1); this.s.snd.play('tight'); } this.s.ui.gap(null); this.s.ui.say(`Bag 1 of ${this.need}: tap`); this.s.ui.showHint(true, 'tap', 'Tap to drop'); this.hum = this.effort = 0; this.tower.visible = true; this.wait = 0.8; }
  private stack(dt: number): void {
    const B = J.bags; this.top += (0.73 + this.xs.length * B.size + 0.9 - this.top) * Math.min(1, dt * 4); this.wait -= dt;
    if (!this.bag && !this.drop && this.wait <= 0) { this.bag = this.suitcase(this.n++); this.bx = 2; this.root.add(this.bag); }
    if (this.bag) { this.bx += (B.belt + this.n * B.beltGrow + this.lvl * 0.3) * dt; const k = (this.bx - 2) / 10; this.place(this.bag, this.bx, this.y, lerp(1.95, this.top + 0.75, k) + 0.5); this.bag.rotation.z = this.belt.rotation.z; if (this.bx > 11.9) { this.drop = { m: this.bag, x: this.bx, h: this.bag.position.y, v: 0, miss: true }; this.bag = null; } }
  }
  private land(m: THREE.Mesh, x: number, miss: boolean): void {
    const s = this.s, B = J.bags; this.wait = 0.25;
    if (miss) { this.lost++; s.snd.play('chain'); this.burst(v(this.cartX + x, this.y), 0.6, 12, [0xffffff, 0xffd43b, 0xe0245e], 3.5, 0.4, { up: 5 }); m.visible = false; this.fine('Suitcase, opened early', 450, 'SPLAT'); if (this.lost >= 4) this.fail('All luggage is now lost luggage.', 'The apron looks very festive.', 'Claims, various', 23400); return; }
    this.tower.add(m); m.rotation.set(0, 0, 0); m.position.set(x, 0.73 + (this.xs.length + 0.5) * B.size, 0); this.pile.push(m); this.xs.push(x); this.buzz(20); const off = Math.abs(x - (this.xs.at(-2) ?? 0)); this.wobV += (x > (this.xs.at(-2) ?? 0) ? 1 : -1) * off * 0.5;
    if (off < B.perfect) { s.snd.play('miss'); this.bonus(); s.ui.pop('PERFECT', '', 'good', 0.6); } else s.snd.play('bite'); s.ui.showHint(false); s.ui.say(`Bag ${Math.min(this.need, this.xs.length + 1)} of ${this.need}: tap`);
    const t = topples(this.xs, B.half); if (t) { this.tip = t; s.snd.play('crash'); this.fail('Bags have been sorted by gravity.', 'One suitcase is still rolling.', `${this.xs.length} suitcases, airborne`, this.xs.length * 1900); return; }
    if (this.xs.length >= this.need) this.win(this.lost ? 'Most of the bags made it.' : 'A very tall success.', 'Nobody ask how it gets through the door.');
  }
  protected view(): View { return this.dock ? { at: v(7, this.y), h: 1.6 + Math.max(0, this.top - 2) * 0.6, yaw: NORTH, wide: 14.5 + Math.max(0, this.top - 3) * 0.7, tilt: 0.36 } : { at: v(8.5, this.y - 1), h: 1, yaw: NORTH, wide: 21, tilt: 0.5 }; }
}

/** Hold to pump, let go a little before you think you should. */
export class Fuel extends Job {
  override readonly flip = -1;
  readonly bill = 'Tanks filled'; readonly time = J.fuel.time; readonly task = 'Fill to the line'; override readonly hint = 'hold'; override readonly hintText = 'Hold to pump'; override readonly hide: Kind[] = ['post', 'catering', 'fuel'];
  override radio = 'Captain: just a little, please. Then a lot.';
  private truck!: THREE.Group; private hose = new Hose(0x17181c, 0.17); private pump = new Pump(); private i = 0; private orders: number[] = []; private spill = 0; private pool = puddle(0x8d6bd6); private wait = 0; private big = 0; private topped = false;
  /** One coupling under the right wing feeds every tank. */
  private readonly port = { x: 7.8, y: 25.9, h: 2.2 }; private readonly tanks = ['Wing tanks', 'Main tank', 'Reserve'];
  protected setup(): void { this.truck = this.add(thingModel('fuel'), 9.5, 17.5, 0, 0.25); this.root.add(this.hose.g); this.add(this.pool, 5.5, 19.5, 0.07); this.orders = [420, 760, 560].map((o) => o + Math.round((Math.random() * 160 + this.lvl * 40) / 10) * 10); const c = crewModel(0xff7a1a); this.add(c, 5, 15, 0, WEST); this.label(); }
  private label(): void { this.s.ui.say(`${this.tanks[this.i]}: ${this.orders[this.i]} litres`); }
  protected tick(dt: number): void {
    const s = this.s, held = s.input.held && !this.ended && this.wait <= 0; this.wait -= dt; this.pump.tick(held, dt); const p = this.pump, o = this.orders[Math.min(2, this.i)]!, k = p.flow / J.fuel.max; this.effort = k; this.hum = k * 0.3;
    const port = this.port; this.hose.set({ x: 7.4, y: 18.4, h: 1.5 }, port, 1.2, k, this.t); this.truck.position.y = Math.sin(this.t * 40) * 0.03 * k; this.truck.rotation.z = Math.sin(this.t * 33) * 0.008 * k;
    const over = p.litres - o - J.fuel.over; if (over > 0 && p.flow > 0) { this.spill += p.flow * dt; if (Math.random() < dt * 30) this.burst(port, port.h, 3, [0x8d6bd6, 0xb197fc], 2.5, 0.35, { up: 3, life: 1.5 }); }
    this.big += (Math.sqrt(this.spill) * 0.42 - this.big) * Math.min(1, dt * 3); this.pool.visible = this.big > 0.1; this.pool.scale.setScalar(Math.max(0.01, this.big));
    const span = o * 1.35; s.ui.gauge({ p: p.litres / span, lo: (o - J.fuel.under) / span, hi: (o + J.fuel.over) / span, text: `${Math.round(p.litres)} L`, bad: over > 0 });
    if (this.ended) return;
    if (this.spill > J.fuel.flood) { s.snd.play('splash'); this.burst(port, 2, 70, [0x8d6bd6, 0xb197fc, 0xffd43b], 7, 0.6, { up: 9, life: 2.4 }); this.fail('The plane is now parked in its fuel.', 'Smoking area closed until further notice.', 'Slippery stand, closed', 39000); return; }
    if (!held && p.flow === 0 && p.litres > 0 && this.wait <= 0) {
      const j = judge(p.litres, o); if (j === 'short') { if (!this.topped) { this.topped = true; s.ui.radio('Captain: a bit more.'); } return; }
      this.topped = false; if (j === 'perfect') { this.bonus(3); s.ui.pop('PERFECT', `${Math.round(p.litres)} L`, 'good', 1); s.snd.play('tight'); } else if (j === 'good') { this.bonus(); s.ui.pop('CLOSE ENOUGH', '', 'good', 0.9); s.snd.play('miss'); } else { const e = Math.round((p.litres - o) * 22 / 10) * 10; this.fine('Fuel on the floor', e, 'SPILL'); s.snd.play('scrape'); }
      this.i++; this.wait = 0.9; if (this.i >= 3) { this.wait = 99; this.win(this.spill ? 'Full. So is the floor.' : 'Not a drop wasted.', this.spill ? 'The puddle has been given its own stand number.' : 'The fuel truck driver shed a tear.'); return; } this.pump = new Pump(); this.label();
    }
  }
  protected view(): View { return { at: v(6, 19), h: 1.5, yaw: NORTH, wide: 17, tilt: 0.52 }; }
}

/** Keep the lift level with a door that refuses to stay still. */
export class Catering extends Job {
  override readonly flip = -1;
  readonly bill = 'Dinner loaded'; readonly time = J.catering.time; readonly task = 'Lift the food to the door'; override readonly hint = 'hold'; override readonly hintText = 'Hold up, let go down'; override readonly hide: Kind[] = ['post', 'catering', 'fuel'];
  override radio = 'Cabin: we ordered 212 chicken. Only chicken.';
  private box!: THREE.Group; private h: number = J.catering.low; private v = 0; private legs: THREE.Mesh[] = []; private cart: THREE.Group | null = null; private cx = 0; private level = 0; private n = 0; private strikes = 0; private sill = 2.3; private fall = 0; private readonly y = 17.25; private line!: THREE.Mesh;
  protected setup(): void {
    const k = new Kit().box([7.4, 0.4, 2.2], 0.12, DARK, [0, 0.72, 0]).box([1.9, 1.9, 2.4], 0.3, 0x16a085, [2.9, 1.65, 0]).box([0.5, 0.85, 2.1], 0.2, GLASS, [3.7, 2.05, 0], [0, 0, 0.14]); for (const x of [-2.6, 2.7]) for (const s of [-1, 1]) k.wheel(0.55, 0.4, [x, 0.55, s * 1.08]); this.add(k.mesh(toy), 6.4, this.y);
    this.box = new THREE.Group(); const b = new Kit().box([4.6, 0.2, 2.5], 0.08, 0xf4f1ea, [0, 0.1, 0]).box([4.6, 2.2, 0.16], 0.07, 0xf4f1ea, [0, 1.2, -1.2]).box([4.6, 0.16, 2.5], 0.07, 0xf4f1ea, [0, 2.35, 0]).box([0.16, 2.2, 2.5], 0.07, 0x16a085, [2.25, 1.2, 0]).box([1.1, 0.12, 1.9], 0.05, 0xffd21f, [-2.6, 0.12, 0]); this.box.add(b.mesh(toy)); this.add(this.box, 5.2, this.y);
    const d = decal(paint('chicken', 512, 192, (g) => { g.fillStyle = '#16a085'; g.font = `900 110px ${FONT}`; g.textAlign = 'center'; g.fillText('CHICKEN', 256, 132); }), 3.6, 1.35); d.position.set(0, 1.25, -1.1); d.scale.x = this.flip; this.box.add(d);
    for (const s of [-1, 1]) { const m = this.add(new Kit().box([1, 0.16, 0.16], 0.05, 0x868e96, [0, 0, 0]).mesh(toy), 5.2, this.y); m.userData.s = s; this.legs.push(m); }
    this.line = this.add(new Kit().box([0.5, 0.14, 2.2], 0.06, 0x2ee26b, [0, 0, 0]).box([0.12, 2, 1.9], 0.05, 0x17181c, [-0.2, 1.05, 0]).mesh(toy), 1.95, this.y); this.trolley();
  }
  private trolley(): void { if (this.n >= J.catering.count) { this.cart = null; return; } const g = new THREE.Group(), k = new Kit().box([0.95, 1.25, 1], 0.12, 0xb9c2cc, [0, 0.85, 0]).box([1, 0.2, 1.04], 0.06, 0xe0245e, [0, 1.25, 0]).ball(0.26, 0xc8752d, [-0.15, 1.65, 0.15], [1.3, 0.8, 1]).ball(0.24, 0xc8752d, [0.22, 1.65, -0.2], [1.2, 0.8, 1]); for (const x of [-0.3, 0.3]) for (const s of [-1, 1]) k.wheel(0.12, 0.1, [x, 0.12, s * 0.35]); g.add(k.mesh(toy)); this.cart = this.add(g, 0, this.y); this.cx = 6; this.level = 0; this.fall = 0; this.s.ui.say(`Trolley ${this.n + 1} of ${J.catering.count}`); }
  protected tick(dt: number): void {
    const C = J.catering, s = this.s, held = s.input.held && !this.ended; this.v += ((held ? C.up : C.down) - this.v * C.drag) * dt; this.h += this.v * dt; if (this.h < C.low) { this.h = C.low; this.v = Math.max(0, this.v); } if (this.h > C.high) { this.h = C.high; this.v = Math.min(0, this.v); }
    const bob = this.n ? C.bob + this.lvl * 0.07 : 0.05; this.sill += (2.3 + Math.sin(this.t * 0.95) * bob + Math.sin(this.t * 2.1) * bob * 0.3 - this.sill) * Math.min(1, dt * 3); const p = s.plane; p.tilt.position.y = this.sill - 2.3; this.place(this.line, 1.95, this.y, this.sill); this.place(this.box, 5.2, this.y, this.h);
    this.hum = 0.05; this.effort = held ? 0.8 : 0.1; for (const m of this.legs) { const hh = this.h - 0.9, a = Math.atan2(hh, 3.4) * (m.userData.s as number); m.position.y = 0.9 + hh / 2; m.scale.x = Math.hypot(hh, 3.4); m.rotation.z = a; }
    const off = this.h - this.sill, tol = C.tolerance - this.lvl * 0.025, ok = Math.abs(off) < tol; s.ui.gauge({ p: (this.h - C.low) / (C.high - C.low), lo: (this.sill - tol - C.low) / (C.high - C.low), hi: (this.sill + tol - C.low) / (C.high - C.low), text: ok ? 'LEVEL' : off > 0 ? 'TOO HIGH' : 'TOO LOW', bad: !ok });
    const c = this.cart; if (!c) return;
    if (this.fall) { this.fall += dt * 9; c.position.y = Math.max(0.1, c.position.y - this.fall * dt); c.rotation.z += dt * 4; if (c.position.y <= 0.12) { this.burst(v(2.7, this.y), 0.8, 34, FOOD, 4.5, 0.4, { up: 8 }); s.snd.play('chain'); this.root.remove(c); this.strikes++; this.shake(0.4); if (this.strikes >= C.strikes) { this.cart = null; this.ledger.add('53 chicken dinners', -1300); this.fail('212 chicken dinners are now on the apron.', 'Lunch has been served. To the ducks.', 'Very short menu', 14800); return; } this.fine('53 chicken dinners', 1300, 'DINNER!'); this.trolley(); } return; }
    if (this.ended) return; this.level = ok ? this.level + dt : 0; const rolling = this.cx < 5.4;
    if (rolling || this.level > C.settle) this.cx -= (4.6 / C.roll) * dt; c.position.x = this.cx; c.position.y = this.cx > 2.6 ? this.h + 0.2 : this.sill;
    if (rolling && this.cx > 2 && this.cx < 3.6 && Math.abs(off) > tol * 1.25) { this.fall = 1; c.position.x = 2.7; s.snd.play('scrape'); return; }
    if (this.cx < 1.2) { this.root.remove(c); this.n++; s.snd.play('miss'); this.bonus(); this.buzz(20); if (this.n >= C.count) { this.cart = null; this.win(this.strikes ? 'Dinner is served. Some of it.' : 'Dinner is served.', this.strikes ? 'Rows 1 to 20 are on a diet.' : 'Everyone asked for pasta.'); } else this.trolley(); }
  }
  protected view(): View { return { at: v(4.6, this.y), h: 2.4, yaw: NORTH, wide: 13.5, tilt: 0.34 }; }
}

/** The least popular truck at the airport. */
export class Toilet extends Job {
  readonly bill = 'Toilets emptied'; readonly time = J.toilet.time; readonly task = 'Tap to hook up the hose'; override readonly hint = 'tap'; override readonly hintText = 'Tap when it lines up'; override readonly hide: Kind[] = ['post', 'catering', 'fuel', 'bags'];
  override radio = 'Crew: whatever happens, do not let go.';
  private hose = new Hose(0x2f7fd1, 0.22); private on = false; private ny = 0; private n = new Needle(); private fill = 0; private tank!: THREE.Mesh; private body!: THREE.Group; private leak = 0; private cool = 0; private pool = puddle(0x3f86d8); private big = 0; private jetT = 0; private wasHeld = false; private target!: THREE.Mesh; private grace = 1.6; private readonly port = { x: 0.95, y: 34, h: 2.5 }; private guy = crewModel(0xc6f135);
  protected setup(): void {
    this.body = new THREE.Group(); const k = new Kit().box([6, 0.4, 2.2], 0.12, DARK, [0, 0.75, 0]).box([1.7, 1.8, 2.3], 0.3, 0xf4f1ea, [2.4, 1.6, 0]).box([0.5, 0.8, 2], 0.2, GLASS, [3.1, 2, 0], [0, 0, 0.14]).cyl(1.12, 1.12, 0.3, 0x2456c7, [1.2, 2, 0], [0, 0, Math.PI / 2], 26).cyl(1.12, 1.12, 0.3, 0x2456c7, [-2.7, 2, 0], [0, 0, Math.PI / 2], 26); for (const x of [-1.9, 2.1]) for (const s of [-1, 1]) k.wheel(0.55, 0.4, [x, 0.55, s * 1.08]); this.body.add(k.mesh(toy));
    this.tank = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.02, 1, 26).rotateZ(Math.PI / 2).translate(0.5, 0, 0), new THREE.MeshStandardMaterial({ color: 0x3f86d8, roughness: 0.2 })); this.tank.position.set(-2.6, 2, 0); this.tank.scale.x = 0.01; const glass = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.08, 3.7, 26).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.3 })); glass.position.set(-0.75, 2, 0); this.body.add(this.tank, glass);
    const d = decal(paint('no2', 512, 256, (g) => { g.fillStyle = '#17181c'; g.font = `900 170px ${FONT}`; g.textAlign = 'center'; g.fillText('No. 2', 256, 190); }), 2, 1); d.position.set(2.4, 2.53, 0); d.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); this.body.add(d); this.add(this.body, 6.2, 34, 0, NORTH);
    this.root.add(this.hose.g); this.target = this.add(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.12, 8, 24).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd21f })), this.port.x + 0.05, this.port.y, this.port.h); this.add(this.pool, 2.4, 34, 0.07); this.add(this.guy, 4.2, 38.5, 0, WEST);
  }
  override tap(): void { this.hook(); }
  private hook(): void {
    if (this.on || this.ended || this.cool > 0) return; const s = this.s; this.cool = 0.35;
    if (Math.abs(this.ny) < J.toilet.port - this.lvl * 0.02) { this.on = true; s.snd.play('bite'); s.ui.pop('CLUNK', '', 'good', 0.7); s.ui.say('Keep it in the green'); s.ui.showHint(true, 'hold', 'Hold to pump'); this.target.visible = false; this.n.p = 0.3; } else { this.fine('New paint by the tail', 150, 'CLONK'); s.snd.play('ping'); }
  }
  protected tick(dt: number): void {
    const T = J.toilet, s = this.s, held = s.input.held && !this.ended; this.cool -= dt; if (held && !this.wasHeld) this.hook(); this.wasHeld = held; if (!this.on) this.ny = Math.sin(this.t * T.swing * (1 + this.lvl * 0.1)) * 1.7; else this.ny *= Math.exp(-12 * dt);
    const p = this.n.p; this.hose.set({ x: 5.2, y: 34, h: 1.6 }, { x: this.port.x + (this.on ? 0 : 0.7), y: 34 + this.ny, h: this.port.h }, 0.9 - (this.on ? p * 0.7 : 0), this.on ? p : 0, this.t); this.body.position.y = this.on ? Math.sin(this.t * 37) * 0.03 * p : 0; this.tank.scale.x = Math.max(0.01, this.fill * 3.6); this.guy.position.y = this.ended && this.jetT ? Math.abs(Math.sin(this.t * 13)) * 0.7 : 0; if (this.ended && this.jetT) this.guy.position.x += dt * 4;
    this.pool.visible = this.big > 0.1; this.pool.scale.setScalar(Math.max(0.01, this.big));
    if (this.jetT > 0) { this.jetT += dt; this.big = Math.min(6.5, this.big + dt * 4); if (this.jetT < 2.6) this.burst(this.port, this.port.h, 3, [0x3f86d8, 0x74b2f0, 0xffffff], 3.2, 0.45, { up: 11, dir: v(5, 0), life: 2.2 }); return; }
    if (!this.on || this.ended) return; this.n.tick(held, dt); this.grace -= dt; const c = 0.55 + Math.sin(this.t * 0.75) * (0.13 + this.lvl * 0.02), h = T.half - this.lvl * 0.01, ok = Math.abs(this.n.p - c) < h; if (ok) this.fill = Math.min(1, this.fill + T.fill * dt); this.effort = this.n.p; this.creak = this.n.p;
    s.ui.gauge({ p: this.n.p, lo: c - h, hi: c + h, text: `${Math.round(this.fill * 100)}%`, bad: this.n.p > c + h }); s.ui.say(this.n.p > 0.86 ? 'Too much! Let go!' : ok ? 'Keep it in the green' : this.n.p < c ? 'More pressure' : 'Less pressure'); if (this.grace < 0 && held) s.ui.showHint(false);
    if (this.n.burst) { this.jetT = 0.01; s.snd.play('splash'); this.fail('It is raining. Only here.', 'Everyone agreed never to speak of it.', 'Apron, washed twice', 27500); return; }
    if (this.n.p < T.low && this.grace < 0) { this.leak += dt; this.big = Math.min(3, this.big + dt * 1.2); if (Math.random() < dt * 25) this.burst(this.port, this.port.h, 2, [0x3f86d8, 0x74b2f0], 1.5, 0.35, { up: 1.5, life: 1.2 }); if (this.leak > 1) { this.leak = 0; this.fine('Something dripped', 600, 'EW'); s.snd.play('scrape'); } }
    if (this.fill >= 1) { if (!this.big) this.bonus(8); this.win(this.big ? 'Empty. Do not step there.' : 'Spotless. A true professional.', this.big ? 'The puddle has been roped off.' : 'No one will ever thank you for this.'); }
  }
  protected view(): View { return { at: v(3.6, 34.2), h: 1.9, yaw: WEST, wide: 11.5, tilt: 0.42 }; }
}

interface Walker { m: THREE.Object3D; x: number; y: number; dir: number; sp: number; kind: number; gone: boolean; vy: number }
/** Red light, green light, with a jet engine. */
export class Engine extends Job {
  readonly bill = 'Engines running'; readonly time = J.engine.time; readonly task = 'Start the right engine'; override readonly hint = 'hold'; override readonly hintText = 'Hold for power'; override readonly hide: Kind[] = ['post', 'catering', 'bags', 'jet'];
  override radio = 'Captain: tell me when it is clear. Or do not.';
  private r = 0; private warm = 0; private i = 0; private ws: Walker[] = []; private next = 1.2; private hits = 0; private cone!: THREE.Mesh; private spawned = 0; private calm = 0;
  private get ex(): number { return this.i ? 4.5 : -4.5; }
  protected setup(): void { const s = new THREE.Shape([[-1.1, 0], [1.1, 0], [3.1, 20], [-3.1, 20]].map(([x, y]) => new THREE.Vector2(x, y))); this.cone = this.add(new THREE.Mesh(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd21f, transparent: true, opacity: 0.3, depthWrite: false })), this.ex, 26.5, 0.08); const a = chockModel(); this.add(a, 1.75, 25); this.add(crewModel(0xc6f135), 9, 12, 0, NORTH); }
  private spawn(): void { const k = this.spawned++ % 4, dir = Math.random() < 0.5 ? 1 : -1; let m: THREE.Object3D; if (k === 3) { m = new THREE.Group(); for (let i = 0; i < 3; i++) { const d = duckModel(); d.scale.setScalar(1.3 - i * 0.25); d.position.x = -i * 1.7; m.add(d); } } else { m = crewModel(k === 1 ? 0x7048e8 : 0xff7a1a); const b = new Kit().box([1.1, 0.8, 0.4], 0.14, BAGS[this.spawned % 7]!, [0, 0.55, 0.75]).mesh(toy); m.add(b); if (k === 1) m.add(new Kit().cyl(0.36, 0.36, 0.5, 0x17181c, [0, 2.45, 0]).cyl(0.62, 0.62, 0.07, 0x17181c, [0, 2.2, 0]).mesh(toy)); } const w: Walker = { m, x: this.ex - dir * 10.5, y: 32 + Math.random() * 7, dir, sp: 3.1 + Math.random() * 1.2 + this.lvl * 0.25, kind: k, gone: false, vy: 0 }; this.ws.push(w); this.add(m, w.x, w.y, 0, dir > 0 ? 0 : Math.PI); }
  protected tick(dt: number): void {
    const E = J.engine, s = this.s, held = s.input.held && !this.ended; this.r = clamp(this.r + (held ? E.up : -E.down) * dt, 0, 1); if (this.ended) this.r = 0; this.jet = this.r; const danger = this.r > E.danger; this.next -= dt; this.calm -= dt; if (this.next <= 0 && !this.ended) { this.spawn(); this.next = E.every * (0.75 + Math.random() * 0.6) - this.lvl * 0.15; }
    const near = this.ws.some((w) => !w.gone && Math.abs(w.x - this.ex) < 4.6 && (w.x - this.ex) * w.dir < 2.4);
    for (const w of this.ws) {
      if (w.gone) { w.y += w.vy * dt; w.vy *= Math.exp(-0.8 * dt); const d = w.y - 32; w.m.position.y = Math.max(0, Math.sin(clamp(d / 22) * 3.14) * 5); w.m.rotation.y += dt * 9; w.m.position.z = -w.y; continue; }
      w.x += w.dir * w.sp * dt; this.place(w.m, w.x, w.y, Math.abs(Math.sin(this.t * 9 + w.x)) * 0.18);
      if (danger && !this.ended && this.calm <= 0 && Math.abs(w.x - this.ex) < 1.1 + (w.y - 26.5) * 0.1 + 0.3) { w.gone = true; w.vy = 26; this.hits++; s.snd.play('chain'); if (w.kind === 3) s.snd.play('quack'); this.burst(w, 1.4, 26, w.kind === 3 ? [0xffd43b, 0xffffff] : BAGS, 3, 0.45, { up: 6, dir: v(0, 16) }); this.shake(0.5); this.calm = 0.4; this.fine(['Shirts, in orbit', "Director's hat", 'Laundry, blown dry', 'Duck family, relocated'][w.kind]!, [700, 2500, 900, 1200][w.kind]!, ['WHOOSH', 'THE HAT!', 'WHOOSH', 'QUACK!'][w.kind]!); if (this.hits >= E.strikes) { this.fail('The laundry is now international.', 'Everyone landed softly, in the pond.', 'Apologies, in writing', 9500); return; } }
    }
    this.ws = this.ws.filter((w) => { if (Math.abs(w.x - this.ex) < 24 && w.y < 74) return true; this.root.remove(w.m); return false; });
    s.plane.fans.forEach((f, k) => { const mine = (k === 0) === (this.i === 1); f.rotation.x += dt * (mine ? 2 + this.r * 60 : this.i ? 45 : 1); f.scale.setScalar(1); }); const m = this.cone.material as THREE.MeshBasicMaterial; m.color.set(near ? 0xff3b30 : 0x2ee26b); m.opacity = near ? 0.42 + Math.sin(this.t * 14) * 0.12 : 0.25; this.cone.position.x = this.ex; this.cone.visible = !this.ended;
    s.plane.tilt.position.y = Math.sin(this.t * 50) * 0.02 * this.r; if (danger && Math.random() < dt * 26) this.burst(v(this.ex, 28), 1.3, 1, [0xe9ecef, 0xd6d9de], 0.8, 0.5, { up: 0.4, dir: v(0, 22), puff: true, life: 0.8 });
    if (this.ended) return; if (danger) this.warm = Math.min(1, this.warm + dt / E.warm); s.ui.gauge({ p: this.warm, text: `${Math.round(this.warm * 100)}%`, bad: near && danger }); s.ui.say(near ? danger ? 'LET GO!' : 'Wait, someone is there' : `Clear! Hold: ${this.i ? 'left' : 'right'} engine`);
    if (this.warm >= 1) { if (this.i) { if (!this.hits) this.bonus(8); this.win(this.hits ? 'Both running. Mind the socks.' : 'Two engines, zero complaints.', this.hits ? 'Weather report: light shirts from the south.' : 'The director still has the hat.'); } else { this.i = 1; this.warm = 0; this.r = 0; this.ws.forEach((w) => this.root.remove(w.m)); this.ws = []; this.next = 1; s.snd.play('win'); s.ui.pop('ONE!', '', 'good', 0.8); } }
  }
  protected view(): View { return { at: v(this.ex * 0.75, 29.5), yaw: NORTH, wide: 21, tilt: 0.72 }; }
}
