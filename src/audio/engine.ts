import { CONFIG } from '../config';
import { clamp } from '../core/math';
import { BeatClock } from '../logic/beat';
import { renderRiddim, type Stems } from './riddim';
import { loopRange } from '../logic/tempo';
import { synthSfx, type SfxName } from './sfx';

export interface UserTrack { name: string; buffer: AudioBuffer; bpm: number; offset: number }

export interface AudioAssets { sfx: Record<SfxName, AudioBuffer>; stems: Stems }
/** Synthesises everything offline, before any tap, so Play responds at once. */
export async function preloadAudio(): Promise<AudioAssets> {
  const stems = await renderRiddim();
  await new Promise((r) => setTimeout(r));
  return { stems, sfx: synthSfx(new OfflineAudioContext(1, 1, 44100)) };
}

/** Owns the AudioContext. All musical time comes from its clock, never from frames. */
export class AudioEngine {
  readonly ctx: AudioContext;
  readonly clock = new BeatClock();
  /** Extra seconds between scheduling and hearing, set by the user for Bluetooth. */
  userDelay = 0;
  private readonly sfxBus: GainNode;
  private readonly musicBus: GainNode;
  private readonly synthDuck: GainNode;
  private readonly lowCut: BiquadFilterNode;
  private readonly bassBus: GainNode;
  private sfx: Record<SfxName, AudioBuffer> | null = null;
  private stems: Stems | null = null;
  private user: UserTrack | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private voices = 0;
  private bass: { sub: OscillatorNode; body: OscillatorNode; harm: OscillatorNode; lp: BiquadFilterNode; gate: GainNode; lfo: OscillatorNode; ring: OscillatorNode; ringGain: GainNode } | null = null;
  private engine: { a: OscillatorNode; b: OscillatorNode; g: GainNode; lp: BiquadFilterNode } | null = null;
  private wind: AudioBufferSourceNode | null = null;
  playing = false;
  /** The system took the audio away (phone call, headphones pulled, other app). */
  onInterrupted: () => void = () => {};
  private wantRunning = false;

  constructor() {
    // Ask iOS to treat this as media, so the mute switch does not silence the game.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) try { nav.audioSession.type = 'playback'; } catch { /* not supported */ }
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const c = this.ctx;
    c.onstatechange = () => { if (this.wantRunning && c.state !== 'running') this.onInterrupted(); };
    // Everything -> limiter -> soft clip. The clip curve ends at 0.97, so output can never exceed full scale.
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -9; limiter.knee.value = 6; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.16;
    const clip = c.createWaveShaper(), curve = new Float32Array(2049);
    for (let i = 0; i < 2049; i++) { const x = (i / 1024 - 1) * 1.15; curve[i] = Math.tanh(x * 1.1) / Math.tanh(1.265) * 0.97; }
    clip.curve = curve;
    const pre = c.createGain(); pre.gain.value = 0.82;
    pre.connect(limiter).connect(clip).connect(c.destination);
    const bus = (v: number): GainNode => { const g = c.createGain(); g.gain.value = v; g.connect(pre); return g; };
    this.sfxBus = bus(0.85); this.musicBus = bus(CONFIG.music.volume); this.bassBus = bus(0.62);
    this.synthDuck = c.createGain(); this.synthDuck.connect(this.musicBus);
    this.lowCut = c.createBiquadFilter(); this.lowCut.type = 'lowshelf'; this.lowCut.frequency.value = 130; this.lowCut.connect(this.musicBus);
  }

  async load(assets: Promise<AudioAssets>): Promise<void> {
    const a = await assets;
    this.sfx = a.sfx; this.stems = a.stems;
  }
  async resume(): Promise<void> {
    // resume() can hang forever on iOS after an interruption, so never wait for it longer than this.
    if (this.ctx.state !== 'running') try { await Promise.race([this.ctx.resume(), new Promise((r) => setTimeout(r, 900))]); } catch { /* needs another tap */ }
    this.wantRunning = true;
  }
  async suspend(): Promise<void> { this.wantRunning = false; if (this.ctx.state === 'running') try { await this.ctx.suspend(); } catch { /* already gone */ } }

  setVolumes(music: number, sfx: number): void {
    this.musicBus.gain.setTargetAtTime(CONFIG.music.volume * music, this.ctx.currentTime, 0.03);
    this.sfxBus.gain.setTargetAtTime(0.85 * sfx, this.ctx.currentTime, 0.03);
    this.bassBus.gain.setTargetAtTime(0.62 * (0.4 + 0.6 * music), this.ctx.currentTime, 0.03);
  }

