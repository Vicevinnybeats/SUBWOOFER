import * as THREE from 'three';
import { CONFIG } from '../config';
import { box, clamp, lerp, overlap, place, v, wrap, type Poly, type V } from '../logic/geom';
import { parked } from '../logic/jobs';
import { TUG, planeShapes, shapesOf, type Kind } from '../logic/level';
import { Kit } from '../world/kit';
import { crewModel, duckModel, glow, thingModel, toy } from '../world/models';
import { EAST, Job, NORTH, SOUTH, type View } from './job';

const J = CONFIG.jobs, pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!;
const arms = (m: THREE.Group, a: number, b: number): void => { m.getObjectByName('armL')!.rotation.x = a; m.getObjectByName('armR')!.rotation.x = b; };

/** Swipe the nose onto the line, then hold STOP. */
export class Marshal extends Job {
  readonly bill = 'Plane parked'; readonly time = J.marshal.time; readonly task = 'Line up the nose'; override readonly hint = 'slide'; override readonly hintText = 'Slide to guide'; override readonly look = 'rail'; override readonly hide: Kind[] = ['bags', 'catering', 'car'];
  override radio = 'Captain: I can see you. I think.';
  private x = 0; private y = 0; private a = 0; private sp = 0; private still = 0; private readonly me = crewModel(0xc6f135); private seen = false; private flat = 0;
  protected setup(): void { this.runs = true; this.x = (this.lvl % 2 ? 1 : -1) * (4.5 + this.lvl * 0.4); this.y = J.marshal.from; this.sp = J.marshal.speed + this.lvl * J.marshal.grow; this.add(this.me, 0, 7.6, 0, NORTH); this.s.port.bridge.visible = false; for (const b of this.s.game.bodies) if (b.t.kind === 'post' && b.t.y > 60) b.g.visible = false; }
  protected tick(dt: number): void {
    const M = J.marshal, s = this.s, stop = !this.ended && s.ui.pressed || !this.ended && s.input.held && s.input.look === 'none', left = this.y - 26;
    if (!this.ended || this.flat > 0) {
      const steer = this.ended ? 0 : s.input.steer, drift = Math.sin(this.t * 0.8 + this.lvl) * M.wander * (1 + this.lvl * 0.25);
      this.a += (steer * M.turn + drift - this.a) * Math.min(1, dt * 2.6) * clamp(this.sp / 2);
      const want = this.ended ? 0 : stop ? 0 : left < 12 && this.sp < 2.2 ? M.creep : M.speed + this.lvl * M.grow;
      this.sp += clamp(want - this.sp, -(this.ended ? 7 : M.brake) * dt, 0.9 * dt); this.x += Math.sin(this.a) * this.sp * dt; this.y -= Math.cos(this.a) * this.sp * dt;
    }
    this.hum = this.ended ? 0 : this.sp / 8; this.jet = this.ended ? 0 : 0.25;
    this.place(s.plane.root, this.x, this.y, 0, SOUTH + this.a); for (const f of s.plane.fans) f.rotation.x += dt * 9;
    const w = Math.sin(this.t * 6); if (stop) arms(this.me, 0.62, -0.62); else arms(this.me, 0.9 + w * 0.5 - s.input.steer * 0.7, -0.9 - w * 0.5 - s.input.steer * 0.7);
    if (this.ended) return;
    if (!this.seen && left < M.button) { this.seen = true; s.input.release(); s.input.look = 'none'; s.ui.say('Hold to stop'); s.snd.play('ready'); }
    if (this.seen) s.ui.action('STOP', stop ? 'hot' : 'go');
    const n = place(v(13, 0), v(this.x, this.y), SOUTH + this.a); this.gap(Math.abs(n.y - 13), n, v(n.x, 13), 0.4);
    if (Math.abs(this.x) < 6) for (const [, p] of planeShapes(v(this.x, this.y), SOUTH + this.a)) for (const b of s.game.bodies) if (b.g.visible && b.t.kind !== 'terminal' && b.t.kind !== 'pond' && b.t.shapes.some((q) => overlap(p, q))) { s.snd.play('crash'); s.bits.burst(b.t, 2.5, 26, [0xffffff, 0xe0245e, 0xb9bec6], 5, 0.5, { up: 7 }); this.flat = 1; this.fail('He followed your directions exactly.', 'Witnesses say you were waving at a friend.', `Parked on ${b.t.name}`, 96000); return; }
    if (n.y < 0.6) { s.snd.play('crash'); s.bits.burst(v(n.x, 0), 3, 60, [0xcfe8f5, 0x9ccbe6, 0xffffff], 6, 0.45, { up: 7 }); this.fail('Gate 1 now boards from the front.', 'Passengers called it “very convenient”.', 'Terminal window', 72000); return; }
    const k = parked(this.x, left);
    if (this.sp < 0.03 && this.seen && left < 9) this.still += dt; else this.still = 0;
    if (this.still > 0.7 && k !== 'wait') {
      if (k === 'past') { this.ledger.add('Stop line, ignored', -1800); this.win('Parked. Roughly.', 'The stop line is somewhere underneath.'); }
      else if (Math.abs(this.x) > M.side) { this.ledger.add('Parked in two stands', -1200); this.win('Parked at an angle.', 'Artists will study this one.'); }
      else { if (k === 'perfect') this.bonus(6); this.win(k === 'perfect' ? 'Right on the line.' : 'Parked.', `Nose ${this.near(Math.abs(left))} from the line.`); }
    }
  }
  protected view(): View { const near = clamp((this.y - 26) / 45); return { at: v(0, lerp(21, 34, near)), yaw: NORTH, wide: lerp(31, 36, near), tilt: 0.7 }; }
}

