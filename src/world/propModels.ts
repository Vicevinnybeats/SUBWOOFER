import * as THREE from 'three/webgpu';
import { Rng } from '../core/math';
import { Model } from './geo';
import type { PropKind } from './layout';

const DARK = 0x2b2c2f, STEEL = 0x77797a, CONC = 0xa49b8e, GLASS = 0x10161c, RUBBER = 0x141416;

/** Physical character of each breakable. h = height, r = footprint radius for hits, hx/hy/hz = rest box. */
export interface PropDef {
  /** 'fly' tumbles away when hit, 'fall' hinges at the base, 'deck' drops. */
  motion: 'fly' | 'fall' | 'deck';
  h: number; r: number;
  half: [number, number, number];
  /** Minimum sweep/shockwave strength 0..1 that breaks it. */
  tough: number;
  /** Speed kept by the truck when it rams this. 0 = solid. */
  keep: number;
  damage: number;
  worth: number;
  /** Falls to pieces on landing instead of lying there. */
  crumbles?: boolean;
  /** Energy given to a building it lands on. */
  energy?: number;
  /** Half extents of a static collider, for things a truck cannot drive through. */
  solid?: [number, number, number];
  gloss?: boolean;
  debris: 'metal' | 'concrete' | 'glass';
}

export const PROP_DEFS: Record<PropKind, PropDef> = {
  light: { motion: 'fall', h: 8, r: 0.4, half: [0.2, 4, 0.2], tough: 0.2, keep: 0.93, damage: 1, worth: 1, debris: 'metal' },
  signal: { motion: 'fall', h: 6, r: 0.4, half: [0.2, 3, 0.2], tough: 0.25, keep: 0.92, damage: 1, worth: 1, debris: 'metal' },
  sign: { motion: 'fall', h: 3, r: 0.9, half: [0.9, 1.5, 0.1], tough: 0.1, keep: 0.97, damage: 0, worth: 0.5, debris: 'metal' },
  tree: { motion: 'fall', h: 6, r: 0.5, half: [0.3, 3, 0.3], tough: 0.3, keep: 0.9, damage: 1, worth: 0.5, debris: 'concrete' },
  bin: { motion: 'fly', h: 1, r: 0.5, half: [0.35, 0.5, 0.35], tough: 0.05, keep: 0.98, damage: 0, worth: 0.3, debris: 'metal' },
  barrier: { motion: 'fly', h: 1.2, r: 1.2, half: [1.3, 0.55, 0.3], tough: 0.05, keep: 0.97, damage: 0, worth: 0.3, debris: 'metal' },
  car: { motion: 'fly', h: 1.5, r: 1.7, half: [0.92, 0.72, 2.2], tough: 0.25, keep: 0.78, damage: 2, worth: 2, gloss: true, debris: 'glass' },
  van: { motion: 'fly', h: 2.3, r: 1.9, half: [1.0, 1.1, 2.6], tough: 0.35, keep: 0.68, damage: 3, worth: 2.5, gloss: true, debris: 'glass' },
  billboard: { motion: 'fall', h: 13, r: 2, half: [6, 6.5, 0.4], tough: 0.3, keep: 0, damage: 0, worth: 6, energy: 0.1, solid: [0.5, 4, 0.5], crumbles: true, debris: 'metal' },
  tower: { motion: 'fall', h: 19, r: 3.4, half: [3.4, 9, 3.4], tough: 0.35, keep: 0, damage: 0, worth: 10, energy: 0.16, solid: [2.3, 5, 2.3], crumbles: true, debris: 'metal' },
  crane: { motion: 'fall', h: 44, r: 2, half: [1.2, 22, 1.2], tough: 0.4, keep: 0, damage: 0, worth: 30, energy: 0.34, solid: [1.5, 6, 1.5], debris: 'metal' },
  scaffold: { motion: 'fall', h: 10, r: 4, half: [4, 5, 1], tough: 0.25, keep: 0, damage: 0, worth: 5, energy: 0.05, solid: [3.9, 5, 0.9], crumbles: true, debris: 'metal' },
  frame: { motion: 'fall', h: 3.5, r: 4, half: [4, 1.75, 4], tough: 0.45, keep: 0, damage: 0, worth: 3, energy: 0.05, solid: [3.8, 1.8, 3.8], crumbles: true, debris: 'concrete' },
  bridge: { motion: 'deck', h: 8.6, r: 8, half: [8.5, 0.6, 4.6], tough: 0.5, keep: 0, damage: 0, worth: 8, debris: 'concrete' },
};

