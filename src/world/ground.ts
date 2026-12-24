import * as THREE from 'three/webgpu';
import { T, type N } from '../render/tsl';
import { AVENUE_HALF, BLOCK, PITCH, ROWS, STREET, type Layout } from './layout';
import { tileNoise } from './facadeTextures';
import { hazeColor, skyColor, SUN_DIR, uTime } from '../render/atmosphere';

const { texture, positionWorld, vec2, vec3, vec4, mix, smoothstep, step, fract, abs, normalize, cameraViewMatrix, Fn, float, normalWorld, attribute, varying, cameraPosition, reflect } = T;

/** r = fine grain, g = patches, b = cracks, a = height. */
let shared: THREE.DataTexture | null = null;
/** Painted once and kept: every new city uses the same one. */
function streetTexture(size: number): THREE.DataTexture {
  return (shared ??= paintStreet(size));
}
function paintStreet(size: number): THREE.DataTexture {
  const fine = tileNoise(size, 64, 2, 3), patch = tileNoise(size, 4, 5, 9), warp = tileNoise(size, 6, 4, 21), warp2 = tileNoise(size, 9, 4, 33);
  const d = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const crack = Math.max(0, 1 - Math.abs(warp[i]! - 0.5) * 70) * (warp2[i]! > 0.5 ? 1 : 0.15);
    d[i * 4] = fine[i]! * 255; d[i * 4 + 1] = patch[i]! * 255; d[i * 4 + 2] = crack * 255;
    d[i * 4 + 3] = (fine[i]! * 0.7 + patch[i]! * 0.3) * 255;
  }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

export function createGround(layout: Layout, sidewalk: boolean): THREE.Group {
  const g = new THREE.Group();
  const tex = streetTexture(512);
  const { bounds, waterZ } = layout;

  // Asphalt.
  const road = new THREE.MeshStandardNodeMaterial();
  const xz = positionWorld.xz;
  const a = texture(tex, xz.mul(0.16)), b = texture(tex, xz.mul(0.021)), c = texture(tex, xz.mul(0.063));
  const wear = smoothstep(0.35, 0.65, b.y);
  const wheel = smoothstep(0.55, 0, abs(fract(positionWorld.x.sub(1.7).div(3.6)).sub(0.5).mul(3.6)).sub(0.9).abs());
  road.colorNode = vec4(mix(vec3(0.052, 0.05, 0.052), vec3(0.1, 0.094, 0.09), wear.mul(0.6).add(a.x.mul(0.5))).mul(c.z.mul(0.65).oneMinus()).mul(wheel.mul(0.12).oneMinus()), 1);
  road.roughnessNode = mix(float(0.9), float(0.5), smoothstep(0.42, 0.62, b.y).mul(0.75).add(wheel.mul(0.25))).add(a.x.mul(0.14)).clamp(0.3, 1);
  const e = 0.006;
  const hx = texture(tex, xz.mul(0.16).add(vec2(e, 0))).w.sub(a.w), hz = texture(tex, xz.mul(0.16).add(vec2(0, e))).w.sub(a.w);
  road.normalNode = normalize(cameraViewMatrix.transformDirection(normalize(vec3(hx.mul(-0.55), 1, hz.mul(-0.55)))));
  const plane = new THREE.PlaneGeometry(1400, bounds.z1 + 160 - waterZ).rotateX(-Math.PI / 2);
  const roadMesh = new THREE.Mesh(plane, road);
  roadMesh.position.set(0, 0, (bounds.z1 + 160 + waterZ) / 2);
  roadMesh.receiveShadow = true;
  g.add(roadMesh);

  if (sidewalk) g.add(createSidewalks(layout, tex));
  g.add(createMarkings(layout));
  g.add(createWater(waterZ, tex));
  return g;
}