/** A long wobbly corridor full of people with opinions. */
export class Bridge extends Job {
  /** Written mirrored: the bridge comes to the left front door, world +x. */
  override readonly flip = -1;
  readonly bill = 'Bridge docked'; readonly time = J.bridge.time; readonly task = 'Bring the bridge to the door'; override readonly hint = 'stick'; override readonly hintText = 'Hold and steer'; override readonly look = 'pad'; override readonly hide: Kind[] = ['fuel', 'bags', 'catering', 'post'];
  override radio = 'Passengers: is this thing safe?';
  private p = v(-17, 7); private vel = v(0, 0); private readonly door = v(-2.45, 17.25); private readonly base = v(-21, -1); private tube!: THREE.Mesh; private inner!: THREE.Mesh; private head!: THREE.Mesh; private wheels!: THREE.Mesh; private cool = 0; private docked = 0; private sway = 0; private swayV = 0; private mark!: THREE.Mesh; private hit = 0;
  protected setup(): void {
    this.s.port.bridge.visible = false; const k = (): Kit => new Kit();
    this.tube = this.add(k().box([1, 2.6, 2.9], 0.12, 0xdfe3e8, [0.5, 0, 0]).box([1, 0.34, 2.96], 0.05, 0x2456c7, [0.5, -0.5, 0]).mesh(toy), 0, 0); this.inner = this.add(k().box([1, 2.2, 2.5], 0.12, 0xb9c2cc, [0.5, 0, 0]).mesh(toy), 0, 0);
    this.head = this.add(k().box([3, 3, 3.6], 0.45, 0x34405a, [-1.7, 0, 0]).box([0.4, 2.6, 3.1], 0.15, 0x17181c, [-0.2, 0, 0]).box([0.8, 0.8, 1], 0.2, 0xffd21f, [-1.6, 1.7, 0]).mesh(toy), 0, 0);
    this.wheels = this.add(k().cyl(0.3, 0.3, 2.6, 0x868e96, [0, 1.7, 0]).wheel(0.55, 0.45, [0, 0.55, -0.7]).wheel(0.55, 0.45, [0, 0.55, 0.7]).mesh(toy), 0, 0);
    this.mark = this.add(new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.14, 8, 28), glow(0x2ee26b)), -1.85, this.door.y, 3.3, 0); this.mark.rotation.y = Math.PI / 2;
    this.add(k().cyl(1.9, 1.9, 6, 0x34405a, [0, 3, 0]).mesh(toy), this.base.x, this.base.y + 1);
  }
  protected tick(dt: number): void {
    const B = J.bridge, s = this.s, i = s.input, k = this.ended ? 0 : 1, ax = (i.jx * this.flip * B.speed * k - this.vel.x) * B.lag, ay = (i.jy * B.speed * k - this.vel.y) * B.lag;
    this.vel.x += ax * dt; this.vel.y += ay * dt; const old = { ...this.p }; this.p.x += this.vel.x * dt; this.p.y += this.vel.y * dt; this.cool -= dt; this.hit -= dt;
    this.p.y = clamp(this.p.y, 3, 19.7); this.p.x = clamp(this.p.x, -26, 2);
    this.swayV += (-this.sway * 26 - this.swayV * 1.1 - ax * 0.24) * dt; this.sway += this.swayV * dt; const sp = Math.hypot(this.vel.x, this.vel.y);
    if (!this.ended) {
      this.hum = 0.15 + sp / 8; this.creak = Math.min(1, Math.abs(this.sway) * 6);
      if (Math.hypot(ax, ay) > B.bump - this.lvl * 0.25 && this.cool <= 0 && sp > 0.6) { this.cool = 1.7; this.ledger.add('Coffee, spilled on passengers', -90); s.ui.radio(pick(['Passenger: my coffee!', 'Passenger: I want to speak to the bridge.', 'Passenger: is this a ride?', 'Passenger: we were fine at the gate.'])); s.snd.play('radio'); }
      const d = Math.hypot(this.p.x - this.door.x, this.p.y - this.door.y); this.gap(d, this.p, this.door, 3.3);
      if (this.p.x > -1.8 && this.p.y > 13.4 && this.p.y < 35) {
        const speed = Math.max(0, this.vel.x); this.p = old; this.vel.x *= -0.3;
        if (speed > B.dent * 1.8) { s.snd.play('crash'); this.burst(this.p, 3.4, 24, [0xffffff, 0xe0245e, 0x34405a], 4, 0.45, { up: 6 }); this.fail('The plane now has two front doors.', 'Boarding will be twice as fast.', 'One extra door', 64000); return; }
        if (speed > 0.8 && this.hit <= 0) { this.hit = 1.5; this.shake(0.4); s.snd.play('scrape'); this.fine('Dent by the door', 2400, 'BONK'); }
      }
      const ok = d < B.radius && sp < B.slow; this.docked = ok ? this.docked + dt : 0; (this.mark.material as THREE.MeshBasicMaterial).color.set(d < B.radius ? 0x2ee26b : 0xffd21f); s.ui.say(d < B.radius ? 'Hold it there' : d < 5 ? 'Gently now' : this.task);
      if (this.docked > 0.55) { if (this.ledger.damage === 0) this.bonus(6); this.mark.visible = false; this.win(this.ledger.damage === 0 ? 'Smooth as butter.' : 'Everybody is on. Mostly calm.', this.ledger.damage === 0 ? 'Not one coffee was lost.' : 'The survivors have formed a support group.'); }
    }
    const a = Math.atan2(this.p.y - this.base.y, this.p.x - this.base.x), len = Math.hypot(this.p.x - this.base.x, this.p.y - this.base.y), h = 3.35 + this.sway * 0.5;
    this.place(this.tube, this.base.x, this.base.y, 3.4, a); this.tube.scale.x = len * 0.55; this.tube.rotation.x = this.sway * 0.25; const m = place(v(len * 0.5, 0), this.base, a); this.place(this.inner, m.x, m.y, 3.38, a); this.inner.scale.x = len * 0.5 - 1.5; this.inner.rotation.x = this.sway * 0.7;
    this.place(this.head, this.p.x, this.p.y, h, a * (1 - clamp(1 - (this.door.x - this.p.x) / 6))); this.head.rotation.x = this.sway; const w = place(v(len - 4.4, 0), this.base, a); this.place(this.wheels, w.x, w.y, 0, a); this.mark.scale.setScalar(1 + Math.sin(this.t * 6) * 0.06);
  }
  protected view(): View { return { at: v(-6.5, 15), yaw: NORTH, wide: 29, tilt: 0.74 }; }
}

