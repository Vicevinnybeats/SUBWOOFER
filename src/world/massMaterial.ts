import * as THREE from 'three/webgpu';
import { T, type N } from '../render/tsl';
import { SUN_DIR, hazeColor, skyColor, uTime } from '../render/atmosphere';
import type { FacadeTextures } from './facadeTextures';
import type { BuildingState } from './buildingState';
import { FLOOR, GROUND_FLOOR } from './layout';
import { LAYER } from './layers';

const {
  Fn, If, vec2, vec3, vec4, int, property, attribute, positionGeometry, normalGeometry, normalWorld, positionWorld, cameraPosition,
  texture, mix, smoothstep, step, varying, fract, sin, floor, reflect, cameraViewMatrix, normalize, abs,
} = T;

const sun: N = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);
const hash2: N = Fn(([p]: [N]) => fract(sin(p.dot(vec2(127.1, 311.7))).mul(43758.5453)));

/** What a pane of glass at a world position reflects: open sky up high and down the avenue, facades elsewhere. */
export const cityReflection: N = Fn(([r]: [N]) => {
  const open = smoothstep(0.03, 0.42, r.y.add(r.dot(sun).max(0).mul(0.36)));
  const street = hazeColor(r).mul(0.34).add(vec3(0.02, 0.022, 0.03));
  const s = r.dot(sun).max(0);
  return mix(street, skyColor(r), open).add(vec3(1.0, 0.62, 0.28).mul(s.pow(180).mul(9)).mul(open));
});

/**
 * One material draws intact buildings and their broken chunks. Every instance knows its place inside
 * the original block, so a chunk continues the exact facade it was cut from and shows floors inside.
 */
