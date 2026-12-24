import * as THREE from 'three';
import { PLANE } from '../logic/level';
import { Kit, decal, paint } from './kit';

export const FONT = '"Overpass Variable", system-ui, sans-serif';
export const toy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.0 });
export const glow = (color: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color, toneMapped: false });

export interface Livery { name: string; body: number; tail: number; belly: number; ink: string }
export const LIVERIES: Livery[] = [
  { name: 'MAYBE AIR', body: 0xf6f7f4, tail: 0xe0245e, belly: 0xe0245e, ink: '#e0245e' },
  { name: 'GRAVY JET', body: 0xe9d3a3, tail: 0x6b3a1e, belly: 0x8d5229, ink: '#6b3a1e' },
  { name: 'SOON™', body: 0xdfeaf6, tail: 0x2456c7, belly: 0x2456c7, ink: '#2456c7' },
];
const GLASS = 0x1c2a3a, STEEL = 0xb9bec6, DARK = 0x2a2d34;

export interface PlaneModel { root: THREE.Group; tilt: THREE.Group; tips: { L: THREE.Group; R: THREE.Group }; tail: { L: THREE.Group; R: THREE.Group }; nose: THREE.Group; beacon: THREE.Mesh; fans: THREE.Mesh[]; main: THREE.Vector3[] }