  // ---- time ----
  /** Context time of the sound that reaches the ear right now. */
  heard(perfNow = performance.now()): number {
    const c = this.ctx, back = Math.max(0, performance.now() - perfNow) / 1000;
    const lat = (c.outputLatency || 0) + (c.baseLatency || 0);
    return c.currentTime - back - lat - this.userDelay;
  }

  // ---- music ----
  setUserTrack(t: UserTrack | null): void { this.user = t; }
  get userTrack(): UserTrack | null { return this.user; }
  async decode(data: ArrayBuffer): Promise<AudioBuffer> { return this.ctx.decodeAudioData(data); }

  /** fromBar: bar of the 16-bar phrase to start on (12 = the build-up, so the drop lands 6.4 s in). */
  startMusic(fromBar = 12): void {
    this.stopMusic();
    const c = this.ctx, t = c.currentTime + 0.12;
    const play = (b: AudioBuffer, dst: AudioNode, offset: number): void => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.connect(dst); s.start(t, offset); this.sources.push(s); };
    if (this.user) {
      const u = this.user;
      play(u.buffer, this.lowCut, 0);
      const s = this.sources[0]!; [s.loopStart, s.loopEnd] = loopRange(u.buffer.duration, u.bpm, u.offset);
      this.clock.bpm = u.bpm; this.clock.offset = u.offset; this.clock.start = t;
    } else if (this.stems) {
      const s = this.stems, at = fromBar * CONFIG.beat.beatsPerBar * (60 / s.bpm);
      play(s.drums, this.musicBus, at); play(s.synth, this.synthDuck, at);
      this.clock.bpm = s.bpm; this.clock.offset = 0; this.clock.start = t - at;
    }
    this.startBass(); this.playing = true;
  }
  private ticker = 0;
  private lastTick = 0;
  /** Clicks on every beat of the current clock, scheduled ahead on the audio clock. */
  metronome(on: boolean): void {
    clearInterval(this.ticker); this.ticker = 0;
    if (!on || !this.sfx) return;
    this.lastTick = this.ctx.currentTime;
    this.ticker = window.setInterval(() => {
      const now = this.ctx.currentTime;
      for (let t = this.clock.nextBeat(Math.max(now + 0.01, this.lastTick + this.clock.beatLength * 0.5)); t < now + 0.25; t = this.clock.nextBeat(t + this.clock.beatLength * 0.5)) {
        const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
        s.buffer = this.sfx!.tick; g.gain.value = 1.1; s.playbackRate.value = Math.round(this.clock.beatAt(t)) % 4 === 0 ? 1.4 : 1;
        s.connect(g).connect(this.sfxBus); s.start(t); this.lastTick = t;
      }
    }, 60);
  }
  stopMusic(): void {
    for (const s of this.sources) { try { s.stop(); } catch { /* never started */ } s.disconnect(); }
    this.sources = []; this.playing = false;
    if (this.bass) { this.bass.gate.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02); this.bass.ringGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); }
  }

  // ---- the player's bass ----
  private startBass(): void {
    const c = this.ctx;
    if (this.bass) { const b = this.bass; for (const o of [b.sub, b.body, b.harm, b.lfo, b.ring]) { try { o.stop(); } catch { /* gone */ } o.disconnect(); } }
    const osc = (type: OscillatorType, f: number): OscillatorNode => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; return o; };
    const sub = osc('sine', 50), body = osc('sawtooth', 50), harm = osc('square', 100);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 7;
    const lfoGain = c.createGain(); lfoGain.gain.value = 420;
    const g1 = c.createGain(), g2 = c.createGain(), g3 = c.createGain(); g1.gain.value = 0.85; g2.gain.value = 0.42; g3.gain.value = 0.16;
    // Saturation turns the sub into harmonics a phone speaker can actually play.
    const sat = c.createWaveShaper(), k = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; k[i] = Math.tanh(x * 3.4 + 0.25) - 0.244; } sat.curve = k;
    const amp = c.createGain(); amp.gain.value = 0.72;
    const ampLfo = c.createGain(); ampLfo.gain.value = 0.28;
    const gate = c.createGain(); gate.gain.value = 0;
    sub.connect(g1).connect(sat); body.connect(lp); harm.connect(lp); lp.connect(g2).connect(sat); harm.connect(g3).connect(lp);
    sat.connect(amp).connect(gate).connect(this.bassBus);
    // Wobble locked to the beat: two pulses per beat, peaking exactly on it.
    const lfo = osc('sine', 2 / this.clock.beatLength); lfo.connect(lfoGain).connect(lp.frequency); lfo.connect(ampLfo).connect(amp.gain);
    const t = this.clock.nextBeat(c.currentTime + 0.02) + this.clock.beatLength * 0.375;
    lfo.start(t); sub.start(); body.start(); harm.start();
    // The building's own note. Against a mistuned bass it beats audibly: an ear cue for tuning.
    const ring = osc('triangle', 100), ringGain = c.createGain(); ringGain.gain.value = 0; ring.connect(ringGain).connect(this.bassBus); ring.start();
    this.bass = { sub, body, harm, lp, gate, lfo, ring, ringGain };
  }
  updateBass(power: number, hz: number, targetHz: number, resonance: number): void {
    const b = this.bass; if (!b) return;
    const t = this.ctx.currentTime;
    b.gate.gain.setTargetAtTime(power * 0.95, t, power > 0 ? 0.012 : 0.05);
    b.sub.frequency.setTargetAtTime(hz, t, 0.02); b.body.frequency.setTargetAtTime(hz, t, 0.02); b.harm.frequency.setTargetAtTime(hz * 2, t, 0.02);
    b.ring.frequency.setTargetAtTime(targetHz * 2, t, 0.02); b.ringGain.gain.setTargetAtTime(resonance * 0.22, t, 0.08);
    this.synthDuck.gain.setTargetAtTime(power > 0 ? 0.22 : 1, t, 0.05);
    this.lowCut.gain.setTargetAtTime(power > 0 ? -14 : 0, t, 0.05);
  }
  /** 0..1 level of the wobble as heard now; drives cones, rings and lights. */
  bassWave(t: number): number { return 0.5 + 0.5 * Math.cos((this.clock.beatAt(t) * 2) * Math.PI * 2); }

  // ---- engine and city ambience ----
  startAmbience(): void {
    if (this.engine) return;
    const c = this.ctx, a = c.createOscillator(), b = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
    a.type = 'sawtooth'; b.type = 'square'; a.frequency.value = 42; b.frequency.value = 21; lp.type = 'lowpass'; lp.frequency.value = 180; g.gain.value = 0;
    a.connect(lp); b.connect(lp); lp.connect(g).connect(this.sfxBus); a.start(); b.start();
    this.engine = { a, b, g, lp };
    if (this.sfx) {
      const w = c.createBufferSource(), f = c.createBiquadFilter(), wg = c.createGain(), wl = c.createOscillator(), wlg = c.createGain();
      const n = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), d = n.getChannelData(0); let y = 0;
      for (let i = 0; i < d.length; i++) { y += (Math.random() * 2 - 1 - y) * 0.03; d[i] = y * 3 * Math.min(1, i / 4000, (d.length - i) / 4000); }
      w.buffer = n; w.loop = true; f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.6; wg.gain.value = 0.05; wl.frequency.value = 0.09; wlg.gain.value = 0.03;
      wl.connect(wlg).connect(wg.gain); w.connect(f).connect(wg).connect(this.sfxBus); w.start(); wl.start(); this.wind = w;
    }
  }
  updateEngine(speed: number, throttle: number, on: boolean): void {
    const e = this.engine; if (!e) return;
    const t = this.ctx.currentTime, s = clamp(Math.abs(speed) / CONFIG.truck.maxSpeed), gear = (s * 4) % 1;
    const f = 38 + s * 34 + gear * 26 + throttle * 7;
    e.a.frequency.setTargetAtTime(f, t, 0.06); e.b.frequency.setTargetAtTime(f / 2, t, 0.06);
    e.lp.frequency.setTargetAtTime(150 + throttle * 260 + s * 340, t, 0.08);
    e.g.gain.setTargetAtTime(on ? 0.07 + throttle * 0.05 + s * 0.03 : 0, t, 0.08);
  }

  play(name: SfxName, gain = 1, rate = 1, pan = 0, delay = 0): void {
    if (!this.sfx || this.voices > 22 || this.ctx.state !== 'running') return;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.sfx[name]; s.playbackRate.value = rate; g.gain.value = gain;
    let tail: AudioNode = g;
    if (pan !== 0) { const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); tail = p; }
    s.connect(g); tail.connect(this.sfxBus);
    this.voices++; s.onended = () => { this.voices--; tail.disconnect(); };
    s.start(c.currentTime + delay);
  }
  dispose(): void { this.stopMusic(); this.wind?.stop(); void this.ctx.close(); }
}
