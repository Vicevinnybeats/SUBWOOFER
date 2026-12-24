import { Rng } from '../core/math';

export type SfxName = 'rumble' | 'glass' | 'metal' | 'thud' | 'boom' | 'crack' | 'perfect' | 'good' | 'miss' | 'overheat' | 'warn' | 'crash' | 'whoosh' | 'win' | 'lose' | 'tick' | 'creak';

/** Every sound effect is synthesised sample by sample at load time. */
export function synthSfx(ctx: BaseAudioContext): Record<SfxName, AudioBuffer> {
  const sr = ctx.sampleRate;
  const make = (sec: number, f: (t: number, i: number) => number, peak = 0.9): AudioBuffer => {
    const n = Math.ceil(sec * sr), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    let max = 1e-6;
    for (let i = 0; i < n; i++) { d[i] = f(i / sr, i); max = Math.max(max, Math.abs(d[i]!)); }
    const tail = Math.min(n, Math.floor(0.02 * sr));
    for (let i = 0; i < n; i++) d[i]! *= (peak / max) * (i > n - tail ? (n - i) / tail : 1);
    return b;
  };
  const r = new Rng(99), W = (): number => r.next() * 2 - 1, TAU = Math.PI * 2;
  /** One-pole low-pass as a closure. */
  const lp = (hz: number): ((x: number) => number) => { let y = 0; const a = 1 - Math.exp((-TAU * hz) / sr); return (x) => (y += (x - y) * a); };
  const grains = (sec: number, count: number, spread: (u: number) => number, g: (rng: Rng) => { len: number; f: (t: number) => number }): Float32Array => {
    const out = new Float32Array(Math.ceil(sec * sr));
    for (let k = 0; k < count; k++) {
      const at = Math.floor(spread(r.next()) * out.length), { len, f } = g(r), n = Math.floor(len * sr);
      for (let i = 0; i < n && at + i < out.length; i++) out[at + i]! += f(i / sr);
    }
    return out;
  };
  const ping = (lo: number, hi: number, dec: number, amp: number) => (rng: Rng): { len: number; f: (t: number) => number } => {
    const hz = rng.range(lo, hi), a = amp * rng.range(0.2, 1), k = dec * rng.range(0.6, 1.6), h2 = hz * rng.range(1.4, 2.7);
    return { len: Math.min(0.5, k * 5), f: (t) => a * Math.exp(-t / k) * (Math.sin(TAU * hz * t) + 0.5 * Math.sin(TAU * h2 * t)) };
  };
  const rocks = grains(5, 170, (u) => Math.pow(u, 1.25) * 0.85, (g) => { const a = g.range(0.2, 1), k = g.range(0.02, 0.09), f = lp(g.range(250, 1500)); return { len: k * 5, f: (t) => a * Math.exp(-t / k) * f(W()) * 3 }; });
  const l1 = lp(120), l2 = lp(90), l3 = lp(700);
  const shards = grains(2.2, 260, (u) => Math.pow(u, 1.9) * 0.8, ping(2600, 9500, 0.035, 0.5));
  const c1 = lp(5000), t1 = lp(160), t2 = lp(420), b1 = lp(300), k1 = lp(2600);
  const clang = [173, 411, 618, 987, 1420, 2113, 2790];
  const bits = grains(1.6, 26, (u) => u * 0.7, ping(500, 3200, 0.05, 0.35));
  const wh = lp(900);
  return {
    rumble: make(5, (t, i) => { const e = Math.min(1, t * 5) * Math.pow(Math.max(0, 1 - t / 5), 1.4); return e * (l2(l1(W())) * 26 + l3(W()) * 0.55) + (rocks[i] ?? 0) * 0.8 * e; }),
    glass: make(2.2, (t, i) => (shards[i] ?? 0) + (t < 0.14 ? c1(W()) * Math.exp(-t / 0.035) * 1.6 : 0)),
    metal: make(1.6, (t, i) => clang.reduce((a, f, k) => a + Math.sin(TAU * f * t * (1 + 0.002 * Math.sin(t * 31))) * Math.exp(-t * (2.2 + k * 1.3)) / (1 + k * 0.4), 0) + (bits[i] ?? 0) + W() * Math.exp(-t / 0.012)),
    thud: make(0.9, (t) => Math.sin(TAU * (38 * t + 5.5 * (1 - Math.exp(-t * 22)))) * Math.exp(-t * 5.5) + t2(t1(W())) * Math.exp(-t * 7) * 9),
    boom: make(3, (t) => Math.tanh((Math.sin(TAU * (31 * t + 15 * (1 - Math.exp(-t * 7)))) * Math.exp(-t * 1.5) * 1.7 + b1(W()) * Math.exp(-t * 3) * 3 + W() * Math.exp(-t / 0.01) * 0.5) * 1.6)),
    crack: make(0.7, (t) => k1(W()) * (Math.exp(-t / 0.02) + 0.5 * Math.exp(-Math.abs(t - 0.09) / 0.012) + 0.35 * Math.exp(-Math.abs(t - 0.21) / 0.02)) + Math.sin(TAU * 70 * t) * Math.exp(-t * 9) * 0.5),
    perfect: make(1.1, (t) => [523.25, 659.25, 783.99, 1046.5, 1567.98].reduce((a, f, k) => { const s = t - k * 0.028; return s > 0 ? a + Math.sin(TAU * f * s) * Math.exp(-s * 5.5) * (1 - k * 0.12) : a; }, 0), 0.55),
    good: make(0.5, (t) => (Math.sin(TAU * 523.25 * t) + Math.sin(TAU * 783.99 * t) * 0.6) * Math.exp(-t * 9), 0.45),
    miss: make(0.5, (t) => Math.tanh(Math.sin(TAU * (150 - 90 * t) * t) * 4) * Math.exp(-t * 8), 0.5),
    overheat: make(1.4, (t) => W() * Math.exp(-t * 2.4) * (0.5 + 0.5 * Math.sin(TAU * 27 * t)) + Math.sin(TAU * (400 - 230 * t) * t) * Math.exp(-t * 3) * 0.4, 0.55),
    warn: make(0.42, (t) => Math.tanh(3 * Math.sin(TAU * (t < 0.2 ? 880 : 660) * t)) * Math.min(1, (0.42 - t) * 12) * 0.5, 0.35),
    crash: make(1.1, (t, i) => l3(W()) * Math.exp(-t * 6) * 3 + Math.sin(TAU * 92 * t) * Math.exp(-t * 9) + (bits[i] ?? 0) * 0.8),
    whoosh: make(1.3, (t) => wh(W()) * Math.pow(Math.sin(Math.min(1, t / 1.3) * Math.PI), 2) * 2),
    win: make(2.6, (t) => [261.63, 329.63, 392, 523.25, 659.25].reduce((a, f, k) => { const s = t - k * 0.11; return s > 0 ? a + (Math.sin(TAU * f * s) + 0.35 * Math.sin(TAU * f * 2 * s)) * Math.exp(-s * 1.7) : a; }, 0), 0.6),
    lose: make(2.2, (t) => Math.tanh(2 * Math.sin(TAU * (196 * t - 38 * t * t))) * Math.exp(-t * 1.6) + l1(W()) * Math.exp(-t * 2) * 8, 0.6),
    tick: make(0.05, (t) => Math.sin(TAU * 1400 * t) * Math.exp(-t * 90), 0.5),
    creak: make(1.5, (t) => { const f = 90 + 40 * Math.sin(t * 5) + 26 * Math.sin(t * 13); return Math.pow(Math.max(0, Math.sin(TAU * f * t)), 12) * Math.sin(TAU * 620 * t) * Math.sin(Math.min(1, t / 1.5) * Math.PI) + l3(W()) * 0.06; }, 0.5),
  };
}
