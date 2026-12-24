import { Rng, clamp } from '../core/math';
import { CONFIG } from '../config';
import { frequencyForHeight } from '../logic/resonance';
import { LAYER } from './layers';

/** Pure data description of the district. Same seed, same city. No Three.js in here. */
export interface BlockSpec {
  /** Centre relative to the building origin (which sits on the ground). */
  cx: number; cy: number; cz: number;
  hx: number; hy: number; hz: number;
  layer: number;
}
export type DetailKind = 'box' | 'ac' | 'balcony' | 'tank' | 'antenna' | 'escape' | 'dish';
export interface DetailSpec {
  kind: DetailKind;
  x: number; y: number; z: number;
  sx: number; sy: number; sz: number;
  rotY: number;
  color: number;
  /** Shaken off the building at 75 % energy. */
  loose: boolean;
  /** Self-lit amount (neon signs). */
  glow?: number;
  /** 1-8: which vertical word a blade sign carries. */
  word?: number;
}
export type CollapseType = 'implode' | 'topple' | 'floors';
export interface BuildingSpec {
  id: number;
  type: string;
  x: number; z: number;
  /** Half extents of the footprint. */
  fx: number; fz: number;
  height: number;
  hz: number;
  volume: number;
  tint: [number, number, number];
  ground: number;
  blocks: BlockSpec[];
  details: DetailSpec[];
  collapse: CollapseType;
  landmark: boolean;
}
export interface SlabSpec { x: number; z: number; hx: number; hz: number }
export type PropKind =
  | 'light' | 'car' | 'van' | 'signal' | 'sign' | 'barrier' | 'billboard' | 'tower' | 'crane' | 'scaffold' | 'bridge' | 'frame' | 'tree' | 'bin';
export interface PropSpec { kind: PropKind; x: number; z: number; rotY: number; color: number; size: number; y?: number }
export interface Layout {
  seed: number;
  buildings: BuildingSpec[];
  /** Unbreakable skyline outside the playable area. */
  skyline: BuildingSpec[];
  slabs: SlabSpec[];
  props: PropSpec[];
  bounds: { x0: number; x1: number; z0: number; z1: number };
  waterZ: number;
  spawn: { x: number; z: number };
  totalVolume: number;
}

export const GROUND_FLOOR = 4.5;
export const FLOOR = 3.5;
export const BLOCK = 46;
export const STREET = 16;
export const PITCH = BLOCK + STREET;
export const AVENUE_HALF = 11;
export const SIDEWALK = 4;
export const ROWS = 6;
export const COLS = 3;

const heightFor = (floors: number): number => GROUND_FLOOR + FLOOR * (floors - 1);

type Tint = [number, number, number];
const TINTS: Record<string, Tint[]> = {
  brick: [[0.92, 0.5, 0.36], [0.8, 0.42, 0.32], [0.98, 0.68, 0.5], [0.72, 0.5, 0.42]],
  stone: [[1, 0.94, 0.82], [0.95, 0.86, 0.72], [0.86, 0.84, 0.82], [1, 0.88, 0.74]],
  plaster: [[1, 0.85, 0.66], [0.96, 0.72, 0.56], [0.86, 0.9, 0.86], [1, 0.94, 0.84], [0.9, 0.78, 0.74]],
  glass: [[0.85, 0.95, 1.05], [1, 1, 1], [0.8, 0.98, 0.95], [1.05, 0.95, 0.85]],
  metal: [[0.8, 0.62, 0.48], [0.62, 0.72, 0.76], [0.85, 0.82, 0.75]],
};

interface Ctx { r: Rng; w: number; d: number }
interface Shape { type: string; floors: number; layer: number; ground: number; tint: Tint; blocks: BlockSpec[]; details: DetailSpec[]; collapse: CollapseType }

const block = (w: number, d: number, y0: number, y1: number, layer: number, cx = 0, cz = 0): BlockSpec =>
  ({ cx, cy: (y0 + y1) / 2, cz, hx: w / 2, hy: (y1 - y0) / 2, hz: d / 2, layer });

const STONE = 0xcabda6, DARK = 0x3b3a3c, TRIM = 0xe2d6c0, STEEL = 0x74777a;

