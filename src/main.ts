import RAPIER from '@dimforge/rapier3d-compat';
import './ui/style.css';
import { AudioEngine, preloadAudio } from './audio/engine';
import { Game } from './game';
import { Input } from './input/input';
import { QUALITY, ResolutionGovernor, lower, pickQuality, type QualityName } from './logic/quality';
import { Stage } from './render/renderer';
import { loadSettings, saveSettings } from './core/settings';
import { openSettings, type SettingsHost } from './ui/settings';
import { Hud } from './ui/hud';
import { clearScreen, endScreen, pauseScreen, titleScreen } from './ui/screens';
import { NO_BEST, load, save, type Best } from './core/storage';
import type { Outcome } from './logic/run';
import { Model } from './world/geo';
import { createFacadeTextures } from './world/facadeTextures';

const params = new URLSearchParams(location.search);
const debug = params.has('debug');
const boot = document.querySelector<HTMLElement>('#boot')!, bootText = document.querySelector<HTMLElement>('#bootText')!;
const frame = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

async function main(): Promise<void> {
  const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches;
  document.body.classList.toggle('touch', touch);
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') document.body.classList.add('touch'); }, { passive: true });
  const nav = navigator as Navigator & { deviceMemory?: number };
  const auto = pickQuality({ touch, cores: nav.hardwareConcurrency || 4, memoryGb: nav.deviceMemory ?? 4, shortSide: Math.min(screen.width, screen.height) });
  const settings = loadSettings();
  const wanted = params.get('q') ?? settings.quality;
  // A device that struggled last time starts one step lower.
  const learned = load<{ quality?: QualityName }>('device', {}).quality;
  const picked = learned && learned in QUALITY ? learned : auto;
  const quality = QUALITY[(wanted && wanted in QUALITY ? wanted : picked) as QualityName];
  Model.lite = quality.name !== 'high';

  const audioAssets = preloadAudio();
  audioAssets.catch(() => { /* reported on Play */ });
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
  const stage = new Stage(canvas, quality, params.has('webgl'));
  await Promise.all([RAPIER.init(), stage.init()]);
  bootText.textContent = 'Building the city';
  await frame();
  const tex = await createFacadeTextures(quality.facadeSize, quality.anisotropy, frame);
  const hud = new Hud(), input = new Input(document.body);
  let seed = Number(params.get('seed')) || 2407;
  const build = (): Game => { const g = new Game({ stage, hud, input, tex, quality }, seed); g.onOver = finished; applyTo(g); return g; };
  const applyTo = (g: Game): void => { g.camera.reduced = settings.reduced; g.vibrate = settings.vibrate; };
  let audio: AudioEngine | null = null;
  let best = load<Best>('best', NO_BEST);

  const finished = (outcome: Outcome): void => {
    const s = game.scoring, newBest = s.score > best.score;
    best = { score: Math.max(best.score, s.score), chain: Math.max(best.chain, s.bestChain), perfects: Math.max(best.perfects, s.perfects), destroyed: Math.max(best.destroyed, s.destroyedShare) };
    save('best', best);
    endScreen({ outcome, score: s.score, chain: s.bestChain, perfects: s.perfects, destroyed: s.destroyedShare, best, newBest }, {
      again: () => void rebuild(true), fresh: () => { seed = 1 + Math.floor(Math.random() * 99999); void rebuild(true); }, quit: () => void rebuild(false),
    });
  };
  let game = build();
  const applySettings = (): void => {
    saveSettings(settings); applyTo(game);
    document.body.classList.toggle('reduced', settings.reduced);
    audio?.setVolumes(settings.music / 0.8, settings.sfx / 0.9); if (audio) audio.userDelay = settings.delayMs / 1000;
  };
  const getAudio = async (): Promise<AudioEngine> => {
    if (!audio) { audio = new AudioEngine(); audio.onInterrupted = () => pause(); }
    const a = audio;
    await Promise.all([a.resume(), a.load(audioAssets)]);
    applySettings();
    return a;
  };
  /** The beat screens borrow the music player; a paused run restarts its music afterwards. */
  let musicDirty = false;
  const host: SettingsHost = { settings, apply: applySettings, audio: getAudio, trackChanged: () => { musicDirty = true; }, reload: () => location.reload() };

  /** Throws the old city away and builds the next one behind the loading screen. */
  const rebuild = async (play: boolean): Promise<void> => {
    input.enabled = false; input.releaseAll();
    void audio?.resume(); audio?.stopMusic(); audio?.updateEngine(0, 0, false);
    bootText.textContent = 'Putting the city back up'; boot.classList.remove('gone'); hud.show(false); clearScreen();
    await new Promise((r) => setTimeout(r, 60));
    game.dispose(); game = build(); game.update(0.016);
    await frame();
    boot.classList.add('gone');
    if (play) { const a = await getAudio(); musicDirty = false; game.start(a); } else showTitle();
  };

  /** Phones: hide the browser bars, keep the screen on and landscape. All optional, all may be refused. */
  const immerse = async (): Promise<void> => {
    if (!touch) return;
    try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch { /* iPhone browsers */ }
    try { await (screen.orientation as unknown as { lock?(o: string): Promise<void> }).lock?.('landscape'); } catch { /* not allowed */ }
    try { await (navigator as unknown as { wakeLock?: { request(t: string): Promise<unknown> } }).wakeLock?.request('screen'); } catch { /* unsupported */ }
  };
  const play = async (): Promise<void> => {
    void immerse();
    const a = await getAudio();
    musicDirty = false; clearScreen(); game.start(a);
  };
  const showTitle = (): void => titleScreen(best, { play: () => void play(), settings: () => openSettings(host, showTitle) });

  const pause = (): void => {
    if (game.mode !== 'run' || game.paused) return;
    game.paused = true; input.enabled = false; input.releaseAll(); void audio?.suspend();
    showPause();
  };
  const showPause = (): void => pauseScreen({ resume, restart: () => void rebuild(true), settings: () => openSettings(host, () => { void audio?.suspend(); showPause(); }), quit: () => void rebuild(false) });
  const resume = (): void => {
    if (!game.paused) return;
    void getAudio().then((a) => { if (musicDirty) { musicDirty = false; a.startMusic(); } });
    clearScreen(); game.paused = false; input.enabled = true;
  };
  input.onDrop = (t) => game.drop(t);
  input.onPause = () => { if (!game.paused) pause(); else if (document.querySelector('#resume')) resume(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); void audio?.suspend(); } else if (game.mode !== 'run' || document.querySelector('.sheet')) void audio?.resume(); });

  addEventListener('resize', () => stage.resize());
  applySettings();
  showTitle();
  game.update(0.016);
  boot.classList.add('gone');

  const gov = new ResolutionGovernor(touch ? 1000 / 34 : 1000 / 58);
  const dbg = document.querySelector<HTMLElement>('#debug')!;
  dbg.hidden = !debug;
  let relieved = false;
  let last = performance.now(), fps = 0, dbgT = 0;
  stage.renderer.setAnimationLoop(() => {
    const now = performance.now(), ms = now - last; last = now;
    game.update(ms / 1000);
    fps = fps ? fps + (1000 / Math.max(1, ms) - fps) * 0.08 : 1000 / Math.max(1, ms);
    if (!params.has('fixedres') && !game.paused && gov.sample(ms, ms / 1000)) stage.setRenderScale(gov.scale);
    if (gov.overloaded && !relieved) {
      relieved = true; stage.shadowEvery = Math.max(3, stage.shadowEvery);
      if (!wanted || !(wanted in QUALITY)) save('device', { quality: lower(quality.name) });
    }
    if (debug && (dbgT += ms) > 250) {
      dbgT = 0;
      const i = stage.renderer.info.render;
      dbg.textContent = `${fps.toFixed(0)} fps  ${gov.averageMs.toFixed(1)} ms\n${stage.backendName}  ${quality.name}  x${gov.scale.toFixed(2)}\ndraws ${i.drawCalls}  tris ${(i.triangles / 1000).toFixed(0)}k\nbodies ${game.destruction.chunks.activeBodies}  chunks ${game.destruction.chunks.live.length}`;
    }
  });
  if (debug || params.has('test')) (window as unknown as { __sub: unknown }).__sub = { get game() { return game; }, set game(g: Game) { game = g; }, stage, input, get audio() { return audio; } };
}

main().catch((e: unknown) => {
  console.error(e);
  bootText.textContent = `The city could not load on this device. ${e instanceof Error ? e.message : ''}`;
});
