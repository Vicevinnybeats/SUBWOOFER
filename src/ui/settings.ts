import type { AudioEngine } from '../audio/engine';
import { saveTrackGrid, trackGrid, type Settings } from '../core/settings';
import { clamp } from '../core/math';
import { TapTempo, calibrationOffset } from '../logic/beat';
import { detectTempo } from '../logic/tempo';
import { screen } from './screens';

export interface SettingsHost {
  settings: Settings;
  /** Applies and stores the current settings. */
  apply(): void;
  /** Creates (after a tap) and resumes the audio engine. */
  audio(): Promise<AudioEngine>;
  /** The track or its grid changed. */
  trackChanged(): void;
  reload(): void;
}
const $ = <T extends HTMLElement>(r: HTMLElement, s: string): T => r.querySelector<T>(s)!;
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const range = (id: string, label: string, v: number, min: number, max: number, step: number): string =>
  `<label class="opt" for="${id}"><span>${label}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${v}" /></label>`;
const toggle = (id: string, label: string, on: boolean): string => `<div class="opt"><span id="${id}L">${label}</span><button class="switch" id="${id}" role="switch" aria-labelledby="${id}L" aria-checked="${on}"><i></i></button></div>`;

export function openSettings(h: SettingsHost, back: () => void): void {
  const s = h.settings, before = s.quality;
  const again = (): void => openSettings(h, back);
  const r = screen(`<div class="screen dim"><div class="sheet scroll"><div class="head"><h2>Settings</h2><button class="play small" id="done" data-focus>Done</button></div>
    <div class="grid"><section>
      ${range('music', 'Music', s.music, 0, 1, 0.05)}${range('sfx', 'Effects', s.sfx, 0, 1, 0.05)}
      <div class="opt"><span>Beat</span><button class="link" id="beat">Use my beat</button></div>
      <div class="opt"><span>Audio delay <b id="dv">${Math.round(s.delayMs)} ms</b></span><button class="link" id="cal">Calibrate</button></div>
    </section><section>
      <div class="opt"><span>Graphics</span><div class="seg" role="radiogroup" aria-label="Graphics">${(['auto', 'low', 'medium', 'high'] as const).map((q) => `<button role="radio" data-q="${q}" aria-checked="${s.quality === q}">${q === 'medium' ? 'Med' : q[0]!.toUpperCase() + q.slice(1)}</button>`).join('')}</div></div>
      ${toggle('reduced', 'Reduced motion', s.reduced)}${toggle('vibrate', 'Vibration', s.vibrate)}
      <p class="note" id="qnote">Reduced motion turns off camera shake, slow motion and speed zoom.</p>
    </section></div></div></div>`, {
    done: () => { h.apply(); if (s.quality !== before) h.reload(); else back(); },
    beat: () => void openBeat(h, again), cal: () => void openCalibrate(h, again),
  });
  for (const k of ['music', 'sfx'] as const) $<HTMLInputElement>(r, `#${k}`).addEventListener('input', (e) => { s[k] = Number((e.target as HTMLInputElement).value); h.apply(); });
  for (const k of ['reduced', 'vibrate'] as const) $(r, `#${k}`).addEventListener('click', (e) => { s[k] = !s[k]; (e.currentTarget as HTMLElement).setAttribute('aria-checked', String(s[k])); h.apply(); });
  r.querySelectorAll<HTMLElement>('[data-q]').forEach((b) => b.addEventListener('click', () => {
    s.quality = b.dataset.q as Settings['quality'];
    r.querySelectorAll('[data-q]').forEach((o) => o.setAttribute('aria-checked', String(o === b)));
    $(r, '#qnote').textContent = s.quality !== before ? 'The city reloads with the new graphics when you press Done.' : '';
  }));
}