interface Duck { m: THREE.Mesh; x: number; y: number; vx: number; vy: number; a: number; hop: number; home: number }
/** Tap the ground to honk there. Ducks leave in the other direction. */
export class Birds extends Job {
  readonly bill = 'Taxiway kept clear'; readonly time = J.birds.time; readonly task = 'Tap to honk ducks away'; override readonly hint = 'tap'; override readonly hintText = 'Tap near the ducks'; override readonly hide: Kind[] = ['jet', 'post', 'catering'];
  override radio = 'Captain: there are ducks. Why are there ducks?';
  private x = -62; private sp = 0; private ducks: Duck[] = []; private rings: Array<{ m: THREE.Mesh; t: number }> = []; private cool = 0; private wait = 0; private stops = 0; private honks = 0;
  protected setup(): void {
    this.runs = true; const n = J.birds.ducks + this.lvl * 3;
    for (let i = 0; i < n; i++) { const m = duckModel(); m.scale.setScalar(1.7); const d: Duck = { m, x: -34 + (i / n) * 92 + Math.random() * 4, y: 66 + (Math.random() - 0.5) * 13, vx: 0, vy: 0, a: Math.random() * 6, hop: 0, home: 66 + (Math.random() - 0.5) * 7 }; this.ducks.push(d); this.add(m, d.x, d.y); }
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd21f, transparent: true, depthWrite: false })); m.visible = false; this.rings.push({ m, t: 9 }); this.add(m, 0, 0, 0.12); }
  }
  override press(): void { let b: Duck | null = null, m = 1e9; for (const d of this.ducks) { const k = Math.abs(d.y - 66) < J.birds.lane + 2 && d.x > this.x + 8 ? d.x : 1e9; if (k < m) { m = k; b = d; } } if (b) this.honk(v(b.x - 2, b.y + (b.y > 66 ? -2 : 2))); }
  override tap(x: number, y: number): void { this.honk(this.ground(x, y)); }
  private honk(p: V): void {
    if (this.ended || this.cool > 0) return; this.cool = J.birds.cooldown; const r = this.rings[this.honks++ % 4]!; r.t = 0; this.place(r.m, p.x, p.y, 0.12); this.s.snd.play('honk'); let any = false;
    for (const d of this.ducks) { const dx = d.x - p.x, dy = d.y - p.y, l = Math.hypot(dx, dy); if (l > J.birds.blast) continue; any = true; const k = J.birds.flee * (1.15 - l / J.birds.blast * 0.6) / Math.max(l, 0.3); d.vx = dx * k; d.vy = dy * k; d.hop = 1; d.home = d.y + d.vy * 0.5; }
    if (any) this.s.snd.play('quack');
  }
  protected tick(dt: number): void {
    const B = J.birds, s = this.s; this.cool -= dt; this.wait -= dt; const nose = this.x + 13; let block = false;
    for (const d of this.ducks) {
      const f = Math.exp(-2.2 * dt); d.vx *= f; d.vy *= f; d.hop = Math.max(0, d.hop - dt * 1.1);
      if (d.hop <= 0) { d.home += (66 - d.home) * dt * 0.12; d.y += clamp(d.home - d.y, -1, 1) * dt * 1.1; d.x += Math.sin(this.t * 0.7 + d.m.id) * dt * 0.7; d.a += Math.sin(this.t + d.m.id) * dt; } else d.a = Math.atan2(d.vy, d.vx);
      d.x += d.vx * dt; d.y = clamp(d.y + d.vy * dt, 44, 88); if (d.x > nose - 1 && d.x < nose + B.ahead && Math.abs(d.y - 66) < B.lane) block = true;
      if (d.x < nose && d.x > this.x - 14 && Math.abs(d.y - 66) < 3) d.y += (d.y > 66 ? 1 : -1) * dt * 6;
      this.place(d.m, d.x, d.y, d.hop > 0 ? Math.abs(Math.sin(this.t * 16 + d.m.id)) * 1.3 * d.hop + 0.05 : 0.05 + Math.abs(Math.sin(this.t * 7 + d.m.id)) * 0.08, d.a);
    }
    for (const r of this.rings) { r.t += dt; r.m.visible = r.t < 0.5; r.m.scale.setScalar(0.5 + clamp(r.t / 0.35) * B.blast); (r.m.material as THREE.MeshBasicMaterial).opacity = 1 - r.t / 0.5; }
    if (!this.ended && block && this.wait <= 0 && this.sp > 0.5) { this.stops++; this.wait = B.wait; this.sp = 0; s.snd.play('scrape'); this.shake(0.45); this.fine('Emergency duck stop', 900, 'DUCK!'); if (this.stops >= B.strikes) this.fail('Flight cancelled. The ducks have the runway.', 'They have elected a leader.', 'Negotiations with ducks', 12500); }
    const go = !this.ended && !block && this.wait <= 0 || this.ended && this.stops < B.strikes; this.sp += clamp((go ? B.speed + this.lvl * 0.5 : 0) - this.sp, -9 * dt, 3 * dt); this.x += this.sp * dt; this.hum = this.sp / 8; this.jet = 0.3;
    this.place(s.plane.root, this.x, 66, 0, EAST); for (const f of s.plane.fans) f.rotation.x += dt * 20;
    if (!this.ended) { s.ui.say(block ? 'Blocked! Honk!' : this.task); if (this.x > 46) { if (!this.stops) this.bonus(8); this.win(this.stops ? 'Cleared for take-off.' : 'Not a feather out of place.', `${this.honks} honks. The ducks have filed a noise complaint.`); } }
  }
  protected view(): View { return { at: v(this.x + 21, 66), yaw: EAST, wide: 30, tilt: 0.78 }; }
}

