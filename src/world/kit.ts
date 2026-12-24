import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type Vec = [number, number, number];
/** Small modelling kit: rounded, coloured parts merged into one mesh. x forward, y up, z right. */
export class Kit {
  private parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: number, at: Vec = [0, 0, 0], rot: Vec = [0, 0, 0], scale: Vec = [1, 1, 1]): this {
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    n.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale)));
    const c = new THREE.Color(color), a = new Float32Array(n.attributes.position!.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    n.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.parts.push(n);
    return this;
  }
  box(size: Vec, r: number, color: number, at: Vec, rot?: Vec): this { return this.add(new RoundedBoxGeometry(...size, Math.max(...size) > 2.4 && r > 0.15 ? 2 : 1, Math.min(r, Math.min(...size) * 0.49)), color, at, rot); }
  cyl(r0: number, r1: number, h: number, color: number, at: Vec, rot?: Vec, seg = 20): this { return this.add(new THREE.CylinderGeometry(r0, r1, h, seg), color, at, rot); }
  ball(r: number, color: number, at: Vec, scale?: Vec): this { return this.add(new THREE.SphereGeometry(r, 18, 12), color, at, [0, 0, 0], scale); }
  /** Wheel with a hub, axle along z. */
  wheel(r: number, w: number, at: Vec): this {
    const e = Math.min(r, w) * 0.28, pts = [[0, -w / 2], [r - e, -w / 2], [r, -w / 2 + e], [r, w / 2 - e], [r - e, w / 2], [0, w / 2]].map(([x, y]) => new THREE.Vector2(x, y));
    return this.add(new THREE.LatheGeometry(pts, 20), 0x25272d, at, [Math.PI / 2, 0, 0]).cyl(r * 0.5, r * 0.5, w + 0.04, 0xc9cdd2, at, [Math.PI / 2, 0, 0], 14);
  }
  /** Flat bevelled plate from an outline in (x, z), thickness along y. */
  plate(outline: Array<[number, number]>, t: number, color: number, y: number, bevel = 0.09): this {
    const s = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, t - bevel * 2), bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, steps: 1 });
    return this.add(g, color, [0, y - t / 2 + bevel, 0], [-Math.PI / 2, 0, 0]);
  }
  geometry(): THREE.BufferGeometry { const g = mergeGeometries(this.parts, false)!; this.parts = []; return g; }
  mesh(m: THREE.Material): THREE.Mesh { const k = new THREE.Mesh(this.geometry(), m); k.castShadow = k.receiveShadow = true; return k; }
}

const cache = new Map<string, THREE.CanvasTexture>();
export function paint(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  let t = cache.get(key);
  if (!t) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; cache.set(key, t); }
  return t;
}
export function decal(tex: THREE.Texture, w: number, h: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.receiveShadow = true; return m;
}
