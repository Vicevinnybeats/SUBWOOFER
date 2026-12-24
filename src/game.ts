import * as THREE from 'three';
import type { Sound } from './audio';
import { CONFIG } from './config';
import type { Input } from './input';
import { atGoal } from './logic/autopilot';
import { box, clamp, gap, lerp, overlap, place, v, wrap, type Gap, type Poly, type V } from './logic/geom';
import { TUG, makeLevel, planeShapes, shapesOf, type Kind, type Level, type Part, type Thing } from './logic/level';
import { Clock, Ledger, NearMiss, cm, euro, missPay, settle } from './logic/score';
import { CLEAN, COST, NOTES, RADIO, headline } from './logic/stories';
import { chockBites, chockRing, drift, fairSlope, hitch, newRig, nose, tow, type Rig } from './logic/tow';
import type { Paper, Ui } from './ui';
import { Bits, to3, type Airport } from './world/airport';
import { LIVERIES, chockModel, crewModel, planeModel, thingModel, tugModel } from './world/models';

export interface Options { sound: boolean; motion: boolean }
type Mode = 'push' | 'runaway' | 'held' | 'crash' | 'leaving' | 'report';
export interface Body { t: Thing; g: THREE.Group; vx: number; vy: number; va: number; h: number; vh: number; hit: boolean; fall: { x: number; y: number; ang: number; rate: number; down: boolean } | null; squash: number; near: NearMiss; r: number }
const damp = (k: number, dt: number): number => 1 - Math.exp(-k * dt), pick = <T,>(a: readonly T[], n: number): T => a[n % a.length]!;
const FOODS = [0xf08c00, 0xffe066, 0x2b8a3e, 0xe03131, 0xffffff], BAGS = [0xe0245e, 0x2b8a3e, 0x7048e8, 0xf08c00, 0x1c7ed6, 0x495057], DUST = [0xcfd0d6, 0xe3e0dc, 0xb7bac4], WATER = [0xffffff, 0xbfe6f2, 0x7fcbe0];

export class Game {
  rig!: Rig; level!: Level; mode: Mode = 'push'; flight = 0; tries = 0;
  ledger = new Ledger(); clock = new Clock(); minGap = Infinity;
  readonly plane = planeModel(LIVERIES[0]!); readonly tug = tugModel(); readonly bits = new Bits(); private readonly chock = chockModel(); private readonly marshal = crewModel(0xc6f135); private readonly runner = crewModel(0xff7a1a); private readonly walker = crewModel(0xc6f135);
  private readonly dots: THREE.Mesh[] = [];
  onEnd: (p: Paper, l: Ledger) => void = () => {};
  bodies: Body[] = []; private built = false;
  private t = 0; private modeT = 0; private slow = 1; private slope = 0; private ringT = 0; private cool = 0; private jets = 0; private wheelTurn = 0; private started = false; private steered = 0;
  private tugAt = v(0, 0); private tugA = 0; private tugV = v(0, 0); private scrapeT = 0; private readyT = 0; private title = ''; private focus: V | null = null; private bent: { g: THREE.Group; a: number; v: number; to: number } | null = null; private sink = 0; private chockV: { x: number; y: number; h: number; vx: number; vy: number; vh: number } | null = null; private crewHop = 0; private barWarned = false; private brokenAt: { p: V; a: number } | null = null;
  private yaw = Math.PI / 2; private readonly look = new THREE.Vector3(); private zoom = 1; private shake = 0; private lift = 0; private readonly q = new THREE.Vector3();

