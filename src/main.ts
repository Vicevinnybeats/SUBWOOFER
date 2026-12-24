import * as THREE from 'three';
import './style.css';
import { Sound } from './audio';
import { CONFIG } from './config';
import { App } from './app';
import { Game, type Options } from './game';
import { Input } from './input';
import { autopilot } from './logic/autopilot';
import { Ui } from './ui';
import { Airport } from './world/airport';

const params = new URLSearchParams(location.search), canvas = document.querySelector<HTMLCanvasElement>('#view')!, KEY = 'plane.v1';
type Q = keyof typeof CONFIG.quality;
const touch = matchMedia('(pointer: coarse)').matches, cores = navigator.hardwareConcurrency || 4;
const asked = params.get('q'), quality: Q = asked && asked in CONFIG.quality ? (asked as Q) : touch ? (cores <= 4 ? 'low' : 'medium') : 'high', Qy = CONFIG.quality[quality];

const opt: Options = { sound: true, motion: !matchMedia('(prefers-reduced-motion: reduce)').matches };
try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Options>; if (typeof s.sound === 'boolean') opt.sound = s.sound; if (typeof s.motion === 'boolean') opt.motion = s.motion; } catch { /* storage unavailable */ }

async function main(): Promise<void> {
  // Signs and liveries are painted with this font, so it has to be there first.
  try { await Promise.race([document.fonts.load('900 40px "Overpass Variable"', 'ABC™'), new Promise((r) => setTimeout(r, 2500))]); } catch { /* fallback font */ }
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  let scale = 1; const size = (): void => { renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Qy.dpr) * scale); renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(34, 1, 5, 420); size();
  const port = new Airport(scene, renderer, Qy.shadow), sound = new Sound(); sound.on = opt.sound;
  const ui = new Ui(opt, () => { sound.mute(opt.sound); try { localStorage.setItem(KEY, JSON.stringify(opt)); } catch { /* storage unavailable */ } });
  const input = new Input(canvas), game = new Game(scene, cam, port, ui, input, sound, opt), app = new App({ scene, cam, port, ui, input, snd: sound, opt, game, bits: game.bits, plane: game.plane, done: () => {} });
  input.onFirst = () => sound.start(); document.addEventListener('pointerdown', () => sound.start(), { passive: true });
  document.addEventListener('visibilitychange', () => { input.release(); sound.pause(document.hidden); }); addEventListener('resize', size);

  const dbg = document.querySelector<HTMLElement>('#debug')!; dbg.hidden = !params.has('debug');
  let last = performance.now(), avg = 16, hold = 3, shown = 0;
  const frame = (now: number): void => {
    const ms = Math.max(0, now - last); last = now; app.update(ms / 1000); renderer.render(scene, cam);
    if (ms < 250) avg += (ms - avg) * 0.05;
    // Too slow: give up sharpness before anything else.
    hold -= ms / 1000; if (hold < 0 && !document.hidden) { const b = scale; if (avg > 25) scale = Math.max(0.6, scale - 0.12); else if (avg < 17.5 && scale < 1) scale = Math.min(1, scale + 0.06); if (b !== scale) size(); hold = scale > b ? 5 : 1.5; }
    if (!dbg.hidden && now - shown > 300) { shown = now; dbg.textContent = `${(1000 / avg).toFixed(0)} fps  ${avg.toFixed(1)} ms\n${quality}  x${scale.toFixed(2)}\ndraws ${renderer.info.render.calls}  tris ${(renderer.info.render.triangles / 1000).toFixed(0)}k`; }
  };
  frame(performance.now()); renderer.setAnimationLoop(frame); document.querySelector('#boot')!.classList.add('gone');
  if (params.has('test')) (window as unknown as { __game: unknown }).__game = { app, game, input, renderer, autopilot: () => autopilot(game.rig, game.level), stop: () => renderer.setAnimationLoop(null), draw: () => renderer.render(scene, cam) };
}
main().catch((e: unknown) => { console.error(e); document.querySelector('#boot b')!.textContent = 'This device cannot show the airport.'; });
