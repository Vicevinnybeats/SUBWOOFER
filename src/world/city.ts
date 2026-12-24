import * as THREE from 'three/webgpu';
import type { BlockSpec, BuildingSpec, DetailKind, DetailSpec, Layout } from './layout';
import type { FacadeTextures } from './facadeTextures';
import { BuildingState } from './buildingState';
import { createMassMaterial } from './massMaterial';
import { createDetailMaterial } from './materials';
import { Model } from './geo';

/** Instance attributes describing where a box sits inside its original building block. */
export class MassAttributes {
  readonly off: THREE.InstancedBufferAttribute;
  readonly half: THREE.InstancedBufferAttribute;
  readonly size: THREE.InstancedBufferAttribute;
  readonly col: THREE.InstancedBufferAttribute;
  constructor(geometry: THREE.BufferGeometry, capacity: number, dynamic: boolean) {
    const mk = (name: string): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    this.off = mk('aOff'); this.half = mk('aHalf'); this.size = mk('aSize'); this.col = mk('aCol');
  }
  /** (ox,oy,oz) and (sx,sy,sz): centre and size of the box in block space. */
  set(i: number, b: BuildingSpec, k: BlockSpec, ox: number, oy: number, oz: number, sx: number, sy: number, sz: number): void {
    this.off.setXYZW(i, ox, oy, oz, b.id);
    this.half.setXYZW(i, k.hx, k.hy, k.hz, k.layer + b.ground * 16);
    this.size.setXYZW(i, sx, sy, sz, k.cy - k.hy);
    this.col.setXYZW(i, b.tint[0], b.tint[1], b.tint[2], seedOf(b));
  }
  touch(): void { this.off.needsUpdate = this.half.needsUpdate = this.size.needsUpdate = this.col.needsUpdate = true; }
}
const seedOf = (b: BuildingSpec): number => { const v = Math.sin(b.x * 12.9898 + b.z * 78.233) * 43758.5453; return Math.floor((v - Math.floor(v)) * 97) / 97; };

function detailGeometry(kind: DetailKind, lite: boolean): THREE.BufferGeometry {
  const m = new Model(), W = 0xffffff, D = 0x3a3a3b;
  switch (kind) {
    case 'box': return m.box(1, 1, 1, 0, 0, 0, W, 'tint').build();
    case 'ac':
      return m.box(1, 0.9, 1, 0, 0, 0, W, 'tint').box(1.04, 0.08, 1.04, 0, -0.46, 0, D).cyl(0.36, 0.36, 0.1, 10, 0, 0.47, 0, D)
        .cyl(0.3, 0.3, 0.06, 10, 0, 0, 0.5, D, 'fixed', Math.PI / 2).box(0.9, 0.05, 0.02, 0, 0.3, 0.51, D).box(0.9, 0.05, 0.02, 0, -0.3, 0.51, D).build();
    case 'balcony': {
      m.box(1, 0.16, 1, 0, 0.02, 0.5, W, 'tint').box(1, 0.06, 0.05, 0, 1, 0.97, D).box(0.02, 0.06, 1, -0.49, 1, 0.5, D).box(0.02, 0.06, 1, 0.49, 1, 0.5, D);
      const n = lite ? 7 : 10, side = lite ? 2 : 4;
      for (let i = 0; i <= n; i++) m.post(0.012, 0.95, 0.03, -0.49 + (i * 0.98) / n, 0.5, 0.97, D);
      for (const s of [-0.49, 0.49]) for (let i = 1; i < side; i++) m.post(0.012, 0.95, 0.03, s, 0.5, i / side, D);
      return m.build();
    }
    case 'tank':
      m.cyl(0.5, 0.5, 0.5, 14, 0, 0.62, 0, W, 'tint').cyl(0.04, 0.54, 0.16, 14, 0, 0.95, 0, 0x5b4636);
      for (const y of [0.45, 0.6, 0.78]) m.cyl(0.512, 0.512, 0.012, 14, 0, y, 0, D);
      for (const x of [-0.33, 0.33]) for (const z of [-0.33, 0.33]) m.box(0.06, 0.38, 0.06, x, 0.19, z, D);
      return m.bar([-0.33, 0.02, 0.33], [0.33, 0.36, 0.33], 0.03, D).bar([0.33, 0.02, -0.33], [-0.33, 0.36, -0.33], 0.03, D).build();
    case 'antenna':
      return m.cyl(0.03, 0.07, 1, 5, 0, 0.5, 0, W, 'tint').box(0.8, 0.012, 0.03, 0, 0.75, 0, D).box(0.5, 0.012, 0.03, 0, 0.86, 0, D).box(0.03, 0.012, 0.6, 0, 0.64, 0, D).build();
    case 'escape': {
      const c = 0x2f2b29;
      m.box(1, 0.035, 0.8, 0, 0, 0.42, c).box(1, 0.02, 0.03, 0, 0.3, 0.82, c).box(1, 0.02, 0.03, 0, 0.16, 0.82, c);
      for (let i = 0; i <= 6; i++) m.box(0.01, 0.3, 0.03, -0.49 + i * 0.163, 0.15, 0.82, c);
      return m.bar([-0.42, 0, 0.62], [0.36, 1, 0.62], 0.035, c).bar([-0.42, 0, 0.78], [0.36, 1, 0.78], 0.035, c).build();
    }
    case 'dish':
      return m.add(new THREE.SphereGeometry(0.5, 12, 5, 0, Math.PI * 2, 0, 0.95), W, 'tint', 0, 0.1, 0.35, Math.PI * 0.68).cyl(0.04, 0.05, 0.7, 5, 0, -0.1, 0, D).build();
  }
}

