import RAPIER from '@dimforge/rapier3d-compat';
import './ui/style.css';
import { AudioEngine, preloadAudio } from './audio/engine';
import { Game } from './game';
import { Input } from './input/input';
import { QUALITY, ResolutionGovernor, pickQuality, type QualityName } from './logic/quality';
import { Stage } from './render/renderer';
import { Hud } from './ui/hud';
import { logoSvg } from './ui/logo';
import { createFacadeTextures } from './world/facadeTextures';

const params = new URLSearchParams(location.search);
const debug = params.has('debug');
const boot = document.querySelector<HTMLElement>('#boot')!, bootText = document.querySelector<HTMLElement>('#bootText')!;
const screens = document.querySelector<HTMLElement>('#screens')!;
const frame = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

async function main(): Promise<void> {
  const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches;
  document.body.classList.toggle('touch', touch);
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') document.body.classList.add('touch'); }, { passive: true });
  const nav = navigator as Navigator & { deviceMemory?: number };
  const auto = pickQuality({ touch, cores: nav.hardwareConcurrency || 4, memoryGb: nav.deviceMemory ?? 4, shortSide: Math.min(screen.width, screen.height) });
  const wanted = params.get('q');
  const quality = QUALITY[(wanted && wanted in QUALITY ? wanted : auto) as QualityName];

  const audioAssets = preloadAudio();
  audioAssets.catch(() => { /* reported on Play */ });
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
  const stage = new Stage(canvas, quality, params.has('webgl'));
  await Promise.all([RAPIER.init(), stage.init()]);
  bootText.textContent = 'Building the city';
  await frame();
  const tex = await createFacadeTextures(quality.facadeSize, quality.anisotropy, frame);
  const hud = new Hud(), input = new Input(document.body);
  const seed = Number(params.get('seed')) || 2407;
  let game = new Game({ stage, hud, input, tex, quality }, seed);
  let audio: AudioEngine | null = null;

  const showTitle = (): void => {
    screens.innerHTML = `<div class="screen title">${logoSvg()}<div class="foot"><div class="side">Evacuated city. One truck. Too much bass.</div><button class="play" id="play">Play</button><div class="side">Best with headphones</div></div></div>`;
    screens.querySelector<HTMLElement>('#play')!.addEventListener('click', async () => {
      audio ??= new AudioEngine();
      const a = audio;
      const resumed = a.resume();
      await Promise.all([resumed, a.load(audioAssets)]);
      screens.innerHTML = '';
      game.start(a);
    });
  };
  input.onDrop = (t) => game.drop(t);
  input.onPause = () => { if (game.mode === 'run') { game.paused = !game.paused; void (game.paused ? audio?.suspend() : audio?.resume()); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden && game.mode === 'run' && !game.paused) { game.paused = true; input.releaseAll(); void audio?.suspend(); } });

  addEventListener('resize', () => stage.resize());
  showTitle();
  game.update(0.016);
  boot.classList.add('gone');

  const gov = new ResolutionGovernor(touch ? 1000 / 34 : 1000 / 58);
  const dbg = document.querySelector<HTMLElement>('#debug')!;
  dbg.hidden = !debug;
  let last = performance.now(), fps = 0, dbgT = 0;
  stage.renderer.setAnimationLoop(() => {
    const now = performance.now(), ms = now - last; last = now;
    game.update(ms / 1000);
    fps = fps ? fps + (1000 / Math.max(1, ms) - fps) * 0.08 : 1000 / Math.max(1, ms);
    if (!params.has('fixedres') && gov.sample(ms, ms / 1000)) stage.setRenderScale(gov.scale);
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