  constructor(readonly scene: THREE.Scene, readonly cam: THREE.PerspectiveCamera, private readonly port: Airport, private readonly ui: Ui, private readonly input: Input, private readonly snd: Sound, private readonly opt: Options) {
    const dg = new THREE.CircleGeometry(0.42, 18).rotateX(-Math.PI / 2);
    for (let i = 0; i < 13; i++) { const m = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 - i * 0.055, depthWrite: false })); m.renderOrder = 2; this.dots.push(m); scene.add(m); }
    scene.add(this.plane.root, this.tug.root, this.tug.bar, this.bits.mesh, this.chock, this.marshal, this.runner, this.walker);
    this.reset(true);
  }

  // ---- setup ----
  reset(first = false): void {
    this.level = makeLevel(this.flight); const l = this.level;
    for (const o of [this.tug.root, this.tug.bar, this.marshal, this.runner, this.walker]) o.visible = true;
    this.input.look = 'rail'; this.port.bridge.visible = true;
    this.rig = newRig(l.start.x, l.start.y, l.start.a); this.ledger = new Ledger(); this.clock = new Clock(); this.minGap = Infinity;
    if (!this.built) { this.bodies = l.things.map((t) => { const g = t.kind === 'terminal' || t.kind === 'pond' ? new THREE.Group() : thingModel(t.kind, t.look); this.scene.add(g); return { t, g, vx: 0, vy: 0, va: 0, h: 0, vh: 0, hit: false, fall: null, squash: 1, near: new NearMiss(), r: 0 }; }); this.built = true; }
    this.bodies.forEach((b, i) => { Object.assign(b, { t: l.things[i]!, vx: 0, vy: 0, va: 0, h: 0, vh: 0, hit: false, fall: null, squash: 1, near: new NearMiss() }); b.g.visible = true; b.r = Math.max(...b.t.shapes.flat().map((p) => Math.hypot(p.x - b.t.x, p.y - b.t.y))); this.put(b); });
    this.port.setSide(l.side); this.bits.clear();
    this.mode = 'push'; this.modeT = 0; this.slow = 1; this.jets = 0; this.focus = null; this.sink = 0; this.scrapeT = 0; this.readyT = 0; this.chockV = null; this.chock.visible = false; this.crewHop = 0; this.barWarned = false; this.brokenAt = null; this.bent = null; this.shake = 0; this.cool = 0;
    for (const g of [this.plane.tips.L, this.plane.tips.R]) g.rotation.x = g === this.plane.tips.L ? 0.045 : -0.045;
    this.plane.tail.L.rotation.x = 0.09; this.plane.tail.R.rotation.x = -0.09; this.plane.tilt.rotation.set(0, 0, 0); this.plane.tilt.position.set(0, 0, 0);
    this.tugAt = hitch(this.rig); this.tugA = this.rig.heading + Math.PI; this.tugV = v(0, 0);
    this.input.enabled = true; this.ui.playing(true); this.ui.action(null); this.ui.noRing(); this.ui.gap(null); this.ui.say('Push the plane back'); this.ui.radio(pick(RADIO.start, this.tries));
    if (!first) this.snd.play('radio'); this.ui.showHint(this.steered < 0.6); this.ui.gauge(null);
    this.yaw = this.rig.heading + Math.PI; this.camera(0, true); this.pose(0);
  }
  private put(b: Body): void {
    const { t, g } = b; to3(t, b.h, g.position); g.rotation.set(0, t.a, 0); g.scale.set(1, b.squash, 1);
    if (b.fall) { const f = b.fall; g.quaternion.setFromAxisAngle(this.q.set(-f.y, 0, -f.x).normalize(), 0); g.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0).cross(new THREE.Vector3(f.x, 0, -f.y)).normalize(), f.ang); }
  }

  // ---- the button ----
  /** Clears the stand for another job: plane and surroundings stay, the pushback crew goes home. */
  park(): void {
    this.reset(true); this.mode = 'report'; this.input.enabled = true; this.ui.showHint(false); this.port.setSide(0);
    for (const o of [this.tug.root, this.tug.bar, this.marshal, this.runner, this.walker, ...this.dots]) o.visible = false;
    for (const b of this.bodies) b.g.visible = true;
  }
  act(): void {
    if (this.mode === 'runaway' && this.cool <= 0) {
      const bites = chockBites(this.ringT), w = this.wheelAt(); this.cool = CONFIG.runaway.chockCooldown; this.chock.visible = true; this.buzz(bites ? 60 : 25);
      if (bites) { this.mode = 'held'; this.modeT = 0; this.chockV = null; this.snd.play('bite'); this.ui.pop('GOTCHA!', '', 'good'); this.ui.action(null); this.ui.noRing(); this.bits.burst(w, 0.4, 14, DUST, 2, 0.7, { puff: true, life: 1 }); this.ledger.add('One heroic chock', -CONFIG.pay.chock); }
      else { this.chockV = { x: w.x, y: w.y, h: 0.6, vx: (Math.random() - 0.5) * 7, vy: 5, vh: 6 }; this.snd.play('ping'); this.ui.missed(); this.ui.pop(pick(['PING!', 'MISSED!', 'AGAIN!'], Math.floor(this.ringT)), '', '', 0.6); }
      return;
    }
    if (this.mode === 'push' && this.readyT > 0) this.leave();
  }
  private leave(): void {
    this.mode = 'leaving'; this.modeT = 0; this.input.enabled = false; this.ui.action(null); this.ui.gap(null); this.ui.say('Wave goodbye'); this.snd.play('win'); this.buzz(40);
    for (const b of this.bodies) { const m = b.near.finish(); if (m !== null) this.reward(m, b.t, false); }
    settle(this.ledger, this.clock);
  }
  private buzz(ms: number): void { try { navigator.vibrate?.(ms); } catch { /* unsupported */ } }
  private wheelAt(): V { return place(v(0.2, this.level.side * 1.75), this.rig, this.rig.heading); }

  // ---- one frame ----
  update(real: number): void {
    const dt = Math.min(real, 0.05); this.t += dt; this.modeT += dt; this.input.update(dt);
    const goal = this.mode === 'crash' && this.modeT < CONFIG.crash.slowFor && this.opt.motion && !this.sink ? CONFIG.crash.slowmo : 1;
    this.slow = goal < this.slow ? goal : Math.min(goal, this.slow + dt * 1.6);
    const s = dt * this.slow, n = Math.max(1, Math.ceil(s / (1 / 90)));
    for (let i = 0; i < n; i++) this.step(s / n);
    if (this.mode === 'push' || this.mode === 'runaway') { this.watch(); this.ui.time(this.clock); }
    this.bits.update(s); this.pose(dt); this.camera(dt); this.marks();
    const k = clamp(Math.abs(this.rig.speed) / CONFIG.plane.maxPush);
    this.snd.tick(this.mode === 'report' ? 0 : k, this.mode === 'push' ? Math.abs(this.input.push ?? 0) : 0, this.mode === 'push' ? this.rig.stress : 0, this.jets, this.mode === 'push' && this.rig.speed > 0.2);
  }

  private step(dt: number): void {
    const r = this.rig;
    if (this.mode === 'push') {
      const { steer, push } = this.input;
      if (!this.started && push !== null) this.started = true;
      if (this.started) { if (push !== null && Math.abs(steer) > 0.15) { const b = this.steered; this.steered += dt; if (b < 0.6 && this.steered >= 0.6) this.ui.showHint(false); } if (this.clock.tick(dt)) { this.ui.radio(RADIO.late); this.snd.play('late'); } }
      const old = { ...r }, h0 = hitch(r), snap = tow(r, steer, push, dt), h1 = hitch(r);
      this.tugV = v((h1.x - h0.x) / dt, (h1.y - h0.y) / dt); this.tugAt = h1;
      const c = this.contact();
      if (c) {
        const speed = this.impact(old, c), now = { ...r }; Object.assign(r, old); this.tugAt = h0;
        if (speed > CONFIG.hit.scrape) { this.crash(c, speed); return; }
        // Already leaning on it (the tug can swing into things while standing still): let the player creep out.
        if (this.contact()) { Object.assign(r, now); this.tugAt = h1; r.speed = clamp(r.speed, -0.5, 0.5); }
        else { r.speed *= -0.12; r.stress *= 0.5; }
        if (this.scrapeT <= 0 && speed > 0.05) { this.scrapeT = 1.6; this.ledger.add(`Paint left on ${c.b.t.name}`, -CONFIG.pay.scrape); this.ui.pop('SCRAPE', `${euro(-CONFIG.pay.scrape)}. Pull forward!`, 'bad'); this.ui.radio(RADIO.scrape); this.snd.play('scrape'); this.buzz(50); this.bits.burst(c.g.b, 2, 8, [0xffd43b, 0xffffff], 3, 0.25, { life: 1.4 }); }
        c.b.near.sample(0, true);
      }
      this.scrapeT -= dt;
      if (snap) this.snap();
      else if (atGoal(r, this.level)) { if (!this.readyT) { this.snd.play('ready'); this.buzz(30); } this.readyT += dt; if (push === null || Math.abs(push) < 0.4) r.speed *= Math.exp(-2.5 * dt); }
      else this.readyT = 0;
    } else if (this.mode === 'runaway') {
      const old = { ...r }; drift(r, this.slope, dt); this.ringT += dt; this.cool -= dt; this.clock.tick(dt); this.coastTug(dt);
      const c = this.contact(); if (c) { const sp = this.impact(old, c); Object.assign(r, old); this.crash(c, Math.max(1.2, sp)); }
    } else if (this.mode === 'held') {
      const old = { ...r }; r.speed += Math.min(-r.speed, CONFIG.runaway.chockBrake * dt); drift(r, 0, dt); this.coastTug(dt);
      const c = this.contact(); if (c) { const sp = this.impact(old, c); Object.assign(r, old); if (sp > CONFIG.hit.scrape) { this.crash(c, sp); return; } r.speed = 0; }
      if (this.modeT > CONFIG.runaway.refit && Math.abs(r.speed) < 0.05) this.refit();
    } else if (this.mode === 'leaving') { this.jets = Math.min(1, this.jets + dt * 0.5); if (this.modeT > 1.1) { r.bar *= Math.exp(-3 * dt); r.speed = Math.min(1.9, r.speed + dt * 0.8); if (this.modeT < 5) { r.x += Math.cos(r.heading) * r.speed * dt; r.y += Math.sin(r.heading) * r.speed * dt; } } this.tugAt.x += Math.cos(this.tugA) * -3.2 * dt * Math.min(1, this.modeT); this.tugAt.y += Math.sin(this.tugA) * -3.2 * dt * Math.min(1, this.modeT); if (this.modeT > 2.4) this.finish(true); }
    else if (this.mode === 'crash') { if (this.sink) { this.sink = Math.min(1, this.sink + dt * 0.55); r.speed *= Math.exp(-1.6 * dt); drift(r, 0, dt); } else { r.speed *= Math.exp(-5 * dt); drift(r, 0, dt); } if (!this.brokenAt) this.tugAt = hitch(r); if (this.modeT > (this.opt.motion ? CONFIG.crash.slowFor : 0.5) + CONFIG.crash.settle) this.finish(false); }
    else if (this.mode === 'report' && this.jets && this.modeT < 2.4) { r.x += Math.cos(r.heading) * r.speed * dt; r.y += Math.sin(r.heading) * r.speed * dt; }
    if (this.mode !== 'push') this.physics(dt);
    if (this.chockV) { const c = this.chockV; c.vh -= 14 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.h += c.vh * dt; if (c.h < 0) { c.h = 0; c.vh *= -0.4; c.vx *= 0.6; c.vy *= 0.6; } }
    if (this.bent) { const b = this.bent; b.v += ((b.to - b.a) * 90 - b.v * 7) * dt; b.a += b.v * dt; b.g.rotation.x = b.a; }
  }
  private coastTug(dt: number): void { this.tugV.x *= Math.exp(-2.5 * dt); this.tugV.y *= Math.exp(-2.5 * dt); this.tugAt.x += this.tugV.x * dt; this.tugAt.y += this.tugV.y * dt; }

  // ---- touching things ----
  private tugShape(): Poly { return box(this.tugAt.x - Math.cos(this.tugA) * TUG.back / 2, this.tugAt.y - Math.sin(this.tugA) * TUG.back / 2, TUG.back / 2, TUG.half, this.tugA); }
  private parts(): Array<[Part, Poly]> { const p: Array<[Part, Poly]> = planeShapes(this.rig, this.rig.heading); if (this.mode === 'push') p.push(['tug', this.tugShape()]); return p; }
  private contact(): { b: Body; part: Part; g: Gap } | null {
    if (this.mode === 'push') this.tugA = this.tugHeading();
    const ps = this.parts();
    for (const b of this.bodies) {
      if (Math.hypot(b.t.x - this.rig.x, b.t.y - this.rig.y) > b.r + 22) continue;
      for (const [part, p] of ps) { if (b.t.kind === 'pond' && part !== 'body') continue; for (const s of b.t.shapes) if (overlap(p, s)) { const g = gap(p, s), c = this.mid(p, s, g); return { b, part, g: { d: 0, a: c, b: c } }; } }
    }
    return null;
  }
  /** Overlapping shapes have no closest pair, so use the corner that went in. */
  private mid(p: Poly, s: Poly, g: Gap): V { const inside = (k: V, q: Poly): boolean => { let sg = 0; for (let i = 0; i < q.length; i++) { const a = q[i]!, b = q[(i + 1) % q.length]!, c = (b.x - a.x) * (k.y - a.y) - (b.y - a.y) * (k.x - a.x); if (c * sg < 0) return false; if (c) sg = Math.sign(c); } return true; }; return p.find((k) => inside(k, s)) ?? s.find((k) => inside(k, p)) ?? g.a; }
  private impact(r: Rig, c: { part: Part; g: Gap }): number { return Math.hypot(...this.velocityAt(r, c.part, c.g.a)); }
  private velocityAt(r: Rig, part: Part, p: V): [number, number] { if (part === 'tug') return [this.tugV.x, this.tugV.y]; const w = (r.speed * Math.tan(r.bar)) / CONFIG.plane.wheelbase; return [Math.cos(r.heading) * r.speed - w * (p.y - r.y), Math.sin(r.heading) * r.speed + w * (p.x - r.x)]; }

  private crash(c: { b: Body; part: Part; g: Gap }, speed: number): void {
    let [dx, dy] = this.velocityAt(this.rig, c.part, c.g.a); const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    this.mode = 'crash'; this.modeT = 0; this.slow = 1; this.input.enabled = false; this.focus = { ...c.g.a }; this.shake = 1; this.crewHop = 1; this.ui.gap(null); this.ui.action(null); this.ui.noRing(); this.ui.showHint(false); this.buzz(180);
    this.title = headline(c.b.t.kind, c.part, this.tries);
    if (c.b.t.kind === 'pond') { this.sink = 0.01; this.rig.speed = Math.min(this.rig.speed, -3); this.ledger.add('One aircraft, damp', -COST.pond); this.snd.play('splash'); this.snd.play('quack'); this.bits.burst(c.g.a, 0.6, 90, WATER, 7, 0.9, { up: 11, life: 2.4 }); this.port.ducks.forEach((d) => { d.userData.fly = 1 + Math.random() * 0.6; }); return; }
    this.snd.play('crash'); this.rig.speed *= c.part === 'tug' ? 0.2 : 0.35;
    if (c.part.startsWith('wing') || c.part.startsWith('tail')) { const right = c.part.endsWith('R'), wing = c.part.startsWith('wing'), g = (wing ? this.plane.tips : this.plane.tail)[right ? 'R' : 'L']; this.bent = { g, a: g.rotation.x, v: (right ? -1 : 1) * 9, to: (right ? -1 : 1) * (wing ? 1.15 : 1) }; this.ledger.add(wing ? 'One wingtip, vertical' : 'One tail, creative', -(wing ? 38000 : 52000)); }
    this.bits.burst(c.g.a, 2.4, 18, [0xffffff, 0xe0245e, 0xb9bec6], 5, 0.5, { up: 7 }); this.bits.burst(c.g.a, 1.5, 12, DUST, 3, 1.1, { puff: true, life: 1.4 });
    this.knock(c.b, dx, dy, speed, c.g.a, true);
  }
  /** Something got hit: launch it, bill it, and let it hit the next thing. */
  private knock(b: Body, dx: number, dy: number, speed: number, at: V, first = false): void {
    if (b.hit) return; b.hit = true; const k = b.t.kind, p = 1.6 + speed * 1.15;
    if (k === 'terminal') { this.ledger.add('Terminal window', -COST.terminal); this.bits.burst(at, 2.5, 50, [0xcfe8f5, 0x9ccbe6, 0xffffff], 5, 0.4, { up: 6 }); return; }
    if (k === 'pond') return;
    this.ledger.add({ post: 'Lamp post', catering: 'Catering truck, full', fuel: 'Fuel truck', bags: '61 suitcases', car: "Director's new car", jet: 'Somebody else’s plane' }[k as Exclude<Kind, 'terminal' | 'pond'>], -COST[k]);
    if (!first) { this.snd.play('chain'); this.shake = Math.max(this.shake, 0.7); this.buzz(70); this.focus = { x: lerp(this.focus?.x ?? at.x, b.t.x, 0.5), y: lerp(this.focus?.y ?? at.y, b.t.y, 0.5) }; this.modeT = Math.min(this.modeT, CONFIG.crash.slowFor * 0.6); }
    if (k === 'post') { b.fall = { x: dx, y: dy, ang: 0.02, rate: 0.35 + speed * 0.12, down: false }; return; }
    const heavy = k === 'jet' ? 0.3 : k === 'car' ? 1.35 : 1; b.vx = dx * p * heavy; b.vy = dy * p * heavy; b.vh = k === 'jet' ? 1.2 : 3.2; const side = (at.x - b.t.x) * dy - (at.y - b.t.y) * dx; b.va = clamp(-side * 0.35, -1, 1) * p * (k === 'jet' ? 0.05 : 0.42);
    if (k === 'catering') this.bits.burst(b.t, 3.6, 44, FOODS, 4.5, 0.42, { up: 8, dir: v(b.vx * 0.5, b.vy * 0.5) });
    if (k === 'bags') this.bits.burst(b.t, 1.6, 46, BAGS, 5, 0.85, { up: 8, dir: v(b.vx * 0.6, b.vy * 0.6) });
    if (k === 'fuel') this.bits.burst(b.t, 2, 26, [0x9775fa, 0xffd43b, 0x66d9e8], 3.5, 0.6, { up: 4 });
    if (k === 'car') { this.bits.burst(b.t, 1.4, 16, [0x8b1fa9, 0xbfe3f5, 0xe0245e], 4, 0.4, { up: 6 }); }
  }
  private physics(dt: number): void {
    for (const b of this.bodies) {
      if (!b.hit || b.t.kind === 'terminal' || b.t.kind === 'pond') continue;
      if (b.fall && !b.fall.down) {
        const f = b.fall; f.rate += Math.sin(f.ang + 0.08) * 3.2 * dt; f.ang += f.rate * dt;
        if (f.ang > 1.5) { f.ang = 1.5; f.down = true; const tip = v(b.t.x + f.x * 5, b.t.y + f.y * 5), beam = box(tip.x, tip.y, 5, 0.5, Math.atan2(f.y, f.x)); this.snd.play('chain'); this.shake = Math.max(this.shake, 0.6); this.bits.burst(v(b.t.x + f.x * 9.5, b.t.y + f.y * 9.5), 0.5, 20, [0xfff3c4, 0xffffff, 0x8e959e], 4, 0.35, { up: 4 });
          for (const o of this.bodies) if (o !== b && !o.hit && o.t.kind !== 'terminal' && o.t.kind !== 'pond' && o.t.shapes.some((s) => overlap(s, beam))) { this.knock(o, f.x, f.y, 1, { x: o.t.x, y: o.t.y }); if (o.t.kind === 'car') { o.squash = 0.45; o.vx = o.vy = o.va = 0; } } }
        this.put(b); continue;
      }
      if (b.fall) continue;
      const sp = Math.hypot(b.vx, b.vy); if (sp < 0.02 && b.h <= 0 && Math.abs(b.va) < 0.01) continue;
      const k = Math.max(0, 1 - (3.4 * dt) / Math.max(sp, 0.01)); b.vx *= k; b.vy *= k; b.va *= Math.exp(-1.8 * dt); b.t.x += b.vx * dt; b.t.y += b.vy * dt; b.t.a += b.va * dt; b.vh -= 16 * dt; b.h += b.vh * dt; if (b.h < 0) { b.h = 0; b.vh = Math.abs(b.vh) > 1 ? -b.vh * 0.3 : 0; }
      b.t.shapes = shapesOf(b.t.kind, b.t.x, b.t.y, b.t.a); this.put(b);
      if (sp > 0.5) for (const o of this.bodies) if (o !== b && !o.hit && o.t.kind !== 'pond' && Math.hypot(o.t.x - b.t.x, o.t.y - b.t.y) < o.r + b.r && o.t.shapes.some((s) => b.t.shapes.some((q) => overlap(s, q)))) { this.knock(o, b.vx / sp, b.vy / sp, sp * 0.8, { x: b.t.x, y: b.t.y }); b.vx *= 0.4; b.vy *= 0.4; }
    }
  }
  private snap(): void {
    const n = nose(this.rig); this.mode = 'runaway'; this.modeT = 0; this.ringT = 0; this.cool = 0; this.brokenAt = { p: { ...n }, a: this.rig.heading + this.rig.bar }; this.shake = 0.6; this.input.enabled = false; this.readyT = 0;
    const f = fairSlope(this.rig, (r) => { const ps = planeShapes(r, r.heading); return this.bodies.some((b) => Math.hypot(b.t.x - r.x, b.t.y - r.y) < b.r + 14 && ps.some(([k, p]) => (b.t.kind !== 'pond' || k === 'body') && b.t.shapes.some((s) => overlap(p, s)))); });
    this.slope = f.slope; this.rig.speed = f.speed; this.ledger.add('Tow bar, now two pieces', -CONFIG.pay.bar); this.snd.play('snap'); this.buzz(120); this.ui.pop('SNAP!', 'Stop that plane!', 'bad', 1.6); this.ui.radio(RADIO.snap); this.ui.say('Tap when the ring hits'); this.ui.showHint(false); this.ui.gap(null); this.bits.burst(n, 0.8, 14, [0xffffff, 0xffc400], 4, 0.3, { up: 5 });
  }
  private refit(): void {
    this.mode = 'push'; this.modeT = 0; this.brokenAt = null; this.rig.stress = 0; this.rig.over = 0; this.rig.speed = 0; this.rig.bar = clamp(this.rig.bar, -0.5, 0.5); this.tugAt = hitch(this.rig); this.tugA = this.tugHeading(); this.chock.visible = false; this.chockV = null; this.input.enabled = true; this.barWarned = false; this.ui.say('Slower in the turns'); this.ui.radio(RADIO.saved); this.snd.play('ready');
    const c = this.contact(); if (c) { this.rig.bar = 0; this.tugAt = hitch(this.rig); }
  }
  private finish(win: boolean): void {
    this.mode = 'report'; this.modeT = 0; this.input.enabled = false; const l = this.ledger, n = this.tries++;
    const tight = l.closest < CONFIG.hit.nearMiss ? `${cm(l.closest)} from ${l.closestTo}. ${pick(CLEAN, n)}` : pick(CLEAN, n);
    this.onEnd({ win, title: win ? (l.damage < -4000 ? 'It left. Most of it.' : l.closest < CONFIG.hit.tight ? 'You got away with it.' : 'Clean pushback.') : this.title, note: win ? tight : pick(NOTES, n), flight: this.flight }, l);
    if (win) this.flight++;
  }

  // ---- reading the gaps ----
  private watch(): void {
    const ps = this.parts(); let best: Gap | null = null, d = Infinity;
    for (const b of this.bodies) {
      if (b.t.kind === 'pond' || Math.hypot(b.t.x - this.rig.x, b.t.y - this.rig.y) > b.r + 26) continue;
      let k: Gap | null = null; for (const [part, p] of ps) { if (part === 'tug' && b.t.kind === 'terminal') continue; for (const s of b.t.shapes) { const g = gap(p, s); if (!k || g.d < k.d) k = g; } }
      if (!k) continue; if (k.d < d) { d = k.d; best = k; }
      const m = this.mode === 'push' ? b.near.sample(k.d, k.d <= 0) : null; if (m !== null) this.reward(m, b.t, true);
    }
    this.minGap = d; const moving = Math.abs(this.rig.speed) > 0.05 || d < 1;
    if (best && d < CONFIG.hit.showClearance && moving) { const a = this.screen(best.a), b = this.screen(best.b); this.ui.gap(d, a[0], a[1], b[0], b[1]); } else this.ui.gap(null);
    if (this.mode === 'push') {
      const s = this.rig.stress; if (s > CONFIG.bar.warn) { this.ui.say(s > 0.85 ? 'Bar is breaking! Ease off' : 'Too sharp. Straighten up'); if (!this.barWarned) { this.barWarned = true; this.ui.radio(RADIO.bar); } }
      else if (this.readyT > 0) this.ui.say(Math.abs(this.rig.speed) < CONFIG.goal.speed ? 'Let it go' : 'Stop here');
      else if (this.started) this.ui.say(this.rig.y < 40 ? 'Push the plane back' : 'Stop on the outline');
      const ok = this.readyT > 0 && Math.abs(this.rig.speed) < CONFIG.goal.speed; this.ui.action(ok ? 'LET GO' : null, 'go');
    } else if (this.mode === 'runaway') { this.ui.action('CHOCKS!'); this.ui.ring(chockRing(this.ringT), chockBites(this.ringT)); }
  }
  private reward(m: number, t: Thing, show: boolean): void { const l = this.ledger, pay = missPay(m); if (m < l.closest) { l.closest = m; l.closestTo = t.name; } l.misses++; l.add(m < CONFIG.hit.tight ? 'Danger money' : 'Close shave', pay); if (show) { this.ui.pop(cm(m), `${m < CONFIG.hit.tight ? 'Danger money' : 'Close shave'} +${euro(pay)}`, 'good'); this.snd.play(m < CONFIG.hit.tight ? 'tight' : 'miss'); } }
  private screen(p: V): [number, number] { to3(p, 2.1, this.q).project(this.cam); return [(this.q.x * 0.5 + 0.5) * innerWidth, (0.5 - this.q.y * 0.5) * innerHeight]; }

  // ---- drawing ----
  private tugHeading(): number { const r = this.rig, k = clamp(-r.speed / 3, -1, 1); return r.heading + Math.PI + r.bar * 1.06 + (this.mode === 'push' ? clamp((this.input.steer * CONFIG.tug.maxAngle - r.bar) * 0.5, -0.3, 0.3) * (0.4 + 0.6 * Math.abs(k)) : 0); }
  private pose(dt: number): void {
    const r = this.rig, p = this.plane, n = nose(r); to3(r, 0, p.root.position); p.root.rotation.y = r.heading; p.nose.rotation.y = r.bar;
    const w = Math.abs(r.speed); p.tilt.position.y = this.sink ? -this.sink * 1.5 + Math.sin(this.t * 1.8) * 0.12 * this.sink : Math.sin(this.t * 13) * 0.012 * w; p.tilt.rotation.z = this.sink ? 0.07 * this.sink + Math.sin(this.t * 1.3) * 0.02 : 0; p.tilt.rotation.x = this.sink ? 0.05 * Math.sin(this.t * 1.1) * this.sink : -r.speed * Math.tan(r.bar) * 0.006;
    p.beacon.visible = this.t % 1.1 < 0.16; for (const f of p.fans) f.rotation.x += dt * (1.2 + this.jets * 38);
    const T = this.tug; to3(this.tugAt, 0, T.root.position); T.root.rotation.y = this.tugA; T.beacon.visible = this.t % 0.7 < 0.4; this.wheelTurn += r.speed * dt / 0.55; for (const g of T.wheels) g.children[0]!.rotation.z = this.wheelTurn;
    T.body.position.set(0, this.mode === 'push' ? Math.sin(this.t * 31) * 0.012 : 0, 0); T.body.rotation.z = this.mode === 'push' ? Math.abs(this.input.push ?? 0) * 0.025 : 0;
    // The bar glows and shakes before it goes.
    const s = this.mode === 'push' ? r.stress : 0, jig = s > 0.6 ? (s - 0.6) * 0.35 : 0, b = this.brokenAt, from = b ? b.p : n, a = b ? b.a : Math.atan2(this.tugAt.y - n.y, this.tugAt.x - n.x), len = b ? 2.3 : CONFIG.tug.barLength;
    to3(v(from.x + Math.cos(a) * len / 2, from.y + Math.sin(a) * len / 2), b ? 0.18 : 0.62, T.bar.position); T.bar.position.x += (Math.random() - 0.5) * jig; T.bar.position.z += (Math.random() - 0.5) * jig; T.bar.rotation.set(0, a, 0); T.bar.scale.set(len, 1 + s * 0.7, 1 + s * 0.7);
    T.barMat.color.setHSL(lerp(0.33, 0, clamp((s - 0.25) / 0.6)), s > 0.25 ? 0.95 : 0.1, s > 0.25 ? 0.5 : 0.95); T.barMat.emissive.setRGB(s > 0.6 ? (s - 0.6) * 1.8 : 0, 0, 0);
    this.crew(dt);
    if (this.chock.visible) { if (this.chockV) { to3(this.chockV, this.chockV.h, this.chock.position); this.chock.rotation.set(this.t * 9, this.t * 7, 0); } else { const c = place(v(-0.95, this.level.side * 1.75), r, r.heading); to3(c, 0, this.chock.position); this.chock.rotation.set(0, r.heading, 0); } }
    this.port.ducks.forEach((d) => { if (d.userData.fly) { const f = d.userData.fly as number; d.position.y += dt * (2.5 + f); d.position.x += Math.sin(d.id) * 5 * dt; d.position.z -= dt * 3; d.rotation.z = Math.sin(this.t * 30 + d.id) * 0.3; if (d.position.y > 24 || this.mode === 'push') { d.userData.fly = 0; d.rotation.z = 0; d.position.set(-9 + (d.id % 7) * 3.4, 0.15, -96 - (d.id % 5)); } } });
  }
  private crew(dt: number): void {
    const wave = (m: THREE.Group, a: number, b: number): void => { m.getObjectByName('armL')!.rotation.x = a; m.getObjectByName('armR')!.rotation.x = b; }, side = this.level.side, r = this.rig;
    const go = (m: THREE.Group, p: V, face: number, hop = 0): void => { to3(p, hop, m.position); m.rotation.y = face; }, hop = this.crewHop > 0 ? Math.abs(Math.sin(this.t * 14)) * 0.6 : 0; this.crewHop = Math.max(0, this.crewHop - dt * 0.4);
    // Marshaller beyond the box, wing walker by the start, chock runner by the wheel.
    const mp = v(this.level.goal.x + side * 20, this.level.goal.y - 9), s = Math.sin(this.t * 5); go(this.marshal, mp, Math.atan2(r.y - mp.y, r.x - mp.x), hop);
    if (this.readyT > 0) wave(this.marshal, -0.75, 0.75); else wave(this.marshal, 0.5 + s * 0.6, -0.5 - s * 0.6);
    const wp = v(-side * 13.2, 13); go(this.walker, wp, Math.PI / 2, hop); wave(this.walker, 0.2, -0.3 - Math.abs(s) * 1.2);
    const busy = this.mode === 'runaway' || this.mode === 'held'; const at = busy ? place(v(-1.4, side * 4.4), r, r.heading) : place(v(4, side * 15.5), { x: this.level.start.x, y: this.level.start.y }, this.level.start.a);
    const c = this.runner.position, k = busy ? damp(7, dt || 1) : this.mode === 'crash' ? 0 : damp(1.6, dt || 1); const q = to3(at, 0, this.q); c.x += (q.x - c.x) * k; c.z += (q.z - c.z) * k; c.y = busy && Math.abs(r.speed) > 0.2 ? Math.abs(Math.sin(this.t * 13)) * 0.35 : hop; this.runner.rotation.y = busy ? r.heading + Math.PI : Math.PI / 2; wave(this.runner, busy ? s : 0.1, busy ? -s : -0.1);
  }
  /** Where the main wheels go if you hold the bar exactly like this. */
  private marks(): void {
    const on = this.mode === 'push' && this.readyT <= 0, s: Rig = { ...this.rig, speed: -3 }, dt = 0.12; let i = 0;
    for (const m of this.dots) { m.visible = on; if (!on) continue; for (let j = 0; j < 4; j++) { const w = (s.speed * Math.tan(s.bar)) / CONFIG.plane.wheelbase; s.x += Math.cos(s.heading + w * dt / 2) * s.speed * dt; s.y += Math.sin(s.heading + w * dt / 2) * s.speed * dt; s.heading = wrap(s.heading + w * dt); } to3(place(v(-9, 0), s, s.heading), 0.07, m.position); m.scale.setScalar(1.45 - i++ * 0.045); }
    let near = 0, d = Infinity; this.level.path.forEach((p, k) => { const e = Math.hypot(p.x - this.rig.x, p.y - this.rig.y); if (e < d) { d = e; near = k; } }); this.port.update(this.t, near / this.level.path.length, this.readyT > 0);
  }
  private camera(dt: number, cut = false): void {
    const r = this.rig, c = this.cam, crash = this.mode === 'crash' || this.mode === 'report' && !this.jets, k = (x: number): number => (cut ? 1 : damp(x, dt));
    // Behind the tug, looking the way the tail goes.
    this.yaw += wrap(r.heading + Math.PI - this.yaw) * k(1.5); const f = v(Math.cos(this.yaw), Math.sin(this.yaw));
    const at = crash && this.focus ? this.focus : v(r.x + f.x * 3.5, r.y + f.y * 3.5), t = to3(at, 1.5, this.q), kk = k(crash ? 5 : 4); this.look.x += (t.x - this.look.x) * kk; this.look.y += (t.y - this.look.y) * kk; this.look.z += (t.z - this.look.z) * kk;
    this.zoom += ((crash ? (this.sink ? 0.72 : this.mode === 'report' ? 0.66 : 0.5) : this.mode === 'runaway' ? 0.9 : 1) - this.zoom) * k(crash ? 4.5 : 2.2);
    const tan = Math.tan((c.fov * Math.PI) / 360), d = Math.max(c.aspect > 1 ? 104 : 74, 17.6 / (tan * Math.min(1.6, c.aspect))) * this.zoom, up = 0.84, back = Math.sqrt(1 - up * up);
    c.position.set(this.look.x - f.x * d * back, this.look.y + d * up, this.look.z + f.y * d * back); this.shake = Math.max(0, this.shake - dt * 1.7);
    if (this.opt.motion && this.shake > 0) { const s = this.shake * this.shake * 1.1; c.position.x += Math.sin(this.t * 71) * s; c.position.y += Math.sin(this.t * 83) * s; }
    c.lookAt(this.look); this.lift += ((this.mode === 'report' && innerWidth < 900 ? 0.24 : 0) - this.lift) * k(5); this.shiftX += ((this.mode === 'report' && innerWidth >= 900 ? 0.15 : 0) - this.shiftX) * k(5);
    c.setViewOffset(innerWidth, innerHeight, innerWidth * this.shiftX, innerHeight * this.lift, innerWidth, innerHeight); c.updateMatrixWorld(); this.port.follow(to3(r, 0, this.q));
  }
  private shiftX = 0;
}