const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), C = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);

export class City {
  readonly group = new THREE.Group();
  readonly state = new BuildingState();
  readonly byId: BuildingSpec[] = [];
  constructor(readonly layout: Layout, readonly tex: FacadeTextures, private readonly fine = true) {
    const all = [...layout.buildings, ...layout.skyline];
    for (const b of layout.buildings) {
      this.byId[b.id] = b;
      this.state.b[b.id]!.set(0, 1 / b.height, 0, 0);
    }
    this.buildMasses(all);
    this.buildDetails(all);
  }

  private buildMasses(all: BuildingSpec[]): void {
    const count = all.reduce((n, b) => n + b.blocks.length, 0);
    const geo = new THREE.BoxGeometry(1, 1, 1, 1, 8, 1);
    geo.deleteAttribute('uv');
    const attrs = new MassAttributes(geo, count, false);
    const mesh = new THREE.InstancedMesh(geo, createMassMaterial(this.tex, this.state, false), count);
    let i = 0;
    for (const b of all) for (const k of b.blocks) {
      mesh.setMatrixAt(i, M.makeScale(k.hx * 2, k.hy * 2, k.hz * 2).setPosition(b.x + k.cx, k.cy, b.z + k.cz));
      attrs.set(i++, b, k, 0, 0, 0, k.hx * 2, k.hy * 2, k.hz * 2);
    }
    this.finish(mesh, 'masses');
  }

  private buildDetails(all: BuildingSpec[]): void {
    const groups = new Map<DetailKind, Array<[BuildingSpec, DetailSpec]>>();
    for (const b of all) for (const d of b.details) {
      // Skyline buildings only keep what changes their silhouette.
      if (b.id === 0 && d.kind !== 'box' && d.kind !== 'tank' && d.kind !== 'antenna') continue;
      let g = groups.get(d.kind);
      if (!g) groups.set(d.kind, (g = []));
      g.push([b, d]);
    }
    const mat = createDetailMaterial(this.tex, this.state);
    for (const [kind, list] of groups) {
      const geo = detailGeometry(kind, !this.fine);
      const off = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
      const col = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
      geo.setAttribute('aOff', off); geo.setAttribute('aCol', col);
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach(([b, d], i) => {
        M.compose(P.set(b.x + d.x, d.y, b.z + d.z), Q.setFromAxisAngle(UP, d.rotY), S.set(d.sx, d.sy, d.sz));
        mesh.setMatrixAt(i, M);
        off.setXYZW(i, d.loose ? 1 : 0, d.word ?? 0, 0, b.id);
        C.setHex(d.color);
        col.setXYZW(i, C.r, C.g, C.b, d.glow ?? 0);
      });
      this.finish(mesh, `detail:${kind}`);
      // Small fixtures are only worth a shadow pass on fast machines.
      mesh.castShadow = this.fine || kind === 'box' || kind === 'tank';
    }
  }
  private finish(mesh: THREE.InstancedMesh, name: string): void {
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  hide(id: number): void {
    const a = this.state.a[id]!, b = this.state.b[id]!;
    // The chunks keep reading this state: dark, no resonance glow, every pane gone.
    a.set(0, 0, 1, -1); b.x = 0; b.z = 0;
  }
  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
  }
}