function createSidewalks(layout: Layout, tex: THREE.Texture): THREE.Object3D {
  const m = new THREE.MeshStandardNodeMaterial();
  const p = positionWorld.xz, a = texture(tex, p.mul(0.23)), b = texture(tex, p.mul(0.037));
  const cell = fract(p.div(1.5)).sub(0.5).abs();
  const joint = smoothstep(0.482, 0.496, cell.x.max(cell.y));
  const top = step(0.5, normalWorld.y);
  const col = mix(vec3(0.19, 0.178, 0.165), vec3(0.32, 0.3, 0.27), b.y.mul(0.8).add(a.x.mul(0.35))).mul(joint.mul(top).mul(0.5).oneMinus()).mul(a.z.mul(0.35).oneMinus());
  m.colorNode = vec4(mix(col.mul(1.25), col, top), 1);
  m.roughnessNode = float(0.8).sub(b.y.mul(0.2));
  const slabs = [...layout.slabs];
  // Skyline ground: pavement outside the playable streets.
  for (const s of [-1, 1]) for (let row = -2; row < ROWS; row++) slabs.push({ x: s * (layout.bounds.x1 + 58 + 6), z: -(row * PITCH + BLOCK / 2), hx: 58, hz: BLOCK / 2 });
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(geo, m, slabs.length + 1);
  const M = new THREE.Matrix4();
  slabs.forEach((s, i) => mesh.setMatrixAt(i, M.makeScale(s.hx * 2, 0.36, s.hz * 2).setPosition(s.x, 0, s.z)));
  // Waterfront promenade kerb.
  mesh.setMatrixAt(slabs.length, M.makeScale(1400, 0.9, 1.2).setPosition(0, 0.1, layout.waterZ + 0.6));
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** Painted markings: flat instanced quads with procedural wear. */
function createMarkings(layout: Layout): THREE.Object3D {
  const quads: Array<[number, number, number, number, number]> = []; // x, z, w, d, shade
  const zEnd = -(ROWS * PITCH - STREET), cross = (z: number): boolean => { const l = (((-z) % PITCH) + PITCH) % PITCH; return l > BLOCK - 4 || (z > 2 && z < 6); };
  for (let z = 38; z > zEnd; z -= 6) if (!cross(z - 1.5)) for (const x of [-3.7, 3.7]) quads.push([x, z - 1.5, 0.16, 3, 0]);
  for (let row = -1; row < ROWS; row++) {
    const top = row < 0 ? 44 : -(row * PITCH) - 1, bot = row < 0 ? 5 : -(row * PITCH + BLOCK) + 5;
    for (const x of [-0.16, 0.16]) quads.push([x, (top + bot) / 2, 0.13, Math.abs(top - bot), 1]);
    for (const s of [-1, 1]) quads.push([s * (AVENUE_HALF - 3), (top + bot) / 2, 0.1, Math.abs(top - bot), 0]);
  }
  const zebra = (z: number): void => { for (let x = -AVENUE_HALF + 0.8; x < AVENUE_HALF; x += 1.25) quads.push([x, z, 0.62, 3, 0]); };
  zebra(3.4);
  for (let row = 0; row < ROWS; row++) {
    const z0 = -(row * PITCH + BLOCK);
    zebra(z0 + 2.2); if (row < ROWS - 1) zebra(z0 - STREET - 2.2);
    for (const s of [-1, 1]) quads.push([s * 5.4, z0 + 4.8, AVENUE_HALF - 0.8, 0.4, 0]);
    if (layout.slabs.length > 12) for (let x = AVENUE_HALF + 6; x < layout.bounds.x1; x += 6) {
      const l = (x - AVENUE_HALF) % PITCH;
      if (l < BLOCK) for (const s of [-1, 1]) quads.push([s * x, z0 - STREET / 2, 2.6, 0.14, 1]);
    }
  }
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shade = new THREE.InstancedBufferAttribute(new Float32Array(quads.length), 1);
  geo.setAttribute('aShade', shade);
  const m = new THREE.MeshLambertNodeMaterial({ transparent: true, depthWrite: false });
  const p = positionWorld.xz;
  const n = T.mx_noise_float ? T.mx_noise_float(vec3(p.x.mul(2.3), p.y.mul(2.3), 0)) : float(0);
  m.colorNode = mix(vec3(0.6, 0.57, 0.5), vec3(0.72, 0.44, 0.12), varying(attribute('aShade', 'float')));
  m.opacityNode = smoothstep(-0.55, 0.25, n).mul(0.75);
  m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
  const mesh = new THREE.InstancedMesh(geo, m, quads.length);
  const M = new THREE.Matrix4();
  quads.forEach(([x, z, w, d, s], i) => { mesh.setMatrixAt(i, M.makeScale(w, 1, d).setPosition(x, 0.015, z)); shade.setX(i, s); });
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

function createWater(waterZ: number, tex: THREE.Texture): THREE.Object3D {
  const m = new THREE.MeshBasicNodeMaterial();
  m.colorNode = Fn(() => {
    const p = positionWorld.xz;
    const w1 = texture(tex, p.mul(vec2(0.011, 0.03)).add(vec2(uTime.mul(0.004), uTime.mul(0.009)))).y;
    const w2 = texture(tex, p.mul(vec2(0.05, 0.13)).add(vec2(uTime.mul(-0.011), uTime.mul(0.02)))).y;
    const nn: N = normalize(vec3(w1.sub(0.5).mul(0.35).add(w2.sub(0.5).mul(0.5)), 1, w1.sub(0.5).mul(0.3).add(w2.sub(0.5).mul(0.55))));
    const V = positionWorld.sub(cameraPosition).normalize();
    const r = reflect(V, nn).toVar();
    r.y.assign(r.y.abs());
    const f = V.dot(nn).abs().oneMinus().pow(4).mul(0.9).add(0.08);
    const s = r.dot(vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z)).max(0);
    return vec4(mix(vec3(0.02, 0.035, 0.05), skyColor(r), f).add(vec3(1, 0.6, 0.26).mul(s.pow(260).mul(14).add(s.pow(40).mul(0.6)))).add(hazeColor(V).mul(0.05)), 1);
  })();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2400, 1100).rotateX(-Math.PI / 2), m);
  mesh.position.set(0, -1.6, waterZ - 550);
  return mesh;
}