/** Ledge running around a block at height y. */
function ledge(out: DetailSpec[], b: BlockSpec, y: number, h: number, over: number, color: number): void {
  out.push({ kind: 'box', x: b.cx, y, z: b.cz, sx: b.hx * 2 + over * 2, sy: h, sz: b.hz * 2 + over * 2, rotY: 0, color, loose: false });
}
function parapet(out: DetailSpec[], b: BlockSpec, color: number, h = 1.1): void {
  const y = b.cy + b.hy + h / 2, t = 0.35;
  for (const s of [-1, 1]) {
    out.push({ kind: 'box', x: b.cx + s * (b.hx - t / 2), y, z: b.cz, sx: t, sy: h, sz: b.hz * 2, rotY: 0, color, loose: false });
    out.push({ kind: 'box', x: b.cx, y, z: b.cz + s * (b.hz - t / 2), sx: b.hx * 2, sy: h, sz: t, rotY: 0, color, loose: false });
  }
}
function roofClutter(out: DetailSpec[], b: BlockSpec, r: Rng, tank: boolean): void {
  const y = b.cy + b.hy, w = b.hx * 0.6, d = b.hz * 0.6;
  out.push({ kind: 'box', x: b.cx + r.range(-w, w) * 0.5, y: y + 1.5, z: b.cz + r.range(-d, d) * 0.5, sx: 4.2, sy: 3, sz: 3.6, rotY: 0, color: STONE, loose: false });
  const n = r.int(2, 5);
  for (let i = 0; i < n; i++) out.push({ kind: 'ac', x: b.cx + r.range(-w, w), y: y + 0.75, z: b.cz + r.range(-d, d), sx: r.range(1.5, 2.4), sy: 1.5, sz: r.range(1.4, 2.2), rotY: 0, color: 0x9a9c9c, loose: true });
  if (tank) out.push({ kind: 'tank', x: b.cx + r.range(-w, w) * 0.8, y, z: b.cz + r.range(-d, d) * 0.8, sx: 3.2, sy: 6.5, sz: 3.2, rotY: r.range(0, 1), color: 0x8a5d3d, loose: false });
  if (r.chance(0.5)) out.push({ kind: 'antenna', x: b.cx + r.range(-w, w), y, z: b.cz + r.range(-d, d), sx: 1, sy: r.range(4, 9), sz: 1, rotY: 0, color: DARK, loose: true });
  if (r.chance(0.4)) out.push({ kind: 'dish', x: b.cx + r.range(-w, w), y: y + 0.6, z: b.cz + r.range(-d, d), sx: 1.6, sy: 1.6, sz: 1.6, rotY: r.range(0, 6.28), color: 0xd9d4ca, loose: true });
}
/** Runs f(x, z, rotY, along) for every facade slot at spacing `step`. rotY points outward. */
function slots(b: BlockSpec, step: number, f: (x: number, z: number, rot: number, i: number) => void): void {
  const nx = Math.max(1, Math.round((b.hx * 2) / step)), nz = Math.max(1, Math.round((b.hz * 2) / step));
  let k = 0;
  for (let i = 0; i < nx; i++) {
    const x = b.cx - b.hx + ((i + 0.5) / nx) * b.hx * 2;
    f(x, b.cz + b.hz, 0, k++); f(x, b.cz - b.hz, Math.PI, k++);
  }
  for (let i = 0; i < nz; i++) {
    const z = b.cz - b.hz + ((i + 0.5) / nz) * b.hz * 2;
    f(b.cx + b.hx, z, Math.PI / 2, k++); f(b.cx - b.hx, z, -Math.PI / 2, k++);
  }
}
function balconies(out: DetailSpec[], b: BlockSpec, r: Rng, density: number, color: number): void {
  const floors = Math.floor((b.hy * 2) / FLOOR), y0 = b.cy - b.hy;
  slots(b, 8, (x, z, rot, i) => {
    if (((i * 7919) % 100) / 100 > density) return;
    for (let f = 1; f < floors; f++) out.push({ kind: 'balcony', x, y: y0 + f * FLOOR + 0.05, z, sx: 3.6, sy: 1.1, sz: 1.5, rotY: rot, color, loose: r.chance(0.55) });
  });
}
function wallUnits(out: DetailSpec[], b: BlockSpec, r: Rng, n: number): void {
  const list: Array<[number, number, number]> = [];
  slots(b, 4, (x, z, rot) => list.push([x, z, rot]));
  const floors = Math.max(1, Math.floor((b.hy * 2) / FLOOR));
  for (let i = 0; i < n; i++) {
    const [x, z, rot] = r.pick(list);
    out.push({ kind: 'ac', x: x + Math.sin(rot) * 0.35, y: b.cy - b.hy + r.int(0, floors - 1) * FLOOR + 0.9 + (b.cy - b.hy < 1 ? GROUND_FLOOR : 0), z: z + Math.cos(rot) * 0.35, sx: 0.95, sy: 0.65, sz: 0.7, rotY: rot, color: 0xb5b2aa, loose: true });
  }
}
function pilasters(out: DetailSpec[], b: BlockSpec, step: number, w: number, depth: number, color: number): void {
  slots(b, step, (x, z, rot) => out.push({
    kind: 'box', x: x + (Math.cos(rot) * step) / 2 + Math.sin(rot) * depth * 0.5, y: b.cy, z: z + (Math.sin(rot) * step) / 2 + Math.cos(rot) * depth * 0.5,
    sx: w, sy: b.hy * 2, sz: depth, rotY: rot, color, loose: false,
  }));
}
const SIGN_COLORS = [0xff8a3c, 0xffc46b, 0x59d0c8, 0xff5a4a, 0xf3e6c8];
function bladeSign(out: DetailSpec[], b: BlockSpec, r: Rng, y: number, h: number): void {
  const side = r.chance(0.5) ? 1 : -1, z = b.cz + r.range(-0.6, 0.6) * b.hz;
  out.push({ kind: 'box', x: b.cx + side * (b.hx + 0.9), y, z, sx: 1.5, sy: h, sz: 0.35, rotY: 0, color: r.pick(SIGN_COLORS), loose: true, glow: 0.8, word: 1 + (Math.floor(Math.abs(b.cx * 3 + y * 7 + h * 11)) % 8) });
}

