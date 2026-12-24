import * as THREE from 'three';
import { CONFIG } from '../config';
import { PLANE, makeLevel } from '../logic/level';
import { v, type V } from '../logic/geom';
import { Kit, decal, paint } from './kit';
import { FONT, duckModel, glow, toy } from './models';

/** 2D apron metres to the 3D scene: y on the ground plan runs away from the camera. */
export const to3 = (p: V, h = 0, out = new THREE.Vector3()): THREE.Vector3 => out.set(p.x, h, -p.y);

function skyEnv(r: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene(), g = new THREE.SphereGeometry(50, 32, 16), c = new Float32Array(g.attributes.position!.count * 3), p = g.attributes.position!;
  const zen = new THREE.Color(0x86aede), hor = new THREE.Color(0xffcfa0), gnd = new THREE.Color(0x8d93a5), k = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 50; k.copy(hor); if (y > 0) k.lerp(zen, Math.pow(y, 0.9)); else k.lerp(gnd, Math.min(1, -y * 5)); c.set([k.r, k.g, k.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sun = new THREE.Mesh(new THREE.SphereGeometry(5, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 6, 3.5) })); sun.position.set(-26, 20, -32); s.add(sun);
  const pm = new THREE.PMREMGenerator(r), t = pm.fromScene(s, 0.03).texture; pm.dispose();
  return t;
}
const rnd = (seed: number) => (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };

/** Damp concrete slabs with puddles. Colour and roughness share one layout, so puddles are dark and shiny in the same place. */
function concrete(): THREE.MeshStandardMaterial {
  const S = 1536, n = 8;
  const puddles = (g: CanvasRenderingContext2D, fill: string, grow: number, blur: number): void => {
    const r = rnd(41); g.save(); g.filter = `blur(${blur}px)`; g.fillStyle = fill; g.beginPath();
    for (let i = 0; i < 9; i++) { const x = r() * S, y = r() * S, s = 26 + r() * 62, a = r() * 3; for (let k = 0; k < 5; k++) { const w = s * (0.55 + r() * 0.6) + grow, px = x + (r() - 0.5) * s * 2.2, py = y + (r() - 0.5) * s * 1.1; for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.moveTo(px + ox + w, py + oy); g.ellipse(px + ox, py + oy, w, w * 0.55, a, 0, 6.3); } } }
    g.fill(); g.restore();
  };
  const map = paint('concrete', S, S, (g) => {
    const r = rnd(7), c = S / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const l = 172 + r() * 14; g.fillStyle = `rgb(${l},${l + 1},${l + 7})`; g.fillRect(i * c, j * c, c, c); }
    for (let i = 0; i < 9000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(60,64,80,.05)' : 'rgba(255,250,240,.06)'; const w = 2 + r() * 6; g.fillRect(r() * S, r() * S, w, w); }
    puddles(g, 'rgba(84,88,112,.2)', 14, 12); puddles(g, 'rgba(176,205,236,.62)', 0, 3);
    g.strokeStyle = 'rgba(70,74,92,.42)'; g.lineWidth = 2.5; for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * c, 0); g.lineTo(i * c, S); g.moveTo(0, i * c); g.lineTo(S, i * c); g.stroke(); }
  });
  const wet = paint('wet', S / 2, S / 2, (g) => { g.scale(0.5, 0.5); g.fillStyle = 'rgb(0,190,0)'; g.fillRect(0, 0, S, S); puddles(g, 'rgb(0,64,0)', -2, 3); });
  wet.colorSpace = THREE.NoColorSpace;
  for (const t of [map, wet]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5.5, 5.5); }
  return new THREE.MeshStandardMaterial({ map, roughnessMap: wet, roughness: 1, envMapIntensity: 1.2 });
}

function ribbon(pts: V[], w: number, h: number, mat: THREE.Material): THREE.Mesh {
  const pos: number[] = [], idx: number[] = [];
  pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = (-(b.y - a.y) / l) * w / 2, ny = ((b.x - a.x) / l) * w / 2; pos.push(p.x + nx, h, -(p.y + ny), p.x - nx, h, -(p.y - ny)); if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; return m;
}

