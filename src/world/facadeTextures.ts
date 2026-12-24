import * as THREE from 'three/webgpu';
import { Rng, clamp } from '../core/math';
import { LAYER_COUNT } from './layers';

interface Paint { c?: string; h?: number; g?: number; a?: number }

/** Paints albedo, height and glass at the same time so they always line up. */
class LayerPainter {
  readonly col: CanvasRenderingContext2D;
  readonly hgt: CanvasRenderingContext2D;
  readonly gls: CanvasRenderingContext2D;
  readonly k: number;
  constructor(readonly size: number) {
    const mk = (): CanvasRenderingContext2D => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      return c.getContext('2d', { willReadFrequently: true })!;
    };
    this.col = mk(); this.hgt = mk(); this.gls = mk();
    this.k = size / 512;
  }
  /** Coordinates are in a 512 x 512 space, y down. */
  rect(x: number, y: number, w: number, h: number, p: Paint): this {
    const k = this.k;
    const go = (ctx: CanvasRenderingContext2D, style: string): void => {
      ctx.globalAlpha = p.a ?? 1;
      ctx.fillStyle = style;
      ctx.fillRect(x * k, y * k, w * k, h * k);
      ctx.globalAlpha = 1;
    };
    if (p.c) go(this.col, p.c);
    if (p.h !== undefined) { const v = Math.round(p.h * 255); go(this.hgt, `rgb(${v},${v},${v})`); }
    if (p.g !== undefined) { const v = Math.round(p.g * 255); go(this.gls, `rgb(${v},${v},${v})`); }
    return this;
  }
  shade(x: number, y: number, w: number, h: number, from: string, to: string, horizontal = false): this {
    const k = this.k;
    const g = horizontal ? this.col.createLinearGradient(x * k, 0, (x + w) * k, 0) : this.col.createLinearGradient(0, y * k, 0, (y + h) * k);
    g.addColorStop(0, from); g.addColorStop(1, to);
    this.col.fillStyle = g;
    this.col.fillRect(x * k, y * k, w * k, h * k);
    return this;
  }
}

const glassTones = ['#20262f', '#1b222b', '#262b33', '#191f28'];

function window_(p: LayerPainter, r: Rng, x: number, y: number, w: number, h: number, o: { frame?: string; mullions?: number; transom?: number; depth?: number; reveal?: string } = {}): void {
  const frame = o.frame ?? '#4a453f', depth = o.depth ?? 0.25;
  p.rect(x - 5, y - 5, w + 10, h + 10, { c: o.reveal ?? '#3a352f', h: depth + 0.12, g: 0 });
  p.rect(x, y, w, h, { c: frame, h: depth, g: 0 });
  const m = o.mullions ?? 1, f = 6;
  const cols = m + 1, pw = (w - f * (cols + 1)) / cols;
  const t = o.transom ?? 0;
  for (let i = 0; i < cols; i++) {
    const px = x + f + i * (pw + f);
    const rows: Array<[number, number]> = t ? [[y + f, h * t - f * 1.5], [y + h * t + f * 0.5, h * (1 - t) - f * 1.5]] : [[y + f, h - f * 2]];
    for (const [py, ph] of rows) {
      p.rect(px, py, pw, ph, { c: r.pick(glassTones), h: depth - 0.12, g: 1 });
      p.shade(px, py, pw, ph, 'rgba(0,0,0,.45)', 'rgba(60,72,88,.25)');
    }
  }
  // Contact shadow from the lintel, light catching the sill.
  p.shade(x, y, w, 26, 'rgba(0,0,0,.6)', 'rgba(0,0,0,0)');
}

type Painter = (p: LayerPainter, r: Rng) => void;