/** Lattice column along Y: four legs with alternating diagonals. */
function lattice(m: Model, w: number, y0: number, y1: number, sec: number, color: number, t = 0.12): void {
  const n = Math.round((y1 - y0) / sec), h = w / 2, c: Array<[number, number]> = [[-h, -h], [h, -h], [h, h], [-h, h]];
  for (const [x, z] of c) m.box(t * 1.4, y1 - y0, t * 1.4, x, (y0 + y1) / 2, z, color, 'tint');
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
    const a = c[k]!, b = c[(k + 1) % 4]!, ya = y0 + ((y1 - y0) * i) / n, yb = y0 + ((y1 - y0) * (i + 1)) / n, f = (i + k) % 2 === 0;
    m.bar([a[0], f ? ya : yb, a[1]], [b[0], f ? yb : ya, b[1]], t, color, 'tint');
  }
}
/** Three-chord boom along X. */
function boom(m: Model, x0: number, x1: number, y: number, sec: number, color: number): void {
  const w = 0.75, h = 1.3, t = 0.11, len = x1 - x0, n = Math.round(Math.abs(len) / sec), mid = (x0 + x1) / 2, L = Math.abs(len);
  m.box(L, t * 1.4, t * 1.4, mid, y, -w, color, 'tint').box(L, t * 1.4, t * 1.4, mid, y, w, color, 'tint').box(L, t * 1.4, t * 1.4, mid, y + h, 0, color, 'tint');
  for (let i = 0; i < n; i++) {
    const a = x0 + (len * i) / n, b = x0 + (len * (i + 0.5)) / n, c = x0 + (len * (i + 1)) / n;
    for (const s of [-w, w]) m.bar([a, y, s], [b, y + h, 0], t, color, 'tint').bar([b, y + h, 0], [c, y, s], t, color, 'tint');
    m.bar([a, y, -w], [c, y, w], t, color, 'tint');
  }
}

function car(van: boolean): THREE.BufferGeometry {
  const m = new Model(), W = 0xffffff;
  const L = van ? 5.2 : 4.4, w = van ? 1.96 : 1.82;
  if (van) {
    m.rbox(w, 1.62, 3.9, 0.12, 0, 1.24, 0.62, W, 'tint').rbox(w * 0.98, 0.72, 1.4, 0.14, 0, 0.78, -1.86, W, 'tint');
    m.rbox(w * 0.9, 0.74, 0.1, 0.03, 0, 1.52, -1.5, GLASS, 'fixed', 0.62).rbox(w + 0.02, 0.56, 0.72, 0.03, 0, 1.52, -0.72, GLASS);
    m.box(w * 0.8, 0.5, 0.03, 0, 1.58, 2.58, GLASS);
  } else {
    m.rbox(w, 0.56, L, 0.18, 0, 0.62, 0, W, 'tint').rbox(w * 0.99, 0.2, 1.25, 0.09, 0, 0.86, -1.45, W, 'tint', 0.05).rbox(w * 0.99, 0.2, 0.85, 0.09, 0, 0.87, 1.7, W, 'tint', -0.04);
    m.rbox(w * 0.83, 0.52, 2.0, 0.2, 0, 1.14, 0.22, GLASS).rbox(w * 0.76, 0.09, 1.35, 0.04, 0, 1.4, 0.24, W, 'tint');
    for (const s of [-1, 1]) m.box(0.05, 0.44, 0.09, s * w * 0.415, 1.16, 0.25, W, 'tint', 0, 0, s * 0.12);
  }
  for (const s of [-1, 1]) {
    for (const z of [-L * 0.31, L * 0.31]) m.cyl(0.34, 0.34, 0.24, 16, s * (w / 2 - 0.1), 0.34, z, RUBBER, 'fixed', 0, 0, Math.PI / 2).cyl(0.2, 0.2, 0.26, 10, s * (w / 2 - 0.1), 0.34, z, 0x8b8b89, 'fixed', 0, 0, Math.PI / 2);
    m.rbox(0.42, 0.14, 0.06, 0.02, s * (w / 2 - 0.32), 0.7, -L / 2 - 0.0, 0xd8d5c8).rbox(0.38, 0.14, 0.06, 0.02, s * (w / 2 - 0.3), 0.74, L / 2, 0x7c1d14);
    m.rbox(0.14, 0.12, 0.2, 0.03, s * (w / 2 + 0.08), 1.0, -0.72, W, 'tint');
  }
  return m.box(w * 0.94, 0.16, 0.12, 0, 0.42, -L / 2, DARK).box(w * 0.94, 0.16, 0.12, 0, 0.42, L / 2, DARK).box(0.5, 0.13, 0.03, 0, 0.62, L / 2 + 0.02, 0xd9d6cc).build();
}