type Maker = (c: Ctx, floors: number) => Shape;
const finish = (type: string, floors: number, layer: number, ground: number, tint: Tint, blocks: BlockSpec[], details: DetailSpec[], collapse: CollapseType): Shape =>
  ({ type, floors, layer, ground, tint, blocks, details, collapse });

const walkup: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), b = block(w, d, 0, h, LAYER.brick), o: DetailSpec[] = [];
  ledge(o, b, GROUND_FLOOR, 0.45, 0.35, TRIM);
  ledge(o, b, h - 0.3, 0.9, 0.75, STONE); ledge(o, b, h - 1.1, 0.4, 0.4, TRIM);
  parapet(o, b, 0x9a6650); roofClutter(o, b, r, true); wallUnits(o, b, r, 7);
  const side = r.chance(0.5) ? 1 : -1;
  for (let i = 1; i < f - 1; i++) o.push({ kind: 'escape', x: side * b.hx, y: GROUND_FLOOR + (i - 1) * FLOOR, z: r.range(-0.3, 0.3) * 0 + b.hz * 0.35, sx: 5, sy: FLOOR, sz: 1.4, rotY: side * Math.PI / 2, color: 0x2e2b2a, loose: i % 2 === 0 });
  if (r.chance(0.6)) bladeSign(o, b, r, 8.5, 5);
  return finish('walk-up', f, LAYER.brick, LAYER.shop, r.pick(TINTS.brick!), [b], o, 'topple');
};
const warehouseB: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), b = block(w, d, 0, h, LAYER.warehouse), o: DetailSpec[] = [];
  ledge(o, b, GROUND_FLOOR, 0.35, 0.2, STONE); ledge(o, b, h - 0.2, 0.7, 0.4, STONE); parapet(o, b, 0x86604e, 1.4);
  pilasters(o, b, 8, 0.9, 0.4, 0x8b6552); roofClutter(o, b, r, true);
  return finish('warehouse', f, LAYER.warehouse, LAYER.base, r.pick(TINTS.brick!), [b], o, 'implode');
};
const gridOffice: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), b = block(w, d, 0, h, LAYER.grid), o: DetailSpec[] = [];
  ledge(o, b, GROUND_FLOOR + 0.1, 0.7, 0.9, STONE);
  for (let i = 3; i < f; i += 3) ledge(o, b, heightFor(i), 0.4, 0.28, 0xbdb5a8);
  parapet(o, b, STONE, 1.4); roofClutter(o, b, r, false); wallUnits(o, b, r, 5);
  return finish('office', f, LAYER.grid, LAYER.shop, r.pick(TINTS.stone!), [b], o, 'floors');
};
const ribbonOffice: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), mid = heightFor(Math.max(2, Math.round(f * 0.72))), o: DetailSpec[] = [];
  const a = block(w, d, 0, mid, LAYER.ribbon), b = block(w * 0.72, d * 0.78, mid, h, LAYER.ribbon);
  ledge(o, a, GROUND_FLOOR + 0.1, 0.6, 1.4, 0xd9cfbd);
  for (let i = 2; i <= f; i += 2) { const y = heightFor(i); ledge(o, y <= mid ? a : b, y - 0.1, 0.32, 0.3, 0xe4dac6); }
  parapet(o, a, 0xd2c7b2); parapet(o, b, 0xd2c7b2); roofClutter(o, b, r, false);
  return finish('ribbon block', f, LAYER.ribbon, LAYER.shop, r.pick(TINTS.stone!), [a, b], o, 'floors');
};
const glassTower: Maker = ({ r, w, d }, f) => {
  const pod = heightFor(r.int(3, 4)), h = heightFor(f), o: DetailSpec[] = [];
  const a = block(w, d, 0, pod, LAYER.grid), b = block(w * 0.8, d * 0.8, pod, h, LAYER.curtain);
  ledge(o, a, pod - 0.2, 0.7, 0.4, STONE); parapet(o, a, STONE);
  for (let i = 7; i < f; i += 6) ledge(o, b, heightFor(i), 0.55, 0.22, STEEL);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) o.push({ kind: 'box', x: sx * b.hx, y: b.cy, z: sz * b.hz, sx: 0.8, sy: b.hy * 2, sz: 0.8, rotY: 0, color: STEEL, loose: false });
  parapet(o, b, STEEL, 2.6); roofClutter(o, b, r, false);
  return finish('glass tower', f, LAYER.curtain, LAYER.shop, r.pick(TINTS.glass!), [a, b], o, 'implode');
};
const decoTower: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), y1 = heightFor(Math.round(f * 0.5)), y2 = heightFor(Math.round(f * 0.8)), o: DetailSpec[] = [];
  const bs = [block(w, d, 0, y1, LAYER.deco), block(w * 0.76, d * 0.76, y1, y2, LAYER.deco), block(w * 0.5, d * 0.5, y2, h, LAYER.deco)];
  ledge(o, bs[0]!, GROUND_FLOOR + 0.2, 0.8, 0.5, TRIM);
  for (const b of bs) { ledge(o, b, b.cy + b.hy - 0.3, 0.8, 0.45, TRIM); parapet(o, b, 0xd8c9a6, 1.3); pilasters(o, b, 8, 0.8, 0.5, 0xdccfaf); }
  o.push({ kind: 'box', x: 0, y: h + 2, z: 0, sx: w * 0.3, sy: 4, sz: d * 0.3, rotY: 0, color: TRIM, loose: false });
  o.push({ kind: 'antenna', x: 0, y: h + 4, z: 0, sx: 2, sy: 12, sz: 2, rotY: 0, color: 0x8a7a55, loose: true });
  return finish('deco tower', f, LAYER.deco, LAYER.base, r.pick(TINTS.stone!), bs, o, 'floors');
};
const apartments: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), b = block(w, d, 0, h, LAYER.plaster), o: DetailSpec[] = [];
  ledge(o, b, GROUND_FLOOR, 0.4, 0.3, TRIM); ledge(o, b, h - 0.2, 0.6, 0.65, TRIM); parapet(o, b, 0xd5c6b0);
  balconies(o, b, r, 0.42, 0xd8ccba); wallUnits(o, b, r, 9); roofClutter(o, b, r, r.chance(0.4));
  return finish('apartments', f, LAYER.plaster, LAYER.shop, r.pick(TINTS.plaster!), [b], o, 'topple');
};
const slabFlats: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), b = block(w, d * 0.86, 0, h, LAYER.grid), o: DetailSpec[] = [];
  balconies(o, b, r, 0.6, 0xbfb6a8); parapet(o, b, STONE); roofClutter(o, b, r, true); wallUnits(o, b, r, 8);
  ledge(o, b, GROUND_FLOOR, 0.5, 0.5, STONE);
  return finish('slab flats', f, LAYER.grid, LAYER.base, r.pick(TINTS.plaster!), [b], o, 'topple');
};
const hotel: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), b = block(w, d, 0, h, LAYER.deco), o: DetailSpec[] = [];
  ledge(o, b, GROUND_FLOOR + 0.1, 0.6, 1.6, 0x6b3326); ledge(o, b, h - 0.4, 1.1, 0.9, TRIM); ledge(o, b, heightFor(f - 1), 0.4, 0.4, TRIM);
  parapet(o, b, 0xa87e64); roofClutter(o, b, r, false); bladeSign(o, b, r, h * 0.55, h * 0.42);
  for (let i = 0; i < 5; i++) o.push({ kind: 'box', x: -6.4 + i * 3.2, y: h + 3.4, z: 0, sx: 2.3, sy: 3.4, sz: 0.4, rotY: 0, color: 0xffa24a, loose: true, glow: 1 });
  o.push({ kind: 'box', x: 0, y: h + 1.4, z: 0, sx: 16, sy: 0.3, sz: 0.5, rotY: 0, color: DARK, loose: false });
  return finish('hotel', f, LAYER.deco, LAYER.shop, r.pick(TINTS.brick!), [b], o, 'topple');
};
const shed: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), b = block(w, d, 0, h, LAYER.metal), o: DetailSpec[] = [];
  ledge(o, b, h, 0.5, 0.5, STEEL);
  for (let i = 0; i < 3; i++) o.push({ kind: 'box', x: 0, y: h + 0.9, z: b.hz * (-0.6 + i * 0.6), sx: b.hx * 1.7, sy: 1.6, sz: 2.4, rotY: 0, color: 0x8f9290, loose: false });
  roofClutter(o, b, r, false);
  return finish('shed', f, LAYER.metal, LAYER.metal, r.pick(TINTS.metal!), [b], o, 'implode');
};
const steppedGlass: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), y1 = heightFor(Math.round(f * 0.42)), y2 = heightFor(Math.round(f * 0.74)), o: DetailSpec[] = [];
  const bs = [block(w, d, 0, y1, LAYER.curtain), block(w * 0.82, d * 0.7, y1, y2, LAYER.curtain, w * 0.06), block(w * 0.62, d * 0.46, y2, h, LAYER.curtain, w * 0.12)];
  for (const b of bs) { parapet(o, b, STEEL, 1.5); ledge(o, b, b.cy + b.hy - 0.2, 0.4, 0.2, STEEL); }
  ledge(o, bs[0]!, GROUND_FLOOR, 0.5, 1.1, STEEL); roofClutter(o, bs[2]!, r, false);
  return finish('stepped glass', f, LAYER.curtain, LAYER.shop, r.pick(TINTS.glass!), bs, o, 'floors');
};
const landmark: Maker = ({ r, w, d }, f) => {
  const h = heightFor(f), ys = [0, heightFor(6), heightFor(17), heightFor(28), h], ws = [1, 0.78, 0.6, 0.42], o: DetailSpec[] = [], bs: BlockSpec[] = [];
  for (let i = 0; i < 4; i++) {
    const b = block(w * ws[i]!, d * ws[i]!, ys[i]!, ys[i + 1]!, i === 0 ? LAYER.deco : LAYER.curtain);
    bs.push(b); ledge(o, b, b.cy + b.hy - 0.4, 1.2, 0.7, 0xe6d3a2); parapet(o, b, 0xe6d3a2, 1.6); pilasters(o, b, 8, 1, 0.7, i === 0 ? 0xe2d2ad : 0xb99f6a);
  }
  o.push({ kind: 'box', x: 0, y: h + 4, z: 0, sx: w * 0.26, sy: 8, sz: d * 0.26, rotY: 0, color: 0xe6d3a2, loose: false });
  o.push({ kind: 'box', x: 0, y: h + 10, z: 0, sx: w * 0.14, sy: 4, sz: d * 0.14, rotY: Math.PI / 4, color: 0xffb65a, loose: false, glow: 1.4 });
  o.push({ kind: 'antenna', x: 0, y: h + 12, z: 0, sx: 3, sy: 26, sz: 3, rotY: 0, color: 0xa08a58, loose: false });
  void r;
  return finish('The Obelisk', f, LAYER.curtain, LAYER.base, [1.02, 0.95, 0.82], bs, o, 'topple');
};