const brick: Painter = (p, r) => {
  p.rect(0, 0, 512, 512, { c: '#8a8078', h: 0.55, g: 0 });
  const bh = 8, bw = 21.33;
  for (let row = 0; row < 64; row++) for (let i = -1; i < 25; i++) {
    const v = 150 + r.range(-26, 26);
    p.rect(i * bw + (row % 2) * bw * 0.5, row * bh, bw - 1.6, bh - 1.6, { c: `rgb(${v + 14},${v * 0.92},${v * 0.86})`, h: 0.62 + r.range(-0.02, 0.03) });
  }
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const x = i * 256 + 68, y = j * 256 + 44;
    p.rect(x - 14, y - 20, 148, 18, { c: '#cfc4b2', h: 0.8 });
    window_(p, r, x, y, 120, 160, { mullions: 1, transom: 0.48, depth: 0.3 });
    p.rect(x - 16, y + 164, 152, 13, { c: '#d8cdbb', h: 0.92 });
    p.shade(x - 10, y + 177, 140, 40, 'rgba(20,14,10,.38)', 'rgba(20,14,10,0)');
  }
};
const grid: Painter = (p, r) => {
  p.rect(0, 0, 512, 512, { c: '#c9c2b6', h: 0.85, g: 0 });
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const x = i * 256 + 26, y = j * 256 + 24;
    p.rect(x, y, 204, 196, { c: '#6d675f', h: 0.35 });
    window_(p, r, x + 14, y + 18, 176, 166, { mullions: 2, transom: 0.7, depth: 0.22, frame: '#2d2b2a' });
    p.shade(x, y, 204, 34, 'rgba(0,0,0,.62)', 'rgba(0,0,0,0)');
    p.shade(x, y, 26, 196, 'rgba(0,0,0,.4)', 'rgba(0,0,0,0)', true);
  }
  for (let i = 0; i < 2; i++) p.rect(0, i * 256 + 244, 512, 3, { c: '#8d877d', h: 0.7 });
};
const curtain: Painter = (p, r) => {
  p.rect(0, 0, 512, 512, { c: '#3a4048', h: 0.6, g: 0 });
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) {
    const x = i * 128 + 5, y = j * 256;
    p.rect(x, y + 6, 118, 178, { c: r.pick(['#1a232d', '#1d2731', '#212b36', '#17202a']), h: 0.45, g: 1 });
    p.shade(x, y + 6, 118, 178, 'rgba(0,0,0,.35)', 'rgba(80,96,116,.25)');
    p.rect(x, y + 192, 118, 58, { c: r.pick(['#2b3640', '#303b46']), h: 0.45, g: 0.72 });
  }
  for (let i = 0; i < 4; i++) p.rect(i * 128 - 3, 0, 8, 512, { c: '#7d8288', h: 0.95 });
  p.rect(509, 0, 3, 512, { c: '#7d8288', h: 0.95 });
};
const ribbon: Painter = (p, r) => {
  p.rect(0, 0, 512, 512, { c: '#c6bca9', h: 0.8, g: 0 });
  for (let j = 0; j < 2; j++) {
    const y = j * 256 + 40;
    p.rect(0, y, 512, 128, { c: '#33302d', h: 0.35 });
    for (let i = 0; i < 6; i++) {
      p.rect(i * 85.34 + 4, y + 8, 77, 112, { c: r.pick(glassTones), h: 0.25, g: 1 });
      p.shade(i * 85.34 + 4, y + 8, 77, 112, 'rgba(0,0,0,.5)', 'rgba(70,82,98,.25)');
    }
    p.rect(0, y + 128, 512, 10, { c: '#ded5c4', h: 0.98 });
    p.shade(0, y + 138, 512, 60, 'rgba(40,28,18,.32)', 'rgba(40,28,18,0)');
    for (let i = 0; i < 4; i++) p.rect(i * 128, y + 138, 2, 78, { c: '#978d7c', h: 0.62 });
  }
};
const deco: Painter = (p, r) => {
  p.rect(0, 0, 512, 512, { c: '#cdbf9f', h: 0.6, g: 0 });
  for (let i = 0; i < 2; i++) {
    const x0 = i * 256;
    for (let j = 0; j < 2; j++) {
      window_(p, r, x0 + 78, j * 256 + 30, 100, 166, { mullions: 1, transom: 0.35, depth: 0.2, frame: '#5a4a35' });
      p.rect(x0 + 74, j * 256 + 200, 108, 50, { c: '#8f7a55', h: 0.5 });
      for (let k = 0; k < 6; k++) p.rect(x0 + 80 + k * 17, j * 256 + 206, 9, 38, { c: '#b59c6c', h: 0.72 });
    }
    p.rect(x0, 0, 44, 512, { c: '#ded2b6', h: 0.98 });
    p.shade(x0 + 44, 0, 18, 512, 'rgba(0,0,0,.35)', 'rgba(0,0,0,0)', true);
    p.rect(x0 + 212, 0, 44, 512, { c: '#d6c9ab', h: 0.9 });
    p.rect(x0 + 18, 0, 5, 512, { c: '#a2947a', h: 0.8 });
  }
};
const plaster: Painter = (p, r) => {
  p.rect(0, 0, 512, 512, { c: '#d9cdbb', h: 0.6, g: 0 });
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const x = i * 256 + 84, y = j * 256 + 34, tall = (i + j) % 2 === 0;
    const h = tall ? 196 : 150;
    window_(p, r, x, y, 88, h, { mullions: 1, transom: tall ? 0.24 : 0, depth: 0.28, frame: '#e4dccd', reveal: '#9c8f7e' });
    const shut = r.pick(['#5e6b5f', '#6a5a4b', '#4f5d68']);
    for (const sx of [x - 50, x + 92]) {
      p.rect(sx, y - 3, 44, h + 6, { c: shut, h: 0.82 });
      for (let s = 0; s < h - 8; s += 9) p.rect(sx + 5, y + 3 + s, 34, 4, { c: 'rgba(0,0,0,.32)', h: 0.7 });
    }
    p.rect(x - 8, y + h + 4, 104, 9, { c: '#eee4d3', h: 0.9 });
  }
  p.rect(0, 250, 512, 6, { c: '#c3b7a4', h: 0.75 });
};
const shop: Painter = (p, r) => {
  p.rect(0, 0, 512, 512, { c: '#3b3632', h: 0.7, g: 0 });
  for (let i = 0; i < 2; i++) {
    const x = i * 256;
    p.rect(x + 14, 34, 228, 74, { c: r.pick(['#7c3b2a', '#2e4a4f', '#a07a35', '#34384a']), h: 0.95 });
    p.rect(x + 40, 60, r.range(110, 170), 20, { c: '#e9dcc0', h: 0.97, a: 0.85 });
    p.shade(x + 14, 108, 228, 44, 'rgba(0,0,0,.75)', 'rgba(0,0,0,.1)');
    const door = i === 0 ? 150 : 24;
    p.rect(x + 20, 122, 216, 330, { c: '#1b1a1a', h: 0.3 });
    for (const [wx, ww] of i === 0 ? [[24, 120]] as const : [[112, 122]] as const) {
      p.rect(x + wx, 130, ww, 280, { c: '#1d232a', h: 0.2, g: 1 });
      p.shade(x + wx, 130, ww, 280, 'rgba(0,0,0,.5)', 'rgba(92,80,62,.35)');
    }
    p.rect(x + door, 150, 74, 330, { c: '#4a4038', h: 0.42 });
    p.rect(x + door + 10, 164, 54, 210, { c: '#1a2027', h: 0.25, g: 1 });
    p.rect(x + 20, 414, i === 0 ? 124 : 0, 66, { c: '#57504a', h: 0.6 });
    p.rect(x + 112, 414, i === 0 ? 0 : 124, 66, { c: '#57504a', h: 0.6 });
  }
  p.rect(0, 0, 512, 26, { c: '#a79c8b', h: 1 });
  p.rect(0, 482, 512, 30, { c: '#2c2a29', h: 0.8 });
};
const base: Painter = (p, r) => {
  p.rect(0, 0, 512, 512, { c: '#8f867a', h: 0.8, g: 0 });
  for (let y = 0; y < 512; y += 64) for (let i = 0; i < 5; i++) {
    const v = r.range(148, 184), x = i * 128 - ((y / 64) % 2) * 64;
    p.rect(x + 3, y + 3, 122, 58, { c: `rgb(${v},${v * 0.95},${v * 0.86})`, h: 0.9 + r.range(-0.03, 0.05) });
  }
  for (let i = 0; i < 2; i++) window_(p, r, i * 256 + 58, 96, 140, 300, { mullions: 1, transom: 0.28, depth: 0.25, frame: '#3b3029' });
};
const interior: Painter = (p, r) => {
  // A cut through the building: slab edges, dark rooms, torn plaster, rebar.
  p.rect(0, 0, 512, 512, { c: '#4a4541', h: 0.3, g: 0 });
  for (let j = 0; j < 2; j++) {
    const y = j * 256;
    for (let i = 0; i < 3; i++) p.rect(i * 171, y + 44, 171, 212, { c: r.pick(['#6a5f52', '#5a5650', '#72604c', '#505358']), h: 0.3 });
    p.shade(0, y + 44, 512, 212, 'rgba(0,0,0,.72)', 'rgba(0,0,0,.25)');
    for (let i = 0; i < 3; i++) p.rect(i * 171 - 8, y + 44, 16, 212, { c: '#9a9084', h: 0.75 });
    p.rect(0, y, 512, 44, { c: '#a89f92', h: 0.9 });
    p.shade(0, y + 26, 512, 18, 'rgba(0,0,0,0)', 'rgba(0,0,0,.4)');
    for (let i = 0; i < 34; i++) p.rect(r.range(0, 512), y + r.range(2, 40), r.range(3, 10), r.range(3, 10), { c: r.pick(['#7d746a', '#c2b9ab', '#8a6a4a']), h: r.range(0.7, 1) });
    for (let i = 0; i < 9; i++) p.rect(r.range(0, 512), y + r.range(6, 34), 3, 46, { c: '#6b4a34', h: 1 });
  }
};
const concrete: Painter = (p, r) => {
  p.rect(0, 0, 512, 512, { c: '#a39b8f', h: 0.6, g: 0 });
  for (let i = 0; i < 500; i++) {
    const v = r.range(110, 190);
    p.rect(r.range(0, 512), r.range(0, 512), r.range(1, 7), r.range(1, 7), { c: `rgb(${v},${v * 0.96},${v * 0.9})`, h: r.range(0.5, 0.75), a: 0.5 });
  }
  for (let i = 0; i < 12; i++) p.rect(r.range(0, 500), r.range(0, 500), r.range(30, 160), r.range(30, 160), { c: 'rgba(60,52,44,.12)' });
};
const metal: Painter = (p) => {
  p.rect(0, 0, 512, 512, { c: '#a7a9aa', h: 0.6, g: 0 });
  for (let x = 0; x < 512; x += 32) {
    p.rect(x, 0, 14, 512, { h: 0.95 });
    p.shade(x + 14, 0, 18, 512, 'rgba(0,0,0,.3)', 'rgba(0,0,0,.02)', true);
  }
  p.rect(0, 254, 512, 4, { c: '#6a6a69', h: 0.4 });
};
const warehouse: Painter = (p, r) => {
  brick(p, r);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const x = i * 256 + 28, y = j * 256 + 32;
    p.rect(x - 8, y - 8, 216, 200, { c: '#3a322c', h: 0.4, g: 0 });
    for (let a = 0; a < 5; a++) for (let b = 0; b < 4; b++) {
      p.rect(x + a * 40.5 + 2, y + b * 47 + 2, 36, 42, { c: r.pick(['#232c30', '#2b3334', '#1c2429', '#3a4140']), h: 0.25, g: r.chance(0.12) ? 0.1 : 1 });
    }
    p.shade(x - 8, y - 8, 216, 30, 'rgba(0,0,0,.6)', 'rgba(0,0,0,0)');
    p.rect(x - 14, y + 194, 228, 14, { c: '#c4b8a4', h: 0.95 });
  }
};