export async function openBeat(h: SettingsHost, back: () => void): Promise<void> {
  const a = await h.audio();
  let raf = 0;
  const leave = (): void => { cancelAnimationFrame(raf); a.stopMusic(); a.metronome(false); h.trackChanged(); back(); };
  const u = a.userTrack;
  const r = screen(`<div class="screen dim"><div class="sheet scroll"><div class="head"><h2>My beat</h2><button class="play small" id="done" data-focus>Done</button></div>
    <div class="row"><label class="link file">${u ? 'Choose another file' : 'Choose MP3 or WAV'}<input type="file" id="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac" /></label>
      ${u ? '<button class="link" id="builtin">Back to the built-in beat</button>' : ''}<span id="status">${u ? esc(u.name) : 'The file stays on this device.'}</span></div>
    ${u ? `<canvas id="wave" width="1200" height="150" aria-label="Start of the track. Tap to place the first beat."></canvas>
    <div class="tempo">
      <div class="field"><label for="bpm">BPM</label><div class="step"><button id="bm" aria-label="BPM down">−</button><input id="bpm" type="number" inputmode="decimal" min="40" max="260" step="0.1" value="${u.bpm}" /><button id="bp" aria-label="BPM up">+</button></div></div>
      <button class="tap" id="tap">TAP<small>along to the beat</small></button>
      <div class="field"><label for="off">First beat (ms)</label><div class="step"><button id="om" aria-label="Earlier">−</button><input id="off" type="number" inputmode="numeric" min="0" max="20000" step="1" value="${Math.round(u.offset * 1000)}" /><button id="op" aria-label="Later">+</button></div></div>
      <button class="link" id="prev">Play with clicks</button>
    </div><p class="note">Clicks should land on the kick and snare. Tap the waveform to move the first beat.</p>` : '<p class="note">Pick a track, check the tempo, and drop on your own beat. Nothing is uploaded.</p>'}
  </div></div>`, { done: leave, builtin: () => { a.setUserTrack(null); a.stopMusic(); a.metronome(false); cancelAnimationFrame(raf); void openBeat(h, back); } });

  const file = $<HTMLInputElement>(r, '#file'), status = $(r, '#status');
  file.addEventListener('change', async () => {
    const f = file.files?.[0]; if (!f) return;
    if (f.size > 80e6) { status.textContent = 'That file is over 80 MB. Try a shorter one.'; return; }
    status.textContent = 'Reading the track';
    try {
      const buffer = await a.decode(await f.arrayBuffer());
      if (buffer.duration < 4) throw new Error('short');
      const known = trackGrid(f.name), g = known ?? detectTempo(buffer.getChannelData(0), buffer.sampleRate) ?? { bpm: 150, offset: 0 };
      a.stopMusic(); a.metronome(false); cancelAnimationFrame(raf);
      a.setUserTrack({ name: f.name, buffer, bpm: g.bpm, offset: g.offset });
      void openBeat(h, back);
    } catch { status.textContent = 'This file could not be read. Try an MP3 or WAV of at least 4 seconds.'; }
  });
  if (!u) return;

  const bpm = $<HTMLInputElement>(r, '#bpm'), off = $<HTMLInputElement>(r, '#off'), tapBtn = $(r, '#tap'), prev = $(r, '#prev'), cv = $<HTMLCanvasElement>(r, '#wave');
  let on = false;
  const VIEW = 5; // seconds shown
  const data = u.buffer.getChannelData(0), peaks = new Float32Array(cv.width);
  for (let x = 0; x < cv.width; x++) { const i0 = Math.floor((x / cv.width) * VIEW * u.buffer.sampleRate), i1 = Math.floor(((x + 1) / cv.width) * VIEW * u.buffer.sampleRate); let m = 0; for (let i = i0; i < i1; i += 4) m = Math.max(m, Math.abs(data[i] ?? 0)); peaks[x] = m; }
  const draw = (): void => {
    const g = cv.getContext('2d')!, W = cv.width, H = cv.height, beat = 60 / u.bpm;
    g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(255,247,232,.62)';
    for (let x = 0; x < W; x += 3) { const k = peaks[x]! * H * 0.47; g.fillRect(x, H / 2 - k, 2, k * 2 + 1); }
    for (let t = u.offset, i = 0; t < VIEW; t += beat, i++) { g.fillStyle = i % 4 === 0 ? '#ffc46b' : 'rgba(255,196,107,.45)'; g.fillRect((t / VIEW) * W - 1.5, 0, i === 0 ? 5 : 3, H); }
    if (on) { const t = a.heard() - a.clock.start; if (t >= 0 && t < VIEW) { g.fillStyle = '#fff7e8'; g.fillRect((t / VIEW) * W, 0, 4, H); } tapBtn.style.setProperty('--p', String(Math.pow(1 - a.clock.phase(a.heard()), 3))); raf = requestAnimationFrame(draw); }
  };
  const changed = (from: 'type' | 'other'): void => {
    u.bpm = Math.round(clamp(u.bpm, 40, 260) * 10) / 10; u.offset = clamp(u.offset, 0, 20);
    a.clock.bpm = u.bpm; a.clock.offset = u.offset;
    if (from === 'other') { bpm.value = String(u.bpm); off.value = String(Math.round(u.offset * 1000)); }
    saveTrackGrid(u.name, { bpm: u.bpm, offset: u.offset });
    if (!on) draw();
  };
  const play = (v: boolean): void => {
    on = v; prev.textContent = v ? 'Stop' : 'Play with clicks';
    cancelAnimationFrame(raf);
    if (v) { a.startMusic(); a.metronome(true); } else { a.metronome(false); a.stopMusic(); }
    draw();
  };
  prev.addEventListener('click', () => play(!on));
  bpm.addEventListener('input', () => { const v = Number(bpm.value); if (v >= 40 && v <= 260) { u.bpm = v; changed('type'); } });
  off.addEventListener('input', () => { const v = Number(off.value); if (Number.isFinite(v)) { u.offset = v / 1000; changed('type'); } });
  for (const [id, d] of [['bm', -0.5], ['bp', 0.5]] as const) $(r, `#${id}`).addEventListener('click', () => { u.bpm += d; changed('other'); });
  for (const [id, d] of [['om', -0.01], ['op', 0.01]] as const) $(r, `#${id}`).addEventListener('click', () => { u.offset += d; changed('other'); });
  const tap = new TapTempo();
  tapBtn.addEventListener('pointerdown', (e) => {
    if (!on) { play(true); a.metronome(false); tap.reset(); return; }
    a.metronome(false);
    const t = tap.tap(e.timeStamp / 1000);
    tapBtn.querySelector('small')!.textContent = t ? `${t} BPM` : `${Math.max(1, 4 - tap.count)} more`;
    if (t) {
      u.bpm = Math.abs(t - Math.round(t)) < 0.25 ? Math.round(t) : t;
      // The last tap also says where the beat is.
      const pos = a.heard(e.timeStamp) - a.clock.start, beat = 60 / u.bpm;
      u.offset = ((pos % beat) + beat) % beat; changed('other');
    }
  });
  cv.addEventListener('pointerdown', (e) => { const b = cv.getBoundingClientRect(); u.offset = clamp((e.clientX - b.left) / b.width) * VIEW; changed('other'); });
  draw();
}