export function createMassMaterial(tex: FacadeTextures, state: BuildingState, chunk: boolean): THREE.MeshLambertNodeMaterial {
  const m = new THREE.MeshLambertNodeMaterial();
  const off = attribute('aOff', 'vec4'), half = attribute('aHalf', 'vec4'), size = attribute('aSize', 'vec4'), col = attribute('aCol', 'vec4');

  const p: N = varying(off.xyz.add(positionGeometry.mul(size.xyz)), 'vP');
  const vHalf: N = varying(half, 'vHalf'), vSizeW: N = varying(size.w, 'vBase'), vCol: N = varying(col, 'vCol');
  const nG: N = varying(normalGeometry, 'vNG');
  const st: N = varying(state.nodeA.element(int(off.w)), 'vSt'), st2: N = varying(state.nodeB.element(int(off.w)), 'vSt2');

  if (!chunk) m.positionNode = state.displaced(off.w);

  // The colour node runs first and leaves these behind, so textures are only sampled once.
  const pEmissive: N = property('vec3', 'massEmissive'), pNormal: N = property('vec3', 'massNormal');

  const surf = Fn(() => {
    const n = nG.toVar(), an = abs(n).toVar();
    const isX = step(an.y, an.x).mul(step(an.z, an.x)).toVar();
    const isY = step(an.x, an.y).mul(step(an.z, an.y)).toVar();
    const yG = p.y.add(vHalf.y).add(vSizeW).toVar();
    // Facade coordinate along the wall, mirrored so windows never read as a copy on the far side.
    const along = mix(p.x.mul(n.z.sign()), p.z.mul(n.x.sign()).negate(), isX).toVar();
    const halfW = mix(vHalf.x, vHalf.z, isX);
    const tiles = floor(halfW.mul(2).div(8).mul(2).add(0.52)).max(1).mul(0.5);
    const u = along.div(halfW.mul(2)).mul(tiles).add(0.5);
    const v = yG.sub(GROUND_FLOOR).div(FLOOR * 2);

    // Nudged off whole numbers so interpolation noise cannot flip the rounding between pixels.
    const code = floor(vHalf.w.add(0.5)), ground = floor(code.div(16).add(0.01)), upper = code.sub(ground.mul(16));
    const isGround = step(yG, GROUND_FLOOR).toVar();
    const gv = yG.div(GROUND_FLOOR);

    // Outside the original skin means a broken face: show the interior section instead.
    const d = mix(vHalf.x.sub(abs(p.x)), vHalf.z.sub(abs(p.z)), isX.oneMinus());
    const skin = chunk ? step(d, 0.45).mul(isY.oneMinus()) : isY.oneMinus();
    const inner = skin.oneMinus().mul(isY.oneMinus()).toVar();

    const uvF = mix(vec2(u, v), vec2(u, gv), isGround).toVar();
    const layer = mix(upper, ground, isGround).toVar();
    If(isY.greaterThan(0.5), () => {
      uvF.assign(p.xz.mul(0.11)); layer.assign(LAYER.concrete);
    }).ElseIf(inner.greaterThan(0.5), () => {
      uvF.assign(vec2(along.mul(0.09), v)); layer.assign(LAYER.interior);
    });
    const li = int(layer.add(0.5));
    const a = texture(tex.albedo, uvF).depth(li).toVar();
    const s = texture(tex.surface, uvF).depth(li).toVar();
    const macro = texture(tex.surface, vec2(along.mul(0.021).add(vCol.w), yG.mul(0.017))).depth(int(LAYER.concrete)).w;

    const facade = isY.oneMinus().mul(inner.oneMinus());
    // Everything in here must be a whole number, or interpolation noise turns the hash into static.
    const cell = floor(uvF.mul(2)).add(vec2(floor(vCol.w.mul(97).add(0.5)), floor(isX.mul(31).add(n.x.add(n.z).mul(7)).add(0.5)))).toVar();
    const h = hash2(cell).toVar();
    const glass = a.w.mul(facade).toVar();

    const tint = mix(vCol.rgb, vec3(1), glass.mul(0.75).add(isGround.mul(0.45)).min(1));
    const albedo = a.rgb.mul(mix(tint, vec3(0.78, 0.74, 0.7), inner.add(isY).min(1))).mul(s.z).mul(macro.mul(0.55).add(0.68)).toVar();
    // Dirt rises from the street, soot hangs under the roof line.
    albedo.mulAssign(smoothstep(-0.5, 7, yG).mul(0.4).add(0.6));
    // Drawn blinds and curtains.
    albedo.assign(mix(albedo, vec3(0.42, 0.36, 0.29).mul(s.z), glass.mul(step(0.72, h)).mul(step(fract(uvF.y.mul(2)), 0.98)).mul(0.55)));

    // Damage blows panes out one by one; what is left is a dark hole with torn edges.
    const broken = glass.mul(step(h.mul(0.92).add(0.04), st.z.sub(0.42).mul(2.4).clamp(0, 1))).toVar();
    const jag = step(0.52, texture(tex.surface, uvF.mul(3.1)).depth(int(LAYER.concrete)).w);
    broken.mulAssign(jag.mul(0.25).add(0.75));
    albedo.mulAssign(broken.mul(0.82).oneMinus());

    const N0 = chunk ? normalWorld : n;
    const Nw = N0.toVar();
    if (!chunk) {
      const t = mix(vec3(n.z.sign(), 0, 0), vec3(0, 0, n.x.sign().negate()), isX);
      const k = facade;
      Nw.assign(normalize(n.add(t.mul(s.x.sub(0.5).mul(2)).add(vec3(0, 1, 0).mul(s.y.sub(0.5).mul(2))).mul(k))));
    }
    // Panes are never perfectly coplanar; rattling makes their glints dance.
    const wob = sin(uTime.mul(74).add(h.mul(40))).mul(st.w.max(0)).mul(0.05);
    const paneN = normalize(N0.add(vec3(h.sub(0.5).mul(0.05), fract(h.mul(17.3)).sub(0.5).mul(0.06).add(wob), fract(h.mul(9.1)).sub(0.5).mul(0.05).add(wob))));
    const V = positionWorld.sub(cameraPosition).normalize();
    const fres = V.dot(paneN).abs().min(1).oneMinus().pow(4).mul(0.86).add(0.1);
    const refl = cityReflection(reflect(V, paneN)).mul(fres).mul(glass).mul(broken.oneMinus());

    // Evacuated, but a few lights were left on. Resonance climbs the facade as an amber shimmer.
    const lit = step(0.945, fract(h.mul(7.7))).mul(glass).mul(broken.oneMinus()).mul(chunk ? 0 : step(0.5, vHalf.w));
    const level = yG.mul(st2.y);
    const climb = smoothstep(st2.x.add(0.02), st2.x.sub(0.05), level).mul(step(0.004, st2.x));
    const pulse = sin(uTime.mul(15.7).sub(level.mul(26))).mul(0.5).add(0.5);
    const glow = climb.mul(st2.z).mul(pulse.mul(0.75).add(0.25)).mul(glass.mul(broken.oneMinus()).mul(0.5).add(0.05).mul(facade));
    const emis = refl.add(vec3(1.0, 0.58, 0.22).mul(lit.mul(0.5).add(glow.mul(0.42))));
    pEmissive.assign(emis);
    pNormal.assign(Nw);
    return vec4(albedo, 1);
  });

  m.colorNode = surf();
  m.emissiveNode = pEmissive;
  if (!chunk) m.normalNode = normalize(cameraViewMatrix.transformDirection(pNormal));
  return m;
}