export class Airport {
  readonly root = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(0xffd2a6, 3.9);
  readonly ducks: THREE.Mesh[] = [];
  readonly goalMat = new THREE.MeshBasicMaterial({ color: 0xffd21f, transparent: true, opacity: 0.55, depthFunc: THREE.LessDepth });
  readonly bridge: THREE.Mesh;
  private readonly sides: THREE.Group[] = [];
  private readonly arrows: THREE.Mesh[][] = [];
  private readonly blinkers: THREE.Mesh[] = [];
  private readonly water: THREE.Mesh;

  constructor(scene: THREE.Scene, r: THREE.WebGLRenderer, shadow: number) {
    scene.environment = skyEnv(r); scene.environmentIntensity = 0.62; scene.background = new THREE.Color(0xf3d6b8); scene.fog = new THREE.Fog(0xf0d3b8, 170, 330);
    const s = this.sun; s.castShadow = true; s.shadow.mapSize.set(shadow, shadow); s.shadow.bias = -0.0004; s.shadow.normalBias = 0.05; s.shadow.radius = 4;
    const c = s.shadow.camera; c.left = -52; c.right = 52; c.top = 60; c.bottom = -52; c.near = 1; c.far = 260;
    scene.add(s, s.target, this.root);
    this.follow(new THREE.Vector3(0, 0, -40));

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), concrete()); ground.rotation.x = -Math.PI / 2; ground.position.z = -40; ground.receiveShadow = true; this.root.add(ground);
    const yellow = new THREE.MeshStandardMaterial({ color: 0xffc800, roughness: 0.5 }), white = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.5 }), red = new THREE.MeshStandardMaterial({ color: 0xd6323a, roughness: 0.5 });
    const line = (p: V[], w: number, m: THREE.Material, parent: THREE.Object3D = this.root, h = 0.02): void => { parent.add(ribbon(p, w, h, m)); };
    line([v(-125, 66), v(125, 66)], 0.36, yellow);
    for (const y of [82.4, 81.6]) line([v(-125, y), v(125, y)], 0.26, yellow);
    for (const x of [-27.2, 27.2]) line([v(x, 6), v(x, 56), v(x, 66)], 0.3, yellow);
    for (const x of [-13.8, 13.8]) { line([v(x, 4), v(x, 42)], 0.24, red); for (let y = 5; y < 42; y += 3) line([v(x + 0.5, y), v(x + 0.5, y + 1.4)], 0.12, white); }
    line([v(-3, 16), v(3, 16)], 0.5, yellow);
    const stand = decal(paint('stand', 256, 256, (g) => { g.fillStyle = '#ffc800'; g.beginPath(); g.arc(128, 128, 122, 0, 7); g.fill(); g.fillStyle = '#17181c'; g.font = `900 170px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('1', 128, 140); }), 4.4, 4.4); stand.rotation.x = -Math.PI / 2; stand.position.set(-8.6, 0.03, -9); this.root.add(stand);

    // Both ways out; the level picks one.
    for (const flight of [0, 1]) {
      const l = makeLevel(flight), g = new THREE.Group(); this.sides.push(g); this.root.add(g);
      line(l.path, 0.42, yellow, g, 0.026);
      const row: THREE.Mesh[] = [];
      for (let i = 4; i < l.path.length - 3; i += 4) { const a = l.path[i - 1]!, b = l.path[i + 1]!, m = new THREE.Mesh(chevron(), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false })); m.position.copy(to3(l.path[i]!, 0.05)); m.rotation.y = Math.atan2(b.y - a.y, b.x - a.x); g.add(m); row.push(m); }
      this.arrows.push(row);
      // Where the plane has to end up: its own outline painted on the taxiway.
      for (const k of Object.values(PLANE)) {
        const shape = new THREE.Shape(k.map((p) => new THREE.Vector2(p.x, p.y))), fill = new THREE.Mesh(new THREE.ShapeGeometry(shape), this.goalMat); fill.rotation.set(-Math.PI / 2, 0, l.goal.a); fill.position.copy(to3(l.goal, 0.045)); fill.renderOrder = 1; g.add(fill);
      }
    }

    // Grass, pond and ducks beyond the taxiway.
    const grass = new Kit(); grass.box([260, 0.5, 60], 0.2, 0x7fbf5a, [0, -0.13, -121.2]); const r2 = rnd(3);
    for (let i = 0; i < 70; i++) { const x = (r2() - 0.5) * 170, z = -84.2 - r2() * 5; if (Math.abs(x) > 4) grass.ball(0.35 + r2() * 0.5, [0x6aa84a, 0x8fcf66, 0x5b9a41][i % 3]!, [x, 0.15, z], [1.3, 0.55, 1]); }
    this.root.add(grass.mesh(toy));
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(150, 22, 40, 8), new THREE.MeshStandardMaterial({ color: 0x3f9fbf, roughness: 0.08, envMapIntensity: 1.4 })); this.water.rotation.x = -Math.PI / 2; this.water.position.set(0, 0.36, -103); this.water.receiveShadow = true; this.root.add(this.water);
    this.root.add(new Kit().box([152, 0.6, 0.9], 0.2, 0xe8dcc2, [0, 0.22, -91.8]).mesh(toy));
    for (let i = 0; i < 7; i++) { const d = duckModel(); d.position.set(-9 + i * 3.4 + r2() * 2, 0.15, -95 - r2() * 6); d.rotation.y = r2() * 6; this.ducks.push(d); this.root.add(d); }

    // Terminal: low, long, glassy, with a parked jet bridge.
    const t = new Kit().box([180, 6.2, 12], 0.8, 0xf2efe8, [0, 3.1, 6]).box([181, 0.7, 13.4], 0.32, 0x34405a, [0, 6.4, 6]);
    for (let i = -20; i <= 20; i++) t.box([3.7, 2.9, 0.4], 0.2, 0x2f5f86, [i * 4.2, 3.6, -0.05]);
    for (let i = -7; i <= 7; i++) t.box([3, 1.0, 2.6], 0.3, 0xcfd4da, [i * 12 + 3, 7.2, 7]).cyl(0.7, 0.7, 0.2, 0x868e96, [i * 12 + 3, 7.75, 7]);
    this.root.add(t.mesh(toy));
    this.bridge = new Kit().box([2.6, 2.7, 14], 0.4, 0xdfe3e8, [-8.2, 4.5, -6.6], [0, 0.12, 0]).box([3.6, 3.2, 3], 0.5, 0x34405a, [-9.1, 4.5, -13.8], [0, 0.12, 0]).cyl(0.35, 0.35, 3.2, 0x868e96, [-9, 1.6, -12.5]).wheel(0.5, 0.4, [-9.6, 0.5, -12.5]).wheel(0.5, 0.4, [-8.4, 0.5, -12.5]).mesh(toy); this.root.add(this.bridge);
    // Loose apron clutter that nobody can hit: cones along the wall.
    const cones = new Kit(); for (const x of [-13, -11.4, 11.4, 13, 15.2]) cones.cyl(0.08, 0.36, 0.95, 0xff6a13, [x, 0.52, -3.2]).box([0.9, 0.1, 0.9], 0.04, 0xff6a13, [x, 0.06, -3.2]).cyl(0.2, 0.26, 0.2, 0xffffff, [x, 0.6, -3.2]); this.root.add(cones.mesh(toy));
    for (let x = -120; x <= 120; x += 12) for (const y of [55.4, 81]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), glow(0x3aa0ff)); b.position.set(x, 0.18, -y); this.root.add(b); this.blinkers.push(b); }
  }

  setSide(side: 1 | -1 | 0): void { this.sides[0]!.visible = side > 0; this.sides[1]!.visible = side < 0; }
  follow(at: THREE.Vector3): void { const q = 0.5, x = Math.round(at.x / q) * q, z = Math.round(at.z / q) * q; this.sun.target.position.set(x, 0, z); this.sun.position.set(x - 62, 66, z - 78); this.sun.target.updateMatrixWorld(); }
  update(t: number, progress: number, ready: boolean): void {
    for (const row of this.arrows) row.forEach((m, i) => { const mat = m.material as THREE.MeshBasicMaterial, ahead = i / row.length > progress - 0.03; mat.opacity = ahead ? 0.12 + 0.88 * Math.pow(Math.max(0, Math.sin(t * 4.2 - i * 0.62)), 3) : 0; });
    this.goalMat.color.set(ready ? 0x2ee26b : 0xffd21f); this.goalMat.opacity = ready ? 0.75 : 0.32 + 0.14 * Math.sin(t * 3);
    this.ducks.forEach((d, i) => { d.position.y = 0.3 + Math.sin(t * 2 + i) * 0.05; d.rotation.y += Math.sin(t * 0.4 + i * 2) * 0.004; });
    const p = (this.water.geometry as THREE.PlaneGeometry).attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 0.7 + t * 1.3) * 0.05 + Math.sin(p.getY(i) * 1.1 - t) * 0.05); p.needsUpdate = true;
  }
  /** Where the goal is, for the far-away marker. */
  static readonly goalX = CONFIG.route.targetX;
}
function chevron(): THREE.BufferGeometry { const s = new THREE.Shape([[0.95, 0], [-0.35, 1.05], [-0.95, 1.05], [0.3, 0], [-0.95, -1.05], [-0.35, -1.05]].map(([x, y]) => new THREE.Vector2(x, y))); return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2); }

/** Flying bits, dust and splashes: one instanced mesh, simple bounces. */
export class Bits {
  readonly mesh: THREE.InstancedMesh;
  private readonly p: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; w: number; s: number; life: number; puff: boolean }> = [];
  private next = 0;
  private readonly m = new THREE.Matrix4(); private readonly q = new THREE.Quaternion(); private readonly e = new THREE.Euler(); private readonly a = new THREE.Vector3(); private readonly b = new THREE.Vector3(); private readonly c = new THREE.Color();
  constructor(readonly n = 260) {
    const g = new Kit().box([1, 0.7, 0.8], 0.24, 0xffffff, [0, 0, 0]).geometry(); g.deleteAttribute('color');
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.6 }), n); this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    for (let i = 0; i < n; i++) { this.p.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, w: 0, s: 0, life: 0, puff: false }); this.mesh.setColorAt(i, this.c.set(0xffffff)); }
    this.clear();
  }
  clear(): void { this.p.forEach((k, i) => { k.life = 0; this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); }); this.mesh.instanceMatrix.needsUpdate = true; }
  burst(at: V, h: number, count: number, colors: number[], speed: number, size: number, o: { up?: number; dir?: V; puff?: boolean; life?: number } = {}): void {
    for (let i = 0; i < count; i++) {
      const k = this.p[this.next]!, a = Math.random() * 6.283, s = speed * (0.35 + Math.random() * 0.8);
      Object.assign(k, { x: at.x + Math.cos(a) * 0.4, y: h, z: -at.y + Math.sin(a) * 0.4, vx: Math.cos(a) * s + (o.dir?.x ?? 0), vz: Math.sin(a) * s - (o.dir?.y ?? 0), vy: (o.up ?? speed) * (0.5 + Math.random() * 0.8), r: a, w: (Math.random() - 0.5) * 14, s: size * (0.6 + Math.random() * 0.8), life: (o.life ?? 9) * (0.7 + Math.random() * 0.5), puff: !!o.puff });
      this.mesh.setColorAt(this.next, this.c.set(colors[i % colors.length]!)); this.next = (this.next + 1) % this.n;
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt: number): void {
    let any = false;
    this.p.forEach((k, i) => {
      if (k.life <= 0) return; any = true; k.life -= dt;
      if (k.puff) { const d = Math.exp(-2.4 * dt); k.vx *= d; k.vz *= d; k.vy *= d; k.s += dt * 0.5; } else k.vy -= 14 * dt;
      k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt; k.r += k.w * dt;
      const f = k.s * 0.35; if (!k.puff && k.y < f && k.vy < 0) { k.y = f; k.vy *= -0.36; k.vx *= 0.6; k.vz *= 0.6; k.w *= 0.45; }
      const s = k.life <= 0 ? 0 : k.s * Math.min(1, k.life * 2.2);
      this.mesh.setMatrixAt(i, this.m.compose(this.a.set(k.x, k.y, k.z), this.q.setFromEuler(this.e.set(k.r, k.r * 0.7, k.r * 0.4)), this.b.setScalar(s)));
    });
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