export async function openCalibrate(h: SettingsHost, back: () => void): Promise<void> {
  const a = await h.audio(), s = h.settings;
  const NEED = 10;
  let raf = 0, errors: number[] = [];
  a.stopMusic();
  // A plain click track at 100 BPM: far enough apart to tell a 300 ms delay from the next beat.
  a.clock.bpm = 100; a.clock.offset = 0; a.clock.start = a.ctx.currentTime + 0.4; a.metronome(true);
  const leave = (): void => { cancelAnimationFrame(raf); a.metronome(false); h.apply(); h.trackChanged(); back(); };
  const r = screen(`<div class="screen dim"><div class="sheet"><div class="head"><h2>Audio delay</h2><button class="play small" id="done">Done</button></div>
    <div class="cal"><button class="tap big" id="tap">TAP<small>${NEED} times, on every click</small></button>
    <div><p class="note" id="say">Bluetooth headphones play late. Put on what you will play with, then tap when you <b>hear</b> each click.</p>
    ${range('delay', `<span id="dl">${Math.round(s.delayMs)} ms</span>`, s.delayMs, 0, 500, 5)}
    <p class="note">Check: the circle should flash together with the click.</p></div></div></div></div>`, { done: leave });
  const pad = $(r, '#tap'), small = pad.querySelector('small')!, slider = $<HTMLInputElement>(r, '#delay'), say = $(r, '#say');
  const set = (ms: number): void => { s.delayMs = Math.round(clamp(ms, 0, 500)); slider.value = String(s.delayMs); $(r, '#dl').textContent = `${s.delayMs} ms`; h.apply(); };
  slider.addEventListener('input', () => set(Number(slider.value)));
  pad.addEventListener('pointerdown', (e) => {
    if (errors.length >= NEED) errors = [];
    let err = a.clock.errorAt(a.heard(e.timeStamp) + a.userDelay);
    if (err < -0.12) err += a.clock.beatLength;
    errors.push(err);
    small.textContent = errors.length < NEED ? `${NEED - errors.length} more` : 'Tap to measure again';
    if (errors.length === NEED) { set(calibrationOffset(errors) * 1000); say.textContent = s.delayMs < 25 ? 'No noticeable delay. You are set.' : `Measured ${s.delayMs} ms. Beats are now judged by what you hear.`; }
  });
  const tick = (): void => { pad.style.setProperty('--p', String(Math.pow(1 - a.clock.phase(a.heard()), 4))); raf = requestAnimationFrame(tick); };
  tick();
}
