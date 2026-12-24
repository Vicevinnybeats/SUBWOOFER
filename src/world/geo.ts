import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** How a part reacts to its instance tint: fixed colour, tinted, or self-lit. */
export type Mode = 'fixed' | 'tint' | 'lit';
const MODE: Record<Mode, number> = { fixed: 0, tint: 1, lit: 2 };

/** Tiny modelling kit: adds coloured parts and merges them into one geometry. */
export class Model {
  private parts: THREE.BufferGeometry[] = [];
  /** Fewer bevel segments, for phones. */
  static lite = false;

  add(g: THREE.BufferGeometry, color: number, mode: Mode = 'fixed', x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    let n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    n = n.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    const c = new THREE.Color(color), count = n.attributes.position!.count, a = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) { a[i * 4] = c.r; a[i * 4 + 1] = c.g; a[i * 4 + 2] = c.b; a[i * 4 + 3] = MODE[mode]; }
    n.setAttribute('aVert', new THREE.BufferAttribute(a, 4));
    n.morphAttributes = {};
    this.parts.push(n);
    return this;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, mode: Mode = 'fixed', rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, mode, x, y, z, rx, ry, rz);
  }
  rbox(w: number, h: number, d: number, r: number, x: number, y: number, z: number, color: number, mode: Mode = 'fixed', rx = 0, ry = 0, rz = 0): this {
    return this.add(new RoundedBoxGeometry(w, h, d, Model.lite || r < 0.05 ? 1 : 2, r), color, mode, x, y, z, rx, ry, rz);
  }
  /** Upright without end caps, for railings: a third fewer triangles than a box. */
  post(w: number, h: number, d: number, x: number, y: number, z: number, color: number): this {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(), keep: number[] = [];
    for (let i = 0; i < 36; i++) if (i < 12 || i >= 24) keep.push(i);
    g.setIndex(keep);
    return this.add(g, color, 'fixed', x, y, z);
  }
  cyl(r0: number, r1: number, h: number, seg: number, x: number, y: number, z: number, color: number, mode: Mode = 'fixed', rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.CylinderGeometry(r0, r1, h, seg), color, mode, x, y, z, rx, ry, rz);
  }
  /** Straight strut between two points. */
  bar(a: [number, number, number], b: [number, number, number], t: number, color: number, mode: Mode = 'fixed'): this {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va), len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    const g = new THREE.BoxGeometry(t, len, t).applyQuaternion(q);
    const m = va.add(vb).multiplyScalar(0.5);
    return this.add(g, color, mode, m.x, m.y, m.z);
  }
  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false);
    this.parts = [];
    return g;
  }
}