/** Maker, floors range, minimum plot size, weight near the avenue, weight in the outskirts. */
const TYPES: Array<[Maker, number, number, number, number, number]> = [
  [walkup, 5, 8, 10, 1.1, 2],
  [warehouseB, 4, 6, 14, 0.4, 1.6],
  [gridOffice, 8, 14, 14, 1.4, 0.6],
  [ribbonOffice, 7, 12, 14, 1.2, 0.8],
  [glassTower, 14, 21, 15, 1.3, 0.15],
  [decoTower, 12, 19, 15, 1.3, 0.2],
  [apartments, 6, 10, 12, 1.2, 1.6],
  [slabFlats, 10, 15, 12, 0.7, 0.7],
  [hotel, 8, 12, 16.4, 0.9, 0.4],
  [shed, 2, 3, 14, 0, 1.2],
  [steppedGlass, 12, 18, 15, 1, 0.3],
];

export interface LayoutOptions {
  seed: number;
  /** 'slice' = only the main avenue with its two building lines. */
  mode?: 'district' | 'slice';
}

export function generateLayout(opts: LayoutOptions): Layout {
  const r = new Rng(opts.seed), mode = opts.mode ?? 'district';
  const cols = mode === 'slice' ? 1 : COLS;
  const buildings: BuildingSpec[] = [], skyline: BuildingSpec[] = [], slabs: SlabSpec[] = [], props: PropSpec[] = [];
  let id = 1;

  const place = (make: Maker, floors: number, x: number, z: number, w: number, d: number, rng: Rng, isLandmark = false): BuildingSpec => {
    const s = make({ r: rng, w, d }, floors);
    const height = Math.max(...s.blocks.map((b) => b.cy + b.hy));
    const volume = s.blocks.reduce((a, b) => a + 8 * b.hx * b.hy * b.hz, 0);
    return {
      id: 0, type: s.type, x, z, fx: w / 2, fz: d / 2, height, volume,
      hz: isLandmark ? CONFIG.run.landmarkHz : frequencyForHeight(height, rng.range(-1, 1)),
      tint: s.tint, ground: s.ground, blocks: s.blocks, details: s.details, collapse: s.collapse, landmark: isLandmark,
    };
  };
  const pick = (w: number, d: number, inner: number, rng: Rng): [Maker, number] => {
    const min = Math.min(w, d);
    const list = TYPES.filter((t) => t[3] <= min + 0.01).map((t) => ({ t, w: t[4] * inner + t[5] * (1 - inner) }));
    let k = rng.next() * list.reduce((a, b) => a + b.w, 0);
    for (const e of list) { k -= e.w; if (k <= 0) return [e.t[0], rng.int(e.t[1], e.t[2])]; }
    return [walkup, 6];
  };

  for (let row = 0; row < ROWS; row++) {
    for (let c = 0; c < cols; c++) for (const side of [-1, 1]) {
      const cx = side * (AVENUE_HALF + BLOCK / 2 + c * PITCH);
      const cz = -(row * PITCH + BLOCK / 2);
      slabs.push({ x: cx, z: cz, hx: BLOCK / 2, hz: BLOCK / 2 });
      if (mode === 'district') {
        if (side === 1 && c === 0 && row === 3) { constructionSite(cx, cz, props, r); continue; }
        if (side === -1 && c === 0 && row === ROWS - 1) {
          const b = place(landmark, 34, cx, cz, 30, 30, r, true);
          b.id = id++; buildings.push(b); continue;
        }
      }
      const inner = clamp(1 - c * 0.42 - (row === ROWS - 1 ? 0.35 : 0));
      const S = BLOCK - SIDEWALK * 2, alley = 5, half = (S - alley) / 2;
      const plots: Array<[number, number, number, number]> = [];
      const o = (half + alley) / 2, kind = r.next();
      if (kind < 0.36) for (const a of [-1, 1]) for (const b of [-1, 1]) plots.push([a * o, b * o, half, half]);
      else if (kind < 0.62) { const w = r.range(26, 36); for (const b of [-1, 1]) plots.push([-side * (S - w) / 2, b * o, w, half]); }
      else if (kind < 0.88) { const k = r.chance(0.5) ? 1 : -1; plots.push([0, k * o, S, half]); for (const a of [-1, 1]) plots.push([a * o, -k * o, half, half]); }
      else plots.push([-side * 3, 0, 32, 30]);
      for (const [px, pz, w, d] of plots) {
        const [make, floors] = pick(w, d, inner, r);
        const b = place(make, floors, cx + px, cz + pz, w, d, r);
        b.id = id++; buildings.push(b);
      }
    }
  }

  const xMax = AVENUE_HALF + cols * PITCH - STREET, zEnd = -(ROWS * PITCH - STREET);
  const waterZ = zEnd - 20;
  const bounds = { x0: -xMax - 10, x1: xMax + 10, z0: waterZ + 3, z1: 52 };
  streetProps(props, r, cols, mode, zEnd);
  if (mode === 'district') {
    // Elevated road crossing the avenue between rows 2 and 3.
    const z = -(2 * PITCH + BLOCK + STREET / 2);
    // One wide span clears the avenue, so no pier ever stands in it.
    props.push({ kind: 'bridge', x: 0, z, rotY: 0, color: 0xb9b0a2, size: 26 });
    for (let x = 13; x < xMax + 26; x += 17) for (const s of [-1, 1]) props.push({ kind: 'bridge', x: s * (x + 8.5), z, rotY: 0, color: 0xb9b0a2, size: 17 });
  }

  // Unbreakable skyline: keeps every view closed and hazy.
  const sr = new Rng(opts.seed ^ 0x5bd1e995);
  const far = (x: number, z: number, w: number, d: number, k: number): void => {
    const [make, floors] = pick(w, d, sr.range(0.1, 1), sr);
    skyline.push(place(make, Math.round(floors * k), x, z, w, d, sr));
  };
  for (let row = -2; row < ROWS; row++) for (const side of [-1, 1]) for (let k = 0; k < (mode === 'slice' ? 3 : 2); k++) {
    const x = side * (xMax + 16 + 17 + k * 58);
    for (const dz of [-12, 12]) far(x + sr.range(-3, 3), -(row * PITCH + BLOCK / 2) + dz, 30, 19, 1 + k * 0.35);
  }
  for (let i = 0; i <= cols; i++) for (const side of [-1, 1]) for (const dz of [0, 26]) {
    if (i < cols) far(side * (AVENUE_HALF + BLOCK / 2 + i * PITCH), 86 + dz, 34, 20, 1);
  }
  // Far shore.
  for (let i = 0; i < 46; i++) {
    const x = -640 + i * 28 + sr.range(-8, 8);
    if (Math.abs(x - 62) < 34) continue;
    far(x, waterZ - sr.range(430, 520), sr.range(18, 34), 22, sr.range(0.7, 1.7));
  }

  const totalVolume = buildings.reduce((a, b) => a + b.volume, 0);
  return { seed: opts.seed, buildings, skyline, slabs, props, bounds, waterZ, spawn: { x: 0, z: 26 }, totalVolume };
}

