import * as THREE from 'three/webgpu';
import { CONFIG } from './config';
import { clamp, damp, lerp } from './core/math';
import type { AudioEngine } from './audio/engine';
import { Destruction } from './destruction/destruction';
import type { Input } from './input/input';
import type { Judgement } from './logic/beat';
import type { Quality } from './logic/quality';
import { Amp, Resonator, massResistance, tuningMatch } from './logic/resonance';
import { RunState, type Outcome } from './logic/run';
import { Scoring } from './logic/scoring';
import { Physics } from './physics';
import { uBass, uTime } from './render/atmosphere';
import { ChaseCamera } from './render/chaseCamera';
import type { Stage } from './render/renderer';
import { Truck } from './truck/truck';
import { TruckModel } from './truck/truckModel';
import type { Hud } from './ui/hud';
import { City } from './world/city';
import type { FacadeTextures } from './world/facadeTextures';
import { createGround } from './world/ground';
import { Props } from './world/props';
import { generateLayout, type BuildingSpec, type Layout, type PropKind } from './world/layout';

export interface GameDeps { stage: Stage; hud: Hud; input: Input; tex: FacadeTextures; quality: Quality }
interface Pending { id: number; t: number; chain: number; dx: number; dz: number }

/** One run in one generated city. A new run builds a new Game. */
export class Game {
  readonly layout: Layout;
  readonly city: City;
  readonly physics: Physics;
  readonly truck: Truck;
  readonly destruction: Destruction;
  readonly props: Props;
  readonly scoring: Scoring;
  readonly camera: ChaseCamera;
  readonly amp = new Amp();
  readonly resonators = new Map<number, Resonator>();
  private readonly model: TruckModel;
  private readonly root = new THREE.Group();
  private readonly pending: Pending[] = [];
  audio: AudioEngine | null = null;
  mode: 'title' | 'run' | 'over' = 'title';
  readonly run = new RunState();
  /** Called once, shortly after the run is decided. */
  onOver: (o: Outcome) => void = () => {};
  private overIn = 0;
  private lean = new THREE.Vector2();
  private readonly landmark: BuildingSpec | null;
  paused = false;
  /** Simulation seconds; slows down briefly on perfect drops. */
  time = 0;
  get runTime(): number { return this.run.elapsed; }
  private slow = 0;
  private wall = 0;
  target: BuildingSpec | null = null;
  private targetGain = 0;
  private lastDrop = -10;
  private lastBeat = -1;
  private glow = 0;
  private bassLevel = 0;
  private blend = 0;
  private readonly focusPoint = new THREE.Vector3(0, 0, -40);

  constructor(private readonly d: GameDeps, seed: number) {
    this.layout = generateLayout({ seed, mode: 'district' });
    this.city = new City(this.layout, d.tex, d.quality.detailShadows);
    this.physics = new Physics(this.layout);
    this.truck = new Truck(this.physics.world, this.layout.spawn.x, this.layout.spawn.z);
    this.model = new TruckModel(d.stage.env, null);
    this.camera = new ChaseCamera(d.stage.camera, this.physics.world);
    this.landmark = this.layout.buildings.find((b) => b.landmark) ?? null;
    this.scoring = new Scoring(this.layout.totalVolume);
    for (const b of this.layout.buildings) this.resonators.set(b.id, new Resonator(b.hz, massResistance(b.volume)));
    this.destruction = new Destruction(this.physics, this.city, d.quality, this.truck, {
      hitBuilding: (id, energy, chain, dx, dz) => this.onBuildingHit(id, energy, chain, dx, dz),
      hitTruck: (dmg, crushed) => this.onTruckHit(dmg, crushed),
      nearMiss: () => this.onNearMiss(),
      impact: (x, y, z, s) => this.onImpact(x, y, z, s),
      sweep: (x, z, r, v, dx, dz) => this.props.sweep(x, z, r, v, dx, dz),
      layerBreak: (x, _y, z, first) => { this.sound(first ? 'crack' : 'thud', x, z, 0.75, 0.8 + Math.random() * 0.3); this.camera.shake(this.near(x, z) * 0.2); },
    });
    this.props = new Props(this.layout, d.tex, d.stage.env, this.physics, this.destruction, {
      broken: (kind, worth, x, z) => this.onProp(kind, worth, x, z),
      hitBuilding: (id, e, dx, dz) => this.onBuildingHit(id, e, 1, dx, dz),
      hitTruck: (dmg) => this.onTruckHit(dmg, dmg >= 100),
    });
    this.root.add(this.city.group, createGround(this.layout, true), this.model.root, this.destruction.group, this.props.group);
    d.stage.scene.add(this.root);
    this.truck.interpolate(1);
  }

