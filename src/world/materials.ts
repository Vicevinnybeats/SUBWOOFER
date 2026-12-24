import * as THREE from 'three/webgpu';
import { T, type N } from '../render/tsl';
import type { FacadeTextures } from './facadeTextures';
import type { BuildingState } from './buildingState';
import { LAYER } from './layers';
import { SUN_DIR, uTime } from '../render/atmosphere';

const { attribute, texture, mix, step, vec3, vec4, abs, positionGeometry, positionWorld, int, varying, normalWorld, cameraPosition, sin, smoothstep, float } = T;

/** Warm fresnel edge for objects between the camera and the low sun. */
export function sunRim(strength: number): N {
  const V = cameraPosition.sub(positionWorld).normalize();
  const into = V.negate().dot(vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z)).max(0);
  const side = normalWorld.dot(vec3(SUN_DIR.x, SUN_DIR.y + 0.25, SUN_DIR.z)).add(0.35).clamp(0, 1);
  const f = V.dot(normalWorld).abs().oneMinus().pow(3);
  return vec3(1, 0.6, 0.28).mul(f.mul(into).mul(side).mul(strength));
}

/** Rooftop units, ledges, balconies, signs: matte, tinted per instance, attached to a building. */
export function createDetailMaterial(tex: FacadeTextures, state: BuildingState): THREE.MeshLambertNodeMaterial {
  const m = new THREE.MeshLambertNodeMaterial();
  const off = attribute('aOff', 'vec4'), col: N = varying(attribute('aCol', 'vec4'), 'vDCol'), vert: N = varying(attribute('aVert', 'vec4'), 'vDVert');
  m.positionNode = state.displaced(off.w, off.x);
  const an = abs(normalWorld);
  const uv = mix(mix(positionWorld.xy, positionWorld.zy, step(an.z, an.x)), positionWorld.xz, step(0.6, an.y)).mul(0.17);
  const grime = texture(tex.surface, uv).depth(int(LAYER.concrete)).w;
  const base = vert.rgb.mul(mix(vec3(1), col.rgb, step(0.5, vert.w)));
  m.colorNode = vec4(base.mul(grime.mul(0.75).add(0.5)), 1);
  const flick = sin(uTime.mul(9).add(off.w.mul(13))).mul(0.06).add(0.94);
  m.emissiveNode = base.mul(col.w).mul(flick).add(sunRim(0.5));
  return m;
}

/** Street props. `gloss` gives cars paint that picks up the sky. */
export function createPropMaterial(tex: FacadeTextures, gloss: boolean, env: THREE.Texture | null): THREE.NodeMaterial {
  const col: N = varying(attribute('aCol', 'vec4'), 'vPCol'), vert: N = varying(attribute('aVert', 'vec4'), 'vPVert');
  const grime = texture(tex.surface, positionGeometry.xy.add(positionGeometry.zx).mul(0.31)).depth(int(LAYER.concrete)).w;
  const base = vert.rgb.mul(mix(vec3(1), col.rgb, step(0.5, vert.w).mul(step(vert.w, 1.5))));
  const lit = smoothstep(1.4, 1.6, vert.w);
  const color = vec4(base.mul(grime.mul(0.6).add(0.62)), 1);
  const emissive = base.mul(lit).mul(col.w).add(sunRim(gloss ? 0.9 : 0.5));
  if (gloss) {
    const m = new THREE.MeshStandardNodeMaterial();
    m.colorNode = color; m.emissiveNode = emissive;
    m.roughnessNode = mix(float(0.75), float(0.3), step(0.5, vert.w)).add(grime.mul(0.15));
    m.metalnessNode = float(0.15);
    if (env) { m.envMap = env; m.envMapIntensity = 0.8; }
    return m;
  }
  const m = new THREE.MeshLambertNodeMaterial();
  m.colorNode = color; m.emissiveNode = emissive;
  return m;
}
