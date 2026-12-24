import { CONFIG } from '../config';

/**
 * Original placeholder beat, rendered once with an OfflineAudioContext into two stems so the
 * music's own bassline can duck while the player's bass is live.
 * 16-bar phrase: bars 0-11 drop, bars 12-15 build-up, then the loop lands on the drop again.
 */
export interface Stems { drums: AudioBuffer; synth: AudioBuffer; bpm: number; offset: number; seconds: number }

const RATE = 44100;
const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

function noise(ctx: BaseAudioContext, seconds: number, seed = 1): AudioBuffer {
  const b = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate), d = b.getChannelData(0);
  let s = seed * 7919;
  for (let i = 0; i < d.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) | 0; d[i] = s / 2147483648; }
  return b;
}
function driveCurve(k: number): Float32Array<ArrayBuffer> {
  const c = new Float32Array(1025);
  for (let i = 0; i < 1025; i++) { const x = (i / 512 - 1) * k; c[i] = Math.tanh(x); }
  return c;
}

async function renderDrums(bpm: number, beat: number, total: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, Math.ceil(total * RATE), RATE);
  const out = ctx.createWaveShaper(); out.curve = driveCurve(1.35); out.connect(ctx.destination);
  const n = noise(ctx, 1.5);
  const s16 = beat / 4;
  const env = (t: number, peak: number, dec: number, dst: AudioNode = out): GainNode => {
    const g = ctx.createGain(); g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dec); g.connect(dst); return g;
  };
  const hiss = (t: number, dur: number, type: BiquadFilterType, f: number, q: number, peak: number): void => {
    const s = ctx.createBufferSource(); s.buffer = n; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    s.connect(fl).connect(env(t, peak, dur)); s.start(t, (t * 0.37) % 0.6, dur + 0.02);
  };
  const kick = (t: number, v = 1): void => {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(52, t + 0.07); o.frequency.exponentialRampToValueAtTime(40, t + 0.3);
    o.connect(env(t, 0.95 * v, 0.34)); o.start(t); o.stop(t + 0.36);
    hiss(t, 0.018, 'highpass', 2500, 0.5, 0.35 * v);
  };
  const snare = (t: number, v = 1): void => {
    for (const [f, a, d] of [[215, 0.5, 0.16], [330, 0.22, 0.09]] as const) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f * 1.6, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.03);
      o.connect(env(t, a * v, d)); o.start(t); o.stop(t + d + 0.02);
    }
    hiss(t, 0.22, 'bandpass', 1900, 0.6, 0.85 * v); hiss(t, 0.13, 'highpass', 5200, 0.5, 0.4 * v);
    hiss(t + 0.011, 0.05, 'bandpass', 1200, 1.2, 0.4 * v);
  };
  const hat = (t: number, v: number, open = false): void => hiss(t, open ? 0.16 : 0.035, 'highpass', 8200, 0.8, v);
  const tom = (t: number, f: number, v: number): void => { const o = ctx.createOscillator(); o.frequency.setValueAtTime(f * 1.5, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.08); o.connect(env(t, v, 0.18)); o.start(t); o.stop(t + 0.2); };

  for (let bar = 0; bar < 16; bar++) {
    const t0 = bar * beat * 4, at = (s: number): number => t0 + s * s16;
    if (bar < 12) {
      kick(at(0)); snare(at(8));
      if (bar % 2 === 1) kick(at(6), 0.7);
      if (bar % 4 === 3) { kick(at(11), 0.75); snare(at(14), 0.45); snare(at(15), 0.6); } else if (bar % 2 === 0) kick(at(10), 0.6);
      for (let s = 2; s < 16; s += 4) hat(at(s), 0.17, s === 14);
      for (let s = 0; s < 16; s++) if (s % 4 !== 2) hat(at(s), s % 2 ? 0.035 : 0.075);
      if (bar % 2) { tom(at(13), 160, 0.22); tom(at(14.5), 120, 0.22); }
      if (bar === 0 || bar === 8) { hiss(t0, 2.4, 'highpass', 3800, 0.4, 0.42); hiss(t0, 0.5, 'lowpass', 300, 0.5, 0.6); }
    } else {
      const k = bar - 12;
      if (k < 3) { kick(at(0), 0.9); if (k < 2) kick(at(8), 0.8); }
      const div = k === 0 ? 4 : k === 1 ? 2 : 1;
      const end = k === 3 ? 12 : 16;
      for (let s = 0; s < end; s += div) snare(at(s), 0.22 + (k * 16 + s) / 64 * 0.5);
      if (k === 3) for (let s = 8; s < 12; s += 0.5) snare(at(s), 0.45);
    }
  }
  void bpm;
  return ctx.startRendering();
}