  dispose(): void {
    this.d.stage.scene.remove(this.root);
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { (m as THREE.InstancedMesh).isInstancedMesh && (m as THREE.InstancedMesh).dispose(); m.geometry.dispose(); for (const k of [m.material].flat()) k.dispose(); } });
    this.physics.dispose();
  }

  start(audio: AudioEngine): void {
    this.audio = audio; this.mode = 'run'; this.blend = 0; this.camera.reset(this.truck);
    audio.startMusic(); audio.startAmbience();
    this.d.input.enabled = true; this.d.input.hz = 60;
    this.d.hud.show(true);
    this.lesson = 0; this.teach();
  }

  // ---- events ----
  private finish(): void {
    if (this.mode !== 'run') return;
    const o = this.run.outcome!, won = this.run.won;
    this.mode = 'over'; this.overIn = won ? 3.2 : 1.9; this.slow = this.camera.reduced ? 0 : won ? 1.6 : 0.9;
    this.d.input.enabled = false; this.camera.orbit = true;
    this.audio?.play(won ? 'win' : 'lose', 1);
    const text: Record<Outcome, string> = { win: 'DISTRICT DOWN', landmark: 'OBELISK DOWN', time: 'TIME', crushed: 'CRUSHED', wrecked: 'WRECKED' };
    this.d.hud.message(text[o], '', won ? 'gold' : 'bad'); this.d.hud.hint('', 0);
  }
  private tickRun(dt: number): void {
    if (this.mode === 'over') {
      if (this.overIn > 0 && (this.overIn -= dt) <= 0) { this.d.hud.show(false); this.onOver(this.run.outcome!); }
      return;
    }
    if (this.run.outcome) { this.finish(); return; }
    for (const e of this.run.tick(dt, this.scoring.progress, this.truck.health)) {
      if (e === 'over') this.finish();
      if (e === 'hurry') { this.d.hud.message('30 SECONDS', '', 'bad'); this.audio?.play('warn', 0.8); }
      if (e === 'awake' && this.landmark && this.destruction.standing.has(this.landmark.id)) {
        this.d.hud.message('THE OBELISK WAKES', `${this.landmark.hz} Hz at the waterfront. Three perfect drops.`, 'gold');
        this.audio?.play('creak', 1.2, 0.5); this.audio?.play('boom', 0.6); this.camera.shake(0.35);
      }
    }
    this.teach();
  }
  /** Four short lessons, each gone as soon as it is done. */
  private lesson = 0;
  private teach(): void {
    if (this.lesson > 4) return;
    const t = this.target, r = t && this.resonators.get(t.id)!, touch = document.body.classList.contains('touch'), near = !!t && this.distanceTo(t) < 22, tuned = !!t && tuningMatch(this.d.input.hz, t.hz) > 0.95;
    const say = (n: number, text: string): void => { if (this.lesson !== n) { this.lesson = n; this.d.hud.hint(text, 60); } };
    if (this.scoring.buildings > 0) { this.lesson = 5; this.d.hud.hint('Now get clear and chain the next one', 4); }
    else if (r?.ready) say(4, touch ? 'Hit DROP when the ring closes' : 'Press E when the ring closes');
    else if (near && tuned) say(3, touch ? 'In tune. Hold BASS' : 'In tune. Hold Space');
    else if (near) say(2, touch ? 'Slide the tuner to the amber mark' : 'Tune to the amber mark: Q / R or mouse wheel');
    else say(1, touch ? 'Drive up to a building' : 'Drive up to a building: WASD or arrows');
  }

  private near(x: number, z: number): number { return clamp(1 - Math.hypot(x - this.truck.position.x, z - this.truck.position.z) / 130); }
  private sound(name: Parameters<AudioEngine['play']>[0], x: number, z: number, gain: number, rate = 1): void {
    const n = this.near(x, z), yaw = this.truck.yaw(), dx = x - this.truck.position.x, dz = z - this.truck.position.z, l = Math.hypot(dx, dz) || 1;
    if (n > 0.02) this.audio?.play(name, gain * n * n, rate, ((dx * Math.cos(yaw) - dz * Math.sin(yaw)) / l) * 0.7);
  }
  private onImpact(x: number, _y: number, z: number, s: number): void {
    this.camera.shake(this.near(x, z) * s * 0.3);
    if (Math.random() < 0.55) this.sound(Math.random() < 0.7 ? 'thud' : 'crack', x, z, 0.3 + s * 0.6, 0.7 + Math.random() * 0.6);
  }
  private onBuildingHit(id: number, energy: number, chain: number, dx: number, dz: number): void {
    const b = this.city.byId[id], r = this.resonators.get(id);
    if (!b || !r || !this.destruction.standing.has(id)) return;
    this.addEnergy(b, r, energy);
    this.sound('crash', b.x, b.z, 0.8, 0.7);
    if (r.ready && !b.landmark) this.schedule(id, chain + 1, dx, dz);
  }
  private schedule(id: number, chain: number, dx: number, dz: number, delay: number = CONFIG.chain.autoCollapseDelay): void {
    if (!this.pending.some((p) => p.id === id)) this.pending.push({ id, t: this.time + delay, chain, dx, dz });
  }
  private onTruckHit(dmg: number, crushed: boolean): void {
    if (this.mode !== 'run') return;
    this.truck.health = Math.max(0, this.truck.health - (crushed ? 100 : dmg));
    if (crushed) this.run.crush();
    if (dmg > 2.5) { this.camera.shake(0.5); this.audio?.play('crash', 0.9); this.d.stage.uDamage.value = clamp(0.35 + dmg / 40); try { if (this.vibrate) navigator.vibrate?.(80); } catch { /* unsupported */ } }
  }
  private onProp(kind: PropKind, worth: number, x: number, z: number): void {
    this.scoring.prop(this.runTime, worth);
    const k = kind === 'car' || kind === 'van' ? 'glass' : kind === 'bridge' || kind === 'frame' ? 'crack' : kind === 'tree' ? 'thud' : 'metal';
    if (Math.random() < 0.6 || worth > 4) this.sound(k, x, z, worth > 4 ? 0.9 : 0.4, 0.8 + Math.random() * 0.5);
  }
  vibrate = true;
  private onNearMiss(): void {
    if (this.mode !== 'run') return;
    this.scoring.nearMiss();
    this.d.hud.message('CLOSE', `+${CONFIG.scoring.nearMiss}`);
    this.audio?.play('whoosh', 0.8);
  }

  private addEnergy(b: BuildingSpec, r: Resonator, e: number): void {
    const before = r.peak;
    r.add(e);
    if (r.peak !== before) this.onStage(b, before, r.peak);
  }
  /** 25 % rattle, 50 % glass, 75 % fixtures, 100 % ready. */
  private onStage(b: BuildingSpec, from: number, to: number): void {
    const dst = this.destruction;
    if (from < 1 && to >= 1) { dst.fallingDust(b, 16, 0.45); this.sound('creak', b.x, b.z, 0.7); }
    if (from < 2 && to >= 2) { dst.shatterGlass(b); this.sound('glass', b.x, b.z, 1); this.camera.shake(0.18); }
    if (from < 3 && to >= 3) { dst.dropFixtures(b); this.sound('metal', b.x, b.z, 0.9); this.sound('creak', b.x, b.z, 1, 0.7); this.camera.shake(0.2); }
    if (from < 4 && to >= 4) { dst.fallingDust(b, 26, 0.6); this.sound('creak', b.x, b.z, 1.2, 0.5); }
  }

  /** The DROP button. perfTime is the input event's own timestamp. */
  drop(perfTime: number): void {
    if (this.mode !== 'run' || this.paused || !this.audio || this.wall - this.lastDrop < CONFIG.drop.cooldown || this.amp.overheated) return;
    this.lastDrop = this.wall;
    const heard = this.audio.heard(perfTime), j = this.audio.clock.judgeAt(heard);
    const ready = this.pickReady();
    this.amp.addHeat(CONFIG.drop.heatCost);
    const p = this.truck.position;
    if (!ready) {
      const t = this.target, r = t && this.resonators.get(t.id);
      this.destruction.fx.ring(this.time, p.x, p.z, 12, 0.5, 0.8, 2);
      this.audio.play('thud', 0.7); this.camera.punch(0.4);
      if (r && r.energy > 0.2) this.d.hud.hint(`Not ready: ${Math.round(r.energy * 100)}%. Keep holding BASS`, 2);
      return;
    }
    if (j === 'miss') {
      const r = this.resonators.get(ready.id)!;
      r.add(-CONFIG.drop.missEnergyLoss);
      this.scoring.drop(j); this.audio.play('miss', 0.8);
      this.d.hud.message('OFF BEAT', 'Lost 30% energy', 'bad');
      this.destruction.fx.ring(this.time, p.x, p.z, 16, 0.6, 0.6, 2);
      return;
    }
    this.release(ready, j);
  }

  private pickReady(): BuildingSpec | null {
    if (this.target && this.resonators.get(this.target.id)!.ready) return this.target;
    let best: BuildingSpec | null = null, bd: number = CONFIG.bass.maxRange;
    for (const b of this.destruction.standing.values()) if (this.resonators.get(b.id)!.ready) { const d = this.distanceTo(b); if (d < bd) { bd = d; best = b; } }
    return best;
  }

  /** Between drops the landmark sheds pieces and leans further; only the third perfect drop fells it. */
  private hitLandmark(b: BuildingSpec, perfect: boolean, dx: number, dz: number): boolean {
    const r = this.resonators.get(b.id)!, l = Math.hypot(dx, dz) || 1;
    if (!perfect) { r.add(-0.2); this.d.hud.message('GOOD', 'The Obelisk only yields to PERFECT'); return false; }
    if (this.run.hitLandmark(true)) return true;
    r.energy = 0.3;
    this.lean.x += (dx / l) * 1.5; this.lean.y += (dz / l) * 1.5;
    this.destruction.shed(b, 9, dx / l, dz / l);
    this.sound('crash', b.x, b.z, 1.2, 0.6); this.sound('glass', b.x, b.z, 1.1); this.sound('creak', b.x, b.z, 1.3, 0.45);
    this.d.hud.message(`${this.run.hits} OF ${CONFIG.run.landmarkPerfects}`, 'It is cracking. Again.', 'gold');
    return false;
  }

  private release(b: BuildingSpec, j: Judgement): void {
    const perfect = j === 'perfect', s = perfect ? CONFIG.drop.perfect : CONFIG.drop.good, p = this.truck.position;
    const pts = this.scoring.drop(j);
    this.audio!.play(perfect ? 'perfect' : 'good', 0.55); this.audio!.play('boom', perfect ? 1.1 : 0.85);
    this.d.hud.message(perfect ? 'PERFECT' : 'GOOD', `+${pts.toLocaleString('en-US')}`, perfect ? 'gold' : '');
    this.d.stage.uPunch.value = perfect ? 1 : 0.55;
    this.camera.punch(1); this.camera.shake(perfect ? 0.75 : 0.5); this.truck.thump(perfect ? 1.6 : 1);
    if (perfect && !this.camera.reduced) this.slow = 0.55;
    try { if (this.vibrate) navigator.vibrate?.(perfect ? [40, 30, 90] : 60); } catch { /* unsupported */ }
    const fx = this.destruction.fx;
    fx.ring(this.time, p.x, p.z, s.radius, 0.95, perfect ? 1.9 : 1.2, 3.2); fx.ring(this.time, p.x, p.z, s.radius * 0.72, 1.25, 0.7, 1.4);
    for (let i = 0; i < 26 * (this.d.quality.dust / 460); i++) { const a = Math.random() * 6.28; this.destruction.dust.emit(this.time, p.x + Math.cos(a) * 3, 0.4, p.z + Math.sin(a) * 3, Math.cos(a) * 26, 1, Math.sin(a) * 26, 1.5, 6, 1.6, 0.4); }
    this.props.shockwave(p.x, p.z, s.radius * 0.7, s.power);
    if (!b.landmark || this.hitLandmark(b, perfect, b.x - p.x, b.z - p.z)) this.fell(b, b.x - p.x, b.z - p.z, s.power, 1);
    // The shockwave shakes everything else in reach.
    for (const o of this.destruction.standing.values()) {
      const d = this.distanceTo(o);
      if (d > s.radius) continue;
      const r = this.resonators.get(o.id)!;
      this.addEnergy(o, r, s.energy * (1 - d / s.radius));
      if (r.ready && !o.landmark) this.schedule(o.id, 2, o.x - p.x, o.z - p.z, 0.4 + d * 0.02);
    }
  }

  /** Brings a building down and books the points. */
  fell(b: BuildingSpec, dx: number, dz: number, power: number, chain: number): void {
    if (!this.destruction.standing.has(b.id)) return;
    this.destruction.collapse(b, b.collapse, dx, dz, power, chain, this.audio?.clock.beatLength ?? 0.4);
    this.scoring.building(this.runTime, b.volume, chain, b.landmark);
    this.sound('rumble', b.x, b.z, 1.15, clamp(1.25 - b.height / 160, 0.65, 1.15)); this.sound('crack', b.x, b.z, 1);
    this.camera.shake(0.55 * this.near(b.x, b.z) + 0.1);
    if (chain > 1) this.d.hud.message(`CHAIN ${chain}`, '', 'gold');
    if (this.target === b) this.target = null;
  }

  // ---- queries ----
  /** Distance from the truck to the nearest wall. */
  distanceTo(b: BuildingSpec): number {
    const p = this.truck.position;
    return Math.hypot(Math.max(0, Math.abs(p.x - b.x) - b.fx), Math.max(0, Math.abs(p.z - b.z) - b.fz));
  }
  private pickTarget(): void {
    const f = this.truck.forward;
    let best: BuildingSpec | null = null, bs = Infinity;
    for (const b of this.destruction.standing.values()) {
      const d = this.distanceTo(b);
      if (d > CONFIG.bass.maxRange) continue;
      const dx = b.x - this.truck.position.x, dz = b.z - this.truck.position.z, l = Math.hypot(dx, dz) || 1;
      const s = (d + 5) * (1.9 - 1.15 * ((dx * f.x + dz * f.z) / l)) - this.resonators.get(b.id)!.energy * 16 - (b === this.target ? 6 : 0) + (b.landmark && !this.run.awake ? 40 : 0);
      if (s < bs) { bs = s; best = b; }
    }
    this.target = best;
  }

  // ---- per frame ----
  private draw(): void { this.destruction.flush(); this.d.stage.render(this.focusPoint); }
  update(realDt: number): void {
    const dt = Math.min(realDt, 0.1);
    const { stage, hud, input } = this.d;
    if (this.mode === 'title') {
      this.time += dt; uTime.value = this.time; this.destruction.now = this.time;
      this.camera.title(this.time);
      this.model.root.position.set(this.truck.position.x, 0, this.truck.position.z);
      this.model.update(dt, { speed: 0, steer: 0, excursion: Math.sin(this.time * 15.7) * 0.35, pump: 0.25, glow: 0.35 + 0.35 * Math.max(0, Math.sin(this.time * 7.85)), brake: 0, roll: 0, pitch: 0, heave: 0 });
      this.destruction.render(1);
      this.draw();
      return;
    }
    if (this.paused) { this.draw(); return; }

    this.wall += dt;
    input.update(dt);
    this.tickRun(dt);
    this.slow = Math.max(0, this.slow - dt);
    const simDt = dt * (this.slow > 0 ? 0.35 : 1);
    const heard = this.audio ? this.audio.heard() : 0;

    // Bass, heat, resonance.
    const power = this.amp.update(input.bass, dt);
    if (this.amp.overheated && this.amp.lockout > CONFIG.bass.overheatSeconds - dt * 1.5) { this.audio?.play('overheat', 0.9); hud.message('OVERHEATED', 'Amp cooling down', 'bad'); }
    const wave = this.audio?.bassWave(heard) ?? 0;
    this.bassLevel = lerp(this.bassLevel, power, damp(14, dt));
    uBass.value = this.bassLevel * wave;
    this.pickTarget();
    this.updateBuildings(dt, power, input.hz, wave, heard);
    const tr = this.target ? this.resonators.get(this.target.id)! : null, match = this.target ? tuningMatch(input.hz, this.target.hz) : 0;
    this.audio?.updateBass(power, input.hz, this.target?.hz ?? 60, power * match * (tr?.energy ?? 0) * clamp(this.targetGain * 6));
    this.audio?.updateEngine(this.truck.speed, input.throttle, true);
    this.onBeat(heard, power);
    this.props.shake(this.truck.position.x, this.truck.position.z, this.bassLevel * wave);
    this.showFall(dt);

    // Scheduled chain collapses.
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      if (this.time < p.t) continue;
      this.pending.splice(i, 1);
      const b = this.destruction.standing.get(p.id);
      if (b) this.fell(b, p.dx, p.dz, 1, p.chain);
    }

    // Fixed-step simulation.
    this.time += simDt; uTime.value = this.time; this.destruction.now = this.time;
    const alpha = this.physics.advance(simDt, (h) => {
      this.truck.beforeStep(input, h);
      this.destruction.step(h);
      this.props.step(h);
      const T = this.truck, keep = this.props.ram(T.position.x, T.position.z, T.forward.x, T.forward.z, T.speed, T.velocity.x, T.velocity.z);
      if (keep < 1) { T.slow(keep); this.camera.shake(0.22); this.sound('crash', T.position.x, T.position.z, 0.5, 1.2); }
      this.physics.world.step();
      this.truck.afterStep();
      this.destruction.chunks.readBodies();
      this.destruction.afterStep(h);
      if (this.truck.impact > 5) { this.camera.shake(clamp(this.truck.impact / 22)); this.audio?.play('crash', clamp(this.truck.impact / 14), 0.9 + Math.random() * 0.2); }
    });
    this.truck.interpolate(alpha);

    // Visuals.
    const t = this.truck, r = this.model.root;
    r.quaternion.copy(t.quaternion);
    r.position.set(0, -1.9, 0).applyQuaternion(t.quaternion).add(t.position);
    for (let i = 0; i < this.model.wheelDrop.length; i++) this.model.wheelDrop[i] = clamp(t.compression[i]!, -0.16, 0.2);
    const ph = this.audio?.clock.phase(heard) ?? 0, beatGlow = Math.pow(1 - ph, 3);
    this.glow = this.audio?.playing ? beatGlow : 0;
    this.model.update(simDt, {
      speed: t.speed, steer: t.steer, brake: t.braking, roll: t.roll, pitch: t.pitch, heave: t.heave,
      excursion: this.bassLevel * (wave * 2 - 1) + (1 - this.bassLevel) * beatGlow * 0.3 + this.bassLevel * Math.sin(this.wall * 260) * 0.12,
      pump: this.bassLevel * (0.35 + wave * 0.9) + beatGlow * 0.12, glow: 0.2 + this.glow * 0.6 + this.bassLevel * wave * 0.9,
    });
    this.emitTyreDust(simDt);
    if (t.health < 40 && Math.random() < simDt * (14 - t.health * 0.2)) this.destruction.dust.emit(this.time, t.position.x + t.forward.x * 3.2, 2, t.position.z + t.forward.z * 3.2, 0, 3.5, 0, 0.7, 3.6, 1.8, 0.55);
    this.destruction.render(alpha);
    const hint = this.target ? clamp((this.target.height - 12) / 50) * clamp(1 - Math.abs(t.speed) / 14) : 0;
    this.camera.update(dt, t, this.destruction.focus(), hint);
    this.blend = Math.min(1, this.blend + dt / 1.6);
    stage.uPunch.value = Math.max(0, stage.uPunch.value - dt * 2.4);
    stage.uDamage.value = Math.max(0, stage.uDamage.value - dt * 1.4);
    this.focusPoint.set(t.position.x + t.forward.x * 34, 0, t.position.z + t.forward.z * 34 - 14);
    this.updateHud(dt, match, tr, wave, ph);
    this.draw();
  }

  /** A primed building that will topple shows where it is going to land. */
  private fallPreview = 0;
  private showFall(dt: number): void {
    const b = this.target, on = b && b.collapse === 'topple' && this.resonators.get(b.id)!.energy > 0.7;
    this.fallPreview = lerp(this.fallPreview, on ? 0.75 : 0, damp(on ? 5 : 12, dt));
    if (!b) { this.destruction.fx.showFall(0, 0, 1, 0, 1, 1, 0); return; }
    const p = this.truck.position, dx = b.x - p.x, dz = b.z - p.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
    const reach = Math.abs(ux) * b.fx + Math.abs(uz) * b.fz, w = (Math.abs(ux) * b.fz + Math.abs(uz) * b.fx) * 2;
    this.destruction.fx.showFall(b.x + ux * reach, b.z + uz * reach, ux, uz, w, b.height, this.fallPreview);
  }

  private updateBuildings(dt: number, power: number, hz: number, wave: number, heard: number): void {
    this.targetGain = 0;
    const beat = this.audio?.clock.beatAt(heard) ?? 0;
    for (const b of this.destruction.standing.values()) {
      const r = this.resonators.get(b.id)!, a = this.city.state.a[b.id]!, g = this.city.state.b[b.id]!;
      const d = this.distanceTo(b), before = r.peak;
      const asleep = b.landmark && !this.run.awake;
      const gain = r.update({ power: asleep ? 0 : power, bassHz: hz, distance: d, dt });
      if (r.peak !== before) this.onStage(b, before, r.peak);
      if (b === this.target) this.targetGain = gain;
      const live = clamp(gain * 5), e = r.energy;
      if (b.landmark && this.run.awake) {
        // A beacon you can see from the whole avenue.
        a.set(this.lean.x, this.lean.y, Math.max(a.z, e, this.run.hits * 0.33), live * 0.5); g.x = 1; g.z = 0.45 + 0.55 * wave;
        a.x += Math.sin(beat * Math.PI) * e * 0.5; continue;
      }
      if (e < 0.002 && live === 0 && a.z === 0 && g.x === 0) continue;
      // Rattle first, then a sway whose period follows the beat; a primed tower swings hard.
      const swing = Math.pow(e, 3) * b.height * 0.011 * (r.ready ? 1.5 : 1), jitter = live * (0.02 + e * 0.05) * (wave * 2 - 1) + (e > 0.25 ? (Math.random() - 0.5) * 0.05 * e * (0.3 + live) : 0);
      const s = Math.sin(beat * Math.PI) * swing + jitter * Math.min(4, b.height * 0.08);
      const dx = b.x - this.truck.position.x, dz = b.z - this.truck.position.z, l = Math.hypot(dx, dz) || 1;
      a.set((dx / l) * s, (dz / l) * s, Math.max(a.z, e), clamp(live * (0.25 + e) + (r.ready ? 0.5 : 0)));
      g.x = e; g.z = lerp(g.z, clamp(live * 1.3 + (r.ready ? 1 : 0)), damp(6, dt));
      if (e > 0.25 && live > 0.05 && Math.random() < dt * 5 * e) this.destruction.fallingDust(b, 2, 0.35);
    }
  }

  private onBeat(heard: number, power: number): void {
    const c = this.audio?.clock; if (!c) return;
    const half = Math.floor(c.beatAt(heard) * 2);
    if (half === this.lastBeat) return;
    this.lastBeat = half;
    const p = this.truck.position;
    if (power > 0) {
      const m = this.target ? tuningMatch(this.d.input.hz, this.target.hz) : 0;
      this.destruction.fx.ring(this.time, p.x, p.z, 15 + m * 22, 0.75, 0.5 + m * 1.2, 2.2);
      this.truck.thump(half % 2 ? 0.35 : 0.6); this.camera.punch(half % 2 ? 0.3 : 0.55); this.camera.shake(half % 2 ? 0.05 : 0.1);
      if (half % 2 === 0) try { if (this.vibrate) navigator.vibrate?.(28); } catch { /* unsupported */ }
      if (Math.random() < 0.7) for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28; this.destruction.dust.emit(this.time, p.x + Math.cos(a) * 2.4, 0.3, p.z + Math.sin(a) * 3, Math.cos(a) * 9, 0.4, Math.sin(a) * 9, 0.8, 3, 1.1, 0.22); }
    }
  }

  private emitTyreDust(dt: number): void {
    const t = this.truck, s = Math.abs(t.speed), sideways = Math.abs(t.slip);
    const amount = (t.drifting ? 26 : 0) + (sideways > 3 ? 12 : 0) + (s > 16 ? 3 : 0) + (t.rough > 0.3 && s > 3 ? 14 : 0);
    if (t.grounded < 0.4 || Math.random() > amount * dt * (0.35 + this.d.quality.dust / 700)) return;
    const side = Math.random() < 0.5 ? -1 : 1, y = t.yaw(), bx = Math.sin(y), bz = Math.cos(y);
    const x = t.position.x + bx * 2.2 + bz * side * 1.15, z = t.position.z + bz * 2.2 - bx * side * 1.15;
    this.destruction.dust.emit(this.time, x, 0.4, z, t.velocity.x * 0.3, 0.8, t.velocity.z * 0.3, 0.7, 4.2, 1.5, t.drifting ? 0.4 : 0.2);
  }

  private readonly v = new THREE.Vector3();
  private updateHud(dt: number, match: number, r: Resonator | null, wave: number, phase: number): void {
    const { hud, input, stage } = this.d;
    hud.tick(dt);
    hud.score(this.scoring.score); hud.combo(this.scoring.combo, this.scoring.comboLeft(this.runTime)); this.scoring.update(this.runTime);
    hud.speed(this.truck.speed); hud.health(this.truck.health / CONFIG.truck.maxHealth); hud.heat(this.amp.heat, this.amp.overheated);
    hud.time(this.run.timeLeft);
    hud.goal(this.scoring.progress, this.run.awake && this.landmark && this.destruction.standing.has(this.landmark.id) ? `Obelisk ${this.run.hits} / ${CONFIG.run.landmarkPerfects}` : `${Math.floor(this.scoring.destroyedShare * 100)}% of ${Math.round(CONFIG.run.targetShare * 100)}% down`);
    const b = this.target;
    hud.tuner(input.hz, b?.hz ?? null, match, wave * this.bassLevel);
    if (!b || !r) { hud.target(null); return; }
    const p = this.truck.position;
    this.v.set(clamp(p.x, b.x - b.fx, b.x + b.fx), clamp(b.height * 0.5, 6, 15), clamp(p.z - 6, b.z - b.fz, b.z + b.fz)).project(stage.camera);
    const w = innerWidth, h = innerHeight, behind = this.v.z > 1;
    let x = this.v.x, y = -this.v.y;
    if (behind) { x = x < 0 ? 1 : -1; y = 0; }
    const d = this.distanceTo(b), touch = document.body.classList.contains('touch'), mr = touch ? 0.44 : 0.8;
    const err = input.hz - b.hz;
    const label = b.landmark && !this.run.awake ? 'Asleep. Bring down more of the city' : r.ready ? 'DROP on the beat' : d > 30 ? `Closer: ${Math.round(d)} m` : match < 0.98 ? (err < 0 ? 'Tune up' : 'Tune down') : input.bass ? `${Math.round(r.energy * 100)}%` : 'Hold BASS';
    hud.target({ x: clamp((x * 0.5 + 0.5) * w, 74, w * (0.5 + mr / 2)), y: clamp((y * 0.5 + 0.5) * h, h * 0.3, h * 0.62), hz: b.hz, energy: r.energy, match, ready: r.ready, label, beat: phase });
  }
}