/** Small jet with a chubby toy body. Origin at the main wheels, nose along +x. */
export function planeModel(l: Livery): PlaneModel {
  const root = new THREE.Group(), tilt = new THREE.Group(); root.add(tilt);
  const cy = 3.05, R = 1.75;
  // Fuselage: a lathe along x, tail swept upwards.
  const prof: Array<[number, number]> = [[-12.9, 0.12], [-12.4, 0.42], [-11, 0.8], [-9, 1.22], [-7, 1.55], [-5, 1.72], [-3, R], [7.4, R], [9, 1.68], [10.4, 1.46], [11.6, 1.08], [12.4, 0.68], [12.85, 0.32], [13, 0]];
  const body = (from: number, r: number): THREE.BufferGeometry => {
    const g = new THREE.LatheGeometry(prof.filter(([x]) => x >= from).map(([x, k]) => new THREE.Vector2(k * r, x)), 32); g.rotateZ(-Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i); if (x < -4) p.setY(i, p.getY(i) + Math.pow((-4 - x) / 9, 1.6) * 1.15); if (x > 9) p.setY(i, p.getY(i) - Math.pow((x - 9) / 4, 2) * 0.35); }
    g.computeVertexNormals(); return g;
  };
  const k = new Kit().add(body(-13, 1), l.body, [0, cy, 0]);
  // Painted belly: a slightly larger half shell.
  const belly = new THREE.CapsuleGeometry(R * 0.985, 11, 8, 24); belly.rotateZ(Math.PI / 2);
  k.add(belly, l.belly, [1.6, cy - 0.12, 0], [0, 0, 0], [1, 1, 0.985]);
  k.box([5.6, 0.9, 3.1], 0.42, l.body, [0.4, cy - 1.45, 0]);
  // Cockpit glass and cabin windows.
  k.box([0.75, 0.62, 2.2], 0.22, GLASS, [10.75, cy + 0.72, 0], [0, 0, -0.62]);
  for (const s of [-1, 1]) {
    k.box([0.9, 0.48, 0.3], 0.14, GLASS, [10.15, cy + 0.6, s * 1.24], [s * 0.42, s * 0.24, -0.12]);
    for (let i = 0; i < 17; i++) if (i !== 8) k.box([0.32, 0.44, 0.16], 0.08, GLASS, [7.6 - i * 0.78, cy + 0.42, s * 1.68], [s * 0.24, 0, 0]);
    k.box([0.86, 1.7, 0.1], 0.05, 0xd9dcd9, [8.75, cy + 0.12, s * 1.67], [s * 0.05, s * 0.05, 0]);
  }
  // Inner wings up to l = 8.4; the tips are separate so they can bend.
  const CUT = 8.6, at = (a: { x: number; y: number }, b: { x: number; y: number }, y: number): number => a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
  const [r0, t0, t1, r1] = PLANE.wingL as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
  const f0 = at(r0, t0, CUT), f1 = at(r1, t1, CUT), wy = cy - 0.95, dih = 0.045;
  const tips = { L: new THREE.Group(), R: new THREE.Group() }, tail = { L: new THREE.Group(), R: new THREE.Group() };
  for (const s of [-1, 1]) {
    // s = 1 is the right wing (+z).
    const g = new Kit().plate([[r0.x + 0.6, 0.4 * s], [f0, CUT * s], [f1, CUT * s], [r1.x - 0.3, 0.4 * s]], 0.34, l.body, 0, 0.13).geometry();
    k.add(g, l.body, [0, wy, 0], [-s * dih, 0, 0]);
    const lead = new Kit().plate([[r0.x + 0.62, 0.4 * s], [f0 + 0.04, CUT * s], [f0 - 0.2, CUT * s], [r0.x + 0.34, 0.4 * s]], 0.38, STEEL, 0, 0.1).geometry();
    k.add(lead, STEEL, [0, wy, 0], [-s * dih, 0, 0]);
    const tk = new Kit().plate([[f0, 0], [t0.x, (12 - CUT) * s], [t1.x, (12 - CUT) * s], [f1, 0]], 0.3, l.body, 0, 0.12);
    tk.box([1.5, 1.35, 0.16], 0.07, l.tail, [-2.75, 0.62, (12 - CUT - 0.05) * s], [s * 0.16, 0, 0.0]);
    const tm = tk.mesh(toy), tg = s > 0 ? tips.R : tips.L; tg.add(tm); tg.position.set(0, wy + dih * CUT, CUT * s); tg.rotation.x = -s * dih; tilt.add(tg);
    // Engines hang low and forward.
    const ez = 4.5 * s, ey = wy - 0.62, ex = 3.0;
    const shell = [[0.62, -1.7], [0.92, -1.2], [1.06, 0], [1.06, 1.1], [0.98, 1.42], [0.86, 1.46], [0.8, 1.3], [0.78, 0.7]].map(([r, x]) => new THREE.Vector2(r, x));
    const e = new THREE.LatheGeometry(shell, 24); e.rotateZ(-Math.PI / 2); k.add(e, l.tail, [ex, ey, ez]);
    k.cyl(0.24, 0.6, 1.0, STEEL, [ex - 2.0, ey, ez], [0, 0, Math.PI / 2], 18).box([2.6, 0.75, 0.3], 0.1, l.body, [ex - 1.1, ey + 0.95, ez], [0, 0, -0.1]);
    k.cyl(0.8, 0.8, 0.06, DARK, [ex + 0.75, ey, ez], [0, 0, Math.PI / 2]);
    // Tailplane.
    const [q0, q1, q2, q3] = PLANE.tailL as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
    const hk = new Kit().plate([[q0.x + 0.3, 0.15 * s], [q1.x, q1.y * s], [q2.x, q2.y * s], [q3.x, 0.1 * s]], 0.24, l.body, 0, 0.1).mesh(toy), hg = s > 0 ? tail.R : tail.L;
    hg.add(hk); hg.position.set(0, cy + 0.98, 0); hg.rotation.x = -s * 0.09; tilt.add(hg);
    // Main gear.
    k.cyl(0.13, 0.13, 1.7, STEEL, [0, 1.25, 1.75 * s], [0, 0, 0], 10);
    for (const w of [-0.26, 0.26]) k.wheel(0.56, 0.34, [0, 0.56, 1.75 * s + w]);
  }
  // Fin.
  const fin = new THREE.Shape([[-7.4, 0], [-10.6, 4.3], [-12.5, 4.3], [-11.9, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
  k.add(new THREE.ExtrudeGeometry(fin, { depth: 0.12, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.1, bevelSegments: 2 }), l.tail, [0, cy + 1.15, -0.06]);
  tilt.add(k.mesh(toy));
  // Names: on the wing roots, readable from the tower, and on the roof.
  const tex = paint(`name-${l.name}`, 1024, 192, (g) => { g.clearRect(0, 0, 1024, 192); g.fillStyle = l.ink; g.font = `900 150px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(l.name, 512, 106, 1000); });
  for (const s of [-1, 1]) { const d = decal(tex, 9.4, 1.76); d.rotation.set(-0.98 * 1, 0, 0); d.rotation.order = 'YXZ'; d.position.set(0.9, cy + 1.03, 1.5); if (s < 0) { d.rotation.y = Math.PI; d.position.z = -1.5; } tilt.add(d); }
  const nose = new THREE.Group(); nose.position.set(10, 0, 0); tilt.add(nose);
  nose.add(new Kit().cyl(0.11, 0.11, 1.9, STEEL, [0, 1.1, 0], [0, 0, 0], 10).wheel(0.42, 0.26, [0, 0.42, -0.22]).wheel(0.42, 0.26, [0, 0.42, 0.22]).mesh(toy));
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), glow(0xff2a2a)); beacon.position.set(-0.5, cy + R + 0.1, 0); tilt.add(beacon);
  const fans: THREE.Mesh[] = [];
  for (const s of [-1, 1]) { const f = new Kit(); for (let i = 0; i < 9; i++) f.box([0.05, 0.62, 0.2], 0.02, 0x8b929c, [0, Math.cos(i * 0.698) * 0.42, Math.sin(i * 0.698) * 0.42], [i * 0.698, 0.5, 0]); f.ball(0.2, 0xf0f0ee, [0.1, 0, 0], [1.4, 1, 1]); const m = f.mesh(toy); m.castShadow = false; m.position.set(3.95, wy - 0.62, 4.5 * s); tilt.add(m); fans.push(m); }
  return { root, tilt, tips, tail, nose, beacon, fans, main: [new THREE.Vector3(0, 0, -1.75), new THREE.Vector3(0, 0, 1.75)] };
}

export interface TugModel { root: THREE.Group; body: THREE.Group; beacon: THREE.Mesh; wheels: THREE.Group[]; bar: THREE.Mesh; barMat: THREE.MeshStandardMaterial }
/** Origin at the hitch, front along +x (towards the plane), body behind it. */
export function tugModel(): TugModel {
  const Y = 0xffc400, root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const k = new Kit().box([5.0, 0.95, 2.7], 0.24, Y, [-2.7, 0.95, 0]).box([5.1, 0.3, 2.76], 0.1, DARK, [-2.7, 0.56, 0]);
  k.box([1.65, 1.15, 2.1], 0.26, GLASS, [-1.5, 1.95, 0]).box([1.85, 0.2, 2.3], 0.1, Y, [-1.5, 2.56, 0]).box([0.16, 1.1, 2.14], 0.06, Y, [-1.5, 1.95, 0]);
  k.box([2.0, 0.4, 2.0], 0.14, 0xf0b400, [-3.9, 1.5, 0]); for (let i = 0; i < 4; i++) k.box([0.12, 0.08, 1.5], 0.03, DARK, [-3.3 - i * 0.38, 1.71, 0]);
  for (const s of [-1, 1]) { k.box([0.12, 0.26, 0.42], 0.05, 0xfff6d8, [-0.17, 1.12, s * 0.9]).box([0.12, 0.22, 0.42], 0.05, 0xc62828, [-5.2, 1.12, s * 0.95]).box([0.5, 0.12, 0.34], 0.05, DARK, [-0.05, 0.78, s * 1.05]); for (let i = 0; i < 5; i++) k.box([0.34, 0.24, 0.04], 0.015, i % 2 ? DARK : 0xfff1b8, [-3.1 - i * 0.36, 0.92, s * 1.35]); }
  k.box([0.6, 0.24, 0.4], 0.08, STEEL, [-0.02, 0.62, 0]);
  body.add(k.mesh(toy));
  const wheels: THREE.Group[] = [];
  for (const x of [-1.25, -4.15]) for (const s of [-1, 1]) { const g = new THREE.Group(); g.position.set(x, 0.55, s * 1.2); g.add(new Kit().wheel(0.55, 0.46, [0, 0, 0]).mesh(toy)); body.add(g); wheels.push(g); }
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.3, 12), glow(0xff8c00)); beacon.position.set(-1.5, 2.82, 0); body.add(beacon);
  const barMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, emissive: 0x000000 });
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1, 14, 8), barMat); bar.geometry.rotateZ(Math.PI / 2); bar.castShadow = true;
  return { root, body, beacon, wheels, bar, barMat };
}

export function thingModel(kind: string, look = 0): THREE.Group {
  const g = new THREE.Group(), k = new Kit();
  if (kind === 'post') {
    k.cyl(0.36, 0.42, 0.7, 0xffc400, [0, 0.35, 0]).cyl(0.13, 0.19, 9.6, 0x8e959e, [0, 5.2, 0]);
    for (const s of [-1, 1]) k.box([0.5, 0.2, 1.5], 0.09, 0x5d646e, [0, 10, s * 0.95]).box([0.36, 0.08, 1.2], 0.03, 0xfff3c4, [0, 9.88, s * 0.95]);
  } else if (kind === 'catering') {
    k.box([4.9, 2.7, 2.6], 0.2, 0xf4f1ea, [-0.95, 2.35, 0]).box([4.94, 0.5, 2.64], 0.12, 0x16a085, [-0.95, 1.6, 0]).box([1.9, 1.9, 2.4], 0.3, 0x16a085, [2.5, 1.65, 0]).box([0.5, 0.85, 2.1], 0.2, GLASS, [3.28, 2.05, 0], [0, 0, 0.14]).box([7, 0.35, 2.2], 0.1, DARK, [0, 0.78, 0]);
    for (const x of [-2.3, 2.3]) for (const s of [-1, 1]) k.wheel(0.55, 0.4, [x, 0.55, s * 1.08]);
    const t = paint('soup', 512, 256, (c) => { c.clearRect(0, 0, 512, 256); c.fillStyle = '#16a085'; c.font = `900 104px ${FONT}`; c.textAlign = 'center'; c.fillText('PLANE', 256, 110); c.fillText('FOOD', 256, 215); });
    const d = decal(t, 4, 2); d.rotation.x = -Math.PI / 2; d.position.set(-0.95, 3.72, 0); g.add(d);
  } else if (kind === 'fuel') {
    k.cyl(1.25, 1.25, 5.4, 0xe9ecef, [-1.2, 2.05, 0], [0, 0, Math.PI / 2], 28).ball(1.25, 0xe9ecef, [-3.9, 2.05, 0], [0.35, 1, 1]).ball(1.25, 0xe9ecef, [1.5, 2.05, 0], [0.35, 1, 1]).box([1.8, 2, 2.5], 0.32, 0xe8590c, [3.1, 1.7, 0]).box([0.5, 0.85, 2.2], 0.2, GLASS, [3.85, 2.1, 0], [0, 0, 0.14]).box([8.1, 0.35, 2.2], 0.1, DARK, [0, 0.75, 0]).box([5, 0.32, 2.56], 0.1, 0xe8590c, [-1.2, 2.05, 0]);
    for (const x of [-3, -1.8, 2.8]) for (const s of [-1, 1]) k.wheel(0.55, 0.4, [x, 0.55, s * 1.1]);
  } else if (kind === 'bags') {
    k.box([2.3, 0.8, 1.5], 0.2, 0x3c6ff0, [4.3, 0.85, 0]).box([0.8, 1.0, 1.3], 0.18, GLASS, [3.9, 1.6, 0]).box([1.0, 0.14, 1.45], 0.06, 0x3c6ff0, [3.9, 2.15, 0]);
    const C = [0xe0245e, 0x2b8a3e, 0x7048e8, 0xf08c00, 0x1c7ed6, 0x495057, 0xd6336c];
    for (let c = 0; c < 3; c++) {
      const x = 1.6 - c * 2.7; k.box([2.3, 0.18, 1.7], 0.07, 0xadb5bd, [x, 0.72, 0]).box([0.9, 0.08, 0.1], 0.03, DARK, [x + 1.4, 0.6, 0]);
      for (let i = 0; i < 8; i++) k.box([0.66, 0.42 + (i % 3) * 0.08, 0.7], 0.1, C[(i * 3 + c * 2) % 7]!, [x - 0.7 + (i % 3) * 0.7, 1.05 + Math.floor(i / 6) * 0.5, i % 6 < 3 ? -0.4 : 0.4], [0, (i * 1.7) % 0.35, 0]);
      for (const wx of [-0.75, 0.75]) for (const s of [-1, 1]) k.wheel(0.28, 0.2, [x + wx, 0.28, s * 0.75]);
    }
    for (const wx of [3.6, 5]) for (const s of [-1, 1]) k.wheel(0.4, 0.26, [wx, 0.4, s * 0.7]);
  } else if (kind === 'car') {
    const P = 0x8b1fa9; k.box([4.3, 0.72, 1.9], 0.3, P, [0, 0.72, 0]).box([1.9, 0.5, 1.55], 0.2, 0x3a2417, [-0.35, 1.05, 0]).box([0.14, 0.62, 1.6], 0.06, 0xbfe3f5, [0.75, 1.3, 0], [0, 0, 0.45]);
    for (const x of [-0.1, -0.9]) for (const s of [-1, 1]) k.box([0.22, 0.6, 0.56], 0.1, 0xf1e3cf, [x - 0.2, 1.35, s * 0.38], [0, 0, 0.15]);
    for (const x of [-1.35, 1.35]) for (const s of [-1, 1]) k.wheel(0.42, 0.28, [x, 0.42, s * 0.88]);
    for (const s of [-1, 1]) k.box([0.1, 0.18, 0.4], 0.05, 0xfff8de, [2.13, 0.85, s * 0.62]);
    k.box([0.5, 0.34, 0.5], 0.05, 0xe0245e, [1.4, 1.22, 0]).box([0.54, 0.36, 0.12], 0.03, 0xffd43b, [1.4, 1.22, 0]).box([0.12, 0.36, 0.54], 0.03, 0xffd43b, [1.4, 1.22, 0]);
  } else if (kind === 'jet') { const p = planeModel(LIVERIES[look]!); p.root.userData.plane = p; g.add(p.root); return g; }
  g.add(k.mesh(toy));
  return g;
}

/** Peg-shaped ground crew in hi-vis. */
export function crewModel(vest: number): THREE.Group {
  const g = new THREE.Group(), wand = 0xff5a1f;
  g.add(new Kit().add(new THREE.CapsuleGeometry(0.34, 0.75, 6, 16), 0x24324a, [0, 0.72, 0]).cyl(0.375, 0.375, 0.62, vest, [0, 0.98, 0]).cyl(0.382, 0.382, 0.09, 0xf4f6f8, [0, 0.92, 0]).ball(0.33, 0xe2b48c, [0, 1.75, 0]).ball(0.35, 0xf4f6f8, [-0.02, 1.86, 0], [1, 0.72, 1]).box([0.16, 0.24, 0.8], 0.07, 0x24272e, [0, 1.76, 0]).mesh(toy));
  for (const s of [-1, 1]) { const a = new THREE.Group(); a.name = s > 0 ? 'armR' : 'armL'; a.position.set(0, 1.25, s * 0.4); a.add(new Kit().box([0.17, 0.6, 0.17], 0.08, vest, [0, 0.22, 0]).cyl(0.05, 0.06, 0.62, wand, [0, 0.78, 0], [0, 0, 0], 10).mesh(toy)); g.add(a); }
  g.scale.setScalar(1.15);
  return g;
}
export const chockModel = (): THREE.Mesh => new Kit().add(new THREE.CylinderGeometry(0.42, 0.42, 1.3, 3), 0xffc400, [0, 0.21, 0], [Math.PI / 2, Math.PI / 6, 0]).mesh(toy);
export const duckModel = (): THREE.Mesh => new Kit().ball(0.55, 0xffd43b, [0, 0.35, 0], [1.25, 0.8, 0.95]).ball(0.36, 0xffd43b, [0.5, 0.95, 0]).box([0.3, 0.12, 0.3], 0.05, 0xf76707, [0.9, 0.9, 0]).ball(0.06, 0x111111, [0.72, 1.08, 0.2]).ball(0.06, 0x111111, [0.72, 1.08, -0.2]).mesh(toy);