const CAR_COLORS = [0x8f2f26, 0x2f4a5c, 0xc9c2b4, 0x2a2b2e, 0x77705f, 0xb07a34, 0x54606a, 0xdedad0];

function streetProps(out: PropSpec[], r: Rng, cols: number, mode: string, zEnd: number): void {
  const xEnd = AVENUE_HALF + cols * PITCH - STREET;
  for (let z = -8; z > zEnd; z -= 26) for (const s of [-1, 1]) out.push({ kind: 'light', x: s * (AVENUE_HALF + 0.9), z, rotY: s > 0 ? -Math.PI / 2 : Math.PI / 2, color: 0x3c3a3a, size: 1 });
  // Parked cars hug the kerbs; the avenue's middle lanes always stay open.
  for (let z = -4; z > zEnd; z -= 7.2) {
    const inCross = (((-z) % PITCH) + PITCH) % PITCH > BLOCK - 3;
    for (const s of [-1, 1]) if (!inCross && r.chance(0.34)) out.push({ kind: r.chance(0.2) ? 'van' : 'car', x: s * (AVENUE_HALF - 1.5), z, rotY: (s > 0 ? 0 : Math.PI) + r.range(-0.05, 0.05), color: r.pick(CAR_COLORS), size: 1 });
  }
  for (let row = 0; row < ROWS; row++) {
    const z0 = -(row * PITCH + BLOCK), zc = z0 - STREET / 2;
    for (const s of [-1, 1]) {
      out.push({ kind: 'signal', x: s * (AVENUE_HALF + 0.8), z: z0 + 1, rotY: s > 0 ? -Math.PI / 2 : Math.PI / 2, color: 0x2f2f31, size: 1 });
      out.push({ kind: 'bin', x: s * (AVENUE_HALF + 1.4), z: z0 + 6, rotY: 0, color: 0x3d4a42, size: 1 });
      if (row % 2 === 0) out.push({ kind: 'sign', x: s * (AVENUE_HALF + 1.6), z: z0 + 14, rotY: 0, color: 0xe08a2c, size: 1 });
    }
    if (mode === 'district') for (let x = AVENUE_HALF + 10; x < xEnd - 6; x += 9) for (const s of [-1, 1]) {
      const local = (((x - AVENUE_HALF) % PITCH) + PITCH) % PITCH;
      if (local > BLOCK - 4 || row === 2) continue;
      if (r.chance(0.2)) out.push({ kind: r.chance(0.25) ? 'van' : 'car', x: s * x, z: zc + (r.chance(0.5) ? 1 : -1) * (STREET / 2 - 1.5), rotY: Math.PI / 2 * (r.chance(0.5) ? 1 : -1), color: r.pick(CAR_COLORS), size: 1 });
      else if (r.chance(0.12)) out.push({ kind: 'light', x: s * x, z: z0 + 0.8, rotY: Math.PI, color: 0x3c3a3a, size: 1 });
    }
    for (const s of [-1, 1]) for (const dz of [10, 24, 36]) if (r.chance(0.55)) out.push({ kind: 'tree', x: s * (AVENUE_HALF + 2.4), z: z0 + dz, rotY: r.range(0, 6), color: 0x6d6a34, size: r.range(0.85, 1.25) });
  }
  if (mode === 'district') {
    for (const [c, row, s] of [[0, 1, 1], [0, 4, -1], [1, 2, -1], [1, 4, 1]] as const) {
      out.push({ kind: 'billboard', x: s * (AVENUE_HALF + c * PITCH + (c === 0 ? 2.2 : -2.5)), z: -(row * PITCH + BLOCK) + 3, rotY: s > 0 ? -0.35 : 0.35, color: 0xffffff, size: 1 });
    }
    for (const [c, row, s] of [[1, 0, 1], [2, 3, -1], [2, 5, 1]] as const) {
      out.push({ kind: 'tower', x: s * (AVENUE_HALF + c * PITCH - STREET / 2), z: -(row * PITCH + BLOCK + STREET / 2), rotY: 0, color: 0xb8a58c, size: 1 });
    }
  }
  // Evacuation barriers close off the edges.
  for (let x = -8; x <= 8; x += 4) out.push({ kind: 'barrier', x, z: 47, rotY: 0, color: 0xe08a2c, size: 1 });
  if (mode === 'district') for (let row = 0; row < ROWS; row++) for (const s of [-1, 1]) for (const dz of [-4, 0, 4]) out.push({ kind: 'barrier', x: s * (xEnd + 7), z: -(row * PITCH + BLOCK + STREET / 2) + dz, rotY: Math.PI / 2, color: 0xe08a2c, size: 1 });
}

function constructionSite(cx: number, cz: number, out: PropSpec[], r: Rng): void {
  out.push({ kind: 'crane', x: cx - 14, z: cz + 13, rotY: 0.5, color: 0xe9a13b, size: 1 });
  out.push({ kind: 'crane', x: cx + 15, z: cz - 14, rotY: 2.6, color: 0xd98a2c, size: 0.82 });
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const floors = i === 0 && j === 0 ? 5 : r.int(2, 5);
    for (let f = 0; f < floors; f++) out.push({ kind: 'frame', x: cx + 1 + i * 8, z: cz + j * 8, y: f * FLOOR, rotY: 0, color: 0xa9a094, size: 1 });
  }
  for (let j = -1; j <= 1; j++) out.push({ kind: 'scaffold', x: cx - 9.5, z: cz + j * 8, rotY: Math.PI / 2, color: 0x8f8a80, size: 4 });
  for (let i = -2; i <= 2; i++) out.push({ kind: 'barrier', x: cx - BLOCK / 2 + 1.2, z: cz + i * 8, rotY: Math.PI / 2, color: 0xe08a2c, size: 1 });
}
