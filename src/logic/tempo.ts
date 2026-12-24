/** Suggests tempo and first beat from raw samples. Only a starting point: the player can tap or type. */
export function detectTempo(x: Float32Array, rate: number, minBpm = 80, maxBpm = 180): { bpm: number; offset: number } | null {
  const hop = Math.round(rate / 200), hz = rate / hop, n = Math.min(Math.floor(x.length / hop), Math.floor(hz * 60));
  if (n < hz * 4) return null;
  // Low-passed energy rises mark kicks and snares.
  const on = new Float32Array(n);
  let lp = 0, prev = 0;
  const a = 1 - Math.exp((-2 * Math.PI * 200) / rate);
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let k = i * hop; k < (i + 1) * hop; k++) { lp += (x[k]! - lp) * a; e += lp * lp + x[k]! * x[k]! * 0.15; }
    const v = Math.log(1e-5 + e / hop);
    on[i] = Math.max(0, v - prev); prev = v;
  }
  on[0] = 0;
  const mean = on.reduce((s, v) => s + v, 0) / n;
  if (mean <= 1e-6) return null;
  for (let i = 0; i < n; i++) on[i] = on[i]! - mean;
  const at = (p: number): number => { const i = Math.floor(p), f = p - i; return i + 1 < n ? on[i]! * (1 - f) + on[i + 1]! * f : 0; };
  /** Correlation with itself at a lag, plus multiples so sub-frame periods resolve. */
  const score = (lag: number): number => { let s = 0; for (const m of [1, 2, 4]) { let c = 0, k = 0; for (let i = 0; i + lag * m < n; i += 1) { c += on[i]! * at(i + lag * m); k++; } if (k) s += c / k / m ** 0.3; } return s; };
  let best = 0, bs = -Infinity;
  for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.5) { const s = score((60 / bpm) * hz) * (1 - Math.abs(Math.log2(bpm / 135)) * 0.12); if (s > bs) { bs = s; best = bpm; } }
  let fine = best;
  for (let bpm = best - 0.5; bpm <= best + 0.5; bpm += 0.05) { const s = score((60 / bpm) * hz) * (1 - Math.abs(Math.log2(bpm / 135)) * 0.12); if (s > bs) { bs = s; fine = bpm; } }
  if (Math.abs(fine - Math.round(fine)) < 0.13) fine = Math.round(fine);
  const lag = (60 / fine) * hz;
  let phase = 0, ps = -Infinity;
  for (let p = 0; p < lag; p += 0.5) { let s = 0; for (let t = p; t < n - 1; t += lag) s += at(t) + 0.5 * at(t + 1); if (s > ps) { ps = s; phase = p; } }
  // A hair before the bar line means the track starts on the beat.
  if (lag - phase < hz * 0.025) phase = 0;
  return { bpm: Math.round(fine * 10) / 10, offset: Math.round((phase / hz) * 1000) / 1000 };
}

/** Loop points on whole bars, so the beat grid stays unbroken when a track repeats. */
export function loopRange(duration: number, bpm: number, offset: number): [number, number] {
  const bar = 240 / bpm, bars = Math.floor((duration - offset) / bar);
  return bars < 1 ? [0, duration] : [offset, offset + bars * bar];
}