const PAINTERS: Painter[] = [brick, grid, curtain, ribbon, deco, plaster, shop, base, interior, concrete, metal, warehouse];

/** Tileable fractal value noise in 0..1. */
export function tileNoise(size: number, cells: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  const r = new Rng(seed);
  let amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o, g = new Float32Array(n * n).map(() => r.next());
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * n, y0 = Math.floor(gy), fy = gy - y0, v = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % n;
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * n, x0 = Math.floor(gx), fx = gx - x0, u = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % n;
        const a = g[y0 * n + x0]! * (1 - u) + g[y0 * n + x1]! * u, b = g[y1 * n + x0]! * (1 - u) + g[y1 * n + x1]! * u;
        out[y * size + x]! += amp * (a * (1 - v) + b * v);
      }
    }
    total += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i]! /= total;
  return out;
}

export interface FacadeTextures { albedo: THREE.DataArrayTexture; surface: THREE.DataArrayTexture }

/** albedo = sRGB colour + glass mask. surface = normal.xy + cavity + grime. */
export async function createFacadeTextures(size: number, anisotropy: number, tick: () => Promise<void>): Promise<FacadeTextures> {
  const px = size * size;
  const albedo = new Uint8Array(px * 4 * LAYER_COUNT), surface = new Uint8Array(px * 4 * LAYER_COUNT);
  const grime = tileNoise(size, 4, 6, 11), fine = tileNoise(size, 32, 3, 5);
  for (let l = 0; l < LAYER_COUNT; l++) {
    const p = new LayerPainter(size);
    PAINTERS[l]!(p, new Rng(100 + l));
    const c = p.col.getImageData(0, 0, size, size).data;
    const h = p.hgt.getImageData(0, 0, size, size).data;
    const g = p.gls.getImageData(0, 0, size, size).data;
    const at = (x: number, y: number): number => h[(((y + size) % size) * size + ((x + size) % size)) * 4]! / 255 + fine[((y + size) % size) * size + ((x + size) % size)]! * 0.06;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // Canvas is y-down, texture v is up: flip rows.
      const o = (l * px + (size - 1 - y) * size + x) * 4;
      const glass = g[i * 4]! / 255;
      const dirt = 1 - (1 - glass * 0.7) * clamp((grime[i]! - 0.35) * 1.1) * 0.42 - fine[i]! * 0.08;
      albedo[o] = c[i * 4]! * dirt; albedo[o + 1] = c[i * 4 + 1]! * dirt; albedo[o + 2] = c[i * 4 + 2]! * dirt;
      albedo[o + 3] = g[i * 4]!;
      const nx = (at(x - 1, y) - at(x + 1, y)) * 1.7 * (1 - glass), ny = (at(x, y + 1) - at(x, y - 1)) * 1.7 * (1 - glass);
      surface[o] = clamp(nx * 0.5 + 0.5) * 255;
      surface[o + 1] = clamp(ny * 0.5 + 0.5) * 255;
      surface[o + 2] = clamp(0.45 + (h[i * 4]! / 255) * 0.62) * 255;
      surface[o + 3] = grime[i]! * 255;
    }
    await tick();
  }
  const mk = (d: Uint8Array<ArrayBuffer>, srgb: boolean): THREE.DataArrayTexture => {
    const t = new THREE.DataArrayTexture(d, size, size, LAYER_COUNT);
    t.format = THREE.RGBAFormat;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.needsUpdate = true;
    return t;
  };
  return { albedo: mk(albedo, true), surface: mk(surface, false) };
}
