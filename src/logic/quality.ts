export type QualityName = 'low' | 'medium' | 'high';
export interface Quality {
  name: QualityName;
  maxPixelRatio: number;
  antialias: boolean;
  shadowSize: number;
  /** Shadow map refresh interval in frames. */
  shadowEvery: number;
  facadeSize: number;
  anisotropy: number;
  bloomScale: number;
  shafts: boolean;
  /** Simultaneous physics chunks / total chunk visuals incl. rubble. */
  bodies: number;
  chunkSlots: number;
  chunksPerBuilding: number;
  debris: number;
  dust: number;
  detailShadows: boolean;
}

export const QUALITY: Record<QualityName, Quality> = {
  low: { name: 'low', maxPixelRatio: 1, antialias: false, shadowSize: 1024, shadowEvery: 2, facadeSize: 256, anisotropy: 2, bloomScale: 0.25, shafts: false, bodies: 80, chunkSlots: 260, chunksPerBuilding: 22, debris: 600, dust: 170, detailShadows: false },
  medium: { name: 'medium', maxPixelRatio: 1.35, antialias: true, shadowSize: 1536, shadowEvery: 1, facadeSize: 512, anisotropy: 4, bloomScale: 0.4, shafts: true, bodies: 120, chunkSlots: 420, chunksPerBuilding: 32, debris: 1300, dust: 320, detailShadows: false },
  high: { name: 'high', maxPixelRatio: 2, antialias: true, shadowSize: 2048, shadowEvery: 1, facadeSize: 512, anisotropy: 8, bloomScale: 0.5, shafts: true, bodies: 400, chunkSlots: 1100, chunksPerBuilding: 54, debris: 3000, dust: 620, detailShadows: true },
};

/** One step down, for devices that miss their target even at the lowest resolution. */
export const lower = (q: QualityName): QualityName => (q === 'high' ? 'medium' : 'low');

export interface DeviceHints { touch: boolean; cores: number; memoryGb: number; shortSide: number }

/** First guess; the frame-time governor corrects it. Phones never start on High. */
export function pickQuality(h: DeviceHints): QualityName {
  if (h.touch && h.shortSide < 900) return h.cores <= 4 || h.memoryGb <= 3 ? 'low' : 'medium';
  return h.cores <= 2 || h.memoryGb <= 2 ? 'medium' : 'high';
}

/** Moves render scale so the frame time settles near the target. */
export class ResolutionGovernor {
  scale = 1;
  private avg = 0;
  private hold = 0;
  private strained = 0;
  /** True after ten seconds of missing the target at the lowest resolution. */
  get overloaded(): boolean { return this.strained > 10; }
  constructor(readonly targetMs: number, readonly min = 0.55) {}
  /** Returns true when the scale changed. */
  sample(frameMs: number, dt: number): boolean {
    if (frameMs > 250) return false; // tab switch or a one-off hitch
    this.avg = this.avg === 0 ? frameMs : this.avg + (frameMs - this.avg) * 0.06;
    this.strained = this.scale <= this.min + 0.001 && this.avg > this.targetMs * 1.2 ? this.strained + dt : 0;
    this.hold -= dt;
    if (this.hold > 0) return false;
    const before = this.scale;
    if (this.avg > this.targetMs * 1.18) this.scale = Math.max(this.min, this.scale - 0.1);
    else if (this.avg < this.targetMs * 1.04 && this.scale < 1) this.scale = Math.min(1, this.scale + 0.05);
    if (this.scale === before) return false;
    // Slow to go back up, to avoid visible pumping.
    this.hold = this.scale < before ? 1 : 4;
    return true;
  }
  get averageMs(): number { return this.avg; }
}
