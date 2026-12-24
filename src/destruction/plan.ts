import type { BlockSpec, BuildingSpec } from '../world/layout';
import { clamp } from '../core/math';

/** One pre-planned piece of a building, in building space (origin on the ground, at the centre). */
export interface ChunkPlan {
  block: BlockSpec;
  /** Centre relative to the building origin. */
  x: number; y: number; z: number;
  /** Centre relative to its block, for the facade shader. */
  ox: number; oy: number; oz: number;
  sx: number; sy: number; sz: number;
  layer: number;
}

/** Splits a building into 20..60 boxes that exactly tile its volume. Uneven cuts avoid a brick-wall look. */
export function planChunks(b: BuildingSpec, target: number): ChunkPlan[] {
  const total = b.blocks.reduce((a, k) => a + 8 * k.hx * k.hy * k.hz, 0);
  const out: ChunkPlan[] = [];
  let hash = Math.imul(b.id + 1, 2654435761) >>> 0;
  const rnd = (): number => { hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0; return hash / 4294967296; };
  const cuts = (n: number): number[] => {
    const c = [0];
    for (let i = 1; i < n; i++) c.push((i + (rnd() - 0.5) * 0.42) / n);
    c.push(1);
    return c;
  };
  let layer0 = 0;
  for (const k of b.blocks) {
    const w = k.hx * 2, h = k.hy * 2, d = k.hz * 2;
    const want = Math.max(4, (target * w * h * d) / total);
    const unit = Math.cbrt((w * h * d) / want);
    const nx = clamp(Math.round(w / unit), 1, 4), nz = clamp(Math.round(d / unit), 1, 4);
    const ny = Math.max(1, Math.round(want / (nx * nz)));
    for (let j = 0; j < ny; j++) {
      const cx = cuts(nx), cz = cuts(nz);
      const y0 = (j / ny) * h, sy = h / ny;
      for (let i = 0; i < nx; i++) for (let l = 0; l < nz; l++) {
        const sx = (cx[i + 1]! - cx[i]!) * w, sz = (cz[l + 1]! - cz[l]!) * d;
        const ox = -k.hx + cx[i]! * w + sx / 2, oz = -k.hz + cz[l]! * d + sz / 2, oy = -k.hy + y0 + sy / 2;
        out.push({ block: k, x: k.cx + ox, y: k.cy + oy, z: k.cz + oz, ox, oy, oz, sx, sy, sz, layer: layer0 + j });
      }
    }
    layer0 += ny;
  }
  return out;
}
