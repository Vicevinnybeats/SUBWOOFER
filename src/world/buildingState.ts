import * as THREE from 'three/webgpu';
import { T, type N } from '../render/tsl';

const { uniformArray, vec3, vec4, positionLocal, attribute, int } = T;

export const MAX_BUILDINGS = 160;

/**
 * Per-building GPU state, indexed by building id (0 = static skyline). Everything attached to a
 * building reads it, so swaying or hiding a whole tower costs one vec4 instead of many matrices.
 *   a = sway x, sway z, damage 0..1, hidden(<0) or rattle 0..1
 *   b = energy 0..1, 1/height, glow, unused
 */
export class BuildingState {
  readonly a: THREE.Vector4[] = [];
  readonly b: THREE.Vector4[] = [];
  readonly nodeA: N;
  readonly nodeB: N;
  constructor() {
    for (let i = 0; i < MAX_BUILDINGS; i++) {
      this.a.push(new THREE.Vector4());
      this.b.push(new THREE.Vector4(0, 0.02, 0, 0));
    }
    this.nodeA = uniformArray(this.a, 'vec4');
    this.nodeB = uniformArray(this.b, 'vec4');
  }
  /** World position after sway, for materials whose instances belong to a building. `loose` hides at 75 %. */
  displaced(id: N, loose: N | null = null): N {
    const i = int(id);
    const a = vec4(this.nodeA.element(i)).toVar(), b = vec4(this.nodeB.element(i)).toVar();
    const k = positionLocal.y.max(0).mul(b.y).pow(1.6);
    let visible = a.w.greaterThan(-0.5).select(1, 0);
    if (loose) visible = visible.mul(loose.mul(a.z.greaterThan(0.745).select(1, 0)).oneMinus());
    return positionLocal.add(vec3(a.x.mul(k), 0, a.y.mul(k))).mul(visible);
  }
  idAttr(): N { return attribute('aOff', 'vec4').w; }
}
