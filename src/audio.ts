/** Every sound is synthesised. Starts only after a tap. */
export class Sound {
  private c: AudioContext | null = null;
  private out!: GainNode; private motor!: OscillatorNode; private motor2!: OscillatorNode; private motorGain!: GainNode; private filter!: BiquadFilterNode;
  private creakGain!: GainNode; private creakOsc!: OscillatorNode; private rollGain!: GainNode; private jetGain!: GainNode; private jetFilter!: BiquadFilterNode;
  private noise!: AudioBuffer; private beepAt = 0;
  on = true;
  start(): void {
    if (this.c) { if (this.c.state !== 'running') void this.c.resume().catch(() => undefined); return; }
    let c: AudioContext; try { c = new AudioContext(); } catch { return; }
    this.c = c; const lim = c.createDynamicsCompressor(); lim.threshold.value = -10; lim.ratio.value = 12; this.out = c.createGain(); this.out.gain.value = this.on ? 0.8 : 0; this.out.connect(lim).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.filter = c.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 260; this.motorGain = c.createGain(); this.motorGain.gain.value = 0;
    this.motor = c.createOscillator(); this.motor.type = 'sawtooth'; this.motor2 = c.createOscillator(); this.motor2.type = 'square'; this.motor.connect(this.filter); this.motor2.connect(this.filter); this.filter.connect(this.motorGain).connect(this.out); this.motor.start(); this.motor2.start();
    this.creakOsc = c.createOscillator(); this.creakOsc.type = 'sawtooth'; const cf = c.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = 900; cf.Q.value = 6; this.creakGain = c.createGain(); this.creakGain.gain.value = 0; this.creakOsc.connect(cf).connect(this.creakGain).connect(this.out); this.creakOsc.start();
    this.rollGain = this.loop('lowpass', 190); this.jetGain = this.loop('bandpass', 700); 
    this.tick(0, 0, 0, 0);
  }
  private loop(type: BiquadFilterType, hz: number): GainNode { const c = this.c!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.value = hz; g.gain.value = 0; s.connect(f).connect(g).connect(this.out); s.start(); if (type === 'bandpass') this.jetFilter = f; return g; }
  mute(on: boolean): void { this.on = on; if (this.c) this.out.gain.setTargetAtTime(on ? 0.8 : 0, this.c.currentTime, 0.03); }
  pause(p: boolean): void { if (this.c) void (p ? this.c.suspend() : this.c.resume()).catch(() => undefined); }
  /** speed 0..1, effort 0..1, stress 0..1, jets 0..1 */
  tick(speed: number, effort: number, stress: number, jets: number, backing = false): void {
    const c = this.c; if (!c || c.state !== 'running') return; const t = c.currentTime, k = 0.06, hz = 38 + speed * 46 + effort * 16;
    this.motor.frequency.setTargetAtTime(hz, t, k); this.motor2.frequency.setTargetAtTime(hz * 0.502, t, k); this.filter.frequency.setTargetAtTime(200 + effort * 420, t, k); this.motorGain.gain.setTargetAtTime(0.05 + effort * 0.09, t, k);
    this.rollGain.gain.setTargetAtTime(speed * 0.4, t, k); const s = Math.max(0, stress - 0.45) / 0.55; this.creakGain.gain.setTargetAtTime(s * 0.2, t, 0.03); this.creakOsc.frequency.setTargetAtTime(60 + s * 120 + Math.random() * 40 * s, t, 0.02);
    this.jetGain.gain.setTargetAtTime(jets * 0.35, t, 0.4); this.jetFilter.frequency.setTargetAtTime(400 + jets * 1900, t, 0.5);
    if (backing && t > this.beepAt) { this.tone(1080, 0.16, 0.035, 'square'); this.beepAt = t + 0.75; }
  }
  tone(hz: number, sec: number, vol: number, type: OscillatorType = 'sine', to = hz, wait = 0): void { const c = this.c; if (!c) return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + wait; o.type = type; o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + sec); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0005, t + sec); o.connect(g).connect(this.out); o.start(t); o.stop(t + sec + 0.02); }
  private hiss(sec: number, vol: number, hz: number, type: BiquadFilterType = 'lowpass', wait = 0): void { const c = this.c; if (!c) return; const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + wait; s.buffer = this.noise; f.type = type; f.frequency.setValueAtTime(hz, t); f.frequency.exponentialRampToValueAtTime(Math.max(60, hz * 0.3), t + sec); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + sec); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + sec); }
  play(n: 'snap' | 'crash' | 'chain' | 'splash' | 'scrape' | 'miss' | 'tight' | 'bite' | 'ping' | 'ready' | 'win' | 'tap' | 'radio' | 'quack' | 'late' | 'honk'): void {
    const T = this.tone.bind(this);
    switch (n) {
      case 'snap': T(900, 0.25, 0.3, 'square', 90); T(2400, 0.6, 0.12, 'triangle', 1500); this.hiss(0.2, 0.5, 5000); break;
      case 'crash': T(120, 0.7, 0.7, 'sine', 32); this.hiss(1.1, 0.8, 3800); for (let i = 0; i < 6; i++) T(500 + Math.random() * 1900, 0.25, 0.06, 'triangle', 300, 0.1 + i * 0.13); break;
      case 'chain': T(170, 0.4, 0.4, 'sine', 50); this.hiss(0.6, 0.4, 2600); T(620, 0.3, 0.06, 'square', 200, 0.05); break;
      case 'splash': this.hiss(1.9, 0.8, 1700); T(220, 0.8, 0.3, 'sine', 45); break;
      case 'scrape': this.hiss(0.45, 0.4, 3000, 'bandpass'); T(1500, 0.4, 0.05, 'sawtooth', 800); break;
      case 'miss': T(880, 0.14, 0.14, 'triangle'); T(1318, 0.25, 0.14, 'triangle', 1318, 0.09); break;
      case 'tight': [880, 1108, 1318, 1760].forEach((h, i) => T(h, 0.3, 0.13, 'triangle', h, i * 0.07)); break;
      case 'bite': T(130, 0.25, 0.5, 'sine', 60); this.hiss(0.9, 0.3, 2400, 'bandpass'); break;
      case 'ping': T(1900, 0.35, 0.15, 'triangle', 2600); break;
      case 'ready': T(660, 0.12, 0.12, 'square'); T(990, 0.2, 0.12, 'square', 990, 0.12); break;
      case 'win': [523, 659, 784, 1046].forEach((h, i) => T(h, 0.5, 0.13, 'triangle', h, i * 0.1)); break;
      case 'tap': T(420, 0.06, 0.1, 'triangle', 300); break;
      case 'radio': this.hiss(0.09, 0.12, 2600, 'bandpass'); T(1450, 0.05, 0.03, 'square', 1450, 0.1); break;
      case 'quack': for (let i = 0; i < 4; i++) T(520, 0.13, 0.12, 'sawtooth', 330, i * 0.19 + Math.random() * 0.06); break;
      case 'honk': T(370, 0.28, 0.16, 'sawtooth', 350); T(466, 0.28, 0.12, 'sawtooth', 440); break;
      case 'late': T(392, 0.25, 0.12, 'square'); T(311, 0.45, 0.12, 'square', 311, 0.25); break;
    }
  }
}
