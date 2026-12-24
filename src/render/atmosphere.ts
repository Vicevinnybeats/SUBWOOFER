import * as THREE from 'three/webgpu';
import { T, type N } from './tsl';

const { vec3, vec4, float, Fn, mix, smoothstep, positionWorld, cameraPosition, uniform, output, normalWorldGeometry, texture, vec2, atan, asin } = T;

/** The main avenue runs along -Z. The sun sits a little to the right of its vanishing point. */
const ELEVATION = THREE.MathUtils.degToRad(8.5);
const AZIMUTH = THREE.MathUtils.degToRad(5.5);
export const SUN_DIR = new THREE.Vector3(
  Math.sin(AZIMUTH) * Math.cos(ELEVATION), Math.sin(ELEVATION), -Math.cos(AZIMUTH) * Math.cos(ELEVATION),
).normalize();
export const SUN_COLOR = new THREE.Color(1.0, 0.63, 0.31);

export const uTime: N = uniform(0);
/** 0..1 pulse of the player's bass, for subtle world-wide reactions. */
export const uBass: N = uniform(0);

const sun: N = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);

/** Clear sky radiance (no clouds, no disc). Shared by sky, fog tint and glass reflections. */
export const skyColor: N = Fn(([dir]: [N]) => {
  const up = dir.y.max(0);
  const s = dir.dot(sun).max(0);
  const horizon = mix(vec3(0.3, 0.33, 0.5), vec3(1.15, 0.58, 0.24), s.mul(s).mul(0.85).add(s.mul(0.15)));
  const mid = mix(vec3(0.17, 0.29, 0.56), vec3(0.6, 0.45, 0.4), s.mul(s));
  const zenith = vec3(0.055, 0.135, 0.36);
  const c = mix(mix(horizon, mid, smoothstep(0.0, 0.22, up)), zenith, smoothstep(0.12, 0.85, up));
  const halo = s.pow(9).mul(0.45).add(s.pow(60).mul(1.1));
  return c.add(vec3(1.0, 0.55, 0.2).mul(halo));
});

export const sunDisc: N = Fn(([dir]: [N]) => {
  const s = dir.dot(sun);
  return vec3(1.0, 0.78, 0.45).mul(smoothstep(0.99935, 0.99972, s).mul(26).add(s.max(0).pow(900).mul(5)));
});

/** Haze colour seen along a direction: gold toward the sun, blue-mauve away from it. */
export const hazeColor: N = Fn(([dir]: [N]) => {
  const s = dir.dot(sun).max(0);
  const base = mix(vec3(0.12, 0.165, 0.29), vec3(0.72, 0.38, 0.18), smoothstep(0.35, 1.0, s).pow(1.4));
  return base.add(vec3(1.0, 0.5, 0.17).mul(s.pow(14).mul(0.5).add(s.pow(80).mul(0.5))));
});

export function createFog(density: number): N {
  const f = Fn(() => {
    const v = positionWorld.sub(cameraPosition).toVar();
    const dist = v.length().toVar();
    const dir = v.div(dist);
    const h = positionWorld.y.max(0).add(cameraPosition.y).mul(0.5);
    const d = float(density).mul(h.mul(-0.021).exp());
    const amount = dist.sub(12).max(0).mul(d).negate().exp().oneMinus().min(0.965);
    return vec4(mix(output.rgb, hazeColor(dir), amount), output.a);
  });
  return f();
}

/** Tileable cloud density baked once: far cheaper than evaluating noise per sky pixel. */
function cloudTexture(size: number): THREE.DataTexture {
  const w = size * 2, h = size;
  const data = new Uint8Array(w * h * 4);
  const lattice = new Float32Array(256 * 256);
  let s = 7;
  for (let i = 0; i < lattice.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; lattice[i] = s / 4294967296; }
  const noise = (x: number, y: number, px: number): number => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const g = (a: number, b: number): number => lattice[(b & 255) * 256 + (((a % px) + px) % px)]!;
    return (g(xi, yi) * (1 - u) + g(xi + 1, yi) * u) * (1 - v) + (g(xi, yi + 1) * (1 - u) + g(xi + 1, yi + 1) * u) * v;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0, amp = 0.5, fx = 7, fy = 16;
    for (let o = 0; o < 6; o++) { a += amp * noise((x / w) * fx, (y / h) * fy + o * 13, fx); amp *= 0.52; fx *= 2; fy *= 2; }
    const i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = Math.min(255, a * 255);
    data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, w, h);
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createSky(): N {
  const clouds = cloudTexture(256);
  return Fn(() => {
    const dir = normalWorldGeometry.normalize().toVar();
    const base = skyColor(dir).toVar();
    // Planar-ish projection stretches the clouds into streaks near the horizon.
    const lon = atan(dir.x, dir.z.negate()).div(Math.PI * 2);
    const lat = asin(dir.y.clamp(-1, 1)).div(Math.PI);
    const n = texture(clouds, vec2(lon.add(uTime.mul(0.00025)), lat.mul(3.2))).r;
    const cover = smoothstep(0.47, 0.72, n).mul(smoothstep(0.015, 0.12, dir.y)).mul(smoothstep(0.95, 0.3, dir.y));
    const s = dir.dot(sun).max(0);
    const lit = mix(vec3(0.42, 0.33, 0.42), vec3(1.5, 0.72, 0.32), s.pow(3)).add(vec3(1.6, 0.8, 0.35).mul(s.pow(24)));
    const c = mix(base, lit, cover.mul(0.72)).add(sunDisc(dir).mul(cover.mul(0.5).oneMinus()));
    // Below the horizon: haze, so distant ground edges melt away.
    return vec4(mix(hazeColor(dir), c, smoothstep(-0.02, 0.035, dir.y)), 1);
  })();
}