interface Mover { g: THREE.Group; x: number; y: number; a: number; v: number; lo: number; hi: number; wait: number }
/** Someone's bag is on the wrong plane. Drive fast, corner gently. */
export class Suitcase extends Job {
  readonly bill = 'Suitcase delivered'; readonly time = J.suitcase.time; readonly task = 'Pick up the lost suitcase'; override readonly hint = 'stick'; override readonly hintText = 'Hold and drive'; override readonly look = 'pad'; override readonly hide: Kind[] = ['bags'];
  override radio = 'Passenger: that is my bag. On the ground. There.';
  private p = v(-9.2, 5); private a = NORTH; private sp = 0; private carry = false; private leg = 0; private slip = 0; private bump = 0; private drops = 0; private bag!: THREE.Mesh; private at = v(-9, 47); private arrow!: THREE.Mesh; private ring!: THREE.Mesh; private movers: Mover[] = []; private fly = 0;
  /** Baggage doors: the right side of each plane. */
  private readonly goals = [v(40.5, 71.5), v(-32, 19)];
  protected setup(): void {
    const s = this.s, k = new Kit(); this.bag = this.add(k.box([1.5, 1.25, 0.75], 0.22, 0xff4d8d, [0, 0.62, 0]).box([1.54, 0.16, 0.79], 0.05, 0xffd21f, [0, 0.62, 0]).box([0.5, 0.2, 0.16], 0.06, 0x2a2d34, [0, 1.32, 0]).mesh(toy), this.at.x, this.at.y);
    const sh = new THREE.Shape([[2.2, 0], [0, 1.5], [0, 0.6], [-1.6, 0.6], [-1.6, -0.6], [0, -0.6], [0, -1.5]].map(([x, y]) => new THREE.Vector2(x, y))); this.arrow = this.add(new THREE.Mesh(new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), glow(0xffd21f)), 0, 0, 5); (this.arrow.material as THREE.MeshBasicMaterial).depthTest = false; this.arrow.renderOrder = 5;
    this.ring = this.add(new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2ee26b, transparent: true, opacity: 0.9, depthWrite: false })), 0, 0, 0.1); this.ring.scale.setScalar(J.suitcase.reach);
    const m = (kind: string, x: number, y: number, a: number, vel: number, lo: number, hi: number): void => { const g = thingModel(kind); this.add(g, x, y, 0, a); this.movers.push({ g, x, y, a, v: vel, lo, hi, wait: 0 }); }; m('bags', -20, 56, 0, 5 + this.lvl * 0.6, -45, 45); m('fuel', 40, 77.5, Math.PI, 4.5 + this.lvl * 0.6, -45, 45); if (this.lvl) m('bags', 30, 48, Math.PI, 6, -30, 38);
    s.game.tug.root.visible = true;
  }
  private solid(): Poly[] { const out: Poly[] = planeShapes(v(0, 26), SOUTH).filter(([k]) => k === 'body').map(([, p]) => p); for (const x of [-4.5, 4.5]) out.push(box(x, 23, 0.9, 1.8)); for (const b of this.s.game.bodies) if (b.g.visible || b.t.kind === 'terminal' || b.t.kind === 'pond') out.push(...(b.t.kind === 'jet' ? [b.t.shapes[0]!] : b.t.shapes)); for (const m of this.movers) out.push(...shapesOf(m.v > 5 ? 'bags' : 'fuel', m.x, m.y, m.a)); return out; }
  private rect(): Poly { return box(this.p.x, this.p.y, TUG.back / 2, TUG.half, this.a); }
  private drop(vx: number, vy: number, why: string): void { if (!this.carry) return; this.carry = false; this.drops++; this.fly = 0.7; this.at = v(clamp(this.p.x + vx, -44, 46), clamp(this.p.y + vy, 3, 80)); for (let i = 0; i < 8 && this.solid().some((q) => overlap(q, box(this.at.x, this.at.y, 1, 1))); i++) this.at = v(lerp(this.at.x, this.p.x, 0.4), lerp(this.at.y, this.p.y, 0.4)); this.fine('Suitcase, dropped', 350, why); this.s.snd.play('chain'); }
  protected tick(dt: number): void {
    const S = J.suitcase, s = this.s, i = s.input, m = this.ended ? 0 : Math.hypot(i.jx, i.jy); this.bump -= dt; this.fly -= dt;
    for (const o of this.movers) { const near = Math.hypot(o.x + Math.cos(o.a) * 6 - this.p.x, o.y - this.p.y) < 6.5; o.wait = near ? o.wait + dt : 0; if (!near || o.wait > 1.6) o.x += Math.cos(o.a) * o.v * dt; if (Math.cos(o.a) > 0 ? o.x > o.hi : o.x < o.lo) o.x = Math.cos(o.a) > 0 ? o.lo : o.hi; this.place(o.g, o.x, o.y); }
    let w = 0; if (m > 0.12) { const d = wrap(Math.atan2(i.jy, i.jx) - this.a); w = clamp(d * 5, -S.turn, S.turn) * clamp(0.35 + this.sp / 5); this.sp += clamp(m * S.max * (Math.abs(d) > 1.6 ? 0.3 : 1) - this.sp, -14 * dt, S.accel * dt); } else this.sp *= Math.exp(-2.2 * dt);
    const old = { ...this.p, a: this.a }; this.a = wrap(this.a + w * dt); this.p.x += Math.cos(this.a) * this.sp * dt; this.p.y += Math.sin(this.a) * this.sp * dt;
    const walls = this.solid(), stuck = (): boolean => { const r = this.rect(); return walls.some((q) => overlap(r, q)); };
    if (stuck()) {
      // Nudge to the nearest free spot, keeping the new heading if possible, so contact never wedges the tug.
      const g = this.sp, back = Math.atan2(old.y - this.p.y, old.x - this.p.x), turned = this.a; let free = false;
      for (const step of [0.08, 0.25, 0.6, 1.4]) { for (const a of [turned, old.a]) { for (let n = 0; n < 8 && !free; n++) { const t = back + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * (Math.PI / 4); this.p = v(old.x + Math.cos(t) * step, old.y + Math.sin(t) * step); this.a = a; free = !stuck(); } if (free) break; } if (free) break; }
      if (!free) { this.p = v(old.x, old.y); this.a = old.a; }
      this.sp = -Math.sign(g) * Math.min(3, Math.abs(g) * 0.35); if (Math.abs(g) > S.bump && this.bump <= 0) { this.bump = 0.9; this.shake(0.6); s.snd.play('crash'); s.bits.burst(this.p, 1.2, 12, [0xffc400, 0xffffff, 0xb9bec6], 4, 0.3, { up: 5 }); if (this.carry) this.drop(Math.cos(this.a) * -4, Math.sin(this.a) * -4, 'WHOOPS'); else this.fine('Tug, slightly shorter', 700, 'BANG'); }
    }
    this.hum = Math.abs(this.sp) / 11; this.effort = m;
    const g = Math.abs(w * this.sp); this.slip = this.carry && g > S.slip - this.lvl ? this.slip + dt : Math.max(0, this.slip - dt); this.creak = this.carry ? clamp(g / S.slip) * 0.8 : 0; if (this.slip > S.slipFor) { this.slip = 0; this.drop(Math.sin(this.a) * Math.sign(w) * 4, -Math.cos(this.a) * Math.sign(w) * 4, 'IT FELL OFF'); }
    const t = s.game.tug, front = place(v(TUG.back / 2, 0), this.p, this.a); this.place(t.root, front.x, front.y, 0, this.a); t.beacon.visible = this.t % 0.7 < 0.4; for (const o of t.wheels) o.children[0]!.rotation.z -= this.sp * dt / 0.55;
    if (this.carry) { const b = place(v(-1.6, 0), this.p, this.a); this.place(this.bag, b.x, b.y, 1.72, this.a + Math.PI / 2); this.bag.rotation.x = clamp(w * this.sp / S.slip, -1, 1) * -0.35; } else { this.bag.rotation.x = 0; this.place(this.bag, this.at.x, this.at.y, Math.max(0, Math.sin(clamp(this.fly / 0.7) * 3.14)) * 2.4); this.bag.rotation.y += dt * 1.5; }
    const goal = this.carry ? this.goals[this.leg]! : this.at, dx = goal.x - this.p.x, dy = goal.y - this.p.y, d = Math.hypot(dx, dy); this.place(this.ring, goal.x, goal.y, 0.1); this.place(this.arrow, this.p.x + dx / d * 4.6, this.p.y + dy / d * 4.6, 4.5, Math.atan2(dy, dx)); this.arrow.visible = d > 7 && !this.ended; this.ring.visible = !this.ended;
    if (this.ended) return;
    s.ui.say(this.carry ? this.leg ? 'Back to GRAVY JET!' : 'Bring it to SOON™' : this.leg || this.drops ? 'Get the suitcase back' : this.task);
    if (d < S.reach && this.fly <= 0) {
      if (!this.carry) { this.carry = true; this.slip = 0; s.snd.play('ready'); this.buzz(30); }
      else if (this.leg === 0) { this.leg = 1; s.snd.play('late'); s.ui.pop('NOT OURS', 'Wrong plane. Of course.', 'bad', 1.5); s.ui.radio('SOON™: not ours. Try the brown one.'); }
      else { if (!this.drops) this.bonus(8); this.carry = false; this.at = v(goal.x, goal.y); this.win(this.drops ? 'Delivered. It rattles now.' : 'Delivered without a scratch.', this.drops ? 'The owner says it did not rattle before.' : 'It was full of other, smaller suitcases.'); }
    }
  }
  protected override late(): void { this.s.snd.play('late'); this.fail('The doors are closed. The suitcase waves goodbye.', 'It has been adopted by the baggage office.', 'One holiday without underwear', 1900); }
  protected view(): View { return { at: v(this.p.x + Math.cos(this.a) * this.sp * 0.5, this.p.y + 3 + Math.sin(this.a) * this.sp * 0.4), yaw: NORTH, wide: 30, tilt: 0.78 }; }
}