/** Bars of [sixteenth, length, wobbles per beat, semitone offset, timbre]. Call and response over four bars. */
type Hit = readonly [number, number, number, number, 0 | 1 | 2];
const RIFF: ReadonlyArray<readonly Hit[]> = [
  [[0, 4, 3, 0, 0], [4, 2, 0, 12, 1], [6, 2, 3, 0, 0], [8, 4, 1.5, -2, 2], [12, 2, 0, 3, 1], [14, 2, 0, 1, 1]],
  [[0, 4, 3, 0, 0], [4, 4, 1, 0, 2], [8, 2, 0, 12, 1], [10, 6, 3, -4, 0]],
  [[0, 2, 0, 0, 1], [2, 2, 0, 0, 1], [4, 4, 3, 0, 0], [8, 4, 2, 3, 2], [12, 4, 6, 1, 0]],
  [[0, 4, 3, 0, 0], [4, 4, 4, -2, 0], [8, 4, 1, -4, 2], [12, 1, 0, 12, 1], [13, 1, 0, 12, 1], [14, 2, 0, 0, 1]],
];

async function renderSynth(beat: number, total: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(total * RATE), RATE);
  const master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
  const duck = ctx.createGain(); duck.connect(master);
  const root = 29; // F1
  const s16 = beat / 4;
  const pump = (t: number, d: number): void => { duck.gain.setValueAtTime(0.18, t); duck.gain.linearRampToValueAtTime(1, t + d); };
  const drive = ctx.createWaveShaper(); drive.curve = driveCurve(3.2);
  const post = ctx.createGain(); post.gain.value = 0.34; drive.connect(post).connect(duck);
  // A narrow stereo widener for the growl only; sub stays centred.
  const dl = ctx.createDelay(0.05), pl = ctx.createStereoPanner(), wide = ctx.createBiquadFilter(), wg = ctx.createGain();
  dl.delayTime.value = 0.013; pl.pan.value = 0.8; wide.type = 'highpass'; wide.frequency.value = 500; wg.gain.value = 0.14;
  drive.connect(wide).connect(dl).connect(pl).connect(wg).connect(duck);

  const wobble = (t: number, dur: number, rate: number, note: number, timbre: number): void => {
    const f = midi(note), g = ctx.createGain(), lp = ctx.createBiquadFilter(), peak = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = timbre === 2 ? 9 : 5;
    peak.type = 'peaking'; peak.Q.value = 3; peak.gain.value = 11;
    const oscs: Array<[OscillatorType, number, number]> = timbre === 1 ? [['square', 1, 0.5], ['sawtooth', 2.005, 0.4], ['square', 1.5, 0.15]] : [['sawtooth', 1, 0.5], ['sawtooth', 1.007, 0.45], ['square', 0.5, 0.35], ['sawtooth', 2.01, 0.22]];
    for (const [type, k, a] of oscs) {
      const o = ctx.createOscillator(), og = ctx.createGain(); o.type = type; og.gain.value = a;
      o.frequency.setValueAtTime(f * k, t);
      if (timbre === 1) o.frequency.exponentialRampToValueAtTime(f * k * 0.5, t + dur);
      o.connect(og).connect(lp); o.start(t); o.stop(t + dur);
    }
    const N = Math.max(8, Math.ceil(dur * 240)), cut = new Float32Array(N), form = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const x = (i / N) * dur, ph = rate > 0 ? (x / beat) * rate : (x / dur);
      const w = rate > 0 ? Math.pow(0.5 - 0.5 * Math.cos((ph % 1) * Math.PI * 2 + 0.5), 1.5) : Math.pow(1 - ph, 1.3);
      cut[i] = 110 + w * (timbre === 2 ? 1500 : timbre === 1 ? 3300 : 2500);
      form[i] = 420 + w * (timbre === 2 ? 700 : 1500);
    }
    lp.frequency.setValueCurveAtTime(cut, t, dur * 0.995); peak.frequency.setValueCurveAtTime(form, t, dur * 0.995);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.75, t + 0.006); g.gain.setValueAtTime(0.75, t + dur - 0.02); g.gain.linearRampToValueAtTime(0, t + dur);
    lp.connect(peak).connect(g).connect(drive);
    // Clean sub underneath.
    const s = ctx.createOscillator(), sg = ctx.createGain(); s.frequency.value = f; s.connect(sg).connect(duck);
    sg.gain.setValueAtTime(0, t); sg.gain.linearRampToValueAtTime(0.42, t + 0.01); sg.gain.setValueAtTime(0.42, t + dur - 0.03); sg.gain.linearRampToValueAtTime(0, t + dur); s.start(t); s.stop(t + dur);
  };
  const stab = (t: number, dur: number, notes: number[], v: number): void => {
    const f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'bandpass'; f.frequency.setValueAtTime(2600, t); f.frequency.exponentialRampToValueAtTime(500, t + dur); f.Q.value = 0.8;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); f.connect(g).connect(master);
    notes.forEach((n, i) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midi(n); o.detune.value = (i - 1) * 7; o.connect(f); o.start(t); o.stop(t + dur); });
  };

  for (let bar = 0; bar < 16; bar++) {
    const t0 = bar * beat * 4;
    if (bar < 12) {
      pump(t0, beat * 0.45); pump(t0 + beat * 2, beat * 0.4);
      for (const [s, len, rate, semi, tim] of RIFF[bar % 4]!) wobble(t0 + s * s16, len * s16 * 0.97, rate, root + semi, tim);
      if (bar % 4 === 0) stab(t0, beat * 3, [53, 56, 60, 65], 0.24);
    } else {
      duck.gain.setValueAtTime(1, t0);
      const k = bar - 12;
      if (k < 3) { stab(t0, beat * 1.6, [53 + k, 56 + k, 60 + k], 0.2); stab(t0 + beat * 2, beat * 1.4, [53 + k, 56 + k, 60 + k], 0.16); }
    }
  }
  // Riser across the build, cut dead one beat before the drop.
  const r0 = 12 * beat * 4, r1 = 16 * beat * 4 - beat;
  const ns = ctx.createBufferSource(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
  ns.buffer = noise(ctx, 2, 5); ns.loop = true; nf.type = 'bandpass'; nf.Q.value = 1.6;
  nf.frequency.setValueAtTime(300, r0); nf.frequency.exponentialRampToValueAtTime(7500, r1);
  ng.gain.setValueAtTime(0.01, r0); ng.gain.linearRampToValueAtTime(0.3, r1); ng.gain.setValueAtTime(0, r1 + 0.01);
  ns.connect(nf).connect(ng).connect(master); ns.start(r0); ns.stop(r1 + 0.05);
  const ro = ctx.createOscillator(), rg = ctx.createGain(); ro.type = 'sawtooth';
  ro.frequency.setValueAtTime(midi(41), r0); ro.frequency.exponentialRampToValueAtTime(midi(77), r1);
  rg.gain.setValueAtTime(0.0, r0); rg.gain.linearRampToValueAtTime(0.09, r1); rg.gain.setValueAtTime(0, r1 + 0.01);
  ro.connect(rg).connect(master); ro.start(r0); ro.stop(r1 + 0.05);
  return ctx.startRendering();
}

export async function renderRiddim(): Promise<Stems> {
  const bpm = CONFIG.beat.bpm, beat = 60 / bpm, seconds = CONFIG.beat.phraseBars * CONFIG.beat.beatsPerBar * beat;
  const [drums, synth] = await Promise.all([renderDrums(bpm, beat, seconds), renderSynth(beat, seconds)]);
  return { drums, synth, bpm, offset: 0, seconds };
}
