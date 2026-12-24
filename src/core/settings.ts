import { load, save } from './storage';
import type { QualityName } from '../logic/quality';

export interface Settings { music: number; sfx: number; delayMs: number; reduced: boolean; vibrate: boolean; quality: 'auto' | QualityName }
const prefersLess = (): boolean => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

export function loadSettings(): Settings {
  const s = load<Settings>('settings', { music: 0.8, sfx: 0.9, delayMs: 0, reduced: prefersLess(), vibrate: true, quality: 'auto' });
  const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  s.music = num(s.music, 0, 1, 0.8); s.sfx = num(s.sfx, 0, 1, 0.9); s.delayMs = num(s.delayMs, 0, 500, 0);
  if (!['auto', 'low', 'medium', 'high'].includes(s.quality)) s.quality = 'auto';
  return s;
}
export const saveSettings = (s: Settings): void => save('settings', s);

/** Remembered tempo per file name. The audio itself is never stored or sent anywhere. */
interface Grid { bpm: number; offset: number }
export function trackGrid(name: string): Grid | null { return load<Record<string, Grid>>('tracks', {})[name] ?? null; }
export function saveTrackGrid(name: string, g: Grid): void {
  const all = load<Record<string, Grid>>('tracks', {}), keys = Object.keys(all);
  if (keys.length > 30) delete all[keys[0]!];
  all[name] = g; save('tracks', all);
}