function tree(): THREE.BufferGeometry {
  const m = new Model(), r = new Rng(5), bark = 0x4a3a2c;
  m.cyl(0.1, 0.17, 2.7, 7, 0, 1.35, 0, bark);
  for (let i = 0; i < 5; i++) { const a = i * 1.27, l = r.range(0.9, 1.5); m.bar([0, 2 + i * 0.14, 0], [Math.cos(a) * l, 3.4 + r.range(0, 0.9), Math.sin(a) * l], 0.075, bark); }
  // Crown: many small irregular clumps, so light breaks up like leaves rather than balls.
  for (let i = 0; i < 26; i++) {
    const a = r.range(0, 6.28), k = Math.sqrt(r.next()), y = r.range(-1, 1), ring = Math.sqrt(1 - y * y * 0.8) * 1.65 * k;
    const g = new THREE.IcosahedronGeometry(r.range(0.4, 0.72), 1), p = g.attributes.position as THREE.BufferAttribute;
    const seen = new Map<string, number>();
    for (let v = 0; v < p.count; v++) {
      const key = `${p.getX(v).toFixed(2)},${p.getY(v).toFixed(2)},${p.getZ(v).toFixed(2)}`;
      let s = seen.get(key); if (s === undefined) seen.set(key, (s = r.range(0.62, 1.3)));
      p.setXYZ(v, p.getX(v) * s, p.getY(v) * s * 0.75, p.getZ(v) * s);
    }
    g.computeVertexNormals(); g.deleteAttribute('uv');
    m.add(g, new THREE.Color().setHSL(0.09 + r.range(-0.02, 0.05), r.range(0.35, 0.6), r.range(0.2, 0.36)).getHex(), 'fixed', Math.cos(a) * ring, 4.2 + y * 1.35, Math.sin(a) * ring);
  }
  return m.build();
}

