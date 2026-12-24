/** localStorage that never throws: private mode, full disk or broken JSON all fall back to defaults. */
const KEY = 'subwoofer.v1.';

export function load<T extends object>(name: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(KEY + name);
    const v: unknown = raw ? JSON.parse(raw) : null;
    return v && typeof v === 'object' ? { ...fallback, ...(v as Partial<T>) } : { ...fallback };
  } catch { return { ...fallback }; }
}
export function save(name: string, value: object): void {
  try { localStorage.setItem(KEY + name, JSON.stringify(value)); } catch { /* storage unavailable */ }
}

export interface Best { score: number; chain: number; perfects: number; destroyed: number }
export const NO_BEST: Best = { score: 0, chain: 0, perfects: 0, destroyed: 0 };