export function propGeometry(kind: PropKind): THREE.BufferGeometry {
  const m = new Model(), W = 0xffffff;
  switch (kind) {
    case 'light':
      m.cyl(0.14, 0.2, 0.9, 8, 0, 0.45, 0, DARK).cyl(0.06, 0.1, 7.4, 8, 0, 4, 0, W, 'tint').bar([0, 7.6, 0], [0, 8, 1.8], 0.09, DARK);
      return m.rbox(0.34, 0.12, 0.95, 0.04, 0, 8.0, 2.1, DARK).box(0.24, 0.03, 0.7, 0, 7.93, 2.12, 0xffc98a, 'lit').build();
    case 'signal':
      m.cyl(0.09, 0.13, 6, 8, 0, 3, 0, W, 'tint').bar([0, 5.7, 0], [0, 6.1, 5.6], 0.1, DARK);
      for (const z of [3.2, 5.3]) {
        m.rbox(0.34, 1.0, 0.3, 0.05, 0, 5.6, z, 0x1c1d1f);
        for (let i = 0; i < 3; i++) m.cyl(0.1, 0.1, 0.06, 10, -0.17, 5.9 - i * 0.3, z, i === 1 ? 0xffa030 : 0x26211c, i === 1 ? 'lit' : 'fixed', 0, 0, Math.PI / 2).cyl(0.1, 0.1, 0.06, 10, 0.17, 5.9 - i * 0.3, z, i === 1 ? 0xffa030 : 0x26211c, i === 1 ? 'lit' : 'fixed', 0, 0, Math.PI / 2);
      }
      return m.rbox(0.26, 0.7, 0.26, 0.04, 0, 2.7, 0.25, 0x1c1d1f).build();
    case 'sign': return m.box(0.07, 3, 0.07, -0.75, 1.5, -0.04, STEEL).box(0.07, 3, 0.07, 0.75, 1.5, -0.04, STEEL).box(1.92, 1.32, 0.04, 0, 2.3, 0, DARK).build();
    case 'barrier':
      for (const s of [-1, 1]) m.bar([s * 1.1, 0, -0.32], [s * 1.1, 1.05, 0], 0.07, STEEL).bar([s * 1.1, 0, 0.32], [s * 1.1, 1.05, 0], 0.07, STEEL).cyl(0.09, 0.09, 0.1, 8, s * 1.1, 1.14, 0, 0xffa030, 'lit', Math.PI / 2);
      return m.box(2.6, 0.34, 0.04, 0, 0.84, 0, 0xd8cfbf).box(2.6, 0.2, 0.04, 0, 0.4, 0, 0xd8cfbf).build();
    case 'bin': return m.cyl(0.33, 0.28, 0.9, 12, 0, 0.45, 0, W, 'tint').cyl(0.36, 0.36, 0.08, 12, 0, 0.92, 0, DARK).build();
    case 'car': return car(false);
    case 'van': return car(true);
    case 'tree': return tree();
    case 'billboard':
      for (const s of [-1, 1]) m.box(0.42, 8.4, 0.42, s * 3.4, 4.2, -0.5, STEEL).bar([s * 3.4, 8, -0.5], [s * 5.4, 12, -0.4], 0.16, STEEL);
      m.box(12.2, 5.3, 0.36, 0, 10.6, -0.2, DARK).box(12.2, 0.12, 1.1, 0, 7.85, 0.45, STEEL);
      for (let i = -2; i <= 2; i++) m.bar([i * 2.4, 7.9, 0.2], [i * 2.4, 7.6, 1.5], 0.06, DARK).box(0.5, 0.1, 0.2, i * 2.4, 7.62, 1.5, 0xffd9a0, 'lit');
      return m.build();
    case 'tower':
      for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) m.bar([x * 2.5, 0, z * 2.5], [x * 1.9, 11.5, z * 1.9], 0.34, STEEL);
      for (const [y, s] of [[3.8, 2.32], [7.6, 2.1], [11.3, 1.95]] as const) for (const k of [-1, 1]) m.box(s * 2, 0.16, 0.16, 0, y, k * s, STEEL).box(0.16, 0.16, s * 2, k * s, y, 0, STEEL);
      for (const k of [-1, 1]) m.bar([-2.4, 0.2, k * 2.4], [2.2, 7.4, k * 2.1], 0.09, STEEL).bar([2.4, 0.2, k * 2.4], [-2.2, 7.4, k * 2.1], 0.09, STEEL);
      m.cyl(3, 3, 5, 26, 0, 14.2, 0, W, 'tint').cyl(0.2, 3.15, 1.7, 26, 0, 17.5, 0, 0x6d5442).cyl(3, 1.2, 0.9, 26, 0, 11.6, 0, 0x7a6a58).cyl(3.45, 3.45, 0.14, 26, 0, 11.9, 0, DARK).cyl(0.28, 0.28, 11.6, 8, 0, 5.8, 0, STEEL);
      for (const y of [12.6, 14.2, 15.8]) m.cyl(3.05, 3.05, 0.08, 26, 0, y, 0, DARK);
      return m.build();
    case 'crane': {
      const Y = 38;
      m.box(4.2, 1, 4.2, 0, 0.5, 0, CONC); lattice(m, 1.7, 1, Y, 2.3, W);
      m.box(2.3, 1, 2.3, 0, Y + 0.5, 0, DARK); lattice(m, 1.1, Y + 1, Y + 7, 2, W);
      boom(m, 1, 34, Y + 1.3, 2.4, W); boom(m, -1, -12, Y + 1.3, 2.4, W);
      m.box(3, 2.6, 1.8, -10.8, Y + 0.6, 0, CONC).rbox(1.5, 2, 1.5, 0.1, 1.2, Y + 0.2, 1.5, W, 'tint').box(1.52, 0.9, 1.1, 1.25, Y + 0.6, 1.62, GLASS);
      m.bar([0, Y + 7, 0], [22, Y + 2.6, 0], 0.07, DARK).bar([0, Y + 7, 0], [-11, Y + 2.6, 0], 0.07, DARK);
      return m.box(0.05, 15, 0.05, 25, Y - 6.2, 0, DARK).box(0.9, 0.5, 0.5, 25, Y - 13.8, 0, 0xffb040).box(4.4, 0.4, 1.2, 25, Y - 14.8, 0, STEEL).build();
    }
    case 'scaffold':
      for (let i = 0; i <= 4; i++) for (const z of [-0.9, 0.9]) m.box(0.07, 10.4, 0.07, -3.9 + i * 1.95, 5.2, z, STEEL);
      for (let f = 1; f <= 4; f++) {
        m.box(7.9, 0.08, 1.8, 0, f * 2.5, 0, 0x8a6a45);
        for (const z of [-0.9, 0.9]) m.box(7.9, 0.05, 0.05, 0, f * 2.5 + 1, z, STEEL).box(7.9, 0.05, 0.05, 0, f * 2.5 + 0.5, z, STEEL);
        m.bar([-3.9, f * 2.5 - 2.5, 0.92], [0, f * 2.5, 0.92], 0.05, STEEL).bar([3.9, f * 2.5 - 2.5, 0.92], [0, f * 2.5, 0.92], 0.05, STEEL);
      }
      return m.box(7.7, 5, 0.03, 0, 7.4, -0.97, 0x51697a).build();
    case 'frame':
      for (const x of [-3.6, 0, 3.6]) for (const z of [-3.6, 0, 3.6]) if (x || z) m.box(0.5, 3.2, 0.5, x, 1.6, z, W, 'tint');
      m.box(8, 0.32, 8, 0, 3.34, 0, W, 'tint');
      for (let i = 0; i < 5; i++) for (const z of [-3.6, 3.6]) m.box(0.03, 0.8, 0.03, -3.75 + i * 1.87, 3.9, z, 0x6b4a34);
      return m.box(1.6, 0.7, 1, 2, 0.35, 1.4, 0x9a6a44).build();
    case 'bridge':
      m.box(17, 1.0, 9, 0, 8, 0, CONC).box(17, 0.06, 8, 0, 8.52, 0, 0x37373a);
      for (const s of [-1, 1]) m.box(17, 0.9, 0.24, 0, 8.9, s * 4.4, 0xb4aa9b).box(17, 0.5, 0.7, 0, 7.6, s * 3.4, 0x8f867a).box(17, 0.06, 0.06, 0, 9.5, s * 4.4, STEEL);
      return m.box(1.5, 6.6, 1.9, -8.5, 3.3, 0, 0x9b9285).box(1.7, 1.0, 7.8, -8.5, 7.0, 0, 0x9b9285).build();
  }
}

export type FaceArt = 0 | 1 | 2 | 3 | 4 | 5;
/** Printed faces: a quad with a cell of the sign atlas. */
export function faceGeometry(w: number, h: number, x: number, y: number, z: number, cell: number, both = false): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 0.98 + 0.01 + (cell % 2)) / 2, 1 - (Math.floor(cell / 2) + 1 - (uv.getY(i) * 0.98 + 0.01)) / 4);
  g.translate(x, y, z);
  if (!both) return g;
  const idx = Array.from(g.index!.array), pos = Array.from(g.attributes.position!.array), nor = Array.from(g.attributes.normal!.array), u = Array.from(uv.array);
  const b = new THREE.BufferGeometry();
  b.setAttribute('position', new THREE.Float32BufferAttribute([...pos, ...pos.map((v, i) => (i % 3 === 2 ? 2 * 0 - v : i % 3 === 0 ? -v : v))], 3));
  b.setAttribute('normal', new THREE.Float32BufferAttribute([...nor, ...nor.map((v) => -v)], 3));
  b.setAttribute('uv', new THREE.Float32BufferAttribute([...u, ...u], 2));
  b.setIndex([...idx, ...idx.map((i) => i + 4)]);
  return b;
}

/** 2 x 4 atlas of evacuation signs and billboards, painted on a canvas. Original copy, no brands. */
let shared: THREE.CanvasTexture | null = null;
export function signAtlas(): THREE.CanvasTexture { return (shared ??= paintSigns()); }
function paintSigns(): THREE.CanvasTexture {
  const W = 1024, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!, cw = W / 2, ch = H / 4;
  const cell = (i: number, bg: string, draw: () => void): void => { g.save(); g.translate((i % 2) * cw, Math.floor(i / 2) * ch); g.beginPath(); g.rect(0, 0, cw, ch); g.clip(); g.fillStyle = bg; g.fillRect(0, 0, cw, ch); draw(); g.restore(); };
  const text = (s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', weight = 900): void => { g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.font = `${weight} ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`; g.fillText(s, x, y, cw - 40); };
  const arrow = (x: number, y: number, s: number, color: string): void => { g.strokeStyle = color; g.lineWidth = s * 0.28; g.lineCap = 'square'; g.beginPath(); g.moveTo(x, y + s); g.lineTo(x, y - s * 0.8); g.moveTo(x - s * 0.7, y - s * 0.1); g.lineTo(x, y - s * 0.85); g.lineTo(x + s * 0.7, y - s * 0.1); g.stroke(); };
  cell(0, '#e2731a', () => { g.strokeStyle = '#20150c'; g.lineWidth = 9; g.strokeRect(13, 13, cw - 26, ch - 26); text('EVACUATION', cw / 2 - 34, 92, 56, '#20150c'); text('ROUTE', cw / 2 - 40, 170, 78, '#20150c'); arrow(cw - 72, ch / 2, 58, '#20150c'); });
  cell(1, '#ddd5c6', () => { g.fillStyle = '#d5541d'; for (let x = -ch; x < cw + ch; x += 118) { g.beginPath(); g.moveTo(x, ch); g.lineTo(x + 59, ch); g.lineTo(x + 59 + ch, 0); g.lineTo(x + ch, 0); g.fill(); } });
  cell(2, '#0f2f3a', () => { g.fillStyle = '#ffb347'; g.beginPath(); g.arc(cw - 40, ch - 10, 128, 0, 7); g.fill(); text('CITY CLOSED', 28, 84, 78, '#fff1da', 'left'); text('FOR SOUND CHECK', 28, 168, 50, '#ffb347', 'left'); });
  cell(3, '#c9401f', () => { for (let i = 5; i > 0; i--) { g.strokeStyle = '#ffd9a6'; g.lineWidth = 7; g.beginPath(); g.arc(94, ch / 2, i * 24, 0, 7); g.stroke(); } text('STAND BACK', 228, 92, 58, '#fff1da', 'left'); text('LOW END AHEAD', 228, 158, 40, '#ffd9a6', 'left'); });
  cell(4, '#1d5a44', () => { g.strokeStyle = '#efe9da'; g.lineWidth = 7; g.strokeRect(12, 12, cw - 24, ch - 24); text('EVACUATION ROUTE', cw / 2, 84, 52, '#efe9da'); text('Harbour', cw / 2 - 34, 166, 62, '#efe9da', 'center', 700); arrow(cw / 2 + 142, 166, 34, '#efe9da'); });
  cell(5, '#e9b11e', () => { g.strokeStyle = '#1b1710'; g.lineWidth = 9; g.strokeRect(13, 13, cw - 26, ch - 26); text('ZONE CLEARED', cw / 2, 92, 66, '#1b1710'); text('NO ENTRY', cw / 2, 170, 66, '#1b1710'); });
  cell(6, '#26324a', () => { text('THE HARBOUR HOTEL', cw / 2, 90, 48, '#ffe2b8'); text('Quiet rooms. Usually.', cw / 2, 160, 42, '#f0a860', 'center', 600); });
  cell(7, '#f0e2c6', () => { text('YOUR AD HERE', cw / 2, 92, 66, '#7a2f1c'); text('(briefly)', cw / 2, 168, 52, '#7a2f1c', 'center', 600); });
  // Weather it.
  const r = new Rng(12);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(40,28,18,${r.range(0.02, 0.1)})`; g.fillRect(r.range(0, W), r.range(0, H), r.range(1, 5), r.range(6, 60)); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
